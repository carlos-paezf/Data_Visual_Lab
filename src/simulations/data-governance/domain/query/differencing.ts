/**
 * Diferenciación (especificación §5.4, A.13): control con estado del PEP contra la reconstrucción por resta de totales.
 *
 * Se deniega una respuesta con población `P'` si, para una población `Q` ya respondida al mismo sujeto y finalidad,
 * (`P' ⊂ Q` o `Q ⊂ P'`) y `1 ≤ |P' △ Q| ≤ k − 1`.
 *
 * Interpretaciones (documentadas en el informe de B2):
 *  - Ventana: se consideran las respuestas ya procesadas con `0 ≤ t − h.t < windowTicks` y otro `requestId` (A.18: `(t, seq)` ya no cuenta).
 *  - Cota: del historial elegible, en orden `(t, seq)`, se recorren las `maxHistory` más recientes.
 *  - Una población vacía no se compara (no se entregó nada) y tampoco se añade al historial.
 * Limitación declarada: solo detecta pares; no cadenas de tres o más consultas ni colusión entre sujetos.
 */
import type { Purpose } from '../contract';
import type { AnsweredPopulation, DataSubjectId, EnforcedResult, Request, SubjectId } from '../types';

export interface DifferencingInput {
  /** Solicitud que se evalúa: su propia entrada (si ya estuviera) no cuenta. Ausente = ninguna. */
  readonly requestId?: string;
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

/**
 * A.18 (R1-6): el historial solo contiene respuestas ya procesadas, así que toda respuesta con OTRO `requestId` cuenta, aunque comparta
 * `(t, seq)` con la solicitud (antes, dos consultas con el mismo `(t, seq)` esquivaban la diferenciación).
 */
const counts = (h: AnsweredPopulation, input: DifferencingInput): boolean => h.requestId !== input.requestId && input.t - h.t >= 0 && input.t - h.t < input.windowTicks;

export function isBlockedByDifferencing(input: DifferencingInput): boolean {
  if (input.population.length === 0 || input.k < 2) return false;
  const eligible = input.history
    .filter((h) => h.subject === input.subject && h.purpose === input.purpose && counts(h, input))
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
