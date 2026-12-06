/**
 * Modelo de dominio de ETL vs. ELT. Sin React, sin reloj y sin estado global: todo son datos y funciones puras.
 *
 * Identificadores que no deben confundirse:
 *  - `rid`: identificador del REGISTRO de origen (R01). Único por registro adquirido; nunca cambia.
 *  - `transaction_id`: CLAVE DE NEGOCIO (T001). Puede repetirse en registros distintos (duplicados).
 *  - `batchId`: LOTE en el que llegó el registro (un archivo o una respuesta).
 *  - `runId`: EJECUCIÓN del pipeline que lo procesó.
 *  - `sourceId`: FUENTE (sistema de origen).
 *  - `targetId`: identificador de la fila en el DESTINO analítico (V-0001).
 */

/** Valor de una celda. La ausencia del campo se representa con la ausencia de la clave, no con `null`. */
export type Value = string | number | null;
export type Cells = Readonly<Record<string, Value>>;

export type Strategy = 'etl' | 'elt';
export type SourceId = 'web' | 'pos' | 'crm' | 'api';
export type DataType = 'texto' | 'entero' | 'fecha' | 'nulo' | 'ausente';

/** Campos del esquema canónico de una transacción. */
export const CANONICAL = ['transaction_id', 'customer_id', 'amount', 'date'] as const;
export type CanonicalField = (typeof CANONICAL)[number];

export interface SourceRecord {
  rid: string;
  /** Campos tal como llegan, con los nombres de la fuente. */
  native: Cells;
}

/** Lote adquirido de una fuente transaccional. */
export interface SourceBatch {
  sourceId: 'web' | 'pos';
  format: 'JSON' | 'CSV';
  batchId: string;
  /** Total de control declarado por la fuente (pie del archivo o cabecera de la respuesta). */
  declared: number;
  /** Nombre nativo esperado de cada campo canónico: es el contrato de esquema con la fuente. */
  fieldMap: Readonly<Record<CanonicalField, string>>;
  /** Alias aceptados por el registro de esquemas cuando la política es «adaptar». */
  aliases?: Readonly<Record<string, CanonicalField>>;
  records: readonly SourceRecord[];
}

/** Fila del catálogo maestro de clientes (CRM). `key` identifica la fila; `customer_id` debería ser único. */
export interface CatalogRow { key: string; customer_id: string; city: string; email: string }
/** Información complementaria de la API de servicios comerciales (simulada, local). */
export interface SegmentRow { customer_id: string; segment: string }

export type SchemaPolicy = 'reject' | 'adapt' | 'accept';
export type NullPolicy = 'quarantine' | 'impute-zero' | 'exclude';
export type ConflictPolicy = 'quarantine' | 'latest';
export type JoinMode = 'validated' | 'inner' | 'left';
export type LoadStrategy = 'insert' | 'append' | 'overwrite' | 'merge';
export type StagingMode = 'none' | 'transient' | 'persistent';
export type PiiControl = 'none' | 'mask' | 'drop';
export type FailureStage = 'extract' | 'transform' | 'load';

export interface Failure { stage: FailureStage; atomic: boolean; retry: boolean }

/** Decisiones de diseño del pipeline. Son las mismas para ETL y ELT: la comparación es neutral. */
export interface Options {
  /** Área de staging de ETL. ELT siempre aterriza en la zona Raw del destino. */
  staging: StagingMode;
  /** ELT conserva la zona Raw tras publicar (si no, la purga). */
  keepRaw: boolean;
  schemaPolicy: SchemaPolicy;
  nullPolicy: NullPolicy;
  /** Duplicados exactos: se conserva el primero adquirido. Contradictorios: según esta política. */
  conflictPolicy: ConflictPolicy;
  dedupe: boolean;
  joinMode: JoinMode;
  /** Validación de salida que bloquea la publicación si se incumple. */
  outputGate: boolean;
  loadStrategy: LoadStrategy;
  runs: 1 | 2;
  failure: Failure | null;
  piiControl: PiiControl;
  /** Versión de la regla de normalización de ciudades. */
  ruleVersion: 1 | 2;
}

/** Corrección manual documentada de un valor (laboratorio). El valor original nunca se pierde. */
export interface Correction { rid: string; field: CanonicalField; value: string; note: string }
export type DecisionAction = 'keep' | 'exclude' | 'exception';
export interface Decision { rid: string; action: DecisionAction; note: string }

export interface Scenario {
  id: string;
  label: string;
  batches: readonly SourceBatch[];
  catalog: readonly CatalogRow[];
  segments: readonly SegmentRow[];
  options: Options;
  corrections: readonly Correction[];
  decisions: readonly Decision[];
  /** Incidentes inyectados (para mostrarlos y retirarlos). */
  incidents: readonly string[];
}

/* ── Ejecución ─────────────────────────────────────────────────────────── */

export type OpKind =
  | 'extract' | 'land' | 'standardize' | 'check-required' | 'cast-amount' | 'check-amount' | 'cast-date'
  | 'dedupe' | 'clean-catalog' | 'check-customer' | 'enrich' | 'check-output' | 'load' | 'aggregate'
  | 'retry' | 'rerun';

export type Phase = 'E' | 'T' | 'L' | 'V' | 'C';
/** Nodo del diagrama donde está (o se ejecuta) algo. */
export type NodeId = 'sources' | 'extract' | 'landing' | 'transform' | 'validate' | 'target' | 'consume';

export type ChangeCategory = 'formato' | 'tipo' | 'contenido';

export interface CellChange {
  /** Registro (rid) o fila de catálogo (key) modificada. */
  rid: string;
  field: string;
  before: Value;
  after: Value;
  beforeType: DataType;
  afterType: DataType;
  ruleId: string;
  ruleVersion: number;
  category: ChangeCategory;
  opIndex: number;
}

export type IssueKind = 'invalid' | 'incomplete' | 'ambiguous' | 'pending-review' | 'duplicate';

export interface Issue {
  kind: IssueKind;
  ruleId: string;
  ruleVersion: number;
  field: string;
  /** Valor encontrado; `undefined` = campo ausente. */
  found: Value | undefined;
  expected: string;
  opIndex: number;
  opKind: OpKind;
  /** Posible estrategia de corrección. */
  remedy: string;
  related: readonly string[];
  decision?: DecisionAction;
}

/**
 * Estados de un registro. Terminales: `published`, `quarantined`, `duplicate` y `dropped`.
 * `dropped` es una pérdida silenciosa (un INNER JOIN sin validación previa): el motor la contabiliza
 * precisamente para poder mostrarla; un pipeline real no dejaría rastro.
 */
export type RecStatus = 'active' | 'quarantined' | 'duplicate' | 'dropped' | 'published';

export interface Rec {
  rid: string;
  sourceId: 'web' | 'pos';
  batchId: string;
  runId: string;
  native: Cells;
  /** Valores canónicos actuales. Vacío hasta que se estandariza la estructura. */
  values: Cells;
  types: Readonly<Record<string, DataType>>;
  status: RecStatus;
  node: NodeId;
  issue: Issue | null;
  changes: readonly CellChange[];
  /** Ciudades adicionales cuando el catálogo tiene la clave duplicada y el join multiplica la fila. */
  fanout: readonly { city: string; catalogKey: string }[];
  /** Fila del catálogo con la que se enriqueció. */
  catalogKey: string | null;
  targetIds: readonly string[];
}

export interface TargetRow {
  targetId: string;
  transaction_id: string;
  customer_id: string;
  amount: number;
  date: string;
  city: string | null;
  segment: string | null;
  /** Registro de origen del que procede. */
  rid: string;
  catalogKey: string | null;
  runId: string;
  loadedAt: number;
}

export interface CityAggregate { city: string; count: number; total: number; targetIds: readonly string[] }
export interface Aggregates { count: number; total: number; average: number; byCity: readonly CityAggregate[] }

export interface CatalogState extends CatalogRow { original: string; ambiguous: boolean }

export interface Landing {
  zone: 'staging' | 'raw' | 'none';
  /** Copias originales retenidas en este momento. */
  rows: number;
  persistent: boolean;
  /** Cómo quedó el atributo sensible ficticio (correo) en la zona. */
  pii: 'clear' | 'masked' | 'absent';
}

export interface PipelineState {
  records: readonly Rec[];
  catalog: readonly CatalogState[];
  landing: Landing;
  target: readonly TargetRow[];
  aggregates: Aggregates | null;
  /** La ejecución se detuvo: fallo sin reintento (`failure`) o publicación bloqueada por la validación de salida (`gate`). */
  halted: { kind: 'failure' | 'gate'; reason: string; stage?: 'extract' | 'transform' | 'load' } | null;
  runs: number;
  retries: number;
  /** Registros que el motor externo (ETL) o el destino (ELT) recibieron a través de la red. */
  transferred: { toEngine: number; toDestination: number };
}

export type OpStatus = 'ok' | 'failed' | 'skipped' | 'warning';

export interface OpResult {
  index: number;
  kind: OpKind;
  /** Operación que reintenta o repite (para `retry`). */
  of?: OpKind;
  phase: Phase;
  node: NodeId;
  /** ¿Se ejecuta dentro de la plataforma de destino? */
  inDestination: boolean;
  /** Dónde se ejecuta, en palabras. */
  where: string;
  title: string;
  ruleId: string | null;
  status: OpStatus;
  inputCount: number;
  outputCount: number;
  /** Registros o filas de catálogo tocados por la operación. */
  affected: readonly string[];
  changes: readonly CellChange[];
  issues: readonly { rid: string; issue: Issue }[];
  /** Datos de la operación para el visor de código y las explicaciones. */
  facts: Readonly<Record<string, string | number>>;
  note: string;
}

export interface Trace {
  strategy: Strategy;
  ops: readonly OpResult[];
  /** `states[k]` es el estado tras aplicar las primeras `k` operaciones. */
  states: readonly PipelineState[];
}

export interface Comparison {
  scenario: Scenario;
  etl: Trace;
  elt: Trace;
  /** Paso global `k` → operaciones aplicadas en cada pipeline. El dominio conserva las dos posiciones. */
  positions: readonly { etl: number; elt: number }[];
}
