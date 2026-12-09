/**
 * Tipos propios de la línea B1 (escenario, reglas, consultas, plan, traza, resultado). Los tipos compartidos con la
 * línea B2 viven en `contract.ts` (propiedad de la dirección técnica).
 */
import type { FileFormat, ProfileId, Row, Scalar, UnavailableReason } from './contract';

/* ───────────── Escenario S0 y reglas (D.1) ───────────── */

export interface RawRecord {
  readonly id: string;
  readonly txn: string;
  readonly cliente: string;
  readonly importe: Scalar;
  /** Fecha en texto bruto `dd/mm/aaaa`. */
  readonly fecha: string;
}
export interface ClientRow {
  readonly cliente: string;
  readonly ciudad: string;
}
export type ClientMaster = readonly ClientRow[];

export type RuleId = 'R-FEC' | 'R-IMP' | 'R-CLI' | 'R-DUP';

/** Evidencia de rechazo por registro (I14). */
export interface RuleEvidence {
  readonly recordId: string;
  readonly txn: string;
  /** Primera regla que falla (orden R-FEC, R-IMP, R-CLI; R-DUP después). */
  readonly rule: RuleId;
  /** Todas las reglas que fallan para el registro. */
  readonly failedRules: readonly RuleId[];
  readonly field: string;
  readonly value: Scalar;
  readonly reason: string;
}
export interface ValidRecord {
  readonly recordId: string;
  readonly row: Row;
}
export interface RuleOutcome {
  readonly total: number;
  readonly valid: readonly ValidRecord[];
  readonly rejected: readonly RuleEvidence[];
  readonly duplicates: readonly RuleEvidence[];
}

/* ───────────── Consultas (D.8) ───────────── */

export type CompareOp = '=' | '!=' | '<' | '<=' | '>' | '>=' | 'in';
export interface Predicate {
  readonly column: string;
  readonly op: CompareOp;
  readonly value: Scalar | readonly Scalar[];
}
export type AggregateFn = 'sum' | 'count' | 'avg' | 'min' | 'max';
export interface AggregateSpec {
  readonly fn: AggregateFn;
  /** Nombre de columna; `'*'` solo con `count`. */
  readonly column: string;
  readonly alias?: string;
}
export interface OrderSpec {
  readonly column: string;
  readonly direction: 'asc' | 'desc';
}
export interface JoinSpec {
  readonly dim: 'dim_cliente';
  readonly on: 'cliente';
}
export interface Query {
  readonly table: string;
  readonly version?: number | 'current';
  readonly select: readonly string[];
  readonly filters: readonly Predicate[];
  readonly groupBy: readonly string[];
  readonly aggregates: readonly AggregateSpec[];
  readonly orderBy?: readonly OrderSpec[];
  readonly join?: JoinSpec;
}

/** Racional reducido `num/den` con `den > 0` (Apéndice A9). */
export interface Ratio {
  readonly num: number;
  readonly den: number;
}
export type ResultCell = Scalar | Ratio;
export type ResultRow = Readonly<Record<string, ResultCell>>;

/* ───────────── Optimizaciones, plan y traza (A3, A4) ───────────── */

export interface Optimizations {
  readonly partitionPruning: boolean;
  readonly projectionPruning: boolean;
  /** Data skipping: FileSkip (metadatos de tabla) y RowGroupSkip (pie). */
  readonly dataSkipping: boolean;
  readonly predicatePushdown: boolean;
  /** `trust-stale` = variante INSEGURA rotulada: se confía en estadísticas aunque describan otra versión del archivo. */
  readonly statsPolicy: 'safe' | 'trust-stale';
}
export const OPTIMIZATIONS_ALL: Optimizations = Object.freeze({
  partitionPruning: true,
  projectionPruning: true,
  dataSkipping: true,
  predicatePushdown: true,
  statsPolicy: 'safe',
});
export const OPTIMIZATIONS_NONE: Optimizations = Object.freeze({
  partitionPruning: false,
  projectionPruning: false,
  dataSkipping: false,
  predicatePushdown: false,
  statsPolicy: 'safe',
});

export type PlanSource = 'table' | 'lake-listing' | 'lake-catalog';

export type OperatorKind =
  | 'ResolveTable'
  | 'ResolveMetadata'
  | 'ListOrSelectFiles'
  | 'PartitionPrune'
  | 'FileSkip'
  | 'OpenFile'
  | 'RowGroupSkip'
  | 'Scan'
  | 'Filter'
  | 'Join'
  | 'Aggregate'
  | 'Sort'
  | 'Result';

export type ParamValue = Scalar | readonly Scalar[];
export interface PlanOperator {
  /** Identificador estable dentro del plan (`op1`, `op2`, …). */
  readonly id: string;
  readonly kind: OperatorKind;
  readonly description: string;
  readonly params: Readonly<Record<string, ParamValue>>;
}

/** Plan inmutable SIN contadores (A4). Los contadores viven solo en `ExecTrace`. */
export interface Plan {
  readonly profile: ProfileId;
  readonly source: PlanSource;
  readonly query: Query;
  readonly requested: Optimizations;
  readonly effective: Optimizations;
  readonly ignored: readonly { readonly optimization: string; readonly reason: string }[];
  readonly operators: readonly PlanOperator[];
}

export interface OperatorTrace {
  readonly id: string;
  readonly kind: OperatorKind;
  readonly counters: Readonly<Record<string, number>>;
  /** Contadores omitidos («suprimido») para un rol restringido cuando hubo supresión por umbral k: revelarían el tamaño de las celdas suprimidas. */
  readonly redacted?: readonly string[];
}

/** Contadores globales (A3), derivados de los contadores por operador. */
export interface QueryCounters {
  readonly filesCandidates: number;
  readonly filesOpened: number;
  readonly footersRead: number;
  readonly filesSkippedByPartition: number;
  readonly filesSkippedByStats: number;
  readonly statsIgnoredStale: number;
  readonly groupsRead: number;
  readonly groupsSkipped: number;
  readonly columnsRead: number;
  readonly rowsExamined: number;
  readonly rowsAfterPushdown: number;
  readonly rowsReturned: number;
  readonly deleteFilesRead: number;
  readonly bytesSimulated: number;
}

/** Mecanismo que decidió el destino de un archivo: la ruta (partición), las estadísticas (metadatos de tabla o pie) o ninguno. */
export type FileDecisionMechanism = 'partition' | 'stats' | 'none';

/**
 * Decisión por archivo candidato (aditivo; no altera los contadores agregados ni I22). Las sumas por archivo son los contadores
 * agregados: Σ archivos = `filesCandidates`; abiertos = `filesOpened`; Σ `groupsRead` = `groupsRead`; Σ `groupsSkipped` =
 * `groupsSkipped`; descartados por `partition` = `filesSkippedByPartition`; descartados por `stats` sin abrir = `filesSkippedByStats`;
 * `statsIgnored` = `statsIgnoredStale`.
 */
export interface FileDecision {
  readonly path: string;
  readonly partition: Readonly<Record<string, string>> | null;
  /** El archivo se abrió (se leyó su pie o cabecera). Un archivo puede abrirse y aun así descartarse (todos sus grupos). */
  readonly opened: boolean;
  /** `read` = al menos un grupo se leyó; `discarded` = ninguno. */
  readonly decision: 'read' | 'discarded';
  readonly mechanism: FileDecisionMechanism;
  readonly groupsRead: number;
  readonly groupsSkipped: number;
  /** Sus estadísticas de metadatos describían otra versión del archivo y se ignoraron (política segura). */
  readonly statsIgnored: boolean;
}

export interface ExecTrace {
  /** Mismos ids y mismo orden que `plan.operators` (I22). */
  readonly operators: readonly OperatorTrace[];
  readonly totals: QueryCounters;
  /** Decisión por archivo candidato, en el orden de candidatos. */
  readonly files: readonly FileDecision[];
  /** Contadores de `totals` suprimidos (su valor es 0 solo por convención: léase «suprimido»). Ausente si no hubo redacción. */
  readonly redactedTotals?: readonly (keyof QueryCounters)[];
  /** Columnas de partición cuyo valor se redactó (`col=***`) en `files` por no estar autorizado el rol. */
  readonly redactedPartitionColumns?: readonly string[];
  /** Archivos abiertos cuya versión en el almacén difiere de la declarada por la referencia (R1-03); ausente si no hubo ninguno. */
  readonly versionMismatches?: readonly string[];
}

/* ───────────── Resultado ───────────── */

export type QueryErrorKind = 'missing-file' | 'corrupt-file' | 'schema-incompatible' | 'invalid-query' | 'unauthorized';
export type QueryUnavailableReason = UnavailableReason | 'versioning-not-supported' | 'no-table-metadata';

/** Supresión por umbral mínimo de celda (k) de un rol de solo agregados: visible, nunca silenciosa (R2-06). */
export interface SuppressionNote {
  readonly groups: number;
  readonly minGroupSize: number;
  readonly reason: string;
}

export interface QueryOk {
  readonly status: 'ok';
  readonly columns: readonly string[];
  readonly rows: readonly ResultRow[];
  /** Celdas `null` con su motivo (nunca 0). */
  readonly nullReasons: readonly { readonly row: number; readonly column: string; readonly reason: string }[];
  readonly plan: Plan;
  readonly trace: ExecTrace;
  /** Versión de tabla leída (`null` en el Lake sin metadatos de tabla). */
  readonly snapshotVersion: number | null;
  /** Columnas entregadas enmascaradas por la decisión de acceso (R2-05). */
  readonly masked?: readonly string[];
  /** Presente cuando la decisión de acceso impuso un umbral mínimo de celda (R2-06). */
  readonly suppressed?: SuppressionNote;
}
export interface QueryUnavailable {
  readonly status: 'unavailable';
  readonly reason: QueryUnavailableReason;
  readonly detail: string;
  readonly plan: Plan | null;
}
export interface QueryError {
  readonly status: 'error';
  readonly kind: QueryErrorKind;
  readonly detail: string;
  readonly path?: string;
  readonly problems?: readonly string[];
  /** Id del operador donde se detectó (null si fue antes del plan). */
  readonly failedAt: string | null;
  readonly plan: Plan | null;
}
export type QueryResult = QueryOk | QueryUnavailable | QueryError;

export type { FileFormat };
