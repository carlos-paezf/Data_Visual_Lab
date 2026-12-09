import type { Delta, Keyframe, Operation, Run, RunState, SourceView } from './types';
import { copyDict, dict } from './util';

export const KEYFRAME_EVERY = 256;

export function emptyState(): RunState {
  return {
    position: 0,
    clock: 0,
    source: { rows: dict(), lastLsn: 0, retainedFrom: 1, lastCommit: null },
    connector: { status: 'idle', readLsn: 0, restartLsn: null, confirmedCommitLsn: null, snapshotLsn: null },
    queue: { emitted: 0, pending: 0 },
    consumer: { status: 'idle', checkpoint: null, buffered: 0, prematureCheckpoint: false },
    extractor: { watermark: null },
    target: { rows: dict(), markers: dict(), inconsistent: false, commits: 0, lastApplied: null },
    pending: dict(),
    counters: dict(),
  };
}

export function initialState(rows: ReadonlyMap<string, SourceView>): RunState {
  const s = emptyState();
  for (const [k, v] of rows) s.source.rows[k] = v;
  return s;
}

/** Copia con estructuras compartidas: los registros se copian en el primer nivel; las filas son inmutables. */
export function cloneState(s: RunState): RunState {
  return {
    position: s.position,
    clock: s.clock,
    source: { ...s.source, rows: copyDict(s.source.rows) },
    connector: { ...s.connector },
    queue: { ...s.queue },
    consumer: { ...s.consumer },
    extractor: { ...s.extractor },
    target: { ...s.target, rows: copyDict(s.target.rows), markers: copyDict(s.target.markers) },
    pending: copyDict(s.pending),
    counters: copyDict(s.counters),
  };
}

/** Aplica un delta (muta `s`, que debe ser una copia propia). Nunca muta objetos del delta. */
export function applyDelta(s: RunState, d: Delta): void {
  if (d.src) {
    if (d.src.rows) for (const [k, v] of d.src.rows) v ? (s.source.rows[k] = v) : delete s.source.rows[k];
    if (d.src.lastCommit) s.source.lastCommit = d.src.lastCommit;
  }
  if (d.lastLsn !== undefined) s.source.lastLsn = d.lastLsn;
  if (d.retainedFrom !== undefined) s.source.retainedFrom = d.retainedFrom;
  if (d.conn) s.connector = { ...s.connector, ...d.conn };
  if (d.queue) s.queue = { ...s.queue, ...d.queue };
  if (d.cons) s.consumer = { ...s.consumer, ...d.cons };
  if (d.wm !== undefined) s.extractor = { watermark: d.wm };
  if (d.tgt) {
    const t = d.tgt;
    if (t.clear) {
      s.target.rows = dict();
      s.target.markers = dict();
    }
    if (t.rows) for (const [k, v] of t.rows) v ? (s.target.rows[k] = v) : delete s.target.rows[k];
    if (t.markers) for (const [k, v] of t.markers) v ? (s.target.markers[k] = v) : delete s.target.markers[k];
    if (t.inconsistent !== undefined) s.target.inconsistent = t.inconsistent;
    if (t.lastApplied) s.target.lastApplied = t.lastApplied;
    s.target.commits += 1;
  }
  if (d.pend) {
    for (const [k, n] of d.pend) {
      const v = (s.pending[k] ?? 0) + n;
      if (v > 0) s.pending[k] = v;
      else delete s.pending[k];
    }
  }
  if (d.ctr) for (const k of Object.keys(d.ctr)) s.counters[k] = (s.counters[k] ?? 0) + d.ctr[k];
}

/** Proyecta `k` operaciones desde un estado inicial, sin keyframes (definición de referencia para I11). */
export function project(initial: RunState, ops: readonly Operation[], k: number): RunState {
  const s = cloneState(initial);
  const n = Math.min(Math.max(0, Math.floor(k)), ops.length);
  for (let i = 0; i < n; i++) {
    applyDelta(s, ops[i].delta);
    s.position = ops[i].index;
    s.clock = ops[i].at;
  }
  return s;
}

export function buildKeyframes(initial: RunState, ops: readonly Operation[]): Keyframe[] {
  const frames: Keyframe[] = [{ position: 0, state: cloneState(initial) }];
  const s = cloneState(initial);
  for (let i = 0; i < ops.length; i++) {
    applyDelta(s, ops[i].delta);
    s.position = ops[i].index;
    s.clock = ops[i].at;
    if ((i + 1) % KEYFRAME_EVERY === 0) frames.push({ position: i + 1, state: cloneState(s) });
  }
  return frames;
}

function clampK(run: Run, k: number): number {
  if (typeof k !== 'number' || Number.isNaN(k)) return 0;
  return Math.min(Math.max(0, Math.floor(k)), run.operations.length);
}

/** Estado tras aplicar `k` operaciones (keyframes cada 256). Función pura de (run, k): I11 e I12. */
export function stateAt(run: Run, k: number): RunState {
  const n = clampK(run, k);
  const frame = run.keyframes[Math.min(Math.floor(n / KEYFRAME_EVERY), run.keyframes.length - 1)];
  const s = cloneState(frame.state);
  for (let i = frame.position; i < n; i++) {
    applyDelta(s, run.operations[i].delta);
    s.position = run.operations[i].index;
    s.clock = run.operations[i].at;
  }
  return s;
}

/** Reproduce desde el inicio (sin keyframes) para comparar con `stateAt`. */
export function replayState(run: Run, k: number): RunState {
  return project(run.initial, run.operations, clampK(run, k));
}
