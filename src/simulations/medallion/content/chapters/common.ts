import type { QuestionContent } from '../../../../shared/evaluation/contracts';
import type { LayerId } from '../../domain/types';
import type { ChapterScenarioId, ScenarioId, ScenarioRunOptions, ScenarioSpec } from '../../state/scenarios';

/**
 * Tipos y utilidades que comparten los módulos de capítulo (`chNN.ts`) y los agregadores (`../chapters.ts`,
 * `../questions.ts`). Este archivo no importa ningún `chNN`: así los módulos pueden usarlo sin ciclos. Las importaciones de
 * `state/` son solo de tipos (se borran al compilar).
 */

/** Nodos del diagrama principal, en orden de izquierda a derecha. */
export type NodeId = 'sources' | 'ingest' | 'bronze' | 'silver' | 'gold' | 'consumption';

/** Identificador de una vista del escenario (`components/views/index.ts` es el registro; una prueba comprueba que exista). */
export type StageViewId = string;
/** Vista por defecto: el diagrama de capas con la narrativa de la operación (la de los capítulos 1 a 5). */
export const DIAGRAM_STAGE: StageViewId = 'diagram';

/**
 * Variante de un capítulo: un escenario declarativo del registro (`state/scenarios.ts`) más las opciones que ese escenario
 * acepta (política, concesiones, protecciones de idempotencia…). El motor es determinista, así que la ejecución se calcula una
 * vez por (escenario, opciones).
 */
export interface ChapterVariant {
  /** Único dentro del capítulo. La primera variante de la lista es la que abre. */
  readonly id: string;
  readonly label: string;
  readonly note: string;
  readonly scenarioId: ScenarioId;
  readonly options?: ScenarioRunOptions;
}

export interface Chapter {
  readonly id: number;
  readonly title: string;
  /** `pending`: declarado en la especificación y todavía en preparación. No se puede abrir ni se presenta como terminado. */
  readonly status: 'available' | 'pending';
  /** Objetivo observable (verbo que se puede comprobar en el simulador). */
  readonly objective: string;
  readonly guide?: string;
  readonly intro?: string;
  /** Variantes del capítulo (la primera es la que abre). Sin ellas: v1 con política por registro. */
  readonly variants?: readonly ChapterVariant[];
  /** Nodo del diagrama que se expande al abrir el capítulo. */
  readonly node?: NodeId;
  /** Capas de las operaciones que componen el tramo del capítulo (se destaca en la línea de progreso). */
  readonly segment?: readonly LayerId[];
  readonly notes?: readonly string[];
  /**
   * Conclusión del capítulo (R3-11): qué se debe haber comprobado al terminar. La narrativa la muestra al final y el candado de
   * evaluación la oculta (`chapter:conclusion`, véase `CLOSING_KEYS`): no puede adelantar la respuesta de una pregunta.
   */
  readonly conclusion: string;
  /**
   * Limitaciones del capítulo (R3-11): decisiones del escenario frente a los principios generales, conceptos declarados que el motor
   * no produce y lo que la aplicación solo simula. Obligatoria y no vacía. Bajo el candado se oculta (`chapter:limitations`).
   */
  readonly limitations: readonly string[];
  /** Prerrequisito (R3-12): simulador previo que enseña un concepto que este capítulo supone conocido, citado por su nombre. */
  readonly prerequisite?: string;
  /** Vista del escenario con la que abre el capítulo (por defecto, el diagrama). */
  readonly stage?: StageViewId;
  /** Vistas que ofrece el capítulo como pestañas (por defecto, solo el diagrama y sin pestañas). Incluya `stage`. */
  readonly stages?: readonly StageViewId[];
}

/** Pregunta formativa del módulo: el contenido común más su encuadre pedagógico (todos los campos son obligatorios). */
export interface MedQuestion extends QuestionContent {
  /** Capítulo (1–16) en el que se propone. */
  chapter: number;
  /** Objetivo de aprendizaje que evalúa, con verbo observable. */
  objective: string;
  /** Situación que da pie a la pregunta (no adelanta la respuesta). */
  context: string;
  /** Qué hacer en el simulador para comprobar la respuesta. */
  demo: string;
  /**
   * Política evidencia frente a respuesta (candado de evaluación). `evidence`: claves de elementos que la pregunta necesita
   * visibles. `reveals`: claves de elementos que contienen su conclusión y se ocultan con el candado. Si otra pregunta del
   * capítulo declara una clave como `evidence`, la evidencia gana (véase `concealedKeys`).
   */
  evidence: readonly string[];
  reveals: readonly string[];
}

/** Lo que aporta un archivo `chNN.ts` (exportado como `chNN`). El agregador solo necesita esta forma. */
export interface ChapterModule {
  readonly chapter: Chapter;
  /** Preguntas del capítulo (todas con `chapter` igual al id del capítulo). */
  readonly questions: readonly MedQuestion[];
  /** Claves nuevas de elementos de la interfaz para `evidence` y `reveals` (no pueden repetir las existentes). */
  readonly elementKeys?: Readonly<Record<string, string>>;
  /** Escenarios propios del capítulo, con identificador `chNN-…` (los del dominio ya están en el registro central). */
  readonly scenarios?: Readonly<Record<ChapterScenarioId, ScenarioSpec>>;
}

/** Conclusiones que el candado oculta en los capítulos 1 a 5 (el texto o la marca que ya interpreta los datos). */
export const ALL_CONCLUSIONS = ['diagram:reasons', 'diagram:gates', 'narrative:result', 'narrative:rule', 'narrative:evidence', 'narrative:advance', 'record:rules', 'metrics:gates', 'history:results', 'code:active'] as const;

/**
 * Elementos de cierre de todo capítulo (R3-11): la conclusión y las limitaciones. Son conclusiones, no evidencia: el constructor
 * `q` los añade al `reveals` de cada pregunta, de modo que el candado de evaluación los oculta en todos los capítulos.
 */
export const CLOSING_KEYS = ['chapter:conclusion', 'chapter:limitations'] as const;

/** Constructor de preguntas con todos los campos obligatorios. `reveals` incluye siempre los elementos de cierre del capítulo. */
export const q = (
  id: string, chapter: number, prompt: string, objective: string, context: string, demo: string, answer: string, why: string, misconceptions: readonly string[],
  evidence: readonly string[], reveals: readonly string[],
): MedQuestion => ({ id, chapter, prompt, objective, context, demo, answer, why, misconceptions, evidence, reveals: [...new Set([...reveals, ...CLOSING_KEYS])] });

/** Limitación común a todos los capítulos: datos sintéticos y código ilustrativo. */
export const SYNTHETIC_LIMIT = 'Los datos son sintéticos (empresa ficticia, cifras en COP) y los listados de código son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, Python ni ningún motor de datos.';

/** Variantes del escenario v1 que reutilizan los capítulos 1 y 5 (y cualquier otro que las necesite). */
export const V1_BASE: ChapterVariant = {
  id: 'base', label: 'Política por registro (reject-affected)', scenarioId: 'v1', options: { policy: 'reject-affected' },
  note: 'Los registros que incumplen se excluyen; los válidos avanzan.',
};
export const V1_STRICT: ChapterVariant = {
  id: 'strict', label: 'Política estricta (block-all)', scenarioId: 'strict',
  note: 'Una regla bloqueante incumplida detiene todo el conjunto: no se promueve ni se publica nada.',
};

/** Capítulo en preparación: sin variantes, vistas ni preguntas hasta que su agente lo complete. */
export const pendingChapter = (id: number, title: string, objective: string): ChapterModule => ({
  chapter: { id, title, status: 'pending', objective, conclusion: 'Capítulo en preparación.', limitations: ['Capítulo en preparación: todavía no es recorrible.'] }, questions: [],
});
