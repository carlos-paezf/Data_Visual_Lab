import type { QuestionContent } from '../../../../shared/evaluation/contracts';
import type { PipelineConfig, ReconStatus } from '../../domain';

/**
 * Tipos y utilidades que comparten los módulos de capítulo (`chNN.ts`) y los agregadores. No importa ningún `chNN`.
 */

/** Identificador de una vista del escenario (`components/views/index.ts` es el registro). */
export type StageViewId = string;
export const DIAGRAM_STAGE: StageViewId = 'diagram';

/** Estrategia que se ejecuta sobre el guion de una variante (la configuración incluye `strategy`). */
export interface StrategySpec {
  readonly id: string;
  readonly label: string;
  readonly config: PipelineConfig;
  /** Rótulo neutro bajo el candado cuando `label` delata el desenlace (por ejemplo «sin actualizar updated_at»). Por defecto se usa `label`. */
  readonly lockedLabel?: string;
}

/**
 * Variante de un capítulo: un guion del origen y una o varias estrategias ejecutadas sobre él al mismo corte. La que
 * nombra `primary` (por defecto la primera) conduce la reproducción; las demás se muestran en el mismo instante virtual.
 */
export interface ChapterVariant {
  readonly id: string;
  readonly label: string;
  /** Justificación: qué enseña esta variante que otra no enseña. */
  readonly note: string;
  readonly scriptId: string;
  readonly strategies: readonly StrategySpec[];
  readonly primary?: string;
  /** Listados de código que la variante prefiere en el modo automático (tienen prioridad sobre los del capítulo). */
  readonly listings?: readonly string[];
}

/** Cifras derivadas del motor (ejecución completa de una variante). Nunca se escriben a mano en la prosa. */
export interface StrategyFacts {
  readonly id: string;
  readonly label: string;
  readonly rows: number;
  readonly sum: number;
  readonly diffCOP: number | null;
  readonly counts: Readonly<Record<ReconStatus, number>> | null;
  readonly keysByStatus: Readonly<Partial<Record<ReconStatus, readonly string[]>>>;
  readonly rowsRead: number | null;
  readonly eventsApplied: number | null;
  readonly operations: number;
}
export interface Facts {
  readonly cutAt: number;
  readonly expectedRows: number;
  readonly expectedSum: number;
  readonly committed: readonly string[];
  readonly aborted: readonly string[];
  readonly strategies: readonly StrategyFacts[];
  readonly primary: StrategyFacts;
  /** Suma de importes por transacción confirmada del guion: cambio neto del total confirmado. */
  readonly netByTx: Readonly<Record<string, number>>;
  readonly initialSum: number;
  readonly initialRows: number;
}

export interface Chapter {
  readonly id: number;
  readonly title: string;
  /** `pending`: declarado en la especificación y en preparación. No se puede abrir. */
  readonly status: 'available' | 'pending';
  readonly objective: string;
  readonly guide?: string;
  readonly intro?: string;
  readonly variants?: readonly ChapterVariant[];
  readonly notes?: readonly string[];
  /** Conclusión derivada del motor: recibe las cifras de la ejecución completa de la variante. */
  readonly conclusion: (facts: Facts) => string;
  readonly limitations: readonly string[];
  readonly prerequisite?: string;
  readonly stage?: StageViewId;
  readonly stages?: readonly StageViewId[];
  /** Listados de código propios del capítulo, por orden de preferencia: el modo automático los elige antes que el primero que contenga el `codeRef`. */
  readonly listings?: readonly string[];
}

export interface CdcQuestion extends QuestionContent {
  chapter: number;
  objective: string;
  context: string;
  demo: string;
  evidence: readonly string[];
  reveals: readonly string[];
  /** Fragmentos de texto que no pueden aparecer en ninguna vista bajo el candado (la respuesta). */
  leaks: readonly string[];
}

export interface ChapterModule {
  readonly chapter: Chapter;
  readonly questions: readonly CdcQuestion[];
  readonly elementKeys?: Readonly<Record<string, string>>;
}

export const CLOSING_KEYS = ['chapter:conclusion', 'chapter:limitations'] as const;

/** Constructor de preguntas: `reveals` incluye siempre los elementos de cierre del capítulo. */
export const q = (
  id: string, chapter: number, prompt: string, objective: string, context: string, demo: string, answer: string, why: string, misconceptions: readonly string[],
  evidence: readonly string[], reveals: readonly string[], leaks: readonly string[] = [],
): CdcQuestion => ({ id, chapter, prompt, objective, context, demo, answer, why, misconceptions, evidence, reveals: [...new Set([...reveals, ...CLOSING_KEYS])], leaks });

export const SYNTHETIC_LIMIT = 'Los datos son sintéticos (tabla única ventas, cifras en COP) y los listados son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, PostgreSQL, Debezium ni ningún motor real.';
export const SIM_LIMITS = 'Una sola tabla y una sola partición; las posiciones del log son enteros sintéticos y consecutivos (en un motor real son opacas); sin protocolo de ningún producto; lectura confirmada (read committed) simplificada.';

/** Capítulo en preparación: sin variantes, vistas ni preguntas hasta que se complete. */
export const pendingChapter = (id: number, title: string, objective: string, prerequisite?: string): ChapterModule => ({
  chapter: {
    id, title, status: 'pending', objective, ...(prerequisite ? { prerequisite } : {}),
    conclusion: () => 'Capítulo en preparación.', limitations: ['Capítulo en preparación: todavía no es recorrible.'],
  },
  questions: [],
});
