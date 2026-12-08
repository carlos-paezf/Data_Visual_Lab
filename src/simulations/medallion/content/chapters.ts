import type { LayerId } from '../domain/types';
import { ch01 } from './chapters/ch01';
import { ch02 } from './chapters/ch02';
import { ch03 } from './chapters/ch03';
import { ch04 } from './chapters/ch04';
import { ch05 } from './chapters/ch05';
import { ch06 } from './chapters/ch06';
import { ch07 } from './chapters/ch07';
import { ch08 } from './chapters/ch08';
import { ch09 } from './chapters/ch09';
import { ch10 } from './chapters/ch10';
import { ch11 } from './chapters/ch11';
import { ch12 } from './chapters/ch12';
import { ch13 } from './chapters/ch13';
import { ch14 } from './chapters/ch14';
import { ch15 } from './chapters/ch15';
import { ch16 } from './chapters/ch16';
import { DIAGRAM_STAGE, V1_BASE, type Chapter, type ChapterModule, type ChapterVariant, type NodeId, type StageViewId } from './chapters/common';

export { DIAGRAM_STAGE, V1_BASE, V1_STRICT } from './chapters/common';
export type { Chapter, ChapterModule, ChapterVariant, NodeId, StageViewId } from './chapters/common';

/**
 * ─── Contrato de un capítulo (léase antes de añadir o completar uno) ─────────────────────────────────────────────────
 *
 * Un capítulo vive en `content/chapters/chNN.ts` y exporta `chNN: ChapterModule` = `{ chapter, questions, elementKeys?,
 * scenarios? }`. Este agregador y `content/questions.ts` solo importan esos módulos (ya están los 16 en `MODULES`): completar un
 * capítulo solo toca su `chNN.ts` y, si trae una vista nueva, su línea en `components/views/index.ts`.
 *
 *  1. Identidad: `id` = NN, `status: 'available'` solo cuando el capítulo es recorrible de principio a fin; mientras tanto
 *     `pending` (no se abre y se rotula «en preparación»). Objetivo con verbo observable. El orden lo fija `MODULES`.
 *  2. Escenario: cada variante declara `scenarioId` (registro `state/scenarios.ts`) y, si procede, `options`. La primera
 *     variante abre el capítulo; sin `variants` rige V1_BASE. Un escenario propio se declara en `scenarios` con id `chNN-…`.
 *  3. Vistas: `stage` (la que abre) y `stages` (pestañas) nombran vistas registradas en `components/views/index.ts`. Sin
 *     ellas, el capítulo muestra el diagrama de capas. Toda vista recibe `hidden` y debe respetarlo (véase 4).
 *  4. Candado de evaluación: cada pregunta declara `evidence` (lo que necesita ver) y `reveals` (lo que contiene su
 *     conclusión y se oculta con el candado). Los elementos nuevos de la interfaz se registran en `elementKeys` y la vista
 *     comprueba `hidden.has(clave)`. Un estado bloqueado, fallido o aprobado no puede distinguirse bajo el candado salvo que su
 *     clave sea `evidence` (VC-01). Las pruebas `medallion-module` y E2E recorren todos los capítulos disponibles, todas sus
 *     variantes y todas sus vistas sin que el agente tenga que añadirlas.
 *  5. Preguntas: al menos dos por capítulo disponible, con `chapter` = id, y `evidence` y `reveals` no vacíos y sin solaparse.
 *  6. Cifras: se derivan del motor (`state/scenario.ts`), nunca se escriben a mano en la interfaz. Un indicador de una
 *     ejecución bloqueada o fallida se muestra «no disponible», jamás como 0.
 *  7. Prohibido importar entre módulos `chNN` ni entre vistas: lo común va en `content/chapters/common.ts` o `components/`.
 *  8. Cierre: `conclusion` y `limitations` (no vacía) son obligatorias y la narrativa las muestra al final; `prerequisite` es opcional y
 *     nombra el simulador previo. `q()` añade `chapter:conclusion` y `chapter:limitations` al `reveals` de cada pregunta, así que el
 *     candado oculta ambas. Las cifras de la prosa se comprueban contra el motor en `tests/medallion-content.test.ts`.
 */
const MODULES: readonly ChapterModule[] = [ch01, ch02, ch03, ch04, ch05, ch06, ch07, ch08, ch09, ch10, ch11, ch12, ch13, ch14, ch15, ch16];

/** Módulos de capítulo, en el orden del encargo (el agregador de preguntas y el de escenarios los reutilizan). */
export const CHAPTER_MODULES: readonly ChapterModule[] = MODULES;

/** Los 16 capítulos del simulador. Los cinco primeros están completos; el resto se anuncia como «en preparación». */
export const CHAPTERS: readonly Chapter[] = MODULES.map((m) => m.chapter);

export const AVAILABLE_CHAPTERS: readonly Chapter[] = CHAPTERS.filter((c) => c.status === 'available');
export const chapterById = (id: number): Chapter => CHAPTERS.find((c) => c.id === id) ?? CHAPTERS[0];
export const isAvailableChapter = (id: number): boolean => CHAPTERS.some((c) => c.id === id && c.status === 'available');
export const variantsOf = (c: Chapter): readonly ChapterVariant[] => c.variants ?? [V1_BASE];
export const variantOf = (c: Chapter, id: string | null): ChapterVariant => variantsOf(c).find((v) => v.id === id) ?? variantsOf(c)[0];

/** Vista con la que abre un capítulo y vistas que ofrece (sin `stages`, solo el diagrama). */
export const stageOf = (c: Chapter): StageViewId => c.stage ?? c.stages?.[0] ?? DIAGRAM_STAGE;
export const stagesOf = (c: Chapter): readonly StageViewId[] => c.stages ?? [stageOf(c)];

/** Escenarios propios de los capítulos (se suman al registro central de `state/scenarios.ts`). */
export const CHAPTER_SCENARIOS = Object.freeze(Object.assign({}, ...MODULES.map((m) => m.scenarios ?? {}))) as NonNullable<ChapterModule['scenarios']>;

/** Texto de los capítulos disponibles para los avisos: «1 a 5» si son contiguos, «1, 2 y 4» si no. */
export function availableText(): string {
  const ids = AVAILABLE_CHAPTERS.map((c) => c.id);
  if (ids.length > 1 && ids.every((id, i) => id === ids[0] + i)) return `${ids[0]} a ${ids[ids.length - 1]}`;
  return ids.length > 1 ? `${ids.slice(0, -1).join(', ')} y ${ids[ids.length - 1]}` : ids.join('');
}

/** Etiqueta de un capítulo en el selector: los pendientes se rotulan «en preparación». */
export const chapterOptionLabel = (c: Chapter): string => `Cap. ${c.id} · ${c.title}${c.status === 'pending' ? ' (en preparación)' : ''}`;

/** Nodos del diagrama principal, en orden de izquierda a derecha. */
export const NODE_IDS: readonly NodeId[] = ['sources', 'ingest', 'bronze', 'silver', 'gold', 'consumption'];

// ---------------------------------------------------------------------------------------------------------------
// Subprocesos de cada capa (se expanden al seleccionar el nodo)
// ---------------------------------------------------------------------------------------------------------------

export interface Subprocess {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  /** Regla (id) que lo activa cuando es la regla de la operación activa. */
  readonly ruleId?: string;
  /** Tipos de operación que lo activan. */
  readonly kinds?: readonly string[];
}

export const NODE_META: Readonly<Record<NodeId, { label: string; sub: string; layer: LayerId | null }>> = {
  sources: { label: 'Fuentes', sub: 'Sources', layer: null },
  ingest: { label: 'Ingestión', sub: 'Ingestion', layer: 'ingest' },
  bronze: { label: 'Bronze', sub: 'datos crudos', layer: 'bronze' },
  silver: { label: 'Silver', sub: 'datos validados', layer: 'silver' },
  gold: { label: 'Gold', sub: 'producto de datos', layer: 'gold' },
  consumption: { label: 'Consumo', sub: 'publicación', layer: 'publish' },
};

export const SUBPROCESSES: Readonly<Record<NodeId, readonly Subprocess[]>> = {
  sources: [
    { id: 'ecommerce', label: 'ecommerce', detail: 'Plataforma de comercio electrónico (JSON)' },
    { id: 'stores', label: 'stores', detail: 'Tiendas físicas (CSV)' },
    { id: 'crm', label: 'crm', detail: 'CRM: catálogo de clientes (extracción SQL)' },
    { id: 'billing', label: 'billing', detail: 'Facturación (CSV): incidentes y Backfill' },
    { id: 'aux', label: 'aux', detail: 'Servicio complementario (API): correcciones' },
  ],
  ingest: [
    { id: 'receive', label: 'recepción', detail: 'Cada entrega llega como un evento con identificador EV-…', kinds: ['ingest-event'] },
    { id: 'schema', label: 'esquema', detail: 'Contrato ingest→bronze: exige la estructura técnica (los campos del esquema); no interpreta ni corrige', kinds: ['ingest-event'] },
    { id: 'idem', label: 'idempotencia', detail: 'Un eventId ya persistido no se vuelve a escribir' },
    { id: 'receipts', label: 'recepciones', detail: 'Registro de todas las recepciones, también las repetidas y fallidas', kinds: ['ingest-event'] },
  ],
  bronze: [
    { id: 'append', label: 'solo agregar', detail: 'Append-only: el procesamiento no modifica ni borra filas (la retención de gobernanza es aparte)', kinds: ['ingest-event'] },
    { id: 'raw', label: 'texto de origen', detail: 'El valor se conserva tal como llegó (todo texto)', kinds: ['ingest-event'] },
    { id: 'meta', label: 'procedencia', detail: 'Fuente, lote, evento, fila e instante de ingestión', kinds: ['ingest-event'] },
    { id: 'version', label: 'versión', detail: 'Cada versión de Bronze es un prefijo de la siguiente' },
  ],
  silver: [
    { id: 'parse', label: 'parseo', detail: 'Importe con «.» como separador de miles', ruleId: 'R-IMPORTE-FORMATO' },
    { id: 'typing', label: 'tipado', detail: 'Texto → número, fecha y ciudad estandarizada', kinds: ['promote-silver'] },
    { id: 'date', label: 'fecha', detail: 'Fecha dd/mm/aaaa que exista en el calendario', ruleId: 'R-FECHA-ESTRICTA' },
    { id: 'nonneg', label: 'no negativo', detail: 'El importe no puede ser negativo', ruleId: 'R-IMPORTE-NO-NEGATIVO' },
    { id: 'city', label: 'ciudad', detail: 'Ciudad no vacía y normalizada', ruleId: 'R-CIUDAD-NORMALIZADA' },
    { id: 'dedupe', label: 'dedupe', detail: 'Una fila por clave de negocio: gana ecommerce', kinds: ['dedupe'], ruleId: 'R-DEDUP-TXN' },
    { id: 'integration', label: 'integración', detail: 'Corrección vinculada e integración con el catálogo', kinds: ['apply-correction'] },
    { id: 'ref', label: 'referencial', detail: 'El cliente existe en el catálogo (regla bloqueante)', ruleId: 'R-REFERENCIAL-CLIENTE' },
    { id: 'quarantine', label: 'cuarentena', detail: 'Rechazados y duplicados excedentes con su motivo', kinds: ['quarantine'] },
    { id: 'gate', label: 'gate', detail: 'Quality Gate bronze→silver: decide qué se promueve', kinds: ['gate-decision'] },
  ],
  gold: [
    { id: 'gate', label: 'gate silver→gold', detail: 'Filas mínimas, conservación y tasa de rechazo', kinds: ['gate-decision'] },
    { id: 'aggregate', label: 'agregación', detail: 'Transacciones e importe por ciudad', kinds: ['aggregate'] },
    { id: 'indicators', label: 'indicadores', detail: 'Transacciones, total y promedio', kinds: ['compute-indicator'] },
    { id: 'detail', label: 'detalle', detail: 'Producto restringido a un consumidor autorizado', kinds: ['build-detail'] },
  ],
  consumption: [
    { id: 'gate', label: 'gate gold→consumo', detail: 'Reconciliación, esquema y cobertura' },
    { id: 'atomic', label: 'publicación atómica', detail: 'El candidato reemplaza a la versión vigente de una sola vez', kinds: ['publish', 'publish-failed', 'noop'] },
    { id: 'manifest', label: 'manifiesto', detail: 'Ejecución, versiones y registros que contribuyen', kinds: ['publish'] },
    { id: 'consumers', label: 'consumidores', detail: 'direccion-comercial, analitica y analista-autorizado' },
  ],
};
