/**
 * Diferenciación (especificación §5.4, A.13): control con estado del PEP contra la reconstrucción por resta de totales.
 *
 * Se deniega una respuesta con población `P'` si, para una población `Q` ya respondida al mismo sujeto y finalidad,
 * (`P' ⊂ Q` o `Q ⊂ P'`) y `1 ≤ |P' △ Q| ≤ k − 1`.
 *
 * Interpretaciones (documentadas en el informe de B2):
 *  - Ventana: se consideran las respuestas con `0 ≤ t − h.t < windowTicks` y que preceden a la solicitud en `(t, seq)`.
 *  - Cota: del historial elegible, en orden `(t, seq)`, se recorren las `maxHistory` más recientes.
 *  - Una población vacía no se compara (no se entregó nada) y tampoco se añade al historial.
 * Limitación declarada: solo detecta pares; no cadenas de tres o más consultas ni colusión entre sujetos.
 */
import type { Purpose } from '../contract';
import type { AnsweredPopulation, DataSubjectId, EnforcedResult, Request, SubjectId } from '../types';

export interface DifferencingInput {
  readonly subject: SubjectId;
  readonly purpose: Purpose | null;
  readonly t: number;
  readonly seq: number;
  readonly population: readonly DataSubjectId[];
  /** Umbral efectivo de la decisión. */
  readonly k: number;
  readonly history: readonly AnsweredPopulation[];
  readonly windowTicks: number;
  readonly maxHistory: number;
}

const before = (h: AnsweredPopulation, t: number, seq: number): boolean => h.t < t || (h.t === t && h.seq < seq);

export function isBlockedByDifferencing(input: DifferencingInput): boolean {
  if (input.population.length === 0 || input.k < 2) return false;
  const eligible = input.history
    .filter((h) => h.subject === input.subject && h.purpose === input.purpose && before(h, input.t, input.seq) && input.t - h.t < input.windowTicks)
    .sort((a, b) => a.t - b.t || a.seq - b.seq);
  const recent = input.maxHistory > 0 ? eligible.slice(-input.maxHistory) : [];
  const mine = new Set(input.population);
  for (const h of recent) {
    const other = new Set(h.population);
    let common = 0;
    for (const id of mine) if (other.has(id)) common++;
    const mineInOther = common === mine.size;
    const otherInMine = common === other.size;
    if (!(mineInOther || otherInMine)) continue; // ni P' ⊂ Q ni Q ⊂ P'
    const difference = mine.size + other.size - 2 * common;
    if (difference >= 1 && difference <= input.k - 1) return true;
  }
  return false;
}

/**
 * Entrada de historial para una respuesta entregada, o `null` si no se entregó nada. El integrador la añade a
 * `DecisionContext.history` solo si la diferenciación está activa en la versión vigente.
 */
export function answeredPopulation(req: Request, result: EnforcedResult | null): AnsweredPopulation | null {
  if (result === null || result.population.length === 0) return null;
  return { requestId: req.id, subject: req.subject, purpose: req.purpose, t: req.t, seq: req.seq, population: result.population };
}
