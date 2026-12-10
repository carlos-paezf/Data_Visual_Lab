/**
 * Repetición de la traza (A10): `stateAt(run, k)` es el filtro por PREFIJO de los eventos con `seq ≤ k`; `replayAll` es una
 * segunda implementación independiente que PLIEGA `applyEvent` paso a paso. Las dos deben producir estados iguales
 * (`statesEqual`), de modo que adelantar y retroceder sean la misma función. Es puro: no mira relojes.
 *
 * Visibilidad de aristas: una arista es visible si no tiene evidencia (declarada) o si ALGUNA operación de su evidencia ya
 * se ejecutó en el prefijo.
 */
import type { OpId, PipelineRun, RunId, TraceEvent } from './types';

export interface ReplayState {
  /** Número de secuencia del último evento aplicado (0 = nada aplicado). */
  readonly seq: number;
  readonly at: number;
  readonly activeRun: RunId | null;
  readonly runsStarted: readonly RunId[];
  readonly runsEnded: readonly RunId[];
  readonly opsDone: readonly OpId[];
  /** `dataset@versión` ya creadas. */
  readonly versions: readonly string[];
}

export const EMPTY_REPLAY: ReplayState = Object.freeze({ seq: 0, at: 0, activeRun: null, runsStarted: Object.freeze([]), runsEnded: Object.freeze([]), opsDone: Object.freeze([]), versions: Object.freeze([]) });

/** Aplica UN evento. Pura: no muta el estado recibido. */
export function applyEvent(state: ReplayState, e: TraceEvent): ReplayState {
  const base = { ...state, seq: e.seq, at: e.at };
  switch (e.kind) {
    case 'run-start':
      return { ...base, activeRun: e.runId, runsStarted: [...state.runsStarted, e.runId] };
    case 'op':
      return { ...base, opsDone: [...state.opsDone, e.opId] };
    case 'version':
      return { ...base, versions: [...state.versions, `${e.ref.dataset}@${e.ref.version}`] };
    case 'run-end':
      return { ...base, activeRun: null, runsEnded: [...state.runsEnded, e.runId] };
  }
}

/** Primera implementación: filtro por prefijo (`seq ≤ k`) y reducción de cero. `k` fuera de rango se acota. */
export function stateAt(run: Pick<PipelineRun, 'events'>, k: number): ReplayState {
  if (!Number.isFinite(k) || k <= 0) return EMPTY_REPLAY;
  const runsStarted: RunId[] = [];
  const runsEnded: RunId[] = [];
  const opsDone: OpId[] = [];
  const versions: string[] = [];
  let seq = 0;
  let at = 0;
  let activeRun: RunId | null = null;
  for (const e of run.events) {
    if (e.seq > k) continue;
    seq = Math.max(seq, e.seq);
    at = e.at;
    if (e.kind === 'run-start') (runsStarted.push(e.runId), (activeRun = e.runId));
    else if (e.kind === 'run-end') (runsEnded.push(e.runId), (activeRun = null));
    else if (e.kind === 'op') opsDone.push(e.opId);
    else versions.push(`${e.ref.dataset}@${e.ref.version}`);
  }
  return { seq, at, activeRun, runsStarted, runsEnded, opsDone, versions };
}

/** Segunda implementación: el pliegue incremental. `result[k]` es el estado tras `k` eventos (índice 0 = vacío). */
export function replayAll(run: Pick<PipelineRun, 'events'>): readonly ReplayState[] {
  const out: ReplayState[] = [EMPTY_REPLAY];
  for (const e of run.events) out.push(applyEvent(out[out.length - 1], e));
  return out;
}

export function statesEqual(a: ReplayState, b: ReplayState): boolean {
  const same = (x: readonly unknown[], y: readonly unknown[]): boolean => x.length === y.length && x.every((v, i) => v === y[i]);
  return a.seq === b.seq && a.at === b.at && a.activeRun === b.activeRun && same(a.runsStarted, b.runsStarted) && same(a.runsEnded, b.runsEnded) && same(a.opsDone, b.opsDone) && same(a.versions, b.versions);
}

/** Números de secuencia consecutivos desde 1 y tiempos no decrecientes (I16). Devuelve los problemas encontrados. */
export function traceProblems(run: Pick<PipelineRun, 'events'>): readonly string[] {
  const out: string[] = [];
  let prevAt = -Infinity;
  run.events.forEach((e, i) => {
    if (e.seq !== i + 1) out.push(`el evento ${i + 1} tiene seq ${e.seq}`);
    if (e.at < prevAt) out.push(`el evento ${e.seq} retrocede en el tiempo`);
    prevAt = e.at;
  });
  return out;
}

/** Aristas visibles tras `k` eventos: sin evidencia (declaradas) o con alguna operación de su evidencia ya ejecutada. */
export function visibleEdgeIds(run: Pick<PipelineRun, 'events' | 'emitted'>, k: number): readonly string[] {
  const done = new Set<string>(stateAt(run, k).opsDone);
  return run.emitted.edges.filter((e) => e.evidence.length === 0 || e.evidence.some((v) => done.has(v.opId))).map((e) => e.id);
}

/** Total de pasos disponibles (uno por evento). */
export const stepCount = (run: Pick<PipelineRun, 'events'>): number => run.events.length;
