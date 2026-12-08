/**
 * Tipos del dominio de Arquitectura Medallion (contrato normativo: docs/medallion/especificacion.md §5).
 * Todo es de solo lectura: el motor devuelve estados nuevos y nunca muta los anteriores.
 */

export type SourceId = 'ecommerce' | 'stores' | 'crm' | 'billing' | 'aux';
export type SourceFormat = 'JSON' | 'CSV' | 'SQL' | 'API';
export type DatasetId = 'bronze.ventas_raw' | 'bronze.clientes_raw' | 'bronze.correcciones';
export type LayerId = 'ingest' | 'bronze' | 'silver' | 'gold' | 'publish';
export type ProductId = 'ventas_por_ciudad' | 'ventas_detalle';
export type PromotionPolicy = 'reject-affected' | 'block-all' | 'allow-warnings' | 'require-review' | 'authorized-exception';
export type Severity = 'blocking' | 'error' | 'warning';
export type SilverWriteMode = 'merge' | 'append';
export type Classification = 'public' | 'internal' | 'restricted';
/** Política de escritura de un Backfill: reemplazar la partición reprocesada o fusionar por clave de negocio. */
export type WritePolicy = 'replace-partition' | 'merge';
export const WRITE_POLICIES: readonly WritePolicy[] = ['replace-partition', 'merge'];

/** Enumerados cerrados de configuración externa (se comparan sin normalizar: sin `trim` ni cambio de mayúsculas). */
export const PROMOTION_POLICIES: readonly PromotionPolicy[] = ['reject-affected', 'block-all', 'allow-warnings', 'require-review', 'authorized-exception'];
export const SILVER_WRITE_MODES: readonly SilverWriteMode[] = ['merge', 'append'];
export const SOURCE_IDS: readonly SourceId[] = ['ecommerce', 'stores', 'crm', 'billing', 'aux'];
export const DATASET_IDS: readonly DatasetId[] = ['bronze.ventas_raw', 'bronze.clientes_raw', 'bronze.correcciones'];

// ---------------------------------------------------------------------------------------------------------------
// Origen e ingestión
// ---------------------------------------------------------------------------------------------------------------

/** Valor de origen: siempre texto (el formato de origen se conserva en Bronze). */
export interface SourceRecord {
  readonly recordId: string;
  readonly sourceId: SourceId;
  readonly format: SourceFormat;
  readonly payload: Readonly<Record<string, string>>;
}

export type IngestOutcome = 'persisted' | 'duplicate-delivery' | 'transport-error' | 'parse-error' | 'technical-reject';

/**
 * Fila rechazada técnicamente por la ingestión. `record-id-conflict` (N3): su `recordId` ya existe en Bronze (o antes en la misma entrega) con otro payload;
 * Bronze es append-only y conserva la fila original. `source-mismatch` (D3-b): el `sourceId` de la fila no coincide con el de su entrega, así que no
 * acredita la recepción de la fuente de la entrega. En ambos casos la fila no entra a Bronze y deja esta evidencia en la recepción.
 */
export interface RecordRejection {
  readonly recordId: string;
  readonly code: 'record-id-conflict' | 'source-mismatch';
  /** Fila de Bronze (la original) con la que choca; solo en `record-id-conflict`. */
  readonly existingRowId?: string;
  readonly detail: string;
}

export interface IngestionEvent {
  readonly eventId: string;
  readonly sourceId: SourceId;
  readonly batchId: string;
  readonly dataset: DatasetId;
  /** Número de intento de recepción de este eventId (1 = primera entrega). */
  readonly attempt: number;
  /** Tick (minutos desde 2026-12-01T00:00). */
  readonly receivedAt: number;
  readonly recordIds: readonly string[];
  readonly outcome: IngestOutcome;
  readonly detail: string;
  /** Filas de la entrega rechazadas técnicamente (`record-id-conflict` o `source-mismatch`); ausente si no hubo ninguna. Si todas se rechazan, `outcome` es `technical-reject`. */
  readonly rejectedRecords?: readonly RecordRejection[];
  /** R4-07: catálogos o correcciones ya existentes que esta recepción repitió y que NO se volvieron a aplicar (p. ej. «catálogo cat-v1»). */
  readonly ignored?: readonly string[];
}

/** Registro de recepciones: todas las recepciones, incluidas las repetidas y las fallidas. */
export type ReceiptLog = readonly IngestionEvent[];

/** Entrega al sistema: lo que una fuente envía en un evento de ingestión. */
export interface Delivery {
  readonly eventId: string;
  readonly sourceId: SourceId;
  readonly batchId: string;
  readonly dataset: DatasetId;
  readonly receivedAt: number;
  readonly records: readonly SourceRecord[];
  /** Fallo de transporte o rechazo técnico simulado de toda la entrega. */
  readonly failure?: 'transport-error' | 'technical-reject';
}

export interface BronzeRow {
  readonly rowId: string;
  readonly recordId: string;
  readonly dataset: DatasetId;
  readonly eventId: string;
  readonly batchId: string;
  readonly sourceId: SourceId;
  readonly format: SourceFormat;
  readonly payload: Readonly<Record<string, string>>;
  readonly ingestedAt: number;
  readonly schemaVersion: string;
  /** Presente si una eliminación controlada retiró atributos restringidos: conserva el hash del payload original. */
  readonly redaction?: { readonly attributes: readonly string[]; readonly payloadHash: string; readonly actionId: string };
}

export interface BronzeVersion {
  readonly version: number;
  /** Bronze es append-only: una versión es un prefijo de las filas. */
  readonly rowCount: number;
  readonly receiptCount: number;
  readonly takenAt: number;
}

export interface CatalogRow {
  readonly customerId: string;
  readonly cityRaw: string;
  /** Atributos ficticios restringidos del CRM (clasificación `restricted`); Silver los descarta (minimización). */
  readonly email?: string;
  readonly documento?: string;
}
export interface CatalogVersion {
  readonly version: string;
  readonly rows: readonly CatalogRow[];
  readonly publishedAt: number;
}

export interface Correction {
  readonly correctionId: string;
  readonly targetRecordId: string;
  readonly field: 'fecha' | 'importe' | 'cliente';
  readonly value: string;
  readonly evidence: string;
  readonly authorizedBy: string;
  readonly eventId: string;
}

// ---------------------------------------------------------------------------------------------------------------
// Reglas, contratos y comprobaciones
// ---------------------------------------------------------------------------------------------------------------

export const RULE_KINDS = [
  'required', 'parse-amount', 'non-negative', 'amount-range', 'strict-date', 'normalize-city', 'referential', 'dedupe-business-key', 'amount-min',
] as const;
export type RuleKind = (typeof RULE_KINDS)[number];

export interface RuleDef {
  readonly id: string;
  readonly version: string;
  readonly kind: RuleKind;
  readonly field?: string;
  readonly severity: Severity;
  readonly params: Readonly<Record<string, string | number | boolean>>;
}

export interface RuleSet {
  readonly version: string;
  readonly rules: readonly RuleDef[];
}

export type CheckStatus = 'pass' | 'fail' | 'not-applicable' | 'insufficient-evidence' | 'technical-error' | 'pending';

export interface CheckResult {
  readonly checkId: string;
  readonly ruleId: string;
  readonly ruleVersion: string;
  readonly recordId?: string;
  readonly field?: string;
  readonly observed: string | null;
  readonly expected: string;
  readonly severity: Severity;
  readonly status: CheckStatus;
  /** Referencia a la excepción autorizada que dejó pasar el registro (nunca borra el `fail`). */
  readonly exceptionRef?: string;
}

export type FieldType = 'string' | 'integer' | 'date' | 'boolean';
export interface FieldSpec {
  readonly name: string;
  readonly type: FieldType;
  readonly required: boolean;
  readonly nullable?: boolean;
  readonly pattern?: string;
}

export type ConditionType = 'technical-contract' | 'business-rule' | 'quality-expectation' | 'sla' | 'acceptance';
export const CONDITION_CHECKS = [
  'catalog-evidence', 'min-rows', 'conservation', 'max-reject-rate', 'reconciliation', 'schema-valid', 'min-coverage', 'source-coverage', 'classification',
] as const;
export type ConditionCheckKind = (typeof CONDITION_CHECKS)[number];
/** Comprobaciones parametrizadas por un umbral del contrato: sin `threshold` no hay criterio (R2-13). */
export const THRESHOLD_CHECKS: readonly ConditionCheckKind[] = ['min-rows', 'max-reject-rate', 'min-coverage', 'source-coverage'];

export interface Condition {
  readonly id: string;
  readonly type: ConditionType;
  readonly severity: Severity;
  readonly description: string;
  readonly check: ConditionCheckKind;
  /** Nombre del umbral del contrato que parametriza la comprobación (si aplica). */
  readonly threshold?: string;
}

export type GateId = 'ingest→bronze' | 'bronze→silver' | 'silver→gold' | 'gold→consumo';

export interface DataContract {
  readonly id: string;
  readonly version: string;
  readonly gate: GateId;
  readonly producer: string;
  readonly consumer: string;
  readonly owner: string;
  readonly dataset: string;
  readonly schema: readonly FieldSpec[];
  readonly keys: readonly string[];
  /** Referencias a reglas (id) que el contrato exige. */
  readonly rules: readonly string[];
  readonly thresholds: Readonly<Record<string, number>>;
  readonly validFrom: string;
  readonly validTo?: string;
  readonly frequency: string;
  readonly compatibility: 'backward' | 'forward' | 'full' | 'none';
  readonly classification: Classification;
  readonly treatment: string;
  readonly promotionCondition: readonly Condition[];
  readonly publicationCondition: readonly Condition[];
}

export interface ConfigError {
  readonly code: 'not-an-object' | 'missing-field' | 'invalid-type' | 'invalid-value' | 'duplicate-id' | 'unknown-kind' | 'unknown-reference';
  readonly path: string;
  readonly message: string;
}

export type Validated<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly errors: readonly ConfigError[] };

// ---------------------------------------------------------------------------------------------------------------
// Gates
// ---------------------------------------------------------------------------------------------------------------

/** Concesión explícita de excepción: exceptúa un par (registro, regla) de un gate concreto; sin registro, una condición de conjunto. */
export interface ExceptionGrant {
  readonly grantId: string;
  readonly gate: GateId;
  readonly ruleId: string;
  readonly recordId?: string;
  readonly authorizedBy: string;
  readonly reason: string;
  /** Tick hasta el que la concesión está vigente (inclusive); sin valor, no caduca. */
  readonly expires?: number;
}

export type GateOutcome = 'authorized' | 'partial' | 'blocked' | 'review-required';

export interface GateDecision {
  readonly gate: GateId;
  readonly policy: PromotionPolicy;
  readonly checks: readonly CheckResult[];
  readonly decision: GateOutcome;
  readonly promoted: readonly string[];
  readonly held: readonly string[];
  /** Registros promovidos con incumplimientos por excepción autorizada (rotulados como excepción, no como válidos). */
  readonly exceptions: readonly string[];
  readonly reasons: readonly string[];
}

// ---------------------------------------------------------------------------------------------------------------
// Silver, cuarentena
// ---------------------------------------------------------------------------------------------------------------

export interface SilverRow {
  /** Identificador único de la fila Silver (derivado de la fila Bronze). */
  readonly silverRowId: string;
  readonly txnId: string;
  readonly recordId: string;
  readonly customerId: string;
  readonly amountCop: number;
  /** ISO aaaa-mm-dd; `null` solo en filas promovidas por excepción con fecha inválida. */
  readonly saleDate: string | null;
  readonly city: string;
  readonly cityRaw: string | null;
  readonly appliedRules: readonly string[];
  readonly correctionIds: readonly string[];
  readonly sourceRowIds: readonly string[];
  /** Seudónimo determinista del cliente (seudonimización SIMULADA, no anonimización). `customerId` queda como clave interna de integración. */
  readonly customerToken?: string;
  /** Columna opcional `canal` propagada desde Bronze (I14). */
  readonly canal?: string;
  /** Presente solo si la fila avanzó por una excepción autorizada. */
  readonly exceptionRef?: string;
}

export type QuarantineCategory = 'rejected' | 'duplicate-excess';
export interface QuarantineViolation {
  readonly ruleId: string;
  readonly ruleVersion: string;
  readonly field: string;
  readonly observed: string | null;
  readonly expected: string;
  readonly severity: Severity;
  readonly status: CheckStatus;
}
export interface QuarantineHistory { readonly runId: string; readonly at: number; readonly event: string; readonly note: string }
export interface QuarantineEntry {
  readonly entryId: string;
  readonly recordId: string;
  readonly rowId: string;
  readonly sourceId: SourceId;
  readonly category: QuarantineCategory;
  readonly ruleId: string;
  readonly ruleVersion: string;
  readonly field: string;
  readonly observed: string | null;
  readonly expected: string;
  readonly severity: Severity;
  readonly reason: string;
  /** R2-15: TODAS las reglas incumplidas por el registro (la entrada se identifica con la más grave: `ruleId`). Una entrada de duplicado excedente lista la deduplicación. */
  readonly violations: readonly QuarantineViolation[];
  /** recordId del registro ganador (solo en duplicados excedentes). */
  readonly duplicateOf?: string;
  /**
   * `open`: incumple y sigue retenido. `resolved`: ya no incumple (corrección o evidencia nueva). `excepted` (R2-05): el registro AVANZÓ por una excepción
   * autorizada y el incumplimiento sigue vigente (conserva el `fail` original); no se resuelve, solo se exceptúa.
   */
  readonly status: 'open' | 'resolved' | 'excepted';
  /** R2-05: concesión (`grantId`) que dejó avanzar al registro; presente solo con `status === 'excepted'`. */
  readonly exceptionRef?: string;
  readonly owner: string;
  readonly history: readonly QuarantineHistory[];
}

export interface SilverVersion {
  readonly version: number;
  readonly runId: string;
  readonly bronzeVersion: number;
  readonly catalogVersion: string | null;
  readonly rulesVersion: string;
  readonly policy: PromotionPolicy;
  readonly writeMode: SilverWriteMode;
  readonly rows: readonly SilverRow[];
  readonly quarantine: readonly QuarantineEntry[];
  readonly checks: readonly CheckResult[];
  readonly gate: GateDecision;
  /** Registros de Bronze (ventas) evaluados en esta versión. */
  readonly originals: number;
  /** Registros válidos retenidos por una decisión de gate (bloqueo, revisión). */
  readonly heldValid: number;
  readonly processedRowIds: readonly string[];
  /** Presente solo en versiones producidas por un Backfill. */
  readonly backfill?: BackfillInfo;
  /** N1 (VB-13): duplicados de negocio entre lotes que este Silver conserva (solo APPEND; ausente = ninguno). Evidencia de estado: la reemite toda ejecución que use este Silver. */
  readonly crossBatchDuplicates?: readonly CrossBatchDuplicate[];
  readonly purged: boolean;
  readonly contentKey: string;
  /** R2-12: versión de cada regla con la que se produjo este Silver (incluye las que no emiten comprobaciones, como la deduplicación). Ausente en versiones anteriores. */
  readonly ruleVersions?: readonly { readonly ruleId: string; readonly version: string }[];
}

// ---------------------------------------------------------------------------------------------------------------
// Gold
// ---------------------------------------------------------------------------------------------------------------

export type PublicationState = 'computed' | 'candidate' | 'published' | 'blocked' | 'failed' | 'superseded';

export interface GoldCityRow {
  readonly kind: 'city';
  readonly city: string;
  readonly transactions: number;
  readonly total: number;
  readonly contributingRecordIds: readonly string[];
  readonly contributingSilverRowIds: readonly string[];
}
export interface GoldDetailRow {
  readonly kind: 'detail';
  readonly txnId: string;
  readonly recordId: string;
  readonly silverRowId: string;
  /** Obsoleto desde D.1: el detalle expone `customerToken`; el identificador de cliente ya no se publica. */
  readonly customerId?: string;
  /** Seudónimo del cliente (seudonimización simulada). */
  readonly customerToken?: string;
  readonly city: string;
  readonly amountCop: number;
  readonly saleDate: string | null;
}
export type GoldRow = GoldCityRow | GoldDetailRow;

export type IndicatorId = 'transacciones' | 'total' | 'promedio';
export interface Indicator {
  readonly id: IndicatorId;
  /** `null` = no calculable o no publicado; nunca 0 ni NaN. */
  readonly value: number | null;
  readonly reason?: string;
  readonly contributingRecordIds: readonly string[];
  /** Cuántos de los registros contribuyentes avanzaron por una excepción autorizada. */
  readonly exceptedContributors?: number;
}
/** Resumen derivado (no es una fila de ciudad). */
export interface GoldSummary {
  readonly transactions: number | null;
  readonly total: number | null;
  readonly average: number | null;
}

export interface Manifest {
  readonly productVersion: number;
  readonly runId: string;
  readonly silverVersion: number;
  readonly bronzeVersion: number;
  readonly catalogVersion: string | null;
  readonly rulesVersion: string;
  readonly contractVersions: Readonly<Record<string, string>>;
  readonly contributingRecordIds: readonly string[];
  readonly publishedAt: number | null;
  /** Tiempos separados: del dato, de ingestión, de procesamiento y de publicación (D.4). */
  readonly times?: ManifestTimes;
  /** Versiones de dataset separadas de las versiones de contrato (D.4). */
  readonly datasetVersions?: { readonly bronze: number; readonly catalog: string | null; readonly silver: number };
  /** Si la versión se creó por restauración: de qué versión se copió. */
  readonly restoredFrom?: { readonly productId: ProductId; readonly version: number };
}
export interface ManifestTimes {
  /** Rango de fechas de venta (ISO) de los registros contribuyentes; `null` si no hay fechas. */
  readonly dataTime: { readonly from: string | null; readonly to: string | null };
  readonly ingestedAt: number | null;
  readonly processedAt: number;
  readonly publishedAt: number | null;
}
/** Cobertura declarada de un producto: qué fuentes y qué filas cubre; una versión incompleta se rotula, nunca se oculta. */
export interface Completeness {
  /** Completitud de FUENTES y de Bronze: todas las fuentes esperadas entregaron y Silver cubre todo Bronze (`sourcesComplete && notCovered === 0`). No dice nada de la calidad de los registros: ver `recordCoverage`. */
  readonly complete: boolean;
  readonly scope: 'full' | 'backfill';
  /** Fuentes esperadas: las declaradas para las ventas (o las de la petición) más las que de hecho enviaron ventas; nunca solo las observadas (R2-01). */
  readonly expectedSources: readonly SourceId[];
  /** D2: fuentes declaradas por contrato que la petición (`expectedSources`) excluyó de lo esperado, por declaración del llamador; ausente si no hubo recorte. */
  readonly excludedSources?: readonly SourceId[];
  /** Fuentes esperadas sin entrega completa: sin filas persistidas en Bronze, o con algún evento sin persistir. */
  readonly missingSources: readonly SourceId[];
  /** Subconjunto de `missingSources` sin ninguna fila persistida y sin un fallo comprobado: sin ninguna recepción, con todas sus filas rechazadas técnicamente o con una entrega vacía (ausencia de evidencia, no un fallo comprobado). */
  readonly noReceiptSources: readonly SourceId[];
  readonly sourceCoverage: number | null;
  /** R2-09: completitud de fuentes por sí sola (separada de la cobertura de registros). */
  readonly sourcesComplete: boolean;
  /** R2-09: aceptados / originales de la versión de Silver (`null` si no hay originales). Un producto puede tener las fuentes completas y cubrir solo parte de los registros. */
  readonly recordCoverage: number | null;
  readonly acceptedRecords: number;
  readonly evaluatedRecords: number;
  /** R2-09: `true` si algún registro evaluado no llegó al producto (rechazado, duplicado o retenido). */
  readonly partialRecords: boolean;
  readonly reprocessed: number;
  readonly carriedOver: number;
  readonly notCovered: number;
  /** Rótulo de la completitud de fuentes y de Bronze. */
  readonly note: string;
  /** R2-09: rótulo de la cobertura de registros («4 de 8 registros evaluados llegan al producto»). */
  readonly recordNote: string;
}
export interface BackfillInfo {
  readonly interval: BackfillInterval;
  readonly writePolicy: WritePolicy;
  readonly baseSilverVersion: number | null;
  readonly reprocessedRecordIds: readonly string[];
  readonly staleKeptRecordIds: readonly string[];
}

/**
 * R2-10: una decisión `require-review` deja el candidato inspeccionable y con responsable. LIMITACIÓN DECLARADA: el motor no modela un flujo de
 * aprobación; la revisión queda `pending` hasta que una ejecución posterior (con los datos o políticas corregidos) publique.
 */
export interface ReviewInfo {
  readonly status: 'pending';
  readonly responsible: string;
  readonly gate: GateId;
  readonly reason: string;
  /** Registros que conforman el candidato retenido (o, en bronze→silver, los registros retenidos por el gate). */
  readonly candidateRecordIds: readonly string[];
  readonly limitation: string;
}

export interface ProductVersion {
  readonly productId: ProductId;
  readonly version: number;
  readonly rows: readonly GoldRow[];
  readonly summary: GoldSummary | null;
  readonly indicators: readonly Indicator[];
  /** Aceptados / originales de la versión de Silver. `null` si no se calculó. */
  readonly coverage: number | null;
  readonly qualityStatus: 'ok' | 'warnings' | 'with-exceptions' | 'blocked' | 'failed';
  readonly publication: PublicationState;
  readonly manifest: Manifest;
  readonly purged: boolean;
  readonly contentKey: string;
  /** Cobertura declarada (D.4). Ausente en versiones anteriores al Incremento D. */
  readonly completeness?: Completeness;
  /** R2-10: presente cuando un gate pidió revisión humana. */
  readonly review?: ReviewInfo;
}

export interface DataProduct {
  readonly id: ProductId;
  readonly purpose: string;
  readonly owner: string;
  readonly contract: string;
  readonly consumers: readonly string[];
  readonly limitations: readonly string[];
}

// ---------------------------------------------------------------------------------------------------------------
// Operaciones, ejecuciones y estado
// ---------------------------------------------------------------------------------------------------------------

export type RecordLocation = 'bronze' | 'silver' | 'quarantine' | 'held' | 'gold';
export type CounterKey = 'received' | 'persisted' | 'accepted' | 'rejected' | 'duplicates' | 'goldRows' | 'published';
export type Counters = Readonly<Record<CounterKey, number>>;
export type OperationValue = Readonly<Record<string, string | number | boolean | null>>;

export type OperationKind =
  | 'ingest-event' | 'apply-correction' | 'dedupe' | 'validate' | 'promote-silver' | 'quarantine' | 'gate-decision'
  | 'aggregate' | 'compute-indicator' | 'build-detail' | 'publish' | 'publish-failed' | 'resume-checkpoint' | 'noop';

export interface OperationEffect {
  readonly recordIds: readonly string[];
  readonly location: RecordLocation | null;
  readonly counters: Readonly<Partial<Record<CounterKey, number>>>;
}

export interface Operation {
  readonly opId: string;
  readonly layer: LayerId;
  readonly kind: OperationKind;
  readonly input: OperationValue;
  readonly output: OperationValue;
  readonly ruleId?: string;
  readonly ruleVersion?: string;
  readonly result: string;
  readonly evidence: string;
  readonly state: 'applied' | 'held' | 'blocked' | 'failed' | 'skipped';
  readonly lineage: { readonly from: readonly string[]; readonly to: readonly string[] };
  readonly effect: OperationEffect;
}

/** Operación aún sin identificador (lo asigna la ejecución al ordenar). */
export type DraftOperation = Omit<Operation, 'opId'>;

export interface Checkpoint {
  readonly runId: string;
  readonly layer: 'bronze' | 'silver' | 'gold' | 'publish';
  /** Versión producida por la capa (bronze: nº de versión; silver/gold: nº de versión; publish: versión publicada). */
  readonly version: number;
  readonly at: number;
  readonly valid: boolean;
  /** Huella determinista de la configuración con la que se produjo el checkpoint (ver `configFingerprint`). */
  readonly configFingerprint?: string;
}

export type RunKind = 'initial' | 'reprocess' | 'incremental' | 'retry' | 'backfill';
export const RUN_KINDS: readonly RunKind[] = ['initial', 'reprocess', 'incremental', 'retry', 'backfill'];
/** Intervalo de un Backfill: lotes concretos o un rango de fechas de venta (aaaa-mm-dd, inclusive). Nunca ambos. */
export interface BackfillInterval {
  readonly batches?: readonly string[];
  readonly from?: string;
  readonly to?: string;
}
export type RunOutcome = 'published' | 'unchanged' | 'blocked' | 'review-required' | 'failed';

export interface RunRequest {
  readonly kind: RunKind;
  readonly deliveries?: readonly Delivery[];
  /** Versión de catálogo a usar; por defecto la última ingerida. */
  readonly catalogVersion?: string;
  readonly policy?: PromotionPolicy;
  /** Conjunto de reglas (se valida como datos; nunca se ejecuta código). */
  readonly rules?: unknown;
  /** Contratos (se validan como datos). */
  readonly contracts?: unknown;
  /** Ingestión idempotente por eventId (por defecto true). */
  readonly idempotentIngest?: boolean;
  /** Modo de escritura de Silver (por defecto 'merge'). */
  readonly silverWriteMode?: SilverWriteMode;
  /** Aplicar las correcciones ingeridas (por defecto true). */
  readonly applyCorrections?: boolean;
  /** Simula un error al escribir/publicar Gold (I12). */
  readonly failPublish?: boolean;
  /** Error técnico en una operación de Silver (I10): la ejecución falla con el checkpoint de Bronze válido. */
  readonly failOperation?: 'normalize';
  /** Fallo de escritura de Silver (I11): el Silver anterior y la publicación vigente quedan intactos. */
  readonly failSilverWrite?: boolean;
  /** Checkpoint perdido o inconsistente (I13): se descarta y se reprocesa desde Bronze. */
  readonly checkpointFault?: 'lost' | 'inconsistent';
  /** Backfill: intervalo reprocesado (obligatorio con kind 'backfill'; también lo admite 'retry' para reintentar un Backfill). */
  readonly interval?: BackfillInterval;
  /** Versión del conjunto de reglas a usar (si no se pasan `rules`): 'rules-v1' | 'rules-v2'. */
  readonly rulesVersion?: string;
  /** Versión del conjunto de contratos a usar (si no se pasan `contracts`): '1.0' | '2.0'. */
  readonly contractVersion?: string;
  /** Política de escritura del Backfill (por defecto 'replace-partition'). */
  readonly writePolicy?: WritePolicy;
  /** Productos que recalcula un Backfill (por defecto, todos). */
  readonly products?: readonly ProductId[];
  /** Columnas expuestas por producto (por defecto las del catálogo de gobernanza); lo evalúa GC-CLASIFICACION. */
  readonly productColumns?: Readonly<Partial<Record<ProductId, readonly string[]>>>;
  /** Confirma publicar una versión incompleta sobre una publicación completa (nunca ocurre en silencio). */
  readonly confirmPartial?: boolean;
  /**
   * Fuentes de ventas que el experimento declara como esperadas (R2-01). Por defecto, las que `SOURCES` declara para `bronze.ventas_raw`. En ambos casos
   * se suman las que de hecho enviaron ventas: lo observado nunca REDUCE lo esperado.
   */
  readonly expectedSources?: readonly SourceId[];
  /** Incidentes del catálogo aplicados a la petición (informativo; los registra `applyIncident`). */
  readonly incidents?: readonly string[];
  /** Concesiones de excepción (se validan como dato); solo las usa la política authorized-exception. */
  readonly exceptions?: unknown;
  readonly at?: number;
}

/**
 * Duplicado de negocio entre lotes (VB-13): en `append` con base, la deduplicación solo ve el delta; este par documenta el registro del delta
 * y el de la base que comparten clave de negocio y que NO se deduplicaron entre sí (en `merge` sí se deduplican).
 */
export interface CrossBatchDuplicate {
  readonly txn: string;
  readonly recordId: string; readonly rowId: string; readonly eventId: string; readonly batchId: string;
  readonly baseRecordId: string; readonly baseRowId: string; readonly baseEventId: string; readonly baseBatchId: string;
  /** Regla de deduplicación que no se aplicó entre lotes. */
  readonly ruleId: string; readonly ruleVersion: string;
}

export interface RunIncident {
  readonly code: string;
  readonly layer: LayerId;
  readonly message: string;
  /** `warning`: evidencia que no cambia el resultado ni el gate. Ausente = incidente (comportamiento histórico). */
  readonly severity?: 'warning';
  readonly recordIds?: readonly string[];
  readonly ruleId?: string;
  readonly ruleVersion?: string;
  readonly reason?: string;
  readonly crossBatchDuplicates?: readonly CrossBatchDuplicate[];
}

export interface PipelineRun {
  readonly runId: string;
  readonly kind: RunKind;
  readonly request: RunRequest;
  readonly at: number;
  readonly operations: readonly Operation[];
  readonly checkpoints: readonly Checkpoint[];
  readonly outcome: RunOutcome;
  readonly incidents: readonly RunIncident[];
  readonly gates: readonly GateDecision[];
  readonly bronzeVersion: number | null;
  readonly silverVersion: number | null;
  readonly goldVersions: Readonly<Partial<Record<ProductId, number>>>;
  readonly publishedVersion?: number;
  readonly configErrors?: readonly ConfigError[];
  /** Huella de configuración de la ejecución (Bronze consumido, catálogo, reglas, contratos, política, concesiones vigentes, modo de escritura). */
  readonly configFingerprint?: string;
  /** Huella por componente: permite explicar qué difiere entre dos ejecuciones. */
  readonly configParts?: Readonly<Record<string, string>>;
}

export interface RetentionPolicy { readonly keepLast: number | null }

/** Acción de gobernanza registrada (nunca silenciosa): eliminación controlada, purga, rollback o restauración. */
export interface LakeAction {
  readonly actionId: string;
  readonly kind: 'retention-delete-attributes' | 'retention-purge' | 'rollback' | 'restore';
  readonly at: number;
  readonly by: string;
  readonly reason: string;
  readonly layer: LayerId;
  readonly productId?: ProductId;
  readonly details: Readonly<Record<string, string | number | boolean | null>>;
  /** Evidencia conservada: identidad y hash del payload original (sin los atributos eliminados). */
  readonly evidence: readonly { readonly id: string; readonly hash?: string; readonly attributes?: readonly string[] }[];
}

export interface LakeState {
  readonly bronze: readonly BronzeRow[];
  readonly receipts: ReceiptLog;
  readonly catalogs: readonly CatalogVersion[];
  readonly corrections: readonly Correction[];
  readonly bronzeVersions: readonly BronzeVersion[];
  readonly silverVersions: readonly SilverVersion[];
  readonly goldVersions: readonly ProductVersion[];
  /** Versión publicada vigente por producto (`null` = ninguna). */
  readonly published: Readonly<Record<ProductId, number | null>>;
  /** Libro de cuarentena con historial: los incumplimientos se cierran, no se borran. */
  readonly quarantine: readonly QuarantineEntry[];
  readonly runs: readonly PipelineRun[];
  readonly checkpoints: readonly Checkpoint[];
  readonly retention: RetentionPolicy;
  readonly clock: number;
  /** Acciones de gobernanza registradas (D.1/D.4); ausente = ninguna. */
  readonly actions?: readonly LakeAction[];
}

/** Vista reconstruida de una ejecución tras aplicar `position` operaciones. */
export interface RunView {
  readonly position: number;
  readonly total: number;
  readonly locations: Readonly<Record<string, RecordLocation>>;
  readonly counters: Counters;
  readonly lastOperation: Operation | null;
}

// ---------------------------------------------------------------------------------------------------------------
// Linaje y métricas
// ---------------------------------------------------------------------------------------------------------------

export type LineageNodeKind =
  | 'bronze-record' | 'silver-row' | 'gold-row' | 'indicator' | 'rule' | 'transformation' | 'run' | 'version'
  /** R2-08: entrada del libro de cuarentena (rechazo o duplicado excedente) de una versión de Silver. */
  | 'quarantine-entry'
  /** R2-08: registro válido retenido por la decisión de un gate (no llegó a Silver ni a cuarentena). */
  | 'held'
  /** R2-12: acción de gobernanza que crea o cambia una versión publicada (restauración, rollback). */
  | 'action';
export interface LineageNode { readonly id: string; readonly kind: LineageNodeKind; readonly label: string }
export type LineageRelation =
  | 'derived-from' | 'aggregated-into' | 'validated-by' | 'transformed-by' | 'produced-by' | 'corrected-by' | 'duplicate-of' | 'version-of'
  /** R2-08: la entrada de cuarentena (o el registro retenido) va hacia la regla o condición que lo rechazó o retuvo. */
  | 'rejected-by'
  /** R2-12: versión de origen → acción de restauración. */
  | 'restored-from'
  /** R2-12: acción de rollback → versión a la que se movió el puntero. */
  | 'rolled-back-to';
/** Relaciones que NO aportan valor al resultado: se muestran como «relacionado» y quedan fuera de los contribuyentes y del impacto por defecto (R2-07/R2-08). */
export const RELATED_RELATIONS: readonly LineageRelation[] = ['duplicate-of', 'corrected-by', 'rejected-by', 'rolled-back-to'];
export interface LineageEdge {
  readonly from: string;
  readonly to: string;
  readonly relation: LineageRelation;
  readonly cardinality: '1:1' | '1:N' | 'N:1';
  /** `true` si la arista está respaldada por evidencia registrada; `false` si es una reconstrucción (p. ej. versión purgada). */
  readonly confirmed: boolean;
  /** `contributor`: aporta valor al resultado. `related`: relación informativa (duplicado, corrección, rechazo); se rotula «relacionado». */
  readonly role: 'contributor' | 'related';
}
export interface LineageGraph { readonly nodes: readonly LineageNode[]; readonly edges: readonly LineageEdge[] }

export interface Metric { readonly value: number | null; readonly reason?: string }
