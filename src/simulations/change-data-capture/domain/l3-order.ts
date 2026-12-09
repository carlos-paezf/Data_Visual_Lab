import { consumerLog } from './run';
import type { ChangeEvent, ConsumerLogEntry, DeliveryKind, Run, Ver } from './types';

/**
 * Derivaciones puras de la línea de trabajo L3 (capítulo 10, Ordenamiento): llegada frente a orden lógico por clave y decisión
 * por evento. Solo leen el `Run` (operaciones y registro del consumidor); no recalculan el motor ni añaden garantías.
 */

/** Comparación lexicográfica de versiones [commitLsn, seqInTx] (A1). */
export const cmpVer = (a: Ver, b: Ver): number => a[0] - b[0] || a[1] - b[1];
export const verText = (v: Ver): string => `[${v[0]}, ${v[1]}]`;

/** Decisión del consumidor sobre una llegada. */
export type Decision = 'apply' | 'stale' | 'duplicate' | 'interrupted' | 'rejected' | 'waiting';

export const DECISION_TEXT: Readonly<Record<Decision, { glyph: string; text: string }>> = {
  apply: { glyph: '✓', text: 'aplicar' },
  stale: { glyph: '⊘', text: 'descartar: llegó una versión posterior antes' },
  duplicate: { glyph: '⧉', text: 'descartar: versión ya aplicada' },
  interrupted: { glyph: '↯', text: 'interrumpido por un fallo' },
  rejected: { glyph: '✕', text: 'rechazado' },
  waiting: { glyph: '…', text: 'en proceso' },
};

export interface Arrival {
  /** Número de llegada (1…). */
  readonly n: number;
  readonly opIndex: number;
  readonly at: number;
  readonly offset: number;
  readonly eventId: string;
  readonly key: string;
  readonly txId: string | null;
  readonly operation: ChangeEvent['operation'];
  readonly version: Ver;
  /** Importe posterior (o anterior en un DELETE); `null` si no hay. */
  readonly importe: number | null;
  /** Columna `updated_at` de la fila del log (truncada a la resolución del origen); `null` en lecturas de snapshot. */
  readonly updatedAt: number | null;
  readonly delivery: DeliveryKind;
  readonly decision: Decision;
  readonly reason: string | null;
  /** Llegó después de otra llegada de la misma clave con versión mayor. */
  readonly late: boolean;
  /** Otra llegada de otra transacción lleva el mismo `updated_at`. */
  readonly tied: boolean;
}

/** Valor de una clave: importe, o `null` si queda eliminada. */
export type KeyValue = number | null;

export interface KeyTrack {
  readonly key: string;
  /** En orden de llegada. */
  readonly arrivals: readonly Arrival[];
  /** Sin repeticiones, en orden de versión creciente. */
  readonly logical: readonly Arrival[];
  /** Valor final si se aplicara siempre el último evento llegado. */
  readonly byArrival: KeyValue;
  /** Valor final si se aplicara el de mayor versión. */
  readonly byVersion: KeyValue;
  readonly diverges: boolean;
  readonly conflict: boolean;
}

export interface Ordering {
  readonly arrivals: readonly Arrival[];
  readonly tracks: readonly KeyTrack[];
  /** Offsets en orden de llegada (con repeticiones). */
  readonly arrivalOffsets: readonly number[];
  /** Offsets distintos en orden de versión (empates por offset). */
  readonly logicalOffsets: readonly number[];
  readonly late: number;
  readonly repeated: number;
}

const DECISION_OF: Readonly<Record<ConsumerLogEntry['outcome'], Decision>> = {
  applied: 'apply', 'skipped-stale': 'stale', 'skipped-duplicate': 'duplicate', superseded: 'interrupted', rejected: 'rejected',
  pending: 'waiting', delivered: 'waiting', buffered: 'waiting',
};

const importeOf = (e: ChangeEvent): number | null => {
  const v = e.after?.importe ?? e.before?.importe ?? null;
  return typeof v === 'number' ? v : null;
};

const clampK = (run: Run, k: number): number => Math.min(Math.max(0, Math.floor(k)), run.operations.length);

/** Llegadas al consumidor hasta la operación `k`, agrupadas por clave, con la decisión de cada una. */
export function orderingAt(run: Run, k: number): Ordering {
  const n = clampK(run, k);
  const byOffset = new Map<number, ChangeEvent>();
  for (const e of run.events) byOffset.set(e.offset, e);
  const lsnUpdatedAt = new Map<number, number>();
  for (const r of run.log) if (r.after) lsnUpdatedAt.set(r.lsn, r.after.updated_at);
  const entries = consumerLog(run, n);
  const entriesOf = new Map<number, ConsumerLogEntry[]>();
  for (const en of entries) {
    let l = entriesOf.get(en.offset);
    if (!l) entriesOf.set(en.offset, (l = []));
    l.push(en);
  }
  const used = new Map<number, number>();
  const maxSeen = new Map<string, Ver>();
  const raw: Omit<Arrival, 'tied'>[] = [];
  for (let i = 0; i < n; i++) {
    const op = run.operations[i];
    if (op.actor !== 'queue' || op.kind !== 'deliver' || op.refs.offset === undefined) continue;
    const ev = byOffset.get(op.refs.offset);
    if (!ev) continue;
    const nth = used.get(ev.offset) ?? 0;
    used.set(ev.offset, nth + 1);
    const en = entriesOf.get(ev.offset)?.[nth];
    const seen = maxSeen.get(ev.businessKey);
    const late = seen !== undefined && cmpVer(ev.version, seen) < 0;
    if (seen === undefined || cmpVer(ev.version, seen) > 0) maxSeen.set(ev.businessKey, ev.version);
    raw.push({
      n: raw.length + 1, opIndex: op.index, at: op.at, offset: ev.offset, eventId: ev.eventId, key: ev.businessKey, txId: ev.transactionId, operation: ev.operation,
      version: ev.version, importe: importeOf(ev), updatedAt: ev.logPosition === null ? null : lsnUpdatedAt.get(ev.logPosition) ?? null,
      delivery: en?.delivery ?? 'original', decision: en ? DECISION_OF[en.outcome] : 'waiting', reason: en?.reason ?? null, late,
    });
  }
  const stamps = new Map<number, Set<string>>();
  for (const a of raw) if (a.updatedAt !== null && a.txId !== null) (stamps.get(a.updatedAt) ?? stamps.set(a.updatedAt, new Set()).get(a.updatedAt)!).add(a.txId);
  const arrivals: Arrival[] = raw.map((a) => ({ ...a, tied: a.updatedAt !== null && a.txId !== null && (stamps.get(a.updatedAt)?.size ?? 0) > 1 }));

  const keys = [...new Set(arrivals.map((a) => a.key))].sort();
  const tracks: KeyTrack[] = keys.map((key) => {
    const own = arrivals.filter((a) => a.key === key);
    const seenOffsets = new Set<number>();
    const logical = own.filter((a) => (seenOffsets.has(a.offset) ? false : (seenOffsets.add(a.offset), true))).sort((a, b) => cmpVer(a.version, b.version) || a.offset - b.offset);
    const valueOf = (a: Arrival): KeyValue => (a.operation === 'd' ? null : a.importe);
    const byArrival = valueOf(own[own.length - 1]);
    const byVersion = valueOf(logical[logical.length - 1]);
    return { key, arrivals: own, logical, byArrival, byVersion, diverges: byArrival !== byVersion, conflict: own.some((a) => a.late || a.delivery !== 'original') || own.length > logical.length };
  });
  const firstSeen = new Set<number>();
  const uniq = arrivals.filter((a) => (firstSeen.has(a.offset) ? false : (firstSeen.add(a.offset), true)));
  return {
    arrivals, tracks, arrivalOffsets: arrivals.map((a) => a.offset),
    logicalOffsets: [...uniq].sort((a, b) => cmpVer(a.version, b.version) || a.offset - b.offset).map((a) => a.offset),
    late: arrivals.filter((a) => a.late).length, repeated: arrivals.length - uniq.length,
  };
}

/** Llegadas de eventos de cambio (excluye las lecturas del snapshot, que no compiten por versión). */
export const changeArrivals = (o: Ordering): readonly Arrival[] => o.arrivals.filter((a) => a.operation !== 'r');
