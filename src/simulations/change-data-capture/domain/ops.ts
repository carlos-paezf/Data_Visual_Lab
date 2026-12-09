import type { CodeRef } from './codeRefs';
import type { Actor, CommonCfg, DbRow, Delta, Json, LastApplied, Operation, OpRefs, SourceView, TargetRow } from './types';
import type { CommittedChange, SourceTimeline } from './source';
import { TargetModel } from './target';

export type PendingOp = Omit<Operation, 'index'>;

export function mkOp(
  at: number,
  actor: Actor,
  kind: string,
  codeRef: CodeRef,
  refs: OpRefs,
  effect: string,
  delta: Delta,
  extras?: { note?: string; detail?: Record<string, Json> },
): PendingOp {
  const op: PendingOp = { at, actor, kind, refs, codeRef, effect, delta };
  if (extras?.note !== undefined) (op as { note?: string }).note = extras.note;
  if (extras?.detail !== undefined) (op as { detail?: Record<string, Json> }).detail = extras.detail;
  return op;
}

export const toTargetRow = (r: DbRow): TargetRow => ({ cliente: r.cliente, importe: r.importe, rowVersion: r.row_version });
export const toSourceView = (r: DbRow): SourceView => ({ cliente: r.cliente, importe: r.importe, rowVersion: r.row_version });

/** Operaciones del actor `source`: una por registro del log hasta el corte (BEGIN, sentencias, COMMIT/ROLLBACK). */
export function sourceOps(tl: SourceTimeline, trigger: boolean): PendingOp[] {
  const out: PendingOp[] = [];
  const txChanges = new Map<string, CommittedChange[]>();
  for (const c of tl.changes) {
    let l = txChanges.get(c.txId);
    if (!l) txChanges.set(c.txId, (l = []));
    l.push(c);
  }
  for (const r of tl.log) {
    if (r.lsn > tl.cutLsn) break;
    const refs: OpRefs = { lsn: r.lsn, txId: r.txId };
    if (r.type === 'BEGIN') {
      out.push(mkOp(r.at, 'source', 'begin', 'sql.source.begin', refs, `BEGIN ${r.txId}`, { lastLsn: r.lsn }));
    } else if (r.type === 'COMMIT') {
      const changes = txChanges.get(r.txId) ?? [];
      const net = new Map<string, SourceView | null>();
      for (const c of changes) net.set(c.key, c.after ? toSourceView(c.after) : null);
      out.push(
        mkOp(r.at, 'source', 'commit', 'sql.source.commit', refs, `COMMIT ${r.txId}: ${changes.length} cambio(s) pasan al estado confirmado`, {
          lastLsn: r.lsn,
          src: { rows: [...net.entries()], lastCommit: { commitLsn: r.lsn, commitAt: r.at } },
          ctr: { srcCommitted: 1 },
        }),
      );
    } else if (r.type === 'ROLLBACK') {
      out.push(
        mkOp(r.at, 'source', 'rollback', 'sql.source.rollback', refs, `ROLLBACK ${r.txId}: se descartan ${r.dataCount ?? 0} cambio(s); el estado confirmado no cambia`, {
          lastLsn: r.lsn,
          ctr: { srcAborted: 1 },
        }),
      );
    } else {
      const key = r.key as string;
      const kind = r.type === 'INSERT' ? 'insert' : r.type === 'UPDATE' ? 'update' : 'delete';
      const code = r.type === 'INSERT' ? 'sql.source.insert' : r.type === 'UPDATE' ? 'sql.source.update' : 'sql.source.delete';
      const what =
        r.type === 'INSERT'
          ? `INSERT ${key} (${r.after?.cliente}, ${r.after?.importe})`
          : r.type === 'UPDATE'
            ? `UPDATE ${key}: importe ${r.before?.importe} → ${r.after?.importe}`
            : `DELETE ${key}`;
      const ctr: Record<string, number> = { srcStatements: 1 };
      if (trigger) ctr.triggerWrites = 1;
      out.push(
        mkOp(r.at, 'source', kind, code, { ...refs, key }, `${what}; aún no confirmado`, { lastLsn: r.lsn, ctr }, trigger ? { note: 'El trigger escribe también en ventas_changes dentro de la misma transacción' } : undefined),
      );
    }
  }
  return out;
}

/** Une operaciones del origen y de la canalización por reloj virtual (estable; el origen va primero en empates) y numera. */
export function finalizeOps(source: PendingOp[], pipeline: PendingOp[]): Operation[] {
  const tagged = [...source.map((op, i) => ({ op, g: 0, i })), ...pipeline.map((op, i) => ({ op, g: 1, i }))];
  tagged.sort((a, b) => a.op.at - b.op.at || a.g - b.g || a.i - b.i);
  return tagged.map((t, idx) => ({ ...t.op, index: idx + 1 }));
}

export function lastAppliedOf(rows: ReadonlyArray<{ commitLsn: number; commitAt: number }>, appliedAt: number): LastApplied | undefined {
  let best: { commitLsn: number; commitAt: number } | null = null;
  for (const r of rows) if (r.commitLsn > 0 && (best === null || r.commitLsn > best.commitLsn)) best = r;
  return best ? { commitLsn: best.commitLsn, commitAt: best.commitAt, appliedAt } : undefined;
}

/** Incidente 18: edición manual del destino (compartida por todas las estrategias). */
export function manualEditOp(model: TargetModel, edit: NonNullable<CommonCfg['manualTargetEdit']>): PendingOp {
  const cur = model.rows.get(edit.key);
  const base: TargetRow = cur && cur.length > 0 ? cur[0] : { cliente: null, importe: null, rowVersion: null };
  model.setRows(edit.key, [{ ...base, importe: edit.importe }]);
  return mkOp(
    edit.at,
    'target',
    'manual-edit',
    'sql.target.manual',
    { key: edit.key },
    `Edición manual en el destino: ${edit.key}.importe = ${edit.importe}`,
    { tgt: model.takePatch(), ctr: { manualEdits: 1 } },
    { note: 'Divergencia introducida fuera de la canalización; la reconciliación la mostrará como different' },
  );
}
