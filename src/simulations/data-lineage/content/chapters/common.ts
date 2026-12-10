import type { QuestionContent } from '../../../../shared/evaluation/contracts';
import type { ScenarioId } from '../../domain';
import type { ExperienceId } from '../../state/experiences';
import type { TraceFacts } from '../../state/facts';
import type { CellSelection, GraphSelection, RecordSelection } from '../../state/model';
import type { StageId } from '../stages';

/** Vista del escenario: cada capítulo ofrece una o varias (pestañas). El tipo se deriva del registro `content/stages.ts`. */
export type { StageId };

/** Variante de un capítulo: un escenario del motor y la selección con la que se abre cada vista. */
export interface Variant {
  readonly id: string;
  readonly label: string;
  /** Justificación: qué enseña esta variante que otra no enseña. */
  readonly note: string;
  readonly scenario: ScenarioId;
  readonly graph: GraphSelection;
  readonly record: RecordSelection;
  readonly cell: CellSelection;
}

/** Cifras del motor para la variante activa (ejecuciones reales; nunca escritas a mano en la prosa). */
export interface ChapterFacts {
  readonly variant: Variant;
  readonly facts: TraceFacts;
}

export interface Chapter {
  readonly id: number;
  readonly title: string;
  /** Tipo de experiencia (registro `state/experiences.ts`). */
  readonly experience: ExperienceId;
  readonly objective: string;
  /** Pregunta guía. */
  readonly guide: string;
  readonly intro: string;
  readonly prerequisite: string;
  readonly variants: readonly Variant[];
  readonly stages: readonly StageId[];
  /** El grafo ofrece el inspector de metadatos y procedencia del nodo (capítulo 2). */
  readonly inspector?: boolean;
  /** Dónde abre la reproducción: al inicio (el grafo se arma paso a paso) o al final (se lee el linaje ya emitido). */
  readonly opens: 'start' | 'end';
  readonly notes: readonly string[];
  readonly conclusion: (facts: ChapterFacts) => string;
  readonly limitations: readonly string[];
  /** Términos del glosario central: como máximo dos destacados (núcleo); el resto es apoyo. */
  readonly terms: { readonly core: readonly string[]; readonly support: readonly string[] };
}

export interface DlQuestion extends QuestionContent {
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
  readonly guide: TeacherGuide;
  readonly questions: readonly DlQuestion[];
  readonly elementKeys?: Readonly<Record<string, string>>;
}

export const CLOSING_KEYS = ['chapter:conclusion', 'chapter:limitations'] as const;

/** Constructor de preguntas: `reveals` incluye siempre los elementos de cierre del capítulo. */
export const q = (
  id: string, chapter: number, prompt: string, objective: string, context: string, demo: string, answer: string, why: string, misconceptions: readonly string[],
  evidence: readonly string[], reveals: readonly string[], leaks: readonly string[] = [],
): DlQuestion => ({ id, chapter, prompt, objective, context, demo, answer, why, misconceptions, evidence, reveals: [...new Set([...reveals, ...CLOSING_KEYS])], leaks });

/** Lista en español: «a, b y c». */
export const list = (items: readonly string[]): string => (items.length <= 1 ? (items[0] ?? 'ninguna') : `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`);

/** Selecciones por defecto de las vistas que un capítulo no personaliza. */
export const DEFAULT_RECORD: RecordSelection = { dataset: 'ventas.transacciones', ordinal: 1 };
export const DEFAULT_CELL: CellSelection = { dataset: 'gold.ventas_ciudad', rowKey: 'Bogotá', column: 'total_cop' };

export const SYNTHETIC_LIMIT = 'Los datos son sintéticos (ventas en COP) y el pipeline es una simulación: no ejecuta SQL ni se conecta a ningún sistema, catálogo o producto de linaje real.';
export const CONSTRUCTION_LIMIT = 'El linaje se emite por construcción, operación por operación: el simulador no analiza SQL ni código para descubrirlo, que es lo difícil en un sistema real.';
export const REDACTION_LIMIT = 'La redacción por rol es pedagógica, no una medida de seguridad: los datos sintéticos viajan en el paquete de la aplicación.';
