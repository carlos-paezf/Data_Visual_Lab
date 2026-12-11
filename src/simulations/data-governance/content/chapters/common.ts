import type { QuestionContent } from '../../../../shared/evaluation/contracts';
import type { EngineModel } from '../../state/model';
import type { ChapterScript, ScenarioKey } from '../../state/script';
import type { StageId } from '../stages';

export type { StageId };

/** Variante de un capítulo: una solicitud del guion del capítulo, con la que se abre la cadena. */
export interface Variant {
  readonly id: string;
  readonly label: string;
  /** Justificación: qué enseña esta variante que otra no enseña. */
  readonly note: string;
  /** Guion (configuración de ejecución) al que pertenece la solicitud. */
  readonly scenario: ScenarioKey;
  /** Identificador de la solicitud de la matriz (§4.3) que muestra la variante. */
  readonly request: string;
}

/** Cifras de la ejecución para la variante activa (proyección del motor; nunca escritas a mano en la prosa). */
export interface ChapterFacts {
  readonly variant: Variant;
  readonly facts: EngineModel;
}

export interface Chapter {
  readonly id: number;
  readonly title: string;
  readonly objective: string;
  /** Pregunta guía. */
  readonly guide: string;
  readonly intro: string;
  readonly prerequisite: string;
  readonly variants: readonly Variant[];
  /** Sustantivo del rótulo neutro de una variante bajo el candado (por omisión «Variante»; el laboratorio usará «Caso»). */
  readonly variantNoun?: string;
  readonly stages: readonly StageId[];
  /** Dónde abre la reproducción: al inicio (la cadena se arma fase a fase) o al final (se lee la cadena completa). */
  readonly opens: 'start' | 'end';
  readonly notes: readonly string[];
  readonly conclusion: (facts: ChapterFacts) => string;
  readonly limitations: readonly string[];
  /** Términos del glosario central: como máximo dos destacados (núcleo); el resto es apoyo. */
  readonly terms: { readonly core: readonly string[]; readonly support: readonly string[] };
}

/**
 * Los textos de una pregunta nombran las variantes con la marca `{{v:ID}}` (véase `content/variants.ts`): la etiqueta se
 * resuelve según el modo con `resolveQuestion`.
 */
export interface DgQuestion extends QuestionContent {
  chapter: number;
  objective: string;
  context: string;
  demo: string;
  /** Elementos de la interfaz que la pregunta necesita visibles (la solicitud, la política y los datos). */
  evidence: readonly string[];
  /** Elementos que contienen su respuesta (resultado, obligaciones, razones): el candado los oculta. */
  reveals: readonly string[];
  /** Fragmentos CORTOS de texto que no pueden aparecer en ninguna superficie bajo el candado. Independientes de la puntuación y de las cifras. */
  leaks: readonly string[];
}

/** Guía docente de un capítulo. Sin cifras: salen del simulador. */
export interface TeacherGuide {
  readonly minutes: number;
  readonly prepare: readonly string[];
  readonly steps: readonly string[];
  readonly discuss: readonly string[];
  readonly pitfalls: readonly string[];
  readonly assess: readonly string[];
}

export interface ChapterModule {
  readonly chapter: Chapter;
  /**
   * Guion del capítulo (`defineScript` de `state/script.ts`): casos de la matriz y, si hace falta, `incidents`, `extraEvents`,
   * `base` y `hooks`. `state/run.ts` lo ejecuta una sola vez; `Variant.scenario` debe ser `ch<id del capítulo>`.
   */
  readonly script: ChapterScript;
  readonly guide: TeacherGuide;
  readonly questions: readonly DgQuestion[];
  readonly elementKeys?: Readonly<Record<string, string>>;
}

export const CLOSING_KEYS = ['chapter:conclusion', 'chapter:limitations'] as const;

/** Constructor de preguntas: `reveals` incluye siempre los elementos de cierre del capítulo. */
export const q = (
  id: string, chapter: number, prompt: string, objective: string, context: string, demo: string, answer: string, why: string, misconceptions: readonly string[],
  evidence: readonly string[], reveals: readonly string[], leaks: readonly string[],
): DgQuestion => ({ id, chapter, prompt, objective, context, demo, answer, why, misconceptions, evidence, reveals: [...new Set([...reveals, ...CLOSING_KEYS])], leaks });

/** Aviso sobre el carácter de las políticas y del simulador (§0): se repite en las limitaciones de cada capítulo. */
export const FICTITIOUS_LIMIT = 'Las políticas son ficticias: no constituyen asesoría legal ni afirman cumplimiento de ninguna norma. El simulador no es una plataforma de cumplimiento.';
export const SYNTHETIC_LIMIT = 'Los datos son sintéticos y viajan en el paquete de la aplicación: el simulador no ofrece seguridad real y el candado de evaluación es solo un control pedagógico de aula.';
export const ENGINE_LIMIT = 'El motor es didáctico: se inspira en los puntos de decisión y de aplicación y en la combinación «la denegación prevalece», pero no es XACML, ODRL ni ningún producto.';

/** Elementos comunes: la narrativa, el historial y el cierre del capítulo (conclusión del paso). */
export const NARRATIVE_KEYS: readonly string[] = ['narrative:result', 'narrative:explanation', 'history:results'];
