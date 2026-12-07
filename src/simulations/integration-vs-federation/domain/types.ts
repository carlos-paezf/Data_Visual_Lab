/**
 * Dominio de «Integración vs. Federación»: tipos puros, sin React ni estado global.
 * Todo es determinista: la misma entrada produce la misma salida.
 */

export type Value = string | number | null;
export type ColumnType = 'string' | 'number';
export interface Column { name: string; type: ColumnType }
export type Row = Readonly<Record<string, Value>>;

/** Relación intermedia: columnas tipadas y filas. Inmutable por convención. */
export interface Relation { columns: readonly Column[]; rows: readonly Row[] }

export type SourceKind = 'postgresql' | 'erp-sql' | 'crm' | 'rest' | 'dwh';

/** Lo que el conector sabe hacer en origen. Determina qué se puede delegar. */
export interface Capabilities {
  predicate: boolean;
  projection: boolean;
  aggregation: boolean;
  join: boolean;
  /** Operadores de comparación que admite el filtro delegado. */
  ops: readonly CompareOp[];
  /**
   * Semántica de comparación de texto en origen. `binary` (por omisión) coincide con el motor federado; `ci-ai` no
   * distingue mayúsculas ni tildes, así que un filtro de texto delegado podría devolver otras filas.
   */
  collation?: Collation;
}

export type Collation = 'binary' | 'ci-ai';

export interface Table {
  name: string;
  columns: readonly Column[];
  rows: readonly Row[];
  /** Versión monótona de la tabla en su fuente. */
  version: number;
  /** Instante simulado (ms) de la última modificación. */
  updatedAt: number;
  /** Columna clave (para linaje y unicidad). */
  key: string;
}

export interface Source {
  id: string;
  name: string;
  kind: SourceKind;
  /** Rótulo del motor simulado. Nunca se afirma que se ejecuta un motor real. */
  engine: string;
  tables: readonly Table[];
  capabilities: Capabilities;
  /** Parámetros del modelo de latencia de este conector. */
  latency: { connectMs: number; perRowMs: number };
  /**
   * Tamaño de una fila completa en la red (bytes). Una fila proyectada ocupa la parte proporcional a sus columnas
   * (simplificación declarada en `limitaciones.md`).
   */
  rowBytes: number;
}

/** Cambio en una fuente en un instante simulado (inserción, actualización o borrado por clave). */
export interface ChangeEvent {
  at: number;
  source: string;
  table: string;
  insert?: readonly Row[];
  update?: readonly Row[];
  remove?: readonly string[];
  note: string;
}

/** Fuentes en su estado inicial más el registro de cambios: el estado en un instante se reconstruye, nunca se muta. */
export interface Catalog { sources: readonly Source[]; events: readonly ChangeEvent[] }

/** Error de dominio con código estable (lo usan las pruebas y la interfaz). */
export class IvfError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = 'IvfError'; }
}

export type CompareOp = '=' | '!=' | '>' | '>=' | '<' | '<=';
export interface Predicate { column: string; op: CompareOp; value: string | number }

export type AggFn = 'count' | 'sum' | 'avg' | 'min' | 'max' | 'count_distinct';
export interface Aggregate { fn: AggFn; column: string | null; as: string }

/** Tabla de una fuente y correspondencia de columnas: nombre canónico → nombre en la fuente (esquemas heterogéneos). */
export interface TableRef { source: string; table: string; map: Readonly<Record<string, string>> }

/**
 * Consulta declarativa y tipada. No hay SQL arbitrario: el SQL que se muestra se genera desde aquí.
 * Forma: (UNION ALL de `facts`) [filtro] JOIN `dimension` ON key GROUP BY `groupBy` con `aggregates`.
 */
export interface Query {
  id: string;
  facts: readonly TableRef[];
  dimension: TableRef | null;
  join: { type: 'left' | 'inner'; factKey: string; dimKey: string } | null;
  filter: Predicate | null;
  /** Filtro sobre la dimensión (columna canónica de la dimensión). Lo usa, por ejemplo, una política por fila. */
  dimFilter?: Predicate | null;
  /** Columna de agrupación; null = un solo grupo global. */
  groupBy: string | null;
  aggregates: readonly Aggregate[];
  /** Rótulo del grupo para filas sin correspondencia en LEFT JOIN. */
  unmatchedLabel: string;
  orderBy: { column: string; dir: 'asc' | 'desc' } | null;
}

export type Strategy = 'integration' | 'federation';
export type Location = 'source' | 'federation-engine' | 'warehouse' | 'network' | 'cache';

export interface PushdownConfig {
  predicate: boolean; projection: boolean; aggregation: boolean;
  /**
   * Solo para enseñar el error: delega el filtro aunque la semántica de la fuente difiera de la del motor.
   * Un planificador correcto nunca lo activa; el resultado deja de coincidir con la referencia.
   */
  ignoreSemantics?: boolean;
}

export type JoinStrategy = 'centralized' | 'ship-small' | 'semi-join' | 'delegated';

export type OpKind =
  | 'scan' | 'filter' | 'project' | 'union_all' | 'join' | 'aggregate' | 'sort'
  | 'transfer' | 'materialize' | 'cache_read' | 'cache_write';

export interface PlanNode {
  id: string;
  op: OpKind;
  /** Dónde corre el operador. */
  location: Location;
  /** Sistema concreto (id de fuente, «fed», «dwh»). */
  system: string;
  inputs: readonly string[];
  /** Parámetros del operador (columnas, predicado, agregados, destino…). */
  params: Readonly<Record<string, unknown>>;
  /** Este operador fue delegado a la fuente. */
  pushed?: boolean;
  /** Integración: `load` (extracción y carga al DWH, en el instante de sincronización) o `query`. */
  phase: 'load' | 'query';
  label: string;
}

export interface Plan {
  strategy: Strategy;
  nodes: readonly PlanNode[];
  /** Nodo raíz (resultado). */
  root: string;
  /** Decisiones del planificador, legibles (capacidades, delegaciones rechazadas…). */
  decisions: readonly string[];
}

export interface TraceStep {
  index: number;
  node: PlanNode;
  input: readonly Relation[];
  output: Relation;
  /** Bytes que cruzan la red en este paso (solo `transfer`). */
  bytes: number;
  /** Instantes simulados (ms) según dependencias. */
  start: number;
  end: number;
  /** `failed`: la fuente no respondió; `skipped`: depende de una rama fallida y la política la excluye. */
  status: 'ok' | 'failed' | 'skipped';
  note: string;
}

export interface Snapshot {
  /** Versión leída de cada tabla: «fuente.tabla» → versión. */
  versions: Readonly<Record<string, number>>;
  /** Instante (ms simulados) en que se tomó. */
  at: number;
  /** Instante en que se leyó cada tabla («fuente.tabla» → ms). Si difieren, no hay instantánea global consistente. */
  readAt: Readonly<Record<string, number>>;
  /** Instante de la última modificación de la versión leída («fuente.tabla» → ms). */
  modifiedAt: Readonly<Record<string, number>>;
  label: string;
}

export type RunStatus = 'complete' | 'partial' | 'failed' | 'cancelled';

export interface RunResult {
  plan: Plan;
  steps: readonly TraceStep[];
  result: Relation;
  status: RunStatus;
  /** Fuentes que faltan en un resultado parcial, o la causa de un fallo. */
  missing: readonly string[];
  snapshot: Snapshot;
  metrics: RunMetrics;
}

export interface RunMetrics {
  /** Observado: lo cuenta el motor. `loadBytes` = carga al DWH; `queryBytes` = durante la consulta. */
  observed: {
    rowsRead: number; rowsTransferred: number; bytesTransferred: number; loadBytes: number; queryBytes: number;
    operators: number; sourcesRead: number;
  };
  /**
   * Estimado por el modelo de latencia: camino crítico del DAG (el trabajo paralelo no se suma).
   * `latencyMs` = consulta; `loadLatencyMs` = carga (solo integración); `sumOfWorkMs` = suma de duraciones, para contrastar.
   */
  estimated: { latencyMs: number; loadLatencyMs: number; sumOfWorkMs: number };
}

/** Supuestos del modelo de latencia (configurables, unidades ilustrativas). */
export interface CostModel {
  /** Latencia fija de cada transferencia (ms). */
  netLatencyMs: number;
  /** Ancho de banda (bytes por ms; 100 MB/s ≈ 100.000 B/ms). */
  bytesPerMs: number;
  /** Costo por fila de un operador en el motor federado o en el DWH (ms). */
  engineRowMs: number;
}

export type UnavailablePolicy = 'fail' | 'partial';

export interface RunContext {
  catalog: Catalog;
  /** Instante (ms simulados) de la consulta. */
  queryAt: number;
  /** Instante de la última sincronización al DWH (solo integración). */
  syncAt: number;
  cost: CostModel;
  /** Fuentes que no responden en este instante. */
  unavailable?: ReadonlySet<string>;
  onUnavailable?: UnavailablePolicy;
  /**
   * Instante de lectura por fuente durante la consulta (sin coordinación global, réplicas atrasadas, cambios durante
   * la consulta). Por defecto todas se leen en `queryAt`.
   */
  readAt?: Readonly<Record<string, number>>;
  /** Multiplicador de la latencia de una fuente (carga elevada, degradación). */
  latencyFactor?: Readonly<Record<string, number>>;
  /** Tiempo máximo de un Scan en origen (ms). Superarlo es un fallo, no «cero filas». */
  timeoutMs?: number;
}
