import { consumerLog } from './run';
import type { ChangeEvent, ConsumerLogEntry, Run } from './types';

/**
 * Derivaciones puras de L3 (capítulo 12, Atomicidad): commits del destino, avance de cada transacción de origen y estados
 * intermedios del destino. Derivadas de las operaciones `target.commit` del `Run` (el registro de efectos del destino).
 */

export type EventState = 'applied' | 'buffered' | 'delivered' | 'interrupted' | 'discarded' | 'not-emitted';

export const EVENT_STATE_TEXT: Readonly<Record<EventState, string>> = {
  applied: 'aplicado en el destino', buffered: 'retenido en el búfer', delivered: 'entregado', interrupted: 'perdido por un fallo (sin reentrega todavía)',
  discarded: 'descartado por el consumidor', 'not-emitted': 'aún no emitido',
};

export interface TxEvent {
  readonly offset: number;
  readonly key: string;
  readonly operation: ChangeEvent['operation'];
  readonly seq: number;
  readonly importe: number | null;
  readonly state: EventState;
}

export interface TxProgress {
  readonly txId: string;
  readonly size: number;
  readonly applied: number;
  readonly events: readonly TxEvent[];
  /** `partial` = visible en el destino solo una parte de las operaciones de la transacción. */
  readonly status: 'none' | 'partial' | 'complete';
}

export interface CommitRow {
  readonly opIndex: number;
  readonly at: number;
  readonly offsets: readonly number[];
  readonly keys: readonly string[];
  readonly txIds: readonly string[];
  /** Transacciones que el destino ya tiene completas tras este commit. */
  readonly complete: readonly string[];
  /** Transacciones que quedan a medias tras este commit. */
  readonly partial: readonly { txId: string; applied: number; size: number }[];
}

export interface Boundary {
  readonly commits: readonly CommitRow[];
  readonly txs: readonly TxProgress[];
  /** Transacciones visibles a medias en el destino en este instante. */
  readonly partial: readonly TxProgress[];
  readonly txCommits: number;
  readonly eventCommits: number;
  readonly checkpointInCommit: boolean;
}

const clampK = (run: Run, k: number): number => Math.min(Math.max(0, Math.floor(k)), run.operations.length);

const stateOf = (en: ConsumerLogEntry | undefined, applied: boolean): EventState =>
  applied ? 'applied' : en === undefined ? 'not-emitted' : en.outcome === 'buffered' ? 'buffered' : en.outcome === 'superseded' ? 'interrupted'
    : en.outcome === 'skipped-duplicate' || en.outcome === 'skipped-stale' ? 'discarded' : en.outcome === 'pending' ? 'not-emitted' : 'delivered';

export function boundaryAt(run: Run, k: number): Boundary {
  const n = clampK(run, k);
  const byOffset = new Map<number, ChangeEvent>();
  for (const e of run.events) byOffset.set(e.offset, e);
  const size = new Map<string, number>();
  for (const e of run.events) if (e.transactionId !== null) size.set(e.transactionId, e.transactionSize ?? run.events.filter((x) => x.transactionId === e.transactionId).length);
  const appliedOffsets = new Set<number>();
  const commits: CommitRow[] = [];
  for (let i = 0; i < n; i++) {
    const op = run.operations[i];
    if (op.actor !== 'target' || op.kind !== 'commit') continue;
    const offsets = ((op.detail?.offsets as number[] | undefined) ?? []).slice();
    for (const o of offsets) appliedOffsets.add(o);
    const evs = offsets.map((o) => byOffset.get(o)).filter((e): e is ChangeEvent => e !== undefined);
    const txIds = [...new Set(evs.map((e) => e.transactionId).filter((t): t is string => t !== null))];
    const progress = (t: string): number => [...appliedOffsets].filter((o) => byOffset.get(o)?.transactionId === t).length;
    commits.push({
      opIndex: op.index, at: op.at, offsets, keys: evs.map((e) => e.businessKey), txIds,
      complete: txIds.filter((t) => progress(t) >= (size.get(t) ?? 0)),
      partial: txIds.filter((t) => progress(t) < (size.get(t) ?? 0)).map((t) => ({ txId: t, applied: progress(t), size: size.get(t) ?? 0 })),
    });
  }
  const entries = consumerLog(run, n);
  const last = new Map<number, ConsumerLogEntry>();
  for (const en of entries) last.set(en.offset, en);
  const emitted = new Set<number>();
  for (let i = 0; i < n; i++) { const op = run.operations[i]; if (op.actor === 'connector' && op.kind === 'emit' && op.refs.offset !== undefined) emitted.add(op.refs.offset); }
  const txIds = [...size.keys()];
  const txs: TxProgress[] = txIds.map((txId) => {
    const own = run.events.filter((e) => e.transactionId === txId).sort((a, b) => a.offset - b.offset);
    const events: TxEvent[] = own.map((e) => ({
      offset: e.offset, key: e.businessKey, operation: e.operation, seq: e.transactionSequence, importe: typeof (e.after?.importe ?? e.before?.importe) === 'number' ? (e.after?.importe ?? e.before?.importe) as number : null,
      state: emitted.has(e.offset) ? stateOf(last.get(e.offset), appliedOffsets.has(e.offset)) : 'not-emitted',
    }));
    const applied = events.filter((e) => e.state === 'applied').length;
    const total = size.get(txId) ?? events.length;
    return { txId, size: total, applied, events, status: applied === 0 ? 'none' : applied < total ? 'partial' : 'complete' };
  });
  const partial = txs.filter((t) => t.status === 'partial');
  const cfg = run.config?.strategy === 'log-cdc' ? run.config.consumer : null;
  return {
    commits, txs, partial, txCommits: commits.filter((c) => c.txIds.length > 0 && c.partial.length === 0).length, eventCommits: commits.length,
    checkpointInCommit: cfg?.checkpointPolicy === 'same-transaction',
  };
}
