import type { ColumnKind, Table, Value } from './table';

/* ── Dimensiones y estados ───────────────────────────────────────────── */

export type Dimension = 'completeness' | 'validity' | 'accuracy' | 'uniqueness' | 'consistency' | 'timeliness' | 'integrity';

export const DIMENSIONS: readonly Dimension[] = ['completeness', 'validity', 'accuracy', 'uniqueness', 'consistency', 'timeliness', 'integrity'];

/**
 * Resultado TÉCNICO de evaluar una regla sobre un registro. Es independiente de lo que la organización decida hacer
 * con él (`TreatmentState`): aceptar una excepción no convierte un FAIL en PASS.
 */
export type ValidationState = 'NOT_EVALUATED' | 'PASS' | 'FAIL' | 'NOT_APPLICABLE' | 'UNKNOWN' | 'ERROR';
export const VALIDATION_STATES: readonly ValidationState[] = ['NOT_EVALUATED', 'PASS', 'FAIL', 'NOT_APPLICABLE', 'UNKNOWN', 'ERROR'];

/** Estado de TRATAMIENTO de una incidencia: la decisión organizacional, separada del resultado técnico. */
export type TreatmentState = 'OPEN' | 'UNDER_REVIEW' | 'QUARANTINED' | 'REMEDIATED' | 'ACCEPTED_EXCEPTION' | 'CLOSED';
export const TREATMENT_STATES: readonly TreatmentState[] = ['OPEN', 'UNDER_REVIEW', 'QUARANTINED', 'REMEDIATED', 'ACCEPTED_EXCEPTION', 'CLOSED'];

export type Severity = 'baja' | 'media' | 'alta' | 'critica';

export type Role = 'owner' | 'steward' | 'custodian' | 'engineer' | 'analyst' | 'scientist' | 'auditor' | 'business';

/* ── Reglas declarativas ─────────────────────────────────────────────── */

/** Patrones de formato permitidos. Son una lista cerrada: el laboratorio elige uno, nunca escribe una expresión. */
export type PatternId = 'email' | 'phone-co' | 'order-id' | 'customer-id';

export interface RefSpec { table: string; key: string; column: string }

/** Comprobación declarativa. No hay código arbitrario: cada operador tiene una semántica fija en `evaluate.ts`. */
export type Check =
  | { op: 'notNull'; column: string; emptyIsMissing: boolean }
  | { op: 'type'; column: string; type: ColumnKind }
  | { op: 'pattern'; column: string; pattern: PatternId }
  | { op: 'range'; column: string; min?: number; max?: number }
  | { op: 'inSet'; column: string; values: readonly string[] }
  | { op: 'unique'; columns: readonly string[]; precedence: 'first-ingested' | 'last-updated'; orderColumn: string }
  | { op: 'exists'; column: string; ref: { table: string; column: string } }
  | { op: 'matchesReference'; column: string; key: string; ref: RefSpec; tolerance: number }
  | { op: 'consistentWith'; column: string; key: string; ref: RefSpec; normalize: boolean }
  | { op: 'maxAge'; column: string; days: number }
  | { op: 'compare'; left: string; cmp: '<=' | '>=' | '=' | '<' | '>'; right: string };

export type CheckOp = Check['op'];

/** Condición de aplicabilidad: si es falsa, el resultado es NOT_APPLICABLE (la regla no aplica a ese registro). */
export interface Condition { column: string; is: 'notNull' | 'null' | 'equals'; value?: string }

export type RuleKind = 'required' | 'type' | 'format' | 'range' | 'domain' | 'unique' | 'referential' | 'cross-field'
  | 'cross-table' | 'accuracy' | 'timeliness' | 'business' | 'conditional';

/** Tratamiento que la política de la regla propone por defecto ante un incumplimiento. */
export type TreatmentPolicy = 'request-source' | 'quarantine' | 'evidence-correction' | 'deduplicate' | 'review' | 'exception-allowed';

export interface RuleDef {
  id: string;
  name: string;
  description: string;
  dimension: Dimension;
  kind: RuleKind;
  table: string;
  columns: readonly string[];
  check: Check;
  when?: Condition;
  /** Unidad sobre la que se decide el resultado. */
  scope: 'celda' | 'registro' | 'grupo' | 'entre tablas';
  severity: Severity;
  /** Una regla bloqueante con incumplimientos impide declarar el dataset apto, sea cual sea el índice. */
  blocking: boolean;
  /** Fuente de referencia, si la regla la usa (texto para la interfaz). */
  reference?: string;
  /** Cumplimiento mínimo esperado del indicador de la regla (0–1). */
  threshold: number;
  policy: TreatmentPolicy;
  owner: Role;
  steward: Role;
  version: number;
}

/* ── Dataset y evaluación ────────────────────────────────────────────── */

export interface Dataset {
  id: string;
  label: string;
  /** Instante fijo de evaluación (`AAAA-MM-DD`): la oportunidad nunca depende del reloj real. */
  evaluatedAt: string;
  /** Tabla evaluada por las reglas (en el escenario base, `ventas`). */
  main: string;
  tables: Readonly<Record<string, Table>>;
}

export interface CellResult {
  /** Posición en el orden de evaluación (0…). */
  at: number;
  recordId: string;
  ruleId: string;
  /** Versión de la regla que produjo el resultado (DQ-08). */
  ruleVersion: number;
  state: Exclude<ValidationState, 'NOT_EVALUATED'>;
  observed: Value;
  /** Lo que la regla esperaba, en texto. */
  expected: string;
  /** Evidencia concreta: valores comparados, referencia consultada, grupo, antigüedad… */
  evidence: string;
  /** Grupo de duplicados al que pertenece el registro (solo reglas de unicidad). */
  group?: string;
}

export interface Incident {
  id: string;
  recordId: string;
  ruleId: string;
  ruleVersion: number;
  dimension: Dimension;
  severity: Severity;
  blocking: boolean;
  observed: Value;
  expected: string;
  evidence: string;
  /** Posición de la celda que la generó: la incidencia existe a partir de ese punto de la reproducción. */
  at: number;
}

export interface DuplicateGroup { id: string; key: string; members: readonly string[]; survivor: string; excess: readonly string[] }

export interface Evaluation {
  dataset: Dataset;
  rules: readonly RuleDef[];
  /** Identificadores de los registros evaluados, en orden. */
  records: readonly string[];
  /** Resultados en orden de evaluación: regla a regla, registro a registro. */
  cells: readonly CellResult[];
  incidents: readonly Incident[];
  groups: Readonly<Record<string, readonly DuplicateGroup[]>>;
  /** Reglas que no se pudieron evaluar (configuración o referencia no disponible). */
  ruleErrors: Readonly<Record<string, string>>;
}

export const cellKey = (recordId: string, ruleId: string): string => `${recordId}|${ruleId}`;
