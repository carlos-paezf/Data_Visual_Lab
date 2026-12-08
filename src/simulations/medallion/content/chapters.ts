import type { LayerId, PromotionPolicy } from '../domain/types';

/** Nodos del diagrama principal, en orden de izquierda a derecha. */
export type NodeId = 'sources' | 'ingest' | 'bronze' | 'silver' | 'gold' | 'consumption';
export const NODE_IDS: readonly NodeId[] = ['sources', 'ingest', 'bronze', 'silver', 'gold', 'consumption'];

export interface ChapterVariant {
  readonly id: 'base' | 'strict';
  readonly label: string;
  /** Política de promoción con la que el motor ejecuta el escenario v1. */
  readonly policy: PromotionPolicy;
  readonly note: string;
}

export const VARIANTS: readonly ChapterVariant[] = [
  { id: 'base', label: 'Política por registro (reject-affected)', policy: 'reject-affected', note: 'Los registros que incumplen se excluyen; los válidos avanzan.' },
  { id: 'strict', label: 'Política estricta (block-all)', policy: 'block-all', note: 'Una regla bloqueante incumplida detiene todo el conjunto: no se promueve ni se publica nada.' },
];

export interface Chapter {
  readonly id: number;
  readonly title: string;
  /** `pending`: declarado en la especificación y todavía en preparación. No se puede abrir ni se presenta como terminado. */
  readonly status: 'available' | 'pending';
  /** Objetivo observable (verbo que se puede comprobar en el simulador). */
  readonly objective: string;
  readonly guide?: string;
  readonly intro?: string;
  /** Variantes del capítulo (la primera es la que abre). */
  readonly variantIds?: readonly ChapterVariant['id'][];
  /** Nodo del diagrama que se expande al abrir el capítulo. */
  readonly node?: NodeId;
  /** Capas de las operaciones que componen el tramo del capítulo (se destaca en la línea de progreso). */
  readonly segment?: readonly LayerId[];
  readonly notes?: readonly string[];
}

/** Los 16 capítulos del simulador. Los cinco primeros están completos; el resto se anuncia como «en preparación». */
export const CHAPTERS: readonly Chapter[] = [
  {
    id: 1, title: 'Fundamentos', status: 'available', node: undefined,
    objective: 'Describir la responsabilidad de cada capa de la Arquitectura Medallion (Medallion Architecture) y comprobar qué registros avanzan y cuáles no.',
    guide: '¿Qué le pasa a cada uno de los ocho registros de ventas desde la fuente hasta el consumo?',
    intro: 'Una empresa ficticia de comercio electrónico (cifras en COP, datos sintéticos) recibe ocho ventas de dos fuentes. La Arquitectura Medallion refina los datos por capas: Bronze conserva el origen, Silver valida y estandariza, Gold agrega y publica un producto de datos (Data Product). Recorra la ejecución operación por operación.',
    variantIds: ['base', 'strict'],
    notes: [
      'Abra con el diagrama completo y pida predecir cuántos registros llegarán a Gold antes de reproducir.',
      'Pulse Espacio para reproducir y detenga en el primer registro bloqueado: ¿en qué capa y por qué regla?',
      'Compare con la variante estricta (block-all): una sola regla bloqueante detiene todo el conjunto.',
    ],
  },
  {
    id: 2, title: 'Fuentes e ingestión', status: 'available', node: 'ingest', segment: ['ingest'],
    objective: 'Distinguir ingerir de validar: identificar el evento de ingestión (Ingestion Event) de cada registro y comprobar que la ingestión no rechaza datos sucios.',
    guide: '¿Qué hace la ingestión con un importe negativo o una fecha que no existe?',
    intro: 'Cinco fuentes heterogéneas entregan lotes mediante eventos de ingestión con identificador (EV-…). El contrato ingest→bronze solo exige que la carga útil traiga los campos del esquema: el contenido no se interpreta. Las recepciones, también las repetidas, quedan en el registro de recepciones (Receipt Log).',
    notes: [
      'Señale que R05 (importe «-5.000») y R06 (fecha «31/11/2026») se ingieren sin objeción.',
      'Contraste con el capítulo 4: la validación ocurre después, en Silver.',
      'Pregunte qué identifica a un evento y por qué esa clave sirve para la idempotencia (capítulo 11).',
    ],
  },
  {
    id: 3, title: 'Bronze', status: 'available', node: 'bronze', segment: ['ingest'],
    objective: 'Comprobar que la capa Bronze conserva el texto de origen y solo agrega: comparar el valor original de un registro con lo que se calculará después.',
    guide: '¿Por qué Bronze guarda «100.000» como texto y no como número?',
    intro: 'Bronze es el archivo fiel del origen: la fila se guarda tal como llegó, con su fuente, lote, evento y fecha de ingestión. Es solo de agregación (append-only): ninguna operación posterior modifica ni elimina una fila de Bronze, lo que permite reconstruir cualquier producto con nuevas reglas.',
    notes: [
      'Seleccione R06 y lea su fecha original: sigue siendo «31/11/2026» aunque Silver la rechace.',
      'Subraye que Bronze conserva el duplicado R03: el origen no se “limpia”.',
      'Relacione con el reprocesamiento (capítulo 10, en preparación): Bronze es la base para recalcular.',
    ],
  },
  {
    id: 4, title: 'Silver', status: 'available', node: 'silver', segment: ['silver'],
    objective: 'Explicar qué garantías introduce Silver: aplicar reglas, estandarizar, deduplicar y enviar a cuarentena (Quarantine), y reconciliar 8 originales = 4 aceptados + 3 rechazados + 1 duplicado.',
    guide: '¿Qué registros pasan a Silver, cuáles se rechazan y por qué regla?',
    intro: 'Silver aplica el contrato bronze→silver: normaliza importes, fechas y ciudades, deduplica por clave de negocio (gana ecommerce sobre stores), valida la referencia al catálogo y envía a cuarentena lo que incumple. Cada registro conserva su regla, su versión y su linaje hasta Bronze.',
    notes: [
      'Reproduzca paso a paso y pida anticipar el resultado de cada validación.',
      'R03 es un duplicado excedente de R02 (T002): es válido pero redundante, por eso no cuenta dos veces.',
      'Cierre con la conservación: 8 = 4 + 3 + 1.',
    ],
  },
  {
    id: 5, title: 'Gold', status: 'available', node: 'gold', segment: ['gold', 'publish'],
    objective: 'Rastrear un indicador de Gold hasta sus registros originales y reconciliar el total (280.000) con la suma de los importes aceptados.',
    guide: '¿De qué registros sale el total de Gold y cuándo queda disponible para el consumo?',
    intro: 'Gold agrega solo las filas aceptadas de Silver en un producto de datos: ventas_por_ciudad (agregado) y ventas_detalle (restringido). El resultado se calcula como candidato y se publica de forma atómica solo si el gate gold→consumo lo autoriza; cada fila lista los registros que contribuyen.',
    variantIds: ['base', 'strict'],
    notes: [
      'Seleccione un registro aceptado y siga su linaje: Bronze → Silver → Gold.',
      'Compare 280.000 con la suma de todos los importes recibidos (445.000): la diferencia son los registros bloqueados.',
      'Con la variante estricta, Gold no se calcula y los indicadores quedan «no disponibles», nunca en cero.',
    ],
  },
  { id: 6, title: 'Contratos de datos', status: 'pending', objective: 'Leer y comparar los contratos entre capas (Data Contract): esquema, reglas, umbrales y condiciones de promoción.' },
  { id: 7, title: 'Quality Gates y promoción', status: 'pending', objective: 'Comparar las políticas de promoción (Promotion) de un Quality Gate y predecir qué registros avanzan con cada una.' },
  { id: 8, title: 'Cuarentena y reglas de calidad', status: 'pending', objective: 'Gestionar la cuarentena: motivo, responsable, historial y cierre de un incumplimiento sin borrarlo.' },
  { id: 9, title: 'Versionado y manifiestos', status: 'pending', objective: 'Consultar una versión publicada (Time Travel) y leer su manifiesto de publicación.' },
  { id: 10, title: 'Reprocesamiento desde Bronze', status: 'pending', objective: 'Reconstruir un producto desde Bronze (Reprocessing) con nueva evidencia y justificar por qué cambia la cifra sin alterar la versión anterior.' },
  { id: 11, title: 'Ingestión incremental e idempotencia', status: 'pending', objective: 'Demostrar que reentregar un evento no altera Silver ni Gold (Idempotency) y qué protecciones lo garantizan.' },
  { id: 12, title: 'Publicación atómica y fallos', status: 'pending', objective: 'Provocar un fallo de publicación y comprobar que la versión vigente permanece intacta y que el reintento reanuda desde un checkpoint.' },
  { id: 13, title: 'Evolución de esquema', status: 'pending', objective: 'Evaluar si un cambio de esquema (Schema Evolution) es compatible con el contrato y con sus consumidores.' },
  { id: 14, title: 'Linaje entre capas', status: 'pending', objective: 'Rastrear un indicador hasta sus registros, reglas y versiones en el grafo de linaje.' },
  { id: 15, title: 'Gobernanza y acceso por capa', status: 'pending', objective: 'Asignar roles, clasificación y minimización de datos a cada capa y verificar quién puede leer qué.' },
  { id: 16, title: 'Laboratorio de arquitectura', status: 'pending', objective: 'Diseñar un pipeline con semilla propia, predecir su resultado y compararlo con el motor.' },
];

export const AVAILABLE_CHAPTERS: readonly Chapter[] = CHAPTERS.filter((c) => c.status === 'available');
export const chapterById = (id: number): Chapter => CHAPTERS.find((c) => c.id === id) ?? CHAPTERS[0];
export const isAvailableChapter = (id: number): boolean => CHAPTERS.some((c) => c.id === id && c.status === 'available');
export const variantsOf = (c: Chapter): readonly ChapterVariant[] => (c.variantIds ?? ['base']).map((id) => VARIANTS.find((v) => v.id === id)!);
export const variantOf = (c: Chapter, id: string | null): ChapterVariant => variantsOf(c).find((v) => v.id === id) ?? variantsOf(c)[0];

/** Etiqueta de un capítulo en el selector: los pendientes se rotulan «en preparación». */
export const chapterOptionLabel = (c: Chapter): string => `Cap. ${c.id} · ${c.title}${c.status === 'pending' ? ' (en preparación)' : ''}`;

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
    { id: 'schema', label: 'esquema', detail: 'Contrato ingest→bronze: la carga trae los campos del esquema', kinds: ['ingest-event'] },
    { id: 'idem', label: 'idempotencia', detail: 'Un eventId ya persistido no se vuelve a escribir' },
    { id: 'receipts', label: 'recepciones', detail: 'Registro de todas las recepciones, también las repetidas y fallidas', kinds: ['ingest-event'] },
  ],
  bronze: [
    { id: 'append', label: 'solo agregar', detail: 'Append-only: nada se modifica ni se borra', kinds: ['ingest-event'] },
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
