import { consumerLog } from './run';
import { stateAt } from './state';
import { cmpVer } from './util';
import type { LogRecord, Run, Ver } from './types';

/**
 * Derivación pura del Snapshot Inspector (capítulo 7): filas leídas con su instante, corte, transacciones concurrentes y, para
 * cada cambio concurrente, si quedó en la fila leída, si llega por el log y qué resulta (hueco, solapamiento absorbido o efectivo).
 * Lee el `Run` en la posición `k`; no ejecuta nada nuevo. El veredicto de cada cambio solo se emite cuando termina la lectura.
 */

export type SnapStatus = 'not-started' | 'reading' | 'interrupted' | 'done';

export interface SnapRead {
  readonly attempt: number;
  /** Posición del log registrada al iniciar el intento de esta lectura. */
  readonly cutLsn: number;
  readonly key: string;
  /** Instante virtual (ms) en que se leyó la fila. */
  readonly at: number;
  readonly eventId: string | null;
  /** Importe leído; `null` si la fila ya no existía en ese instante. */
  readonly importe: number | null;
  readonly version: Ver | null;
  readonly readMode: 'consistente' | 'fuzzy' | null;
  /** La lectura pertenece al último intento (los anteriores quedaron interrumpidos). */
  readonly current: boolean;
  readonly active: boolean;
}

export type SnapVerdict = 'pending' | 'via-log' | 'covered' | 'overlap-absorbed' | 'overlap-effective' | 'overlap-pending' | 'gap';
export type ReadRelation = 'unread' | 'included' | 'not-included' | 'not-read';

export interface SnapChange {
  readonly txId: string;
  readonly key: string;
  readonly type: 'INSERT' | 'UPDATE' | 'DELETE';
  readonly dataLsn: number;
  readonly commitLsn: number;
  readonly commitAt: number;
  readonly before: number | null;
  readonly after: number | null;
  /** Respecto del corte del intento vigente: confirmado en o antes de la posición L, o después. */
  readonly phase: 'before-cut' | 'after-cut';
  readonly read: ReadRelation;
  /** `null` mientras no se conoce desde dónde arranca el streaming. */
  readonly viaLog: boolean | null;
  readonly verdict: SnapVerdict;
}

export interface SnapshotModel {
  readonly status: SnapStatus;
  readonly attempt: number;
  readonly mode: string | null;
  readonly cutLsn: number | null;
  readonly startAt: number | null;
  readonly plannedRows: number | null;
  readonly streamFrom: number | null;
  readonly skipCommitsUpTo: number | null;
  readonly reads: readonly SnapRead[];
  readonly changes: readonly SnapChange[];
  readonly interrupted: boolean;
  readonly resumed: boolean;
  /** Hay filas leídas en cortes distintos sin que se haya registrado un corte nuevo. */
  readonly mixedCuts: boolean;
  readonly tally: { readonly gaps: number; readonly overlaps: number; readonly effective: number; readonly absorbed: number; readonly covered: number; readonly viaLog: number };
}

const asVer = (v: unknown): Ver | null => (Array.isArray(v) && v.length === 2 && typeof v[0] === 'number' && typeof v[1] === 'number' ? [v[0], v[1]] : null);

/** Última posición COMMIT escrita en o antes de `lsn` (0 si no hay): el conector omite los commits hasta ella. */
const lastCommitAtOrBefore = (log: readonly LogRecord[], lsn: number): number => {
  let c = 0;
  for (const r of log) if (r.lsn <= lsn && r.type === 'COMMIT') c = r.lsn;
  return c;
};

export function snapshotAt(run: Run, position: number): SnapshotModel {
  const k = Math.max(0, Math.min(run.operations.length, Math.floor(position)));
  const ops = run.operations.slice(0, k);
  const snapOps = ops.filter((o) => o.actor === 'snapshot');
  const starts = snapOps.filter((o) => o.kind === 'start');
  const empty: SnapshotModel = {
    status: 'not-started', attempt: 0, mode: null, cutLsn: null, startAt: null, plannedRows: null, streamFrom: null, skipCommitsUpTo: null, reads: [], changes: [],
    interrupted: false, resumed: false, mixedCuts: false, tally: { gaps: 0, overlaps: 0, effective: 0, absorbed: 0, covered: 0, viaLog: 0 },
  };
  if (starts.length === 0) return empty;
  const lastStart = starts[starts.length - 1];
  const firstStart = starts[0];
  const attempt = starts.length;
  const mode = String(lastStart.detail?.mode ?? '');
  const L0 = lastStart.refs.lsn ?? 0;
  const afterStart = snapOps.filter((o) => o.index >= lastStart.index);
  const end = afterStart.find((o) => o.kind === 'end');
  const interrupt = afterStart.find((o) => o.kind === 'interrupt');
  const resume = afterStart.find((o) => o.kind === 'resume');
  const resumed = resume !== undefined;
  const active = ops.length > 0 ? ops[ops.length - 1] : null;
  const reads: SnapRead[] = snapOps.filter((o) => o.kind === 'row').map((o) => {
    const att = starts.filter((s) => s.index <= o.index).length;
    const ev = o.refs.eventId ? run.events.find((e) => e.eventId === o.refs.eventId) : undefined;
    const imp = ev?.after?.importe;
    return {
      attempt: att, cutLsn: starts[att - 1]?.refs.lsn ?? 0, key: o.refs.key ?? '', at: o.at, eventId: o.refs.eventId ?? null, importe: typeof imp === 'number' ? imp : null,
      version: asVer(o.detail?.version), readMode: o.detail?.readMode === 'consistente' ? 'consistente' : o.detail?.readMode === 'fuzzy' ? 'fuzzy' : null,
      current: att === attempt, active: active?.index === o.index,
    };
  });
  const status: SnapStatus = end ? 'done' : interrupt && !resumed && !afterStart.some((o) => o.kind === 'row' && o.index > interrupt.index) ? 'interrupted' : 'reading';

  // Dónde arranca el streaming: conocido al empezar en los modos con corte al inicio; en el resto, al terminar la lectura.
  let streamFrom: number | null = null;
  let skip: number | null = null;
  if (end) {
    streamFrom = Number(end.detail?.streamFrom ?? 0);
    skip = Number(end.detail?.skipCommitsUpTo ?? 0);
  } else if ((mode === 'consistent-cut' || mode === 'fuzzy-from-start') && !resumed) {
    streamFrom = L0 + 1;
    skip = lastCommitAtOrBefore(run.log, L0);
  }

  const state = stateAt(run, k);
  const log = run.log.filter((r) => r.lsn <= state.source.lastLsn);
  const outcomeOf = new Map<string, LogRecord>();
  for (const r of log) if (r.type === 'COMMIT') outcomeOf.set(r.txId, r);
  const cur = reads.filter((r) => r.current);
  const entries = consumerLog(run, k);
  const changes: SnapChange[] = [];
  const startAt = firstStart.at;
  for (const r of log) {
    if (r.type !== 'INSERT' && r.type !== 'UPDATE' && r.type !== 'DELETE') continue;
    const commit = outcomeOf.get(r.txId);
    if (!commit || commit.at < startAt) continue;
    const ver: Ver = [commit.lsn, r.seqInTx];
    const row = cur.find((x) => x.key === r.key);
    const done = status === 'done';
    const includedBy = (x: SnapRead): boolean => (x.version ? cmpVer(x.version, ver) >= 0 : commit.at <= x.at);
    let read: ReadRelation = 'unread';
    if (row) read = includedBy(row) ? 'included' : 'not-included';
    else if (done) read = r.type === 'DELETE' ? 'included' : 'not-read';
    const viaLog = skip === null ? null : commit.lsn > skip;
    let verdict: SnapVerdict = 'pending';
    if (done && viaLog !== null) {
      const included = read === 'included';
      if (viaLog && !included) verdict = 'via-log';
      else if (!viaLog && included) verdict = 'covered';
      else if (!viaLog && !included) verdict = 'gap';
      else {
        const ev = run.events.find((e) => e.logPosition === r.lsn);
        const entry = ev ? [...entries].reverse().find((e) => e.eventId === ev.eventId) : undefined;
        if (!entry || entry.outcome === 'pending' || entry.outcome === 'delivered' || entry.outcome === 'buffered') verdict = 'overlap-pending';
        else if (entry.outcome === 'applied') verdict = (state.target.rows[r.key as string]?.length ?? 0) > 1 ? 'overlap-effective' : 'overlap-absorbed';
        else verdict = 'overlap-absorbed';
      }
    }
    changes.push({
      txId: r.txId, key: r.key as string, type: r.type, dataLsn: r.lsn, commitLsn: commit.lsn, commitAt: commit.at, before: r.before?.importe ?? null, after: r.after?.importe ?? null,
      phase: commit.lsn <= L0 ? 'before-cut' : 'after-cut', read, viaLog, verdict,
    });
  }
  const count = (f: (c: SnapChange) => boolean): number => changes.filter(f).length;
  const modes = new Set(cur.filter((r) => r.readMode !== null).map((r) => r.readMode));
  return {
    status, attempt, mode, cutLsn: L0, startAt: lastStart.at, plannedRows: typeof lastStart.detail?.rows === 'number' ? lastStart.detail.rows : null, streamFrom, skipCommitsUpTo: skip,
    reads, changes, interrupted: interrupt !== undefined, resumed, mixedCuts: resumed && modes.size > 1,
    tally: {
      gaps: count((c) => c.verdict === 'gap'),
      overlaps: count((c) => c.verdict.startsWith('overlap')),
      effective: count((c) => c.verdict === 'overlap-effective'),
      absorbed: count((c) => c.verdict === 'overlap-absorbed'),
      covered: count((c) => c.verdict === 'covered'),
      viaLog: count((c) => c.verdict === 'via-log'),
    },
  };
}
