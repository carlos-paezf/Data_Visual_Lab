import { baseScenario, introScenario } from '../domain/scenario';
import type { CostParams } from '../domain/cost';
import type { OpKind, Options, Scenario } from '../domain/types';

/** Vistas del área inferior del escenario. Cada capítulo abre una; en exploración se puede cambiar. */
export type LensId =
  | 'flow' | 'tables' | 'record' | 'join' | 'aggregate' | 'load' | 'lineage' | 'quarantine' | 'zones' | 'layers' | 'cost' | 'sources' | 'extraction';

export const LENSES: readonly { id: LensId; label: string; hint: string }[] = [
  { id: 'flow', label: 'Operación', hint: 'Entrada, operación, salida y motivo del paso actual' },
  { id: 'tables', label: 'Tablas', hint: 'Explorador tabular: esquema, tipos, claves y estados' },
  { id: 'record', label: 'Registro', hint: 'Antes y después de un registro, campo a campo' },
  { id: 'join', label: 'JOIN', hint: 'Correspondencias entre transacciones y catálogo' },
  { id: 'aggregate', label: 'Agregación', hint: 'De los registros al indicador' },
  { id: 'load', label: 'Carga', hint: 'Tabla de destino y efecto de cada ejecución' },
  { id: 'lineage', label: 'Linaje', hint: 'Procedencia de un registro, columna, regla o indicador' },
  { id: 'quarantine', label: 'Cuarentena', hint: 'Registros apartados y sus evidencias' },
  { id: 'zones', label: 'Zonas', hint: 'Dónde están los datos y quién puede leerlos' },
  { id: 'layers', label: 'Capas', hint: 'Raw, intermedia y analítica dentro del destino' },
  { id: 'cost', label: 'Costos', hint: 'Modelo con unidades de costo configurables' },
  { id: 'sources', label: 'Fuentes', hint: 'Estructura original de cada fuente' },
  { id: 'extraction', label: 'Extracción', hint: 'Carga completa, incremental y CDC' },
];

/** `cost` fija los parámetros del modelo de costos de la variante (solo lo usa el capítulo de costos). */
export interface Variant { id: string; label: string; options?: Partial<Options>; incidents?: readonly string[]; cost?: Partial<CostParams> }

export interface Chapter {
  id: number;
  title: string;
  objective: string;
  lens: LensId;
  /** Escenario del capítulo (sin variantes ni incidentes). */
  scenario: () => Scenario;
  variants?: readonly Variant[];
  /** Operación en la que se sitúa la reproducción al entrar (por defecto, el inicio). `end` = estado final. */
  start?: OpKind | 'end';
  /** Tramo de operaciones que el capítulo estudia (se destaca en la línea de progreso). */
  focus?: readonly [OpKind, OpKind];
  /** El capítulo no recorre el pipeline, sino un modelo propio por pasos. */
  script?: 'extraction';
  /** Capítulo de laboratorio: el escenario lo genera el docente. */
  lab?: boolean;
}

const base = () => baseScenario();

export const CHAPTERS: readonly Chapter[] = [
  { id: 1, title: 'Introducción a ETL y ELT', lens: 'flow', scenario: introScenario,
    objective: 'Señalar en qué paso carga cada estrategia y comprobar que el resultado es el mismo.' },
  { id: 2, title: 'Fuentes heterogéneas', lens: 'sources', scenario: base, focus: ['extract', 'standardize'],
    objective: 'Enumerar las diferencias de estructura, nombres y formatos entre las fuentes.' },
  { id: 3, title: 'Extracción completa e incremental', lens: 'extraction', scenario: base, script: 'extraction',
    objective: 'Predecir qué cambios de la fuente deja de ver cada estrategia de extracción.',
    variants: [
      { id: 'full', label: 'Carga completa (Full Load)' },
      { id: 'incremental', label: 'Incremental por marca temporal' },
      { id: 'cdc', label: 'Change Data Capture (introducción)' },
    ] },
  { id: 4, title: 'Staging y datos crudos', lens: 'zones', scenario: base, focus: ['extract', 'land'],
    objective: 'Localizar los datos originales en cada momento y en cada variante.',
    variants: [
      { id: 'default', label: 'Staging temporal · Raw conservada' },
      { id: 'stg-persistent', label: 'ETL con staging persistente', options: { staging: 'persistent' } },
      { id: 'stg-none', label: 'ETL sin staging', options: { staging: 'none' } },
      { id: 'raw-purged', label: 'ELT que purga la zona Raw', options: { keepRaw: false } },
    ] },
  { id: 5, title: 'Validación de esquemas y tipos', lens: 'tables', scenario: base, start: 'standardize', focus: ['standardize', 'check-required'],
    objective: 'Comparar el efecto de rechazar, adaptar o aceptar un cambio de esquema.',
    variants: [
      { id: 'none', label: 'Sin cambio de esquema' },
      { id: 'rename-reject', label: 'Columna renombrada · rechazar', incidents: ['column-rename'], options: { schemaPolicy: 'reject' } },
      { id: 'rename-adapt', label: 'Columna renombrada · adaptar', incidents: ['column-rename'], options: { schemaPolicy: 'adapt' } },
      { id: 'rename-accept', label: 'Columna renombrada · aceptar', incidents: ['column-rename'], options: { schemaPolicy: 'accept' } },
      { id: 'type-reject', label: 'Tipo cambiado · rechazar', incidents: ['type-change'], options: { schemaPolicy: 'reject' } },
      { id: 'type-adapt', label: 'Tipo cambiado · adaptar', incidents: ['type-change'], options: { schemaPolicy: 'adapt' } },
    ] },
  { id: 6, title: 'Limpieza y normalización', lens: 'record', scenario: base, start: 'cast-amount', focus: ['cast-amount', 'clean-catalog'],
    objective: 'Distinguir un cambio de formato, una conversión de tipo y un cambio de contenido.' },
  { id: 7, title: 'Valores nulos y duplicados', lens: 'quarantine', scenario: base, start: 'check-required', focus: ['check-required', 'dedupe'],
    objective: 'Explicar cómo cambia el indicador con cada política de nulos y de duplicados.',
    variants: [
      // Una variable por variante: así cada cifra del indicador se atribuye a una sola decisión.
      { id: 'base', label: 'Escenario base' },
      { id: 'null-quarantine', label: 'Valor nulo · a cuarentena', incidents: ['null-value'] },
      { id: 'null-impute', label: 'Valor nulo · imputar 0', incidents: ['null-value'], options: { nullPolicy: 'impute-zero' } },
      { id: 'null-exclude', label: 'Valor nulo · excluir de la publicación', incidents: ['null-value'], options: { nullPolicy: 'exclude' } },
      { id: 'conflict-quarantine', label: 'Duplicado contradictorio · a cuarentena', incidents: ['conflict-duplicate'] },
      { id: 'conflict-latest', label: 'Duplicado contradictorio · prevalece el último', incidents: ['conflict-duplicate'], options: { conflictPolicy: 'latest' } },
    ] },
  { id: 8, title: 'Integración y enriquecimiento', lens: 'join', scenario: base, start: 'check-customer', focus: ['clean-catalog', 'enrich'],
    objective: 'Predecir cuántas filas produce cada tipo de JOIN y qué ocurre con el indicador.',
    variants: [
      { id: 'validated', label: 'Validación previa + JOIN' },
      { id: 'inner', label: 'INNER JOIN sin validar', options: { joinMode: 'inner', outputGate: false } },
      { id: 'left', label: 'LEFT JOIN sin validar', options: { joinMode: 'left' } },
      { id: 'dup-safe', label: 'Catálogo duplicado · con validación', incidents: ['catalog-duplicate'] },
      { id: 'dup-naive', label: 'Catálogo duplicado · sin validación', incidents: ['catalog-duplicate'], options: { joinMode: 'left', outputGate: false, loadStrategy: 'append' } },
    ] },
  { id: 9, title: 'Agregaciones y reglas de negocio', lens: 'aggregate', scenario: base, start: 'load', focus: ['load', 'aggregate'],
    objective: 'Rastrear un total hasta los registros que lo componen.',
    variants: [
      { id: 'controlled', label: 'Con controles de calidad' },
      { id: 'raw', label: 'Sin controles de calidad', options: { dedupe: false, joinMode: 'left', outputGate: false, loadStrategy: 'append', nullPolicy: 'impute-zero' } },
    ] },
  { id: 10, title: 'Carga, persistencia e idempotencia', lens: 'load', scenario: () => baseScenario({ runs: 2 }), start: 'check-output', focus: ['load', 'aggregate'],
    objective: 'Predecir el contenido del destino tras una segunda ejecución con cada estrategia.',
    variants: [
      { id: 'merge', label: 'MERGE / UPSERT por clave', options: { loadStrategy: 'merge' } },
      { id: 'append', label: 'APPEND', options: { loadStrategy: 'append' } },
      { id: 'overwrite', label: 'OVERWRITE', options: { loadStrategy: 'overwrite' } },
      { id: 'insert', label: 'INSERT con clave primaria', options: { loadStrategy: 'insert' } },
    ] },
  { id: 11, title: 'Transformación dentro del destino', lens: 'layers', scenario: base, start: 'land', focus: ['land', 'load'],
    objective: 'Describir qué contiene cada capa del destino y qué instrucción la produce.' },
  { id: 12, title: 'Linaje, cuarentena y auditoría', lens: 'lineage', scenario: base, start: 'end',
    objective: 'Reconstruir la procedencia de un indicador hasta sus fuentes, reglas y versiones.',
    variants: [
      { id: 'v1', label: 'Regla de ciudades v1' },
      { id: 'v2', label: 'Regla de ciudades v2', incidents: ['rule-change'] },
    ] },
  { id: 13, title: 'Rendimiento, costos y escalabilidad', lens: 'cost', scenario: base, start: 'end',
    objective: 'Identificar qué parámetro invierte la comparación de costos entre ETL y ELT.',
    variants: [
      { id: 'default', label: 'Parámetros por defecto · ETL con staging temporal' },
      { id: 'dest-expensive', label: 'Cómputo del destino caro', cost: { destinationCompute: 3 } },
      { id: 'changing-rules', label: 'Reglas cambiantes (8 reprocesos al mes)', cost: { reprocessings: 8 } },
      { id: 'stable-rules', label: 'Reglas estables (sin reprocesos)', cost: { reprocessings: 0 } },
      { id: 'stg-none', label: 'ETL sin staging', options: { staging: 'none' } },
      { id: 'stg-persistent', label: 'ETL con staging persistente', options: { staging: 'persistent' } },
    ] },
  { id: 14, title: 'Seguridad, privacidad y gobernanza', lens: 'zones', scenario: base, start: 'land', focus: ['extract', 'land'],
    objective: 'Decidir qué control evita exponer un dato personal en cada arquitectura.',
    variants: [
      { id: 'mask', label: 'Enmascarar en la ingestión', options: { piiControl: 'mask' } },
      { id: 'none', label: 'Sin control en la ingestión', options: { piiControl: 'none' } },
      { id: 'drop', label: 'Minimizar: no cargar el dato', options: { piiControl: 'drop' } },
      { id: 'etl-persistent', label: 'Sin control · ETL con staging persistente', options: { piiControl: 'none', staging: 'persistent' } },
    ] },
  { id: 15, title: 'Fallos, recuperación y reprocesamiento', lens: 'load', scenario: base, start: 'check-output',
    objective: 'Explicar qué queda escrito tras un fallo y cuándo es seguro reintentar.',
    variants: [
      { id: 'load-merge', label: 'Fallo de carga sin transacción · reintento con MERGE', options: { failure: { stage: 'load', atomic: false, retry: true }, loadStrategy: 'merge' } },
      { id: 'load-append', label: 'Fallo de carga sin transacción · reintento con APPEND', options: { failure: { stage: 'load', atomic: false, retry: true }, loadStrategy: 'append' } },
      { id: 'load-atomic', label: 'Fallo de carga con transacción (rollback)', options: { failure: { stage: 'load', atomic: true, retry: true }, loadStrategy: 'append' } },
      { id: 'load-partial', label: 'Fallo de carga sin reintento (publicación parcial)', options: { failure: { stage: 'load', atomic: false, retry: false } } },
      { id: 'transform', label: 'Error de transformación', options: { failure: { stage: 'transform', atomic: true, retry: true }, staging: 'none' } },
      { id: 'extract', label: 'Pérdida de conexión en la extracción', options: { failure: { stage: 'extract', atomic: true, retry: true } } },
      { id: 'file', label: 'Archivo incompleto', incidents: ['incomplete-file'] },
    ] },
  { id: 16, title: 'Laboratorio experimental', lens: 'flow', scenario: base, lab: true,
    objective: 'Formular una hipótesis sobre un escenario propio y contrastarla con el resultado.' },
];

export const chapterById = (id: number): Chapter => CHAPTERS.find((c) => c.id === id) ?? CHAPTERS[0];
export const variantOf = (chapter: Chapter, id: string | null): Variant | null => chapter.variants?.find((v) => v.id === id) ?? chapter.variants?.[0] ?? null;
