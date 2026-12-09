import type { TriggerCfg, TargetRow } from './types';
import type { SourceTimeline } from './source';
import { TargetModel } from './target';
import type { PendingOp } from './ops';
import { lastAppliedOf, manualEditOp, mkOp, toTargetRow } from './ops';
import { defaultSchedule } from './incremental';
import { loadOnce } from './fullLoad';

/**
 * Captura mediante triggers (D.4.3): `ventas_changes` pertenece a la transacción de origen (el ROLLBACK la descarta y
 * los DELETE se capturan) y se consulta por `change_seq`. Como `change_seq` se asigna al escribir (no al confirmar),
 * una transacción larga que confirma tarde queda por debajo del watermark `max-seen` (A3).
 */
export function runTriggers(tl: SourceTimeline, cfg: TriggerCfg, out: PendingOp[], model: TargetModel = new TargetModel()): TargetModel {
  const schedule = cfg.schedule ?? defaultSchedule(tl);
  const steps: Array<{ t: number; kind: 'extract' | 'manual' }> = schedule.map((t) => ({ t, kind: 'extract' as const }));
  if (cfg.manualTargetEdit) steps.push({ t: cfg.manualTargetEdit.at, kind: 'manual' });
  steps.sort((a, b) => a.t - b.t || (a.kind === 'extract' ? -1 : 1));
  let wm = 0;
  let ptr = 0;
  const visible = [...tl.changes].sort((a, b) => a.commitAt - b.commitAt || a.commitLsn - b.commitLsn || a.seqInTx - b.seqInTx);
  let firstExtraction = true;
  for (const step of steps) {
    if (step.kind === 'manual') {
      out.push(manualEditOp(model, cfg.manualTargetEdit as NonNullable<TriggerCfg['manualTargetEdit']>));
      continue;
    }
    const t = step.t;
    if (firstExtraction && cfg.initialLoad) {
      loadOnce(tl, { writeMode: 'atomic-replace', failAfterRows: null, retryOnFail: false, rowIntervalMs: 1 }, t, out, model);
    }
    firstExtraction = false;
    const seen: typeof visible = [];
    while (ptr < visible.length && visible[ptr].commitAt <= t) seen.push(visible[ptr++]);
    // Consulta por change_seq > watermark sobre lo visible (las filas confirmadas) hasta ahora.
    const batch = seen.filter((c) => c.changeSeq > wm).sort((a, b) => a.changeSeq - b.changeSeq);
    const newWm = batch.reduce((m, c) => Math.max(m, c.changeSeq), wm);
    out.push(
      mkOp(t, 'extractor', 'query', 'sql.trigger.select', {}, `SELECT * FROM ventas_changes WHERE change_seq > ${wm} ORDER BY change_seq → ${batch.length} cambio(s)`, { wm: newWm, ctr: { extractions: 1, rowsRead: batch.length } }, {
        detail: { watermarkBefore: wm, watermarkAfter: newWm, rowsRead: batch.length, keys: batch.map((c) => c.key) },
      }),
    );
    wm = newWm;
    if (batch.length === 0) continue;
    let ins = 0;
    let upd = 0;
    let del = 0;
    for (const c of batch) {
      const exists = model.rows.has(c.key);
      if (c.op === 'delete') {
        if (exists) {
          model.setRows(c.key, null);
          del++;
        }
      } else {
        const row: TargetRow = toTargetRow(c.after as NonNullable<typeof c.after>);
        model.setRows(c.key, [row]);
        exists ? upd++ : ins++;
      }
    }
    const la = lastAppliedOf(batch, t);
    out.push(
      mkOp(t, 'target', 'commit', 'sql.target.commit', {}, `Aplica ${batch.length} cambio(s) capturados por trigger: +${ins} ~${upd} −${del}`, { tgt: { ...model.takePatch(), ...(la ? { lastApplied: la } : {}) }, ctr: { tgtInserted: ins, tgtUpdated: upd, tgtDeleted: del } }),
    );
  }
  return model;
}

