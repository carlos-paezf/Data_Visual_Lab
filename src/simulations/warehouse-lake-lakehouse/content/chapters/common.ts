import type { QuestionContent } from '../../../../shared/evaluation/contracts';
import type { ProfileId, S2StatsVariant, ScenarioId } from '../../domain';
import type { ScenarioOptions } from '../../integration';
import type { ExperienceId } from '../../state/experiences';
import type { ProfileFacts, S2Facts, StatsPolicy } from '../../state/facts';
import type { StageId } from '../stages';

/** Vista del escenario: cada capítulo ofrece una o varias (pestañas). El tipo se deriva del registro `content/stages.ts`. */
export type { StageId };

/** Variante de un capítulo: un escenario del dominio, el perfil que conduce la reproducción y, en S2, la variante de estadísticas y la política. */
export interface Variant {
  readonly id: string;
  readonly label: string;
  /** Justificación: qué enseña esta variante que otra no enseña. */
  readonly note: string;
  readonly scenario: ScenarioId;
  readonly focus: ProfileId;
  readonly stats?: S2StatsVariant;
  readonly policy?: StatsPolicy;
  /**
   * Opciones del escenario para la experiencia `run` (capítulos 2 en adelante): `variantId` elige la variante del escenario del dominio
   * (la construye el motor real en `integration/`, nunca cifras escritas a mano). El perfil de la ejecución es `focus`.
   */
  readonly options?: Omit<ScenarioOptions, 'profile'>;
}

/** Cifras derivadas del dominio para la variante activa (ejecuciones reales; nunca escritas a mano en la prosa). */
export interface ChapterFacts {
  readonly variant: Variant;
  readonly scenario: Readonly<Record<ProfileId, ProfileFacts>> | null;
  readonly s2: S2Facts | null;
  /** Experiencia `run`: cifras de la ejecución única del capítulo (consultas con resultado y veredicto, validación). */
  readonly run: ProfileFacts | null;
}

export interface Chapter {
  readonly id: number;
  readonly title: string;
  /** Tipo de experiencia (registro `state/experiences.ts`): cómo se construyen las ejecuciones del capítulo a partir de variante y selección. */
  readonly experience: ExperienceId;
  readonly objective: string;
  readonly guide: string;
  readonly intro: string;
  readonly prerequisite: string;
  readonly variants: readonly Variant[];
  readonly stages: readonly StageId[];
  readonly notes: readonly string[];
  readonly conclusion: (facts: ChapterFacts) => string;
  readonly limitations: readonly string[];
  /** Términos del glosario central: como máximo dos destacados (núcleo); el resto es apoyo. */
  readonly terms: { readonly core: readonly string[]; readonly support: readonly string[] };
}

export interface WllQuestion extends QuestionContent {
  chapter: number;
  objective: string;
  context: string;
  demo: string;
  /** Elementos de la interfaz que la pregunta necesita visibles (datos del motor). */
  evidence: readonly string[];
  /** Elementos que contienen su respuesta: el candado los oculta (salvo los que otra pregunta del capítulo necesite como evidencia). */
  reveals: readonly string[];
  /** Fragmentos de texto que no pueden aparecer en ninguna superficie bajo el candado (la respuesta). */
  leaks: readonly string[];
}

/** Guía docente de un capítulo (se muestra en el panel docente y se vuelca a `docs/warehouse-lake-lakehouse/guia-docente.md`). Sin cifras: salen del simulador. */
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
  /** Guía docente ampliada (capítulos 10 a 16). */
  readonly guide?: TeacherGuide;
  readonly questions: readonly WllQuestion[];
  readonly elementKeys?: Readonly<Record<string, string>>;
}

export const CLOSING_KEYS = ['chapter:conclusion', 'chapter:limitations'] as const;

/** Constructor de preguntas: `reveals` incluye siempre los elementos de cierre del capítulo. */
export const q = (
  id: string, chapter: number, prompt: string, objective: string, context: string, demo: string, answer: string, why: string, misconceptions: readonly string[],
  evidence: readonly string[], reveals: readonly string[], leaks: readonly string[] = [],
): WllQuestion => ({ id, chapter, prompt, objective, context, demo, answer, why, misconceptions, evidence, reveals: [...new Set([...reveals, ...CLOSING_KEYS])], leaks });

export const SYNTHETIC_LIMIT = 'Los datos son sintéticos (ventas en COP), los tamaños y los tiempos son SIMULADOS y los listados son ilustrativos: la aplicación no ejecuta SQL arbitrario ni emula ningún producto (Iceberg, Delta Lake y Hudi se presentan solo de forma conceptual).';
export const PROFILE_LIMIT = 'Warehouse, Lake y Lakehouse son perfiles arquitectónicos definidos por capacidades «en este perfil simulado»: no describen productos comerciales ni son categorías mutuamente excluyentes.';
