/**
 * Contrato de entrada y vocabulario cerrado del dominio Data Lineage (línea B0, CONGELADO).
 *
 * Contiene (1) el vocabulario cerrado con sus tablas normativas (tipos de arista y roles, clasificación, roles de
 * usuario, matriz de redacción) y (2) lo que entra al motor: datos de origen, cambios, reglas y configuración.
 * Es la hoja del dominio: no importa tipos de `./types` (así `types.ts` puede importar de aquí sin ciclos). El oráculo
 * (`reference.ts`) puede importar TIPOS de este archivo y de `./types`; nunca valores.
 *
 * Cada unión se deriva de una constante `as const`, de modo que lista y tipo no pueden divergir.
 * Spec: Apéndice A (A1–A8) prevalece sobre el cuerpo.
 */
import { deepFreeze } from './util/freeze';

/** Valor de celda de una tabla de origen. Sin `undefined`, sin NaN (I14). */
export type Scalar = string | number | null;

/* ------------------------------------------------------------------------------------------------------------------ */
/* Vocabulario cerrado                                                                                                */
/* ------------------------------------------------------------------------------------------------------------------ */

/**
 * Los conjuntos de datos del pipeline (§4.2). `dedup.clientes` es el staging de la variante `dimensionDedupe`
 * (recuperación del incidente 4); no aparece en el pipeline base.
 */
export const DATASET_IDS = [
  'crm.clientes',
  'ventas.transacciones',
  'raw.clientes',
  'raw.transacciones',
  'val.transacciones',
  'dedup.transacciones',
  'dedup.clientes',
  'silver.ventas',
  'gold.ventas_ciudad',
  'ind.total_ventas',
  'ind.ventas_por_ciudad',
  'consumer.tablero',
  'consumer.reporte',
] as const;
export type DatasetId = (typeof DATASET_IDS)[number];

export const DATASET_KINDS = ['source', 'raw', 'staging', 'silver', 'gold', 'indicator', 'consumer'] as const;
export type DatasetKind = (typeof DATASET_KINDS)[number];

export const DATASET_KIND_OF: Readonly<Record<DatasetId, DatasetKind>> = deepFreeze({
  'crm.clientes': 'source',
  'ventas.transacciones': 'source',
  'raw.clientes': 'raw',
  'raw.transacciones': 'raw',
  'val.transacciones': 'staging',
  'dedup.transacciones': 'staging',
  'dedup.clientes': 'staging',
  'silver.ventas': 'silver',
  'gold.ventas_ciudad': 'gold',
  'ind.total_ventas': 'indicator',
  'ind.ventas_por_ciudad': 'indicator',
  'consumer.tablero': 'consumer',
  'consumer.reporte': 'consumer',
});

/** Las dos fuentes externas que el escenario puede cambiar. */
export const SOURCE_IDS = ['ventas', 'clientes'] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

export const CLASSIFICATIONS = ['public', 'internal', 'restricted'] as const;
export type Classification = (typeof CLASSIFICATIONS)[number];
/** Orden de severidad, para propagar la clasificación por aristas `value` (la máxima de las entradas). */
export const CLASSIFICATION_RANK: Readonly<Record<Classification, number>> = deepFreeze({ public: 0, internal: 1, restricted: 2 });

export const LEVELS = ['table', 'column', 'record', 'run'] as const;
export type Level = (typeof LEVELS)[number];

export const EDGE_KINDS = ['value', 'control', 'filter', 'integration', 'execution', 'informative'] as const;
export type EdgeKind = (typeof EDGE_KINDS)[number];

/**
 * Fuente única de verdad de los roles de arista (A4). Cada rol pertenece a EXACTAMENTE un `kind` (partición).
 * Un único campo `role`: las aristas `informative` usan los valores de relación; no hay campo `relation` aparte.
 */
const ROLES_BY_KIND_TABLE = {
  value: ['copy', 'rename', 'compute', 'aggregate'],
  control: ['rule', 'parameter'],
  filter: ['predicate'],
  integration: ['join-key', 'group-key'],
  execution: ['consumed', 'produced'],
  informative: ['rejected-by', 'duplicate-of', 'orphan-of', 'corrected-by', 'removed-in'],
} as const satisfies Record<EdgeKind, readonly string[]>;

export type EdgeRole = (typeof ROLES_BY_KIND_TABLE)[EdgeKind][number];

/** Qué roles admite cada tipo de arista. Exhaustivo sobre `EdgeKind`; los roles forman una partición. */
export const ROLES_BY_KIND: Readonly<Record<EdgeKind, readonly EdgeRole[]>> = deepFreeze(
  Object.fromEntries(EDGE_KINDS.map((k) => [k, [...ROLES_BY_KIND_TABLE[k]]])) as unknown as Record<EdgeKind, readonly EdgeRole[]>,
);
/** Todos los roles, agrupados por kind en el orden de `EDGE_KINDS`. */
export const EDGE_ROLES: readonly EdgeRole[] = deepFreeze(EDGE_KINDS.flatMap((k) => [...ROLES_BY_KIND_TABLE[k]]) as EdgeRole[]);

export function isEdgeKind(v: unknown): v is EdgeKind {
  return typeof v === 'string' && (EDGE_KINDS as readonly string[]).includes(v);
}
export function isEdgeRole(v: unknown): v is EdgeRole {
  return typeof v === 'string' && (EDGE_ROLES as readonly string[]).includes(v);
}
/** `true` si `role` es un rol conocido Y pertenece a `kind`. Es la única comprobación de pares válidos. */
export function isRoleValidForKind(kind: EdgeKind, role: unknown): role is EdgeRole {
  return isEdgeRole(role) && ROLES_BY_KIND[kind].includes(role);
}
/** Kind al que pertenece un rol (la partición garantiza que es único). */
export function kindOfRole(role: EdgeRole): EdgeKind {
  for (const k of EDGE_KINDS) if (ROLES_BY_KIND[k].includes(role)) return k;
  throw new RangeError('rol sin kind (la tabla ROLES_BY_KIND está rota)');
}

export const LINK_STATUSES = ['confirmed', 'declared', 'inferred', 'unknown'] as const;
export type LinkStatus = (typeof LINK_STATUSES)[number];

export const CARDINALITIES = ['1:1', 'N:1', '1:N', 'N:M'] as const;
export type Cardinality = (typeof CARDINALITIES)[number];

/** Operaciones del pipeline (spec §5; el `compute` del cuerpo, no `compute-indicator`). No confundir con el rol `compute`. */
export const OPERATION_KINDS = ['ingest', 'validate', 'dedupe', 'join', 'project', 'compute', 'aggregate', 'publish', 'consume'] as const;
export type OperationKind = (typeof OPERATION_KINDS)[number];

/**
 * Rol de la arista `value` entre REGISTROS según la operación (acuerdo B1–B2). `null`: la operación no emite aristas
 * `value` de registro. La distinción copy/rename/compute solo existe a nivel de columna.
 */
export const RECORD_VALUE_ROLE: Readonly<Record<OperationKind, EdgeRole | null>> = deepFreeze({
  ingest: 'copy',
  validate: 'copy',
  dedupe: 'copy',
  join: 'copy',
  project: 'copy',
  compute: 'aggregate',
  aggregate: 'aggregate',
  publish: 'copy',
  consume: null,
});

/* ------------------------------------------------------------------------------------------------------------------ */
/* Roles de usuario y matriz de redacción (A6)                                                                        */
/* ------------------------------------------------------------------------------------------------------------------ */

export const ROLES = ['analista', 'custodio', 'auditor'] as const;
export type Role = (typeof ROLES)[number];
export function isRole(v: unknown): v is Role {
  return typeof v === 'string' && (ROLES as readonly string[]).includes(v);
}

export const VISIBILITIES = ['visible', 'masked', 'hidden'] as const;
export type Visibility = (typeof VISIBILITIES)[number];

/**
 * Matriz declarada (Classification × Role) → Visibility. `public` e `internal`: visibles para todos. `restricted`:
 * analista oculto, auditor enmascarado, custodio visible. La clasificación se propaga por aristas `value`. La redacción
 * es pedagógica, no una medida de seguridad (se declara en las limitaciones).
 */
export const REDACTION_MATRIX: Readonly<Record<Classification, Readonly<Record<Role, Visibility>>>> = deepFreeze({
  public: { analista: 'visible', custodio: 'visible', auditor: 'visible' },
  internal: { analista: 'visible', custodio: 'visible', auditor: 'visible' },
  restricted: { analista: 'hidden', custodio: 'visible', auditor: 'masked' },
});
export function visibilityFor(classification: Classification, role: Role): Visibility {
  return REDACTION_MATRIX[classification][role];
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Datos de origen                                                                                                    */
/* ------------------------------------------------------------------------------------------------------------------ */

/** Fila de una fuente: columnas por nombre. Es genérica porque `rename-column` (E5) cambia los nombres. */
export type SourceRow = Readonly<Record<string, Scalar>>;
/** Forma canónica de la fuente Ventas (§4.1), antes de cualquier renombre. */
export type SalesRow = { readonly txn: string; readonly cliente: string; readonly importe_cop: number; readonly fecha: string };
/** Forma canónica de la fuente CRM (§4.1). `documento` es `restricted`. */
export type CustomerRow = { readonly cliente: string; readonly nombre: string; readonly ciudad: string; readonly segmento: string; readonly documento: string };

/** `rowKey` de las celdas de datasets con una sola fila (`ind.total_ventas`). En los demás, la clave es la ciudad. */
export const SINGLE_ROW_KEY = '*';

/** Una versión de una fuente. `schema` fija el orden de columnas; las filas conservan su orden = su ordinal (1-based). */
export interface SourceVersion {
  readonly version: number;
  /** Instante simulado (ms enteros) en que la versión quedó disponible. */
  readonly loadedAt: number;
  readonly schema: readonly string[];
  readonly rows: readonly SourceRow[];
}
export interface SourceSet {
  readonly ventas: SourceVersion;
  readonly clientes: SourceVersion;
}

/**
 * Selector humano de fila: «T001#2» = segunda aparición de la clave T001 (el reenvío). `occurrence` es 1-based y vale 1
 * por omisión. Formato textual y resolución: `formatRowSel`, `parseRowSel`, `resolveRowSel` en `./ids`.
 */
export interface RowSel {
  readonly key: string;
  readonly occurrence?: number;
}

/** Regla de validación `column > min` (o `≥ min` si `inclusive`). Versionada: E4 crea la versión 2. */
export interface RuleSpec {
  readonly id: 'importe-positivo';
  readonly version: number;
  /** Columna evaluada. Tras `rename-column` deja de existir y la validación falla con `column-not-found` (E5). */
  readonly column: string;
  readonly min: number;
  readonly inclusive: boolean;
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Cambios, épocas y opciones                                                                                         */
/* ------------------------------------------------------------------------------------------------------------------ */

export type Change =
  | { readonly kind: 'set-cell'; readonly source: SourceId; readonly row: RowSel; readonly column: string; readonly value: Scalar }
  | { readonly kind: 'delete-row'; readonly source: SourceId; readonly row: RowSel }
  | { readonly kind: 'duplicate-row'; readonly source: SourceId; readonly row: RowSel; readonly override?: Readonly<Record<string, Scalar>> }
  | { readonly kind: 'set-rule'; readonly rule: RuleSpec }
  | { readonly kind: 'rename-column'; readonly source: SourceId; readonly from: string; readonly to: string }
  | { readonly kind: 'drop-source'; readonly source: SourceId };

export const CHANGE_KINDS = ['set-cell', 'delete-row', 'duplicate-row', 'set-rule', 'rename-column', 'drop-source'] as const satisfies readonly Change['kind'][];

/**
 * Una época: un instante simulado y los cambios que se aplican ACUMULATIVAMENTE sobre el estado de la época anterior.
 * Los escenarios «sobre S0» (E2, E3, E4) son configuraciones distintas con una sola época, no épocas encadenadas.
 * `reprocess: false` deja la fuente cambiada sin ejecutar el pipeline: las salidas quedan `stale` (E1 sin reprocesar).
 */
export interface Epoch {
  readonly label: string;
  readonly at: number;
  readonly changes: readonly Change[];
  readonly reprocess: boolean;
}

export const DEDUPE_POLICIES = ['keep-first', 'keep-last'] as const;
export type DedupePolicy = (typeof DEDUPE_POLICIES)[number];

/**
 * Selector de ejecución por proceso y época (la época 0 es la configuración base; la época k ≥ 1 es `epochs[k − 1]`).
 * Se usa en lugar del id de ejecución porque ese id lo asigna el motor (corrección respecto a la propuesta, que
 * hacía a la configuración depender de ids que aún no existen).
 */
export interface RunSelector {
  readonly processId: string;
  readonly epoch: number;
}

/**
 * Brecha de emisión: la ejecución calcula igual, pero NO emite las aristas de ese `kind` ni su procedencia, y queda con
 * `readsComplete = false`. Simula una dependencia oculta (incidente 11): el impacto efectivo supera al potencial.
 */
export interface EmissionGap extends RunSelector {
  readonly kind: EdgeKind;
}

/** Arista del catálogo tal como llega en la configuración (cadenas sin validar; el motor las valida con `parseNodeId`). */
export interface CatalogEdgeSpec {
  readonly from: string;
  readonly to: string;
  readonly level: 'table' | 'column';
  readonly kind: 'value' | 'control' | 'filter' | 'integration';
  readonly role: EdgeRole;
}

export interface PipelineOptions {
  readonly dedupePolicy: DedupePolicy;
  /** Variante estructural: deduplica la dimensión de clientes antes del join (recuperación del incidente 4). */
  readonly dimensionDedupe: boolean;
  /** Deriva del catálogo declarado respecto del pipeline real: aristas añadidas (incidente 1, 8) y retiradas (incidente 2). */
  readonly catalog: { readonly extra: readonly CatalogEdgeSpec[]; readonly remove: readonly CatalogEdgeSpec[] };
  /** Ejecuciones cuya evidencia se pierde (E6, incidente 6): su `RunRecord.evidencePresent` pasa a `false`. */
  readonly evidenceLoss: readonly RunSelector[];
  readonly emissionGaps: readonly EmissionGap[];
  /** Incidente 10: documento (restringido) se proyecta hasta Gold; la clasificación `restricted` se propaga por aristas `value`. */
  readonly restrictedToGold: boolean;
  /** Activa la inferencia declarada de aristas (`infer:*`). Nunca modifica el cálculo del motor. */
  readonly inference: boolean;
}

export interface PipelineConfig {
  readonly schemaVersion: 1;
  /** Semilla uint32 (0..4 294 967 295) para los generadores del laboratorio. El pipeline base no consume azar. */
  readonly seed: number;
  /** Época 0. */
  readonly sources: SourceSet;
  readonly rule: RuleSpec;
  readonly epochs: readonly Epoch[];
  readonly options: PipelineOptions;
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Máscara de roles de procedencia por fila (acuerdo B1–B2)                                                           */
/* ------------------------------------------------------------------------------------------------------------------ */

/**
 * Un par (fila de salida, fila de entrada) puede cumplir varios papeles a la vez (p. ej. `value` y `join-key`), por eso
 * `RowProvenance.roleMasks` guarda una máscara de bits por par. Cada bit se materializa como una arista de registro.
 */
export const ROW_ROLE = { VALUE: 1, FILTER: 2, JOIN_KEY: 4, GROUP_KEY: 8 } as const;
export type RowRoleBit = (typeof ROW_ROLE)[keyof typeof ROW_ROLE];
/** Máscara máxima válida (todos los bits). */
export const ROW_ROLE_ALL = 15;

/** Bit → (kind, role) de la arista de registro. `VALUE` toma su rol de `RECORD_VALUE_ROLE[op]`. */
export const ROW_ROLE_EDGE: Readonly<Record<'FILTER' | 'JOIN_KEY' | 'GROUP_KEY', { readonly kind: EdgeKind; readonly role: EdgeRole }>> = deepFreeze({
  FILTER: { kind: 'filter', role: 'predicate' },
  JOIN_KEY: { kind: 'integration', role: 'join-key' },
  GROUP_KEY: { kind: 'integration', role: 'group-key' },
});
