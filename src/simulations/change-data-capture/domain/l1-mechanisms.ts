import type { Run } from './types';

/**
 * Derivaciones puras de la línea L1 (capítulos 5 y 9): qué huella dejó en cada mecanismo de captura una modificación concreta del
 * origen (un DELETE confirmado, una transacción abortada, un UPDATE). Se deducen de las operaciones del motor hasta la posición.
 */

export type CaptureState =
  /** La transacción del origen aún no terminó. */
  | 'future'
  /** Terminó, pero el mecanismo todavía no ha tenido ocasión de leerla. */
  | 'waiting'
  /** El mecanismo propagó el cambio (consulta que lo devuelve o evento emitido). */
  | 'captured'
  /** Hubo lecturas posteriores a la confirmación y ninguna lo vio. */
  | 'unseen'
  /** El conector lo leyó y lo descartó al ver el ROLLBACK. */
  | 'discarded'
  /** La transacción abortó y la fuente de captura no conserva nada de ella. */
  | 'no-trace';

export interface CaptureOutcome {
  readonly state: CaptureState;
  /** Operación (1-based) que decide el resultado, si existe. */
  readonly opIndex: number | null;
  /** Posición del log (registro de la sentencia) de la modificación. */
  readonly lsn: number | null;
}

export interface ChangeSpec {
  readonly txId: string;
  readonly key: string;
}

/** Resultado del mecanismo (la estrategia de `run`) ante la modificación de `spec.key` hecha por `spec.txId`. */
export function captureOutcome(run: Run, position: number, spec: ChangeSpec): CaptureOutcome {
  const n = Math.min(Math.max(0, position), run.operations.length);
  const ops = run.operations.slice(0, n);
  const rec = run.log.find((r) => r.txId === spec.txId && r.key === spec.key && (r.type === 'INSERT' || r.type === 'UPDATE' || r.type === 'DELETE'));
  const lsn = rec?.lsn ?? null;
  const end = ops.find((o) => o.actor === 'source' && (o.kind === 'commit' || o.kind === 'rollback') && o.refs.txId === spec.txId);
  if (!end) return { state: 'future', opIndex: null, lsn };
  const aborted = end.kind === 'rollback';
  const cdc = run.config?.strategy === 'log-cdc';
  if (cdc) {
    if (aborted) {
      const d = ops.find((o) => o.actor === 'connector' && (o.kind === 'discard' || o.kind === 'rollback-seen') && o.refs.txId === spec.txId);
      return d ? { state: 'discarded', opIndex: d.index, lsn } : { state: 'waiting', opIndex: null, lsn };
    }
    const ev = run.events.find((e) => e.businessKey === spec.key && e.transactionId === spec.txId);
    const emit = ev ? ops.find((o) => o.actor === 'connector' && o.kind === 'emit' && o.refs.eventId === ev.eventId) : undefined;
    return emit ? { state: 'captured', opIndex: emit.index, lsn } : { state: 'waiting', opIndex: null, lsn };
  }
  if (aborted) return { state: 'no-trace', opIndex: end.index, lsn };
  const after = ops.filter((o) => o.index > end.index && o.actor === 'extractor' && o.kind === 'query');
  const hit = after.find((o) => ((o.detail?.keys as string[] | undefined) ?? []).includes(spec.key));
  if (hit) return { state: 'captured', opIndex: hit.index, lsn };
  return after.length > 0 ? { state: 'unseen', opIndex: after[after.length - 1].index, lsn } : { state: 'waiting', opIndex: null, lsn };
}

/** Transacciones del guion con el tipo de sentencia de su primera clave: la base de la matriz de captura. */
export interface ChangeRow {
  readonly txId: string;
  readonly key: string;
  readonly type: 'INSERT' | 'UPDATE' | 'DELETE';
  readonly aborted: boolean;
  readonly lsn: number;
}

export function changeRows(run: Run): ChangeRow[] {
  const aborted = new Set(run.log.filter((r) => r.type === 'ROLLBACK').map((r) => r.txId));
  return run.log
    .filter((r) => r.type === 'INSERT' || r.type === 'UPDATE' || r.type === 'DELETE')
    .map((r) => ({ txId: r.txId, key: r.key as string, type: r.type as ChangeRow['type'], aborted: aborted.has(r.txId), lsn: r.lsn }));
}

/** Eliminaciones del log (capítulo 9): la clave, la transacción y el instante, con su imagen anterior. */
export interface DeleteRecord {
  readonly key: string;
  readonly txId: string;
  readonly lsn: number;
  readonly at: number;
  readonly commitAt: number | null;
  readonly commitLsn: number | null;
  readonly beforeImporte: number;
  readonly beforeCliente: string;
}

export function deleteRecords(run: Run): DeleteRecord[] {
  return run.log
    .filter((r) => r.type === 'DELETE')
    .map((r) => {
      const c = run.log.find((x) => x.txId === r.txId && x.type === 'COMMIT');
      return { key: r.key as string, txId: r.txId, lsn: r.lsn, at: r.at, commitAt: c?.at ?? null, commitLsn: c?.lsn ?? null, beforeImporte: r.before?.importe ?? 0, beforeCliente: r.before?.cliente ?? '' };
    });
}
