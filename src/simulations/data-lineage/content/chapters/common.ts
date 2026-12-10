import type { CellRef, Change, DatasetId } from '../../domain';
import type { QuestionContent } from '../../../../shared/evaluation/contracts';
import type { ExperienceId } from '../../state/experiences';
import type { TraceKey } from '../../state/runs';
import type { TraceFacts } from '../../state/facts';
import type { CellSelection, ColumnSelection, GraphSelection, RecordSelection } from '../../state/model';
import type { StageId } from '../stages';

/** Vista del escenario: cada capítulo ofrece una o varias (pestañas). El tipo se deriva del registro `content/stages.ts`. */
export type { StageId };

/** Variante de un capítulo: un escenario del motor y la selección con la que se abre cada vista. */
export interface Variant {
  readonly id: string;
  readonly label: string;
  /** Justificación: qué enseña esta variante que otra no enseña. */
  readonly note: string;
  readonly scenario: TraceKey;
  readonly graph: GraphSelection;
  readonly record: RecordSelection;
  readonly cell: CellSelection;
  /** Columna con la que abre el explorador de columnas (por omisión, DEFAULT_COLUMN). */
  readonly column?: ColumnSelection;
  /** Ejecución con la que abre la línea de tiempo (por omisión, DEFAULT_RUN). */
  readonly run?: string;
  /** Datos de las vistas de análisis (capítulos 10 a 13): comparación de versiones, cambio hipotético o referencia de la causa raíz. */
  readonly analysis?: {
    readonly compare?: { readonly dataset: DatasetId; readonly from: number; readonly to: number };
    readonly change?: Change;
    readonly reference?: 'clean' | 'previous';
    /** Consulta histórica (as-of): la celda a explicar y la versión de un dataset a la que se fija la consulta. */
    readonly asOf?: { readonly cell: CellRef; readonly pin: { readonly dataset: DatasetId; readonly version: number } };
  };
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
  /** Sustantivo del rótulo neutro de una variante bajo el candado (por omisión «Variante»; el laboratorio usa «Caso»). */
  readonly variantNoun?: string;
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

/**
 * Los textos de una pregunta (`prompt`, `context`, `demo`, `answer`, `why`, `objective`, `misconceptions`) nombran las variantes con la marca
 * `{{v:ID}}` (véase `content/variants.ts`): la etiqueta se resuelve según el modo con `resolveQuestion`.
 */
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
export const DEFAULT_COLUMN: ColumnSelection = { dataset: 'silver.ventas', column: 'cliente_id' };
export const DEFAULT_RUN = 'R5';
export const DEFAULT_CELL: CellSelection = { dataset: 'gold.ventas_ciudad', rowKey: 'Bogotá', column: 'total_cop' };

export const SYNTHETIC_LIMIT = 'Los datos son sintéticos (ventas en COP) y el pipeline es una simulación: no ejecuta SQL ni se conecta a ningún sistema, catálogo o producto de linaje real.';
export const CONSTRUCTION_LIMIT = 'El linaje se emite por construcción, operación por operación: el simulador no analiza SQL ni código para descubrirlo, que es lo difícil en un sistema real.';
export const REDACTION_LIMIT = 'La redacción por rol es pedagógica, no una medida de seguridad: los datos sintéticos viajan en el paquete de la aplicación.';

/** Elementos de la vista de columnas y de la línea de tiempo (los comparten varios capítulos). */
export const COLUMN_KEYS: Readonly<Record<string, string>> = {
  'columns:overview': 'Evidencia · cómo se obtiene cada columna del dataset: columnas de entrada, transformación y estado',
  'columns:chain': 'Evidencia · recorridos de la columna hacia las fuentes y hacia los consumidores',
  'columns:roles': 'Conclusión · dependencias de tabla del dataset y si cada una aporta valor',
  'columns:summary': 'Conclusión · recuento de columnas alcanzadas y de aristas aún no emitidas',
};
export const RUN_KEYS: Readonly<Record<string, string>> = {
  'runs:timeline': 'Evidencia · ejecuciones con su proceso, situación, estado final y versiones leídas y producidas',
  'runs:edges': 'Evidencia · aristas de ejecución (consumida y producida) de la ejecución elegida',
  'runs:detail': 'Conclusión · operaciones de la ejecución y si dejó evidencia',
  'runs:summary': 'Conclusión · recuento de ejecuciones iniciadas y terminadas',
};
/** Texto de un identificador de fila sin la aparición cuando la clave es única (`T003#1` → `T003`). */
export const rowName = (identity: string): string => identity.replace(/#1$/, '');

/** Elementos de las vistas de análisis de los capítulos 10 a 13 (el candado oculta los que declare `reveals`). */
export const VERSION_KEYS: Readonly<Record<string, string>> = {
  'versions:verdict': 'Conclusión · si la reconstrucción de cada lado de la consulta histórica es exacta o no coincide',
  'versions:meta': 'Evidencia · las dos versiones comparadas con su huella, sus filas y la ejecución que las produjo',
  'versions:rows': 'Evidencia · filas y celdas que cambian entre las dos versiones',
  'versions:edges': 'Evidencia · aristas de ejecución de cada versión y cuáles se reutilizan',
  'versions:reused': 'Conclusión · versiones que se reutilizan sin cambio y ejecuciones omitidas',
  'versions:summary': 'Conclusión · recuento de filas cambiadas, nuevas y retiradas',
  'versions:asof': 'Evidencia · consulta histórica (as-of) con las versiones registradas frente a la última versión',
};
export const IMPACT_KEYS: Readonly<Record<string, string>> = {
  'impact:potential': 'Evidencia · nodos que el linaje alcanza (impacto potencial) por dataset',
  'impact:effective': 'Evidencia · nodos que cambian al reejecutar el pipeline (impacto efectivo) por dataset',
  'impact:false': 'Conclusión · falsos positivos y falsos negativos del impacto potencial',
  'impact:summary': 'Conclusión · recuento de potencial, efectivo, falsos positivos, falsos negativos y precisión',
};
export const ROOTCAUSE_KEYS: Readonly<Record<string, string>> = {
  'rootcause:ascent': 'Evidencia · recorrido ascendente desde la celda anómala hasta las filas de origen',
  'rootcause:candidates': 'Conclusión · filas de origen candidatas y si explican la diferencia',
  'rootcause:propagation': 'Conclusión · propagación de la causa hacia los consumidores',
  'rootcause:summary': 'Conclusión · diferencia con la referencia y recuento de candidatas',
};
export const CATALOG_KEYS: Readonly<Record<string, string>> = {
  'catalog:matrix': 'Evidencia · aristas del grafo por nivel y estado de confirmación',
  'catalog:edges': 'Conclusión · aristas sin confirmar o con discrepancia, con su motivo',
  'catalog:record': 'Evidencia · fila desconocida y falsos negativos del impacto efectivo',
  'catalog:why': 'Conclusión · la frase que interpreta cada arista marcada (qué afirma el catálogo y qué observó la ejecución)',
  'catalog:reads': 'Conclusión · ejecuciones sin evidencia, lecturas no declaradas y marca de linaje incompleto',
  'catalog:summary': 'Conclusión · aristas declaradas por el catálogo, confirmadas y discrepancias',
};

/** Elementos de las vistas de los capítulos 14 a 16. */
export const GOV_KEYS: Readonly<Record<string, string>> = {
  'governance:record': 'Evidencia · la fila y lo que recibe el rol vigente de cada columna (valor, máscara u oculto)',
  'governance:roles': 'Evidencia · lo que recibe cada rol de cada columna de la fila',
  'governance:propagation': 'Evidencia · columnas a las que llega el valor de la columna restringida',
  'governance:echo': 'Conclusión · eco que recibe el rol vigente de una consulta que repite el valor restringido',
  'governance:summary': 'Conclusión · columnas restringidas de la fila y propagación hasta Gold',
};
export const EXPORT_KEYS: Readonly<Record<string, string>> = {
  'export:json': 'Evidencia · JSON de los eventos de la ejecución elegida',
  'export:summary': 'Conclusión · recuento de eventos, datasets y aristas de columna de la exportación',
};
export const LAB_KEYS: Readonly<Record<string, string>> = {
  'lab:case': 'Evidencia · caso del laboratorio y vistas para investigarlo',
  'lab:choices': 'Evidencia · incidentes del catálogo y los que no se pueden combinar',
  'lab:experiment': 'Evidencia · resultado del experimento de predicción contrastado con el oráculo',
  'lab:result': 'Conclusión · corrección del diagnóstico enviado',
};
