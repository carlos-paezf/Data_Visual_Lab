/**
 * Tipos del núcleo del dominio Data Lineage (línea B0, CONGELADO). Solo tipos: no hay valores en este archivo.
 *
 * Qué produce el motor (`PipelineRun`), qué es el grafo (`LineageNode`, `LineageEdge`) y qué devuelven las consultas.
 * Las tablas de vocabulario y la configuración de entrada viven en `./contract`. Los ids viven en `./ids`.
 * Spec: Apéndice A prevalece sobre el cuerpo.
 *
 * Principio de seguridad de mensajes (I13): ningún campo de texto libre (`reason`, `detail`…) puede contener un VALOR de
 * celda; solo nombres de columna, ordinales, ids y enumeraciones.
 */
import type {
  Cardinality,
  Change,
  Classification,
  DatasetId,
  EdgeKind,
  EdgeRole,
  Level,
  LinkStatus,
  OperationKind,
  PipelineConfig,
  Role,
  Scalar,
} from './contract';

/* ------------------------------------------------------------------------------------------------------------------ */
/* Identidad                                                                                                          */
/* ------------------------------------------------------------------------------------------------------------------ */

export type Brand<T, B extends string> = T & { readonly __brand: B };

/** Id determinista de nodo. Formas: `tbl:` `col:` `rec:` `ver:` `run:` `rule:` `dec:` `unk:` (véase `./ids`). */
export type NodeId = Brand<string, 'NodeId'>;
/** Id de arista: `${from}|${kind}|${role}|${to}`. El nivel se deduce de los extremos. */
export type EdgeId = Brand<string, 'EdgeId'>;
/** Id de operación: `${runId}/${opName}` (p. ej. `R3/validate`). `opName` es una etiqueta de instancia, no un `OperationKind`. */
export type OpId = Brand<string, 'OpId'>;
/** Id de ejecución: `R1`, `R2`… (lo asigna el motor, secuencial en toda la ejecución del pipeline). */
export type RunId = string;

export type NodeKind = 'tbl' | 'col' | 'rec' | 'ver' | 'run' | 'rule' | 'dec' | 'unk';

/** Versión de un dataset. Las versiones son enteros ≥ 1, estrictamente crecientes por dataset (I16). */
export interface VersionRef {
  readonly dataset: DatasetId;
  readonly version: number;
}
/** Identidad de fila (A3): `ordinal` 1-based dentro de esa versión; `key` es solo informativa (puede repetirse). */
export interface RecordRef extends VersionRef {
  readonly ordinal: number;
  readonly key: string;
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Grafo                                                                                                              */
/* ------------------------------------------------------------------------------------------------------------------ */

export type StatusReason =
  | 'run-evidence'
  | 'catalog-only'
  | 'evidence-lost'
  | 'no-evidence'
  | 'inference:name-type'
  | 'inference:rename-position'
  | 'inference:containment';
export type Discrepancy = 'not-in-catalog' | 'contradicted-by-run' | 'unverifiable';

/**
 * Evidencia de una arista: qué operación de qué ejecución la emitió. No hay `seq` aquí: el prefijo de la reproducción
 * (A10) se deriva de `PipelineRun.events` (índice `opId → seq`), para no duplicar el dato.
 */
export interface EvidenceRef {
  readonly runId: RunId;
  readonly opId: OpId;
  readonly ruleId?: string;
  readonly ruleVersion?: number;
}

export interface LineageNode {
  readonly id: NodeId;
  /** Capa a la que pertenece: tbl→table, col→column, rec/dec→record, run/ver→run, rule→table; `unk` según lo que sustituye. */
  readonly level: Level;
  readonly label: string;
  readonly dataset?: DatasetId;
  readonly column?: string;
  readonly version?: number;
  readonly ordinal?: number;
  readonly classification?: Classification;
}

/** Dirección: `from` es aguas arriba (origen) y `to` el derivado. Las `informative` van sujeto → evidencia. */
export interface LineageEdge {
  readonly id: EdgeId;
  readonly from: NodeId;
  readonly to: NodeId;
  readonly kind: EdgeKind;
  /** Siempre un rol de `ROLES_BY_KIND[kind]` (comprobable con `isRoleValidForKind`). */
  readonly role: EdgeRole;
  readonly level: Level;
  readonly status: LinkStatus;
  readonly reason: StatusReason;
  readonly cardinality?: Cardinality;
  /** Solo `duplicate-of`: `true` si el duplicado difiere en contenido (duplicado contradictorio). */
  readonly conflict?: boolean;
  readonly discrepancy?: Discrepancy;
  /** Vacío ⇒ la arista es `declared`, `inferred` o `unknown`. */
  readonly evidence: readonly EvidenceRef[];
}

/** Arista del catálogo ya validada (los ids de `CatalogEdgeSpec` convertidos con `parseNodeId`). */
export interface CatalogEdge {
  readonly from: NodeId;
  readonly to: NodeId;
  readonly level: 'table' | 'column';
  readonly kind: 'value' | 'control' | 'filter' | 'integration';
  readonly role: EdgeRole;
}
export interface DeclaredCatalog {
  readonly edges: readonly CatalogEdge[];
  /** Clasificación por columna, con clave `<dataset>.<columna>`. */
  readonly classification: Readonly<Record<string, Classification>>;
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Ejecución del pipeline                                                                                             */
/* ------------------------------------------------------------------------------------------------------------------ */

export type FailureReason = 'column-not-found' | 'source-unavailable' | 'schema-mismatch' | 'fan-out-limit';
export type SkipReason = 'upstream-failed' | 'no-change' | 'source-removed';
/** Motivo (cerrado, sin valores) de una operación o ejecución fallida u omitida. */
export type RunReason = FailureReason | SkipReason;

/** Destino terminal de CADA fila de entrada de una operación (disposición única, A2). */
export type Disposition =
  | { readonly kind: 'passed' }
  | { readonly kind: 'rejected'; readonly ruleId: string; readonly ruleVersion: number }
  | { readonly kind: 'duplicate'; readonly ofOrdinal: number; readonly exact: boolean }
  | { readonly kind: 'orphan'; readonly key: string }
  | { readonly kind: 'failed'; readonly reason: FailureReason }
  | { readonly kind: 'skipped'; readonly reason: SkipReason };

/**
 * Procedencia por fila de UNA operación y UNA salida (why-provenance), en formato CSR. La fila de salida `i`
 * (0-based; ordinal = i + 1) tiene como entradas los índices `offsets[i] .. offsets[i + 1] − 1` de `slots`, `ordinals`
 * y `roleMasks`, que son arreglos paralelos. Una operación con varias salidas aporta varios `RowProvenance`.
 *
 * `offsets.length = filas de salida + 1`; `offsets[0] = 0`; no decrecientes. `slots[j]` indexa `inputs`;
 * `ordinals[j]` es el ordinal (≥ 1) en esa entrada; `roleMasks[j]` es una máscara de `ROW_ROLE`.
 * `dispositions[s][o − 1]` es el destino de la fila `o` de la entrada `s`.
 */
export interface RowProvenance {
  readonly opId: OpId;
  readonly op: OperationKind;
  readonly output: VersionRef;
  readonly inputs: readonly VersionRef[];
  readonly offsets: readonly number[];
  readonly slots: readonly number[];
  readonly ordinals: readonly number[];
  readonly roleMasks: readonly number[];
  readonly dispositions: readonly (readonly Disposition[])[];
}

export interface OpRecord {
  readonly opId: OpId;
  readonly op: OperationKind;
  readonly status: 'succeeded' | 'failed' | 'skipped';
  readonly reason?: RunReason;
  /** Nombre de la columna implicada en un fallo (`column-not-found`). Es un nombre, nunca un valor. */
  readonly column?: string;
  readonly inputRows: number;
  readonly outputRows: number;
  readonly rejected: number;
  readonly duplicates: number;
  readonly orphans: number;
  /** Filas de salida adicionales por multiplicidad declarada del join (fan-out). */
  readonly fanOutExtra: number;
  readonly rule?: { readonly id: string; readonly version: number };
}

/**
 * Una ejecución de un proceso en una época. `epoch`: 0 = configuración base, k ≥ 1 = `config.epochs[k − 1]`.
 * `evidencePresent = false` ⇒ el motor NO emite aristas ni `RowProvenance` de esta ejecución (E6); sus `OpRecord`
 * se conservan. `readsComplete = false` ⇒ la ejecución no declara exhaustivamente lo que leyó (dependencia oculta).
 */
export interface RunRecord {
  readonly runId: RunId;
  readonly processId: string;
  readonly epoch: number;
  readonly startedAt: number;
  readonly finishedAt: number;
  readonly status: 'succeeded' | 'failed' | 'skipped';
  readonly reason?: RunReason;
  readonly inputs: readonly VersionRef[];
  readonly outputs: readonly VersionRef[];
  readonly ops: readonly OpRecord[];
  readonly evidencePresent: boolean;
  readonly readsComplete: boolean;
}

export interface DatasetVersion extends VersionRef {
  /** Instante simulado en que nace la versión (= `finishedAt` de la ejecución que la produjo). */
  readonly createdAt: number;
  /** Id de la ejecución que la produjo, o `'source'` si es una fuente. */
  readonly producedBy: RunId | 'source';
  /** Huella de contenido (`fingerprintOf(canonicalStringify(filas))`): una versión nueva solo existe si cambia (A7). */
  readonly contentHash: string;
  readonly rowCount: number;
  readonly schema: readonly string[];
  readonly classification: Readonly<Record<string, Classification>>;
}

/** Estado de una celda (I14): ausente ≠ 0 ≠ no disponible. */
export type CellState =
  | { readonly kind: 'value'; readonly value: number }
  | { readonly kind: 'absent'; readonly reason: 'no-group-rows' }
  | { readonly kind: 'unavailable'; readonly reason: string };

/**
 * Celda de un dataset. `rowKey` es la clave de negocio de la fila: la ciudad en `gold.ventas_ciudad` e
 * `ind.ventas_por_ciudad`, y `'*'` (SINGLE_ROW_KEY) en datasets de una sola fila (`ind.total_ventas`).
 */
export interface CellRef {
  readonly dataset: DatasetId;
  readonly rowKey: string;
  readonly column: string;
  readonly version?: number;
}

/** Pasos de la reproducción (A10): solo eventos del motor; el estado en el paso k es el prefijo `seq ≤ k`. */
export type TraceEvent =
  | { readonly seq: number; readonly kind: 'run-start'; readonly runId: RunId; readonly at: number }
  | { readonly seq: number; readonly kind: 'op'; readonly opId: OpId; readonly at: number }
  | { readonly seq: number; readonly kind: 'version'; readonly ref: VersionRef; readonly at: number }
  | { readonly seq: number; readonly kind: 'run-end'; readonly runId: RunId; readonly at: number };

export interface PipelineRun {
  readonly config: PipelineConfig;
  readonly versions: readonly DatasetVersion[];
  readonly runs: readonly RunRecord[];
  readonly provenance: readonly RowProvenance[];
  /** Nodos y aristas de tabla, columna y ejecución (los de registro se materializan bajo demanda desde `provenance`). */
  readonly emitted: { readonly nodes: readonly LineageNode[]; readonly edges: readonly LineageEdge[] };
  readonly catalog: DeclaredCatalog;
  readonly events: readonly TraceEvent[];
  /** Filas por versión (`ds@v`), en el orden de `DatasetVersion.schema`. */
  readonly tables: Readonly<Record<string, readonly (readonly Scalar[])[]>>;
  /** `fingerprintOf(canonicalStringify(run sin el campo fingerprint))` (I11). */
  readonly fingerprint: string;
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Contratos del motor (los implementa B1)                                                                            */
/* ------------------------------------------------------------------------------------------------------------------ */

export type PipelineResult =
  | { readonly status: 'ok'; readonly run: PipelineRun }
  | { readonly status: 'rejected'; readonly reasons: readonly string[] };

/** Ganchos de mutación focalizada (§19) del LADO MOTOR. En producción son `undefined`. */
export interface EngineHooks {
  readonly skipDedupe?: boolean;
  readonly dropFilterEdges?: boolean;
}

export type ConfigParseResult =
  | { readonly ok: true; readonly config: PipelineConfig; readonly adjustments: readonly string[] }
  | { readonly ok: false; readonly reasons: readonly string[] };

/** `runPipeline` nunca lanza: devuelve `rejected` con motivos. */
export type RunPipelineFn = (config: PipelineConfig, hooks?: EngineHooks) => PipelineResult;
/** `parsePipelineConfig` nunca lanza; normaliza con ajustes explicados o rechaza con motivos. */
export type ParsePipelineConfigFn = (input: unknown) => ConfigParseResult;

/* ------------------------------------------------------------------------------------------------------------------ */
/* Consultas (las implementa B2). `queryLineage` NO importa el motor: `ctx.rerun` se inyecta.                          */
/* ------------------------------------------------------------------------------------------------------------------ */

export type AsOf =
  | { readonly kind: 'latest' }
  | { readonly kind: 'time'; readonly at: number }
  | { readonly kind: 'version'; readonly dataset: DatasetId; readonly version: number };

export interface QueryLimits {
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxEdges: number;
  readonly maxPaths: number;
  readonly maxCycleReports: number;
}

/** Ganchos de mutación focalizada del LADO CONSULTA. En producción son `undefined`. */
export interface QueryHooks {
  readonly includeInformativeInContributions?: boolean;
  readonly leakRestricted?: boolean;
  readonly ignoreRecordedVersions?: boolean;
  readonly skipCycleGuard?: boolean;
}

export interface QueryContext {
  readonly role: Role;
  /** `naive-latest` existe solo para reproducir el incidente 3 (`wrong-version`). */
  readonly resolution?: 'run-recorded' | 'naive-latest';
  /** Reejecución inyectada (efectivo, I7). Sin ella, `impact` en modo `effective` devuelve `not-evaluable`. */
  readonly rerun?: (config: PipelineConfig) => PipelineResult;
  readonly limits?: Partial<QueryLimits>;
  readonly hooks?: QueryHooks;
}

export interface Filters {
  readonly kinds?: readonly EdgeKind[];
  readonly levels?: readonly Level[];
  readonly statuses?: readonly LinkStatus[];
  readonly includeInformative?: boolean;
}

export type LineageQuery =
  | ({ readonly kind: 'upstream' | 'downstream'; readonly from: NodeId; readonly maxDepth?: number; readonly asOf?: AsOf } & Filters)
  | { readonly kind: 'contributions'; readonly cell: CellRef; readonly asOf?: AsOf; readonly level?: 'silver' | 'raw'; readonly page?: { readonly cursor: number; readonly size: number } }
  | { readonly kind: 'impact'; readonly change: Change; readonly mode: 'potential' | 'effective'; readonly level?: Level }
  | { readonly kind: 'rootCause'; readonly cell: CellRef; readonly expected?: number; readonly baseline?: AsOf }
  | { readonly kind: 'explainPath'; readonly from: NodeId; readonly to: NodeId; readonly maxPaths?: number };

/**
 * «Nunca ocultar sin contar» (I18): `shownNodes + hiddenNodes = totalNodes` y `shownEdges + hiddenEdges = totalEdges`.
 * `atDepth`: primera profundidad truncada (el resultado es completo hasta `atDepth − 1`), o `null` si no se truncó.
 */
export interface Truncation {
  readonly totalNodes: number;
  readonly shownNodes: number;
  readonly hiddenNodes: number;
  readonly totalEdges: number;
  readonly shownEdges: number;
  readonly hiddenEdges: number;
  readonly atDepth: number | null;
}
export interface CycleReport {
  readonly witness: readonly NodeId[];
  readonly size: number;
}
export interface Reached {
  readonly node: LineageNode;
  readonly depth: number;
  readonly pathKinds: readonly EdgeKind[];
  readonly weakestStatus: LinkStatus;
  readonly narrowing?: 'record' | 'column-wide';
}

export interface GraphResult {
  readonly nodes: readonly LineageNode[];
  readonly edges: readonly LineageEdge[];
  readonly reached: readonly Reached[];
  readonly truncation: Truncation;
  readonly cycles: readonly CycleReport[];
}

export interface Contribution {
  readonly source: RecordRef;
  readonly via: readonly NodeId[];
  readonly value: number;
  /** > 1 solo por multiplicidad declarada de un join (I2, incidente 4). */
  readonly multiplicity: number;
  readonly status: LinkStatus;
}
export type Reconstruction =
  | { readonly kind: 'exact'; readonly sum: number; readonly level: 'silver' | 'raw' }
  | { readonly kind: 'not-evaluable'; readonly reason: string; readonly brokenAt: NodeId | null }
  | { readonly kind: 'mismatch'; readonly sum: number; readonly expected: number };
export interface ContributionsResult {
  readonly cell: CellRef;
  readonly value: CellState;
  readonly contributions: readonly Contribution[];
  readonly distinctSources: number;
  readonly reconstruction: Reconstruction;
  /** Rechazadas, duplicadas y huérfanas: evidencia aparte, nunca contribuyentes. */
  readonly related: readonly { readonly node: LineageNode; readonly relation: EdgeRole }[];
  readonly truncation: Truncation;
}

/** Cociente exacto con enteros (evita decimales, I14): `inPotential / potential`. `null` si el potencial es vacío. */
export interface Precision {
  readonly effectiveInPotential: number;
  readonly potential: number;
}
export interface ImpactItem {
  readonly node: LineageNode;
  readonly pathKinds: readonly EdgeKind[];
  readonly narrowing: 'record' | 'column-wide';
  readonly change?: { readonly before: CellState; readonly after: CellState; readonly delta: 'changed' | 'removed' | 'added' };
}
export interface ImpactResult {
  readonly mode: 'potential' | 'effective';
  readonly potential: readonly ImpactItem[];
  readonly effective?: readonly ImpactItem[];
  readonly reachableUnchanged?: readonly ImpactItem[];
  /** `effective \ potential`; no vacío ⇒ linaje incompleto (dependencia oculta). */
  readonly falseNegatives?: readonly ImpactItem[];
  readonly precision?: Precision | null;
  readonly rowsToReprocess: number;
  readonly rowsTotal: number;
  readonly truncation: Truncation;
}

/**
 * Destino actual de una fila de la línea base que ya no contribuye (candidata «ausente»): borrada de la fuente, rechazada por
 * una regla, duplicada, huérfana o sin destino identificable. Nunca lleva valores de datos.
 */
export type RootCauseDisposition =
  | { readonly kind: 'removed' }
  | { readonly kind: 'rejected'; readonly ruleId: string; readonly ruleVersion: number }
  | { readonly kind: 'duplicate'; readonly ofOrdinal: number }
  | { readonly kind: 'orphan' }
  | { readonly kind: 'unknown' };

export interface RootCauseCandidate {
  readonly source: RecordRef;
  readonly column: string;
  readonly before: number | null;
  readonly after: number;
  readonly explainsDelta: boolean;
  readonly propagatedTo: readonly NodeId[];
  /** Solo en candidatas que estaban en la línea base y ya no contribuyen (`after = 0`); `source` apunta a la versión de la línea base. */
  readonly disposition?: RootCauseDisposition;
}
export interface RootCauseResult {
  readonly candidates: readonly RootCauseCandidate[];
  /** Candidatas totales antes del recorte (Gate F10 / G03). `candidates.length <= totalCandidates`. */
  readonly totalCandidates: number;
  /** `true` si el motor recortó la lista a `MAX_CANDIDATES` (`totalCandidates > candidates.length`). */
  readonly truncated: boolean;
  /** Cómo se alinearon las filas de la línea base con las vigentes: por identidad física (registro de operaciones), por heurística de respaldo, o sin línea base. */
  readonly alignment: 'physical' | 'heuristic' | 'none';
  readonly propagation: GraphResult;
}

export interface PathsResult {
  readonly paths: readonly (readonly EdgeId[])[];
  /** `saturated`: el conteo superó el entero seguro. Con ciclos, el conteo no está disponible y se explica el motivo. */
  readonly pathCount: { readonly value: number; readonly saturated: boolean } | { readonly unavailable: string };
  readonly truncation: Truncation;
}

export type LineageData = GraphResult | ContributionsResult | ImpactResult | RootCauseResult | PathsResult;

/** Resultado de una consulta. `D` se estrecha con `ResultOf<Q>` para no obligar a `switch` en las vistas. */
export type LineageResult<D extends LineageData = LineageData> =
  | { readonly status: 'ok'; readonly query: LineageQuery; readonly data: D }
  | { readonly status: 'not-evaluable'; readonly reason: string }
  | { readonly status: 'invalid'; readonly reason: string };

export type ResultOf<Q extends LineageQuery> = Q extends { readonly kind: 'upstream' | 'downstream' }
  ? GraphResult
  : Q extends { readonly kind: 'contributions' }
    ? ContributionsResult
    : Q extends { readonly kind: 'impact' }
      ? ImpactResult
      : Q extends { readonly kind: 'rootCause' }
        ? RootCauseResult
        : Q extends { readonly kind: 'explainPath' }
          ? PathsResult
          : never;

/**
 * Firma de `queryLineage`: nunca lanza y todo resultado sale redactado según `ctx.role`. Es la «sobrecarga genérica»
 * como tipo; el módulo de consultas no importa el motor.
 */
export type QueryLineageFn = <Q extends LineageQuery>(run: PipelineRun, query: Q, ctx: QueryContext) => LineageResult<ResultOf<Q>>;

/* ------------------------------------------------------------------------------------------------------------------ */
/* Valores de celda y redacción (los implementa B2)                                                                   */
/* ------------------------------------------------------------------------------------------------------------------ */

/** Referencia a un valor concreto de una fila. Los valores viajan como referencia y se resuelven con el rol. */
export interface ValueRef {
  readonly dataset: DatasetId;
  readonly version: number;
  readonly ordinal: number;
  readonly column: string;
}
/** Valor tras la redacción: visible, enmascarado (texto) u oculto. Nunca lleva el original si no es visible. */
export type ValueView =
  | { readonly visibility: 'visible'; readonly value: Scalar }
  | { readonly visibility: 'masked'; readonly text: string }
  | { readonly visibility: 'hidden' };
export type ResolveValueFn = (run: PipelineRun, ref: ValueRef, role: Role) => ValueView | null;
