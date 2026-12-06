import type { QuestionContent } from '../../../shared/evaluation/contracts';
import type { IncidentId } from '../domain/scenario';

/** Pregunta formativa del módulo: el contenido común más su encuadre pedagógico. */
export interface EtlQuestion extends QuestionContent {
  /** Capítulo (1–16) en el que se propone. */
  chapter: number;
  /** Objetivo de aprendizaje que evalúa, con verbo observable. */
  objective: string;
  /** Situación que da pie a la pregunta. */
  context: string;
  /** Qué hacer en el simulador para comprobar la respuesta (capítulo, variante, paso). */
  demo: string;
}

/** Ficha de un incidente inyectable. */
export interface IncidentInfo {
  id: IncidentId;
  label: string;
  cause: string;
  /** Componente del pipeline afectado. */
  component: string;
  impact: string;
  /** Qué se ve en el simulador al inyectarlo. */
  observable: string;
  mitigation: string;
  /** Identificador de la pregunta asociada, si la hay. */
  question?: string;
}
