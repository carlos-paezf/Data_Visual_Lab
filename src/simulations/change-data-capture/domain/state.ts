import type { Delta, Keyframe, Operation, Run, RunState, SourceView } from './types';
import { copyDict, dict } from './util';

/** Intervalo base (mínimo) entre keyframes, en operaciones del motor. */
export const KEYFRAME_EVERY = 256;
/** Intervalo máximo entre keyframes: acota el peor `stateAt` a ≤ 2048 deltas aplicados sobre una copia del keyframe. */
export const KEYFRAME_MAX_EVERY = 2048;
/** Presupuesto de entradas de estado retenidas en todos los keyframes (filas del origen y del destino, marcadores y pendientes). */
export const KEYFRAME_BUDGET_CELLS = 1_000_000;

// Cotas numéricas del estado (política F8-G03): los contadores (`counters`, `pending`, `target.commits`) suman, como mucho,
// una unidad por operación y una ejecución tiene ≤ MAX_TOTAL_OPERATIONS (2·10^6) operaciones; LSN, posiciones y
// versiones están acotados por el tamaño del guion (≤ 30 000 registros, ≤ 10 001 versiones). Todos ≪ 2^53−1.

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

const cellsOf = (s: RunState): number => Object.keys(s.source.rows).length + Object.keys(s.target.rows).length + Object.keys(s.target.markers).length + Object.keys(s.pending).length;

/**
 * Keyframes con espaciado adaptativo y determinista: el intervalo es un múltiplo `KEYFRAME_EVERY · 2^j` (tope `KEYFRAME_MAX_EVERY`) y crece
 * mientras las entradas retenidas superen `KEYFRAME_BUDGET_CELLS`. Parte de una estimación con el tamaño inicial y, si el estado crece, se
 * ralea (se conservan solo las posiciones múltiplos del nuevo intervalo). Cada keyframe guarda su `position` real; `stateAt` no supone el intervalo.
 */
export function buildKeyframes(initial: RunState, ops: readonly Operation[]): Keyframe[] {
  const first = cloneState(initial);
  let frames: Keyframe[] = [{ position: 0, state: first }];
  let cells = cellsOf(first);
  let every = KEYFRAME_EVERY;
  let lastCells = cells;
  let sinceMeasure = 8;
  const base = Math.max(1, cellsOf(initial));
  while (every < KEYFRAME_MAX_EVERY && (ops.length / every) * base > KEYFRAME_BUDGET_CELLS) every *= 2;
  const s = cloneState(initial);
  for (let i = 0; i < ops.length; i++) {
    applyDelta(s, ops[i].delta);
    s.position = ops[i].index;
    s.clock = ops[i].at;
    if ((i + 1) % every === 0) {
      const state = cloneState(s);
      frames.push({ position: i + 1, state });
      // El tamaño se mide cada 8 keyframes (el estado crece despacio) y se reutiliza entre medidas: contar claves cuesta ~10 % de copiar.
      if (++sinceMeasure >= 8) {
        sinceMeasure = 0;
        lastCells = cellsOf(state);
      }
      cells += lastCells;
      while (cells > KEYFRAME_BUDGET_CELLS && every < KEYFRAME_MAX_EVERY) {
        every *= 2;
        frames = frames.filter((f) => f.position % every === 0);
        cells = frames.length * lastCells;
      }
    }
  }
  return frames;
}

function clampK(run: Run, k: number): number {
  if (typeof k !== 'number' || Number.isNaN(k)) return 0;
  return Math.min(Math.max(0, Math.floor(k)), run.operations.length);
}

/** Estado tras aplicar `k` operaciones, desde el último keyframe con `position ≤ k` (búsqueda binaria). Función pura de (run, k): I11 e I12. */
export function stateAt(run: Run, k: number): RunState {
  const n = clampK(run, k);
  const fr = run.keyframes;
  let lo = 0;
  let hi = fr.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (fr[mid].position <= n) lo = mid;
    else hi = mid - 1;
  }
  const frame = fr[lo];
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
