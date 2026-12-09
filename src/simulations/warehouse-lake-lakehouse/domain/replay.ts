/**
 * Reproducción hacia delante y atrás (K3, A14, I18, I19). `stateAt` es una función PURA de `(run, position)`: parte del
 * keyframe más cercano por debajo y aplica los deltas siguientes; no depende de cómo se recorrió la ejecución (ni de
 * la velocidad ni de la resolución de la vista) y nunca lanza: una posición inválida es un resultado con motivo (I15).
 */
import type { Run, RunState, Step } from './run';
import { applyDelta, SECTIONS } from './run';

export type StateAtResult =
  | { readonly status: 'ok'; readonly position: number; readonly state: RunState }
  | { readonly status: 'invalid'; readonly reason: string };

export function stateAt(run: Run, position: number): StateAtResult {
  try {
    if (run === null || typeof run !== 'object' || !Array.isArray(run.steps)) return { status: 'invalid', reason: 'la ejecución no es válida' };
    if (!Number.isInteger(position)) return { status: 'invalid', reason: `la posición ${String(position)} no es un entero` };
    if (position < 0 || position > run.steps.length) {
      return { status: 'invalid', reason: `la posición ${position} está fuera de 0..${run.steps.length}` };
    }
    const k = Number.isSafeInteger(run.keyframeEvery) && run.keyframeEvery >= 1 ? run.keyframeEvery : 1;
    // Keyframe más cercano por debajo; si el índice no existe o no coincide se retrocede hasta el inicial.
    let base: { position: number; state: RunState } = { position: 0, state: run.initial };
    const idx = Math.floor(position / k);
    for (let i = Math.min(idx, run.keyframes.length - 1); i > 0; i--) {
      const kf = run.keyframes[i];
      if (kf && kf.position === i * k && kf.position <= position) {
        base = kf;
        break;
      }
    }
    let state = base.state;
    for (let p = base.position; p < position; p++) state = applyDelta(state, run.steps[p].delta, p + 1);
    if (state.position !== position) state = Object.freeze({ ...state, position }) as RunState;
    return { status: 'ok', position, state };
  } catch (e) {
    return { status: 'invalid', reason: `fallo controlado: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** Todos los estados 0..n recorridos paso a paso desde el inicial (referencia secuencial para I18/I19). */
export function replayAll(run: Run): readonly RunState[] {
  const out: RunState[] = [run.initial];
  let s = run.initial;
  run.steps.forEach((st, i) => {
    s = applyDelta(s, st.delta, i + 1);
    out.push(s);
  });
  return out;
}

/** Igualdad estructural de estados (posición incluida). */
export function sameState(a: RunState, b: RunState): boolean {
  if (a.position !== b.position) return false;
  return SECTIONS.every((s) => JSON.stringify(sortedEntries(a[s])) === JSON.stringify(sortedEntries(b[s])));
}

const sortedEntries = (o: Readonly<Record<string, unknown>>): [string, unknown][] => Object.keys(o).sort().map((k) => [k, o[k]]);

/** Paso con el que se llega a `position` (el último aplicado); `null` en la posición 0 o fuera de rango. */
export function stepAt(run: Run, position: number): Step | null {
  return Number.isInteger(position) && position >= 1 && position <= run.steps.length ? run.steps[position - 1] : null;
}
