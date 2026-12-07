import type { QuestionContent } from '../../../shared/evaluation/contracts';

/** Pregunta formativa del módulo: el contenido común más su encuadre pedagógico. */
export interface DqQuestion extends QuestionContent {
  /** Capítulo (1–16) en el que se propone. */
  chapter: number;
  /** Objetivo de aprendizaje que evalúa, con verbo observable. */
  objective: string;
  /** Situación que da pie a la pregunta. */
  context: string;
  /** Qué hacer en el simulador para comprobar la respuesta (capítulo, variante, paso). */
  demo: string;
  /**
   * Política evidencia frente a respuesta (candado de evaluación). `evidence`: claves de elementos que la pregunta
   * necesita visibles. `reveals`: claves de elementos que contienen su conclusión y se ocultan con el candado.
   * Si otra pregunta del capítulo declara una clave como `evidence`, la evidencia gana (véase `concealedKeys`).
   */
  evidence?: readonly string[];
  reveals?: readonly string[];
}
