import type { FullLoadCfg, TargetRow } from './types';
import type { SourceTimeline, HistoryEntry } from './source';
import { entryAtTime, liveKeys } from './source';
import { TargetModel } from './target';
import type { PendingOp } from './ops';
import { lastAppliedOf, manualEditOp, mkOp, toTargetRow } from './ops';

/** Lectura consistente (asOf) del estado confirmado: claves vivas ordenadas con su entrada de historial. */
export function readAsOf(tl: SourceTimeline, t: number): Array<{ key: string; entry: HistoryEntry }> {
  const keys = liveKeys(tl, (k) => entryAtTime(tl, k, t));
  return keys.map((key) => ({ key, entry: entryAtTime(tl, key, t) as HistoryEntry }));
}

/** Carga completa (D.4.1): snapshot consistente al corte y escritura atomic-replace / append / truncate-insert. */
export function runFullLoad(tl: SourceTimeline, cfg: FullLoadCfg, out: PendingOp[], model: TargetModel = new TargetModel()): TargetModel {
  const steps: Array<{ t: number; kind: 'load' | 'manual' }> = (cfg.loadAts ?? [tl.cutAt]).map((t) => ({ t, kind: 'load' as const }));
  if (cfg.manualTargetEdit) steps.push({ t: cfg.manualTargetEdit.at, kind: 'manual' });
  steps.sort((a, b) => a.t - b.t || (a.kind === 'load' ? -1 : 1));
  for (const step of steps) {
    if (step.kind === 'manual') out.push(manualEditOp(model, cfg.manualTargetEdit as NonNullable<FullLoadCfg['manualTargetEdit']>));
    else loadOnce(tl, cfg, step.t, out, model);
  }
  return model;
}

/** Una carga (con reintentos si `retryOnFail`). Devuelve el instante en que termina. */
export function loadOnce(tl: SourceTimeline, cfg: Pick<FullLoadCfg, 'writeMode' | 'failAfterRows' | 'retryOnFail' | 'rowIntervalMs'>, T: number, out: PendingOp[], model: TargetModel): number {
  const rows = readAsOf(tl, T);
  const lsn = Math.min(tl.lastLsnAt(T), tl.cutLsn);
  let attempt = 0;
  let start = T;
  for (;;) {
    const failAt = attempt === 0 && cfg.failAfterRows !== null ? cfg.failAfterRows : null;
    out.push(
      mkOp(start, 'snapshot', 'start', 'sql.fullload.select', { lsn }, `Inicia la carga completa (${cfg.writeMode}), lectura consistente asOf ${T} ms: ${rows.length} fila(s)`, { ctr: { loads: 1 } }, {
        detail: { asOf: T, rows: rows.length, attempt },
      }),
    );
    if (cfg.writeMode === 'truncate-insert') {
      const prev = model.keyCount();
      model.clear();
      out.push(
        mkOp(start, 'target', 'truncate', 'sql.fullload.truncate', {}, 'TRUNCATE del destino: queda publicado vacío mientras se inserta (no atómico)', { tgt: model.takePatch(), ctr: { tgtDeleted: prev } }),
      );
    }
    const stagedRows: Array<[string, TargetRow]> = [];
    const meta: Array<{ commitLsn: number; commitAt: number }> = [];
    let tt = start;
    let failed = false;
    for (let i = 0; i < rows.length; i++) {
      const { key, entry } = rows[i];
      tt = start + (i + 1) * cfg.rowIntervalMs;
      const row = toTargetRow(entry.row as NonNullable<HistoryEntry['row']>);
      out.push(mkOp(tt, 'snapshot', 'row', 'sql.fullload.select', { key }, `Lee ${key} (importe ${row.importe})`, { ctr: { rowsRead: 1 } }));
      meta.push({ commitLsn: entry.commitLsn, commitAt: entry.commitAt });
      if (cfg.writeMode === 'truncate-insert') {
        model.setRows(key, [row]);
        const la = lastAppliedOf(meta, tt);
        out.push(mkOp(tt, 'target', 'commit', 'sql.fullload.insert', { key }, `INSERT ${key} en el destino (commit propio)`, { tgt: { ...model.takePatch(), ...(la ? { lastApplied: la } : {}) }, ctr: { tgtInserted: 1 } }));
      } else stagedRows.push([key, row]);
      if (failAt !== null && i + 1 === failAt) {
        failed = true;
        // F8-G02: el indicador se fija ANTES de emitir la operación y viaja en su parche; antes se publicaba en la
        // operación siguiente (ninguna sin reintento: quedaba `false`; con reintento: `true` tras recargar bien).
        if (cfg.writeMode === 'truncate-insert') model.inconsistent = true;
        out.push(
          mkOp(tt, 'snapshot', 'fail', 'sql.fullload.select', {}, `Falla la carga tras ${i + 1} fila(s)`, { ctr: { loadFailures: 1 }, ...(cfg.writeMode === 'truncate-insert' ? { tgt: model.takePatch() } : {}) }, {
            note: cfg.writeMode === 'atomic-replace' ? 'La tabla temporal se descarta; el destino conserva su contenido anterior' : 'El destino queda publicado parcial',
          }),
        );
        break;
      }
    }
    if (!failed) {
      const end = tt + 1;
      // Una carga completa terminada con éxito en `truncate-insert` vuelve a dejar el destino completo y consistente.
      const clearsFlag = cfg.writeMode === 'truncate-insert' && model.inconsistent;
      if (clearsFlag) model.inconsistent = false;
      out.push(mkOp(end, 'snapshot', 'end', 'sql.fullload.select', { lsn }, `Fin de la lectura: ${rows.length} fila(s)`, clearsFlag ? { tgt: model.takePatch() } : {}));
      if (cfg.writeMode === 'atomic-replace') {
        const prev = model.keyCount();
        model.clear();
        for (const [k, r] of stagedRows) model.setRows(k, [r]);
        const la = lastAppliedOf(meta, end);
        out.push(
          mkOp(end, 'target', 'commit', 'sql.fullload.swap', {}, `Publica la tabla temporal en un solo paso: ${rows.length} fila(s)`, { tgt: { ...model.takePatch(), ...(la ? { lastApplied: la } : {}) }, ctr: { tgtInserted: rows.length, tgtDeleted: prev } }),
        );
      } else if (cfg.writeMode === 'append') {
        const hadRows = model.keyCount() > 0;
        for (const [k, r] of stagedRows) model.setRows(k, [...(model.rows.get(k) ?? []), r]);
        if (hadRows) model.inconsistent = true;
        const la = lastAppliedOf(meta, end);
        out.push(
          mkOp(end, 'target', 'commit', 'sql.fullload.insert', {}, `Añade ${rows.length} fila(s) a lo ya cargado${hadRows ? ' (claves duplicadas)' : ''}`, { tgt: { ...model.takePatch(), ...(la ? { lastApplied: la } : {}) }, ctr: { tgtInserted: rows.length } }),
        );
      }
      return end;
    }
    if (!cfg.retryOnFail) return tt;
    attempt++;
    start = tt + 5000;
  }
}
