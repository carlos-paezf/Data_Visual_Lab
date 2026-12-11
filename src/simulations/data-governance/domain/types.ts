/**
 * Tipos de Data Governance (especificación §6). Solo tipos: este archivo no tiene código ejecutable.
 * Los congela B0; B5 puede completar `ImpactReport`, `Metric` y `LabParams` con una resolución en el Apéndice A.
 */
import type {
  Attribute,
  AuditKind,
  BuiltinDenial,
  Classification,
  Effect,
  GrantState,
  IncidentId,
  Layer,
  LifecycleState,
  MaskMethod,
  ObligationKind,
  Operation,
  Outcome,
  PseudonymMode,
  Purpose,
  QualityState,
  ReasonCode,
  Role,
  RuleStatus,
  Tag,
  Usage,
} from './contract';

export type SubjectId = string;
/** Identificador de titular (clave `cliente`). */
export type DataSubjectId = string;
export type AssetId = string;
/** Identificador de activo o patrón con comodín final, p. ej. `gold.*`. */
export type AssetPattern = string;
export type ColumnId = string;
export type RuleId = string;
export type GrantId = string;
export type ExceptionId = string;
export type HoldId = string;
export type RequestId = string;
export type PepId = string;
export type ConsumerId = string;
export type PolicyVersionId = 'v1' | 'v2';

export type Scalar = string | number | boolean | null;
export type Row = Readonly<Record<ColumnId, Scalar>>;

// ── Sujetos y activos ────────────────────────────────────────────────────────────────────────────────────────────────

export interface Subject {
  readonly id: SubjectId;
  readonly label: string;
  /** Conjunto de roles (un incidente puede añadir uno). */
  readonly roles: readonly Role[];
  /** Atributos ABAC. Ausente ≠ `false`: un atributo ausente produce `indeterminada`. */
  readonly attributes: Readonly<Partial<Record<Attribute, Scalar>>>;
}

export interface ColumnSpec {
  readonly id: ColumnId;
  readonly type: 'string' | 'integer' | 'boolean' | 'date';
  readonly classification: Classification;
  readonly tags: readonly Tag[];
  /** Finalidades admitidas para exponer la columna (D-FINALIDAD). Si la columna es ≥ confidencial, una lista vacía no admite ninguna finalidad (falla cerrado, A.14). */
  readonly purposes: readonly Purpose[];
}

export interface Asset {
  readonly id: AssetId;
  readonly layer: Layer;
  readonly columns: readonly ColumnSpec[];
  readonly owner: SubjectId;
  readonly steward: SubjectId;
  readonly custodian: SubjectId;
  readonly quality: QualityState;
  /** Columna que identifica al titular (para poblaciones, supresión y retención), o `null` si el activo es agregado. */
  readonly dataSubjectColumn: ColumnId | null;
  /** Retención en ticks tras la baja del titular, o `null`. */
  readonly retentionTicks: number | null;
  /** Activos de los que se deriva (linaje mínimo para impacto y supresión). */
  readonly derivedFrom: readonly AssetId[];
}

export interface Table {
  readonly asset: AssetId;
  readonly rows: readonly Row[];
}

// ── Política ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface ResourceSelector {
  readonly assets: readonly AssetPattern[];
  /** Columnas alcanzadas; `'*'` = todas las del activo. */
  readonly columns: readonly ColumnId[] | '*';
}

export type Condition =
  | { readonly kind: 'attr-eq'; readonly attr: Attribute; readonly value: Scalar }
  /** Existe una autorización activa que cubre la solicitud (P-ENG-TEMP). */
  | { readonly kind: 'grant-active' }
  /** La `calidad` del activo de origen de una publicación (P-PUBLISH-GOLD). */
  | { readonly kind: 'source-quality'; readonly value: QualityState }
  /** El sujeto es Owner de todos los activos alcanzados por lo que aprueba (P-OWNER-APPROVE). */
  | { readonly kind: 'is-asset-owner' }
  | { readonly kind: 'all'; readonly of: readonly Condition[] };

export type Obligation =
  | { readonly kind: 'project-only'; readonly columns: readonly ColumnId[] }
  | { readonly kind: 'mask'; readonly column: ColumnId; readonly method: MaskMethod }
  | { readonly kind: 'pseudonymize'; readonly column: ColumnId; readonly mode: PseudonymMode }
  | { readonly kind: 'generalize'; readonly column: ColumnId; readonly level: number }
  | { readonly kind: 'suppress-small-groups'; readonly k: number }
  | { readonly kind: 'row-filter'; readonly column: ColumnId; readonly equals: Scalar }
  | { readonly kind: 'no-export' }
  | { readonly kind: 'watermark' }
  | { readonly kind: 'redact-metadata' };

export interface RuleTarget {
  readonly roles: readonly Role[] | '*';
  readonly operations: readonly Operation[];
  /** Cada origen de la solicitud debe quedar cubierto por algún selector; las columnas usadas deben estar en su alcance. */
  readonly resources: readonly ResourceSelector[];
  readonly purposes: readonly Purpose[] | '*';
  /** Solo `publish`: destinos admitidos. */
  readonly publishTo?: readonly AssetPattern[];
}

interface RuleBase {
  readonly id: RuleId;
  readonly description: string;
  /** Una prohibición estructural no es exceptuable y prevalece sobre todo (§5.2). */
  readonly structural: boolean;
  readonly exceptionable: boolean;
}

export interface PermitRule extends RuleBase {
  readonly effect: Extract<Effect, 'permit'>;
  readonly target: RuleTarget;
  readonly condition?: Condition;
  readonly obligations: readonly Obligation[];
}

export interface DenyRule extends RuleBase {
  readonly effect: Extract<Effect, 'deny'>;
  readonly builtin: BuiltinDenial;
}

export type Rule = PermitRule | DenyRule;

export interface DifferencingControl {
  readonly enabled: boolean;
  readonly windowTicks: number;
  readonly maxHistory: number;
}

export interface PolicySet {
  readonly version: PolicyVersionId;
  readonly validFrom: number;
  readonly rules: readonly Rule[];
  readonly differencing: DifferencingControl;
}

export interface RetentionRule {
  readonly id: RuleId;
  readonly assets: readonly AssetPattern[];
  readonly ticksAfterExit: number;
}

export interface LegalHold {
  readonly id: HoldId;
  readonly assets: readonly AssetPattern[];
  readonly dataSubjects: readonly DataSubjectId[];
  readonly from: number;
  readonly liftedAt?: number;
  readonly reason: string;
}

// ── Autorizaciones y excepciones ─────────────────────────────────────────────────────────────────────────────────────

export interface Scope {
  readonly subjects: readonly SubjectId[];
  readonly operations: readonly Operation[];
  readonly resources: readonly ResourceSelector[];
  readonly purposes: readonly Purpose[];
}

/** Intervalo semiabierto `[from, to)` en ticks. */
export interface Validity {
  readonly from: number;
  readonly to: number;
}

export interface GrantDraft {
  readonly id: GrantId;
  readonly scope: Scope;
  readonly validity: Validity;
  readonly requestedBy: SubjectId;
}

export interface Grant extends GrantDraft {
  readonly approvedBy: SubjectId;
  readonly approvedAt: number;
  readonly revokedAt?: number;
  /** Quién revocó la autorización (propuesta de contrato aceptada en B5). */
  readonly revokedBy?: SubjectId;
}

/** Estado de una autorización en un tick (§5.5). */
export interface GrantStatusAt {
  readonly grantId: GrantId;
  readonly t: number;
  readonly state: GrantState;
}

/** Estado de ciclo de vida de los datos de un titular en un activo (§5.6). */
export interface LifecycleRecord {
  readonly asset: AssetId;
  readonly dataSubject: DataSubjectId;
  readonly state: LifecycleState;
  readonly since: number;
  /** Titular excluido de lecturas analíticas mientras su supresión está pendiente (A.3). */
  readonly quarantined: boolean;
  readonly holdId?: HoldId;
}

/** Tipo de unidad de supresión (A.13): `contacto` (nombre, documento, correo), `resto` (las demás columnas) o `fila` (ventas). */
export type UnitKind = 'contacto' | 'resto' | 'fila';
export type LifecycleAction = 'executed' | 'deferred' | 'scheduled' | 'subject-exit' | 'hold-lifted';
export type LifecycleCause = 'delete-request' | 'hold-lifted' | 'retention' | 'subject-exit';

/** Evento de ciclo de vida para la auditoría `lifecycle` (I6). Movido desde `lifecycle.ts` (propuesta de contrato aceptada). */
export interface LifecycleEvent {
  readonly t: number;
  readonly action: LifecycleAction;
  readonly cause: LifecycleCause;
  /** Clave de la unidad (`asset:dataSubject:kind`); ausente en `hold-lifted`. */
  readonly unit?: string;
  readonly asset?: AssetId;
  readonly dataSubject?: DataSubjectId;
  readonly kind?: UnitKind;
  readonly columns?: readonly ColumnId[] | 'row';
  readonly holdId?: HoldId;
  readonly requestId?: RequestId;
  /** Incidente 8: la unidad estaba diferida por una conservación y se ejecutó ignorándola. */
  readonly ignoredHold?: boolean;
}

/** Ganchos de mutación del PDP (§6): SOLO pruebas. Movido desde `policy/hooks.ts`. */
export type EngineHooks = {
  /** Mutante: gana cualquier permiso (`P ∨ E`), sin respetar denegaciones ni prohibiciones estructurales. */
  combine?: 'permit-overrides';
  /** Mutante: sin permiso ni excepción tampoco se deniega (se apaga la denegación por defecto). */
  disableDefaultDeny?: boolean;
  /** Mutante: la revocación de una autorización no cuenta (§5.5). */
  ignoreRevocation?: boolean;
  /** Mutante: un permiso indeterminado se trata como aplicable y una denegación indeterminada como no aplicable. */
  indeterminateAsPermit?: boolean;
};

/** Ganchos de mutación del PEP (§6): SOLO pruebas. Movido desde `enforce/hooks.ts`. */
export interface EnforceHooks {
  /** Ignora todas las obligaciones de este tipo (como si el PEP no las aplicara). */
  readonly skipObligation?: ObligationKind;
  /** Ordena por el valor ORIGINAL de la columna en lugar del protegido (defecto de WLL, I19). */
  readonly sortOriginal?: boolean;
  /** La traza deja pasar los literales de predicado y los valores protegidos (I8). */
  readonly leakTrace?: boolean;
}

export interface ExceptionDraft {
  readonly id: ExceptionId;
  readonly scope: Scope;
  readonly validity: Validity;
  readonly requestedBy: SubjectId;
  /** Denegaciones exceptuables que cancela; vacío = solo suple la ausencia de permiso. */
  readonly overrides: readonly RuleId[];
  readonly obligations: readonly Obligation[];
  readonly justification: string;
}

export interface PolicyException extends ExceptionDraft {
  readonly approvedBy: SubjectId;
  readonly approvedAt: number;
  /** Versión de política vigente al crearla; con otra versión queda «por revisar» (§5.5). */
  readonly createdUnder: PolicyVersionId;
}

// ── Consultas y solicitudes ──────────────────────────────────────────────────────────────────────────────────────────

export interface ColumnRef {
  readonly asset: AssetId;
  readonly column: ColumnId;
}

export interface Predicate {
  readonly col: ColumnRef;
  readonly op: 'eq' | 'neq' | 'in';
  /** El valor existe solo en la ejecución: la auditoría guarda su clase (`literal:str`), nunca el valor ni su hash. */
  readonly value: Scalar | readonly Scalar[];
}

export interface Measure {
  readonly fn: 'count' | 'count-distinct' | 'sum';
  readonly col?: ColumnRef;
  readonly as: string;
}

export interface QueryShape {
  /** Uno o dos activos de origen. */
  readonly source: readonly AssetId[];
  readonly projection: readonly ColumnRef[] | 'all';
  readonly predicates: readonly Predicate[];
  readonly join?: { readonly left: ColumnRef; readonly right: ColumnRef };
  readonly sort?: readonly ColumnRef[];
  readonly aggregate?: { readonly groupBy: readonly ColumnRef[]; readonly measures: readonly Measure[] };
}

export interface ColumnUse {
  readonly usage: Usage;
  readonly col: ColumnRef;
}

interface RequestBase {
  readonly id: RequestId;
  readonly t: number;
  readonly seq: number;
  readonly subject: SubjectId;
  readonly purpose: Purpose | null;
  readonly pep: PepId;
  /** Solicitud derivada (p. ej. la exportación de una lectura): hereda sus obligaciones (§5.3). */
  readonly derivedFrom?: RequestId;
}

export interface QueryRequest extends RequestBase {
  readonly operation: Extract<Operation, 'read' | 'read-aggregate' | 'export'>;
  readonly shape: QueryShape;
}

export interface PublishRequest extends RequestBase {
  readonly operation: Extract<Operation, 'publish'>;
  readonly from: AssetId;
  readonly columns: readonly ColumnId[];
  readonly to: AssetId;
}

export interface DeleteRequest extends RequestBase {
  readonly operation: Extract<Operation, 'delete'>;
  readonly dataSubject: DataSubjectId;
  readonly assets: readonly AssetPattern[];
}

export interface ApproveRequest extends RequestBase {
  readonly operation: Extract<Operation, 'grant-approve'>;
  readonly target: { readonly kind: 'grant'; readonly draft: GrantDraft } | { readonly kind: 'exception'; readonly draft: ExceptionDraft };
}

export interface CatalogViewRequest extends RequestBase {
  readonly operation: Extract<Operation, 'catalog-view'>;
  readonly asset: AssetId;
}

export type Request = QueryRequest | PublishRequest | DeleteRequest | ApproveRequest | CatalogViewRequest;

// ── Contexto de decisión ─────────────────────────────────────────────────────────────────────────────────────────────

/** Respuesta agregada ya entregada, para la diferenciación (§5.4). */
export interface AnsweredPopulation {
  readonly requestId: RequestId;
  readonly subject: SubjectId;
  readonly purpose: Purpose | null;
  readonly t: number;
  readonly seq: number;
  readonly population: readonly DataSubjectId[];
}

/** Todo lo que lee una decisión: nada oculto (I7). El motor calcula `policyHash` y `contextDigest` a partir de esto. */
export interface DecisionContext {
  readonly policy: PolicySet;
  readonly subjects: readonly Subject[];
  readonly assets: readonly Asset[];
  readonly grants: readonly Grant[];
  readonly exceptions: readonly PolicyException[];
  readonly holds: readonly LegalHold[];
  /** Reglas desactivadas por un incidente (p. ej. D-USO-INDIRECTO en el incidente 9). */
  readonly disabledRules: readonly RuleId[];
  /** Decisiones previas, para `derivedFrom` (§5.3). */
  readonly decisions: Readonly<Record<RequestId, Decision>>;
  /** Respuestas entregadas con la diferenciación activa en la versión vigente (A.13). */
  readonly history: readonly AnsweredPopulation[];
  /** Titulares en cuarentena (A.3). */
  readonly quarantined: readonly DataSubjectId[];
}

// ── Decisión, aplicación y evidencia ─────────────────────────────────────────────────────────────────────────────────

export interface Reason {
  readonly code: ReasonCode;
  readonly ruleId?: RuleId;
  readonly column?: ColumnId;
  readonly usage?: Usage;
  readonly attribute?: Attribute;
  readonly grantId?: GrantId;
  readonly exceptionId?: ExceptionId;
  readonly holdId?: HoldId;
}

export interface RuleEval {
  readonly ruleId: RuleId;
  readonly status: RuleStatus;
  /** Atributo cuya ausencia volvió indeterminada la regla. */
  readonly missing?: Attribute;
}

/** Unidad de supresión (§5.6): un activo y un titular, con las columnas o la fila completa. */
export interface DeletionUnit {
  readonly asset: AssetId;
  readonly dataSubject: DataSubjectId;
  readonly columns: readonly ColumnId[] | 'row';
  readonly status: 'executed' | 'deferred';
  readonly holdId?: HoldId;
}

export interface Decision {
  readonly requestId: RequestId;
  readonly t: number;
  readonly policyVersion: PolicyVersionId;
  readonly policyHash: string;
  readonly outcome: Outcome;
  /** Fase que fijó el resultado final: `enforce` puede degradar a DENY (§5.2). */
  readonly phase: 'decide' | 'enforce';
  /** Ordenadas por nivel; la primera es la principal. */
  readonly reasons: readonly Reason[];
  readonly considered: readonly RuleEval[];
  /** Orden canónico (etapa, columna, regla). */
  readonly obligations: readonly Obligation[];
  readonly grantId?: GrantId;
  readonly exceptionId?: ExceptionId;
  readonly units?: readonly DeletionUnit[];
  /** A.16: columnas del project-only sintético de D-FINALIDAD (comodín); solo restringe la exposición, no los usos. */
  readonly derivedProjection?: readonly ColumnId[];
  readonly contextDigest: string;
}

export interface ObligationEffect {
  readonly kind: Obligation['kind'];
  readonly column?: ColumnId;
  /** Celdas transformadas, filas filtradas o grupos suprimidos según el tipo. */
  readonly count: number;
  /** Obligación absorbida por otra más fuerte sobre la misma columna. */
  readonly subsumed?: boolean;
}

export interface ColumnStatsView {
  readonly column: ColumnId;
  readonly type: ColumnSpec['type'];
  readonly classification: Classification;
  /** `null` cuando `redact-metadata` la oculta. */
  readonly stats: { readonly distinct: number; readonly min: Scalar; readonly max: Scalar; readonly examples: readonly Scalar[] } | null;
}

/** Lo entregado al solicitante. Nunca contiene valores originales de columnas protegidas (I3). */
export interface EnforcedResult {
  readonly requestId: RequestId;
  readonly columns: readonly string[];
  readonly rows: readonly Row[];
  readonly suppressedGroups: number;
  readonly columnsDropped: readonly ColumnRef[];
  readonly effects: readonly ObligationEffect[];
  readonly watermark?: string;
  /** Titulares que contribuyen a alguna celda entregada, ordenados. */
  readonly population: readonly DataSubjectId[];
  readonly catalog?: readonly ColumnStatsView[];
}

export interface AuditRecord {
  readonly seq: number;
  readonly pep: PepId;
  readonly pepSeq: number;
  readonly kind: AuditKind;
  readonly t: number;
  readonly requestId: RequestId;
  /** Forma de la solicitud con los literales sustituidos por su clase (§5.4). */
  readonly requestShape: string;
  readonly policyVersion: PolicyVersionId;
  readonly policyHash: string;
  readonly rules: readonly RuleEval[];
  readonly exceptionId?: ExceptionId;
  readonly grantId?: GrantId;
  readonly outcome: Outcome;
  readonly reasons: readonly Reason[];
  readonly effects: readonly ObligationEffect[];
  readonly contextDigest: string;
  readonly prevHash: string;
  readonly hash: string;
}

/** Acceso observado en un PEP (lo que realmente se entregó), para la conciliación (I17). */
export interface AccessLogEntry {
  readonly pep: PepId;
  readonly t: number;
  readonly requestId: RequestId;
  readonly delivered: boolean;
  /** Identificador del registro de auditoría que respalda la entrega, si existe. */
  readonly auditSeq?: number;
}

// ── Escenario y ejecución ────────────────────────────────────────────────────────────────────────────────────────────

interface EventBase {
  readonly t: number;
  readonly seq: number;
}

export type ScenarioEvent =
  | (EventBase & { readonly kind: 'request'; readonly request: Request })
  | (EventBase & { readonly kind: 'revoke-grant'; readonly grantId: GrantId; readonly by: SubjectId })
  | (EventBase & { readonly kind: 'activate-policy'; readonly version: PolicyVersionId })
  | (EventBase & { readonly kind: 'lift-hold'; readonly holdId: HoldId })
  | (EventBase & { readonly kind: 'reclassify'; readonly asset: AssetPattern; readonly column: ColumnId; readonly classification: Classification })
  | (EventBase & { readonly kind: 'assign-role'; readonly subject: SubjectId; readonly role: Role })
  | (EventBase & { readonly kind: 'set-quality'; readonly asset: AssetId; readonly quality: QualityState })
  | (EventBase & { readonly kind: 'subject-exit'; readonly dataSubject: DataSubjectId })
  | (EventBase & { readonly kind: 'lifecycle-run' })
  | (EventBase & { readonly kind: 'incident'; readonly incident: IncidentId; readonly active: boolean })
  | (EventBase & { readonly kind: 'impact-analysis'; readonly version: PolicyVersionId });

export interface Consumer {
  readonly id: ConsumerId;
  readonly label: string;
  /** Solicitud representativa que el consumidor hace de forma recurrente (M15). */
  readonly request: Request;
}

export interface ImpactEntry {
  readonly consumer: ConsumerId;
  readonly before: Outcome;
  readonly after: Outcome;
  readonly suppressedGroupsBefore: number;
  readonly suppressedGroupsAfter: number;
  readonly reasonsAfter: readonly Reason[];
}

export interface ImpactReport {
  readonly t: number;
  readonly from: PolicyVersionId;
  readonly to: PolicyVersionId;
  readonly entries: readonly ImpactEntry[];
  /** Excepciones creadas con la versión anterior que cancelan reglas modificadas. */
  readonly exceptionsToReview: readonly ExceptionId[];
}

export interface Incident {
  readonly id: IncidentId;
  readonly title: string;
  readonly activation: string;
  readonly effect: string;
  readonly recovery: string;
}

export interface Metric {
  readonly id: string;
  readonly label: string;
  readonly value: number | null;
  readonly unit: 'count' | 'ratio';
  /** Motivo cuando `value` es `null`. */
  readonly reason?: string;
}

export interface LabParams {
  readonly seed: number;
  readonly dataSubjects: number;
  readonly requests: number;
  readonly rules: number;
  readonly cities: number;
  readonly salesPerSubjectMax: number;
  readonly k: number;
  readonly differencing: boolean;
  readonly differencingWindow: number;
  readonly pepCacheTtl: number;
  readonly legalHold: boolean;
}
