/**
 * Vocabulario cerrado de Data Governance (especificación §6). Lo congela B0: cambiarlo exige una resolución en el Apéndice A.
 *
 * Deliberadamente NO contiene la escala de fuerza de las obligaciones ni su orden de etapas (viven en `enforce/`): el
 * oráculo (`reference.ts`) redeclara este vocabulario como literales propios y una prueba de deriva compara ambos, para que
 * motor y oráculo no compartan un error de especificación por importar los mismos valores (A.6, I10).
 */
import { deepFreeze } from './util/freeze';

const list = <T extends string>(values: readonly T[]): readonly T[] => deepFreeze([...values]);

/** Retícula de clasificación, de menor a mayor sensibilidad (§4.1). */
export const CLASSIFICATIONS = list(['publico', 'interno', 'confidencial', 'restringido'] as const);
export type Classification = (typeof CLASSIFICATIONS)[number];

export const TAGS = list(['identificador-directo', 'identificador-interno', 'cuasi-identificador', 'dato-personal', 'metadato-de-autorizacion'] as const);
export type Tag = (typeof TAGS)[number];

export const ROLES = list(['owner', 'steward', 'custodian', 'engineer', 'scientist', 'analyst', 'auditor', 'marketing'] as const);
export type Role = (typeof ROLES)[number];

/** Atributos ABAC del sujeto. Un atributo ausente vuelve indeterminada la condición que lo use (§5.2). */
export const ATTRIBUTES = list(['area', 'formacion_privacidad', 'vinculo'] as const);
export type Attribute = (typeof ATTRIBUTES)[number];

export const PURPOSES = list(['analisis-comercial', 'auditoria-cumplimiento', 'operacion-plataforma', 'marketing-directo', 'modelado-analitico', 'atencion-titular'] as const);
export type Purpose = (typeof PURPOSES)[number];

export const OPERATIONS = list(['read', 'read-aggregate', 'export', 'publish', 'delete', 'grant-approve', 'catalog-view'] as const);
export type Operation = (typeof OPERATIONS)[number];

/** Usos de una columna derivados de la forma de la consulta (`usesOf`); los juzga solo D-USO-INDIRECTO. */
export const USAGES = list(['filter', 'join', 'sort', 'groupBy'] as const);
export type Usage = (typeof USAGES)[number];

export const LAYERS = list(['source', 'bronze', 'silver', 'gold'] as const);
export type Layer = (typeof LAYERS)[number];

export const QUALITY_STATES = list(['aprobada', 'rechazada'] as const);
export type QualityState = (typeof QUALITY_STATES)[number];

export const EFFECTS = list(['permit', 'deny'] as const);
export type Effect = (typeof EFFECTS)[number];

/** Prohibiciones y denegaciones cuya semántica define el motor (§4.2): no se expresan como objetivo plano. */
export const BUILTIN_DENIALS = list(['purpose-mismatch', 'gold-restricted', 'indirect-use', 'segregation-of-duties', 'legal-hold'] as const);
export type BuiltinDenial = (typeof BUILTIN_DENIALS)[number];

export const OBLIGATION_KINDS = list(['project-only', 'mask', 'pseudonymize', 'generalize', 'suppress-small-groups', 'row-filter', 'no-export', 'watermark', 'redact-metadata'] as const);
export type ObligationKind = (typeof OBLIGATION_KINDS)[number];

export const MASK_METHODS = list(['ultimos-4', 'dominio', 'total'] as const);
export type MaskMethod = (typeof MASK_METHODS)[number];

export const PSEUDONYM_MODES = list(['con-clave', 'sin-clave'] as const);
export type PseudonymMode = (typeof PSEUDONYM_MODES)[number];

export const OUTCOMES = list(['PERMIT', 'PERMIT+O', 'DENY'] as const);
export type Outcome = (typeof OUTCOMES)[number];

/** Estado de una regla en lógica de tres valores, más «no aplica» por objetivo (§5.2). */
export const RULE_STATUSES = list(['aplica', 'no-aplica', 'condicion-falsa', 'indeterminada'] as const);
export type RuleStatus = (typeof RULE_STATUSES)[number];

export const GRANT_STATES = list(['active', 'expired', 'revoked', 'not-yet-valid'] as const);
export type GrantState = (typeof GRANT_STATES)[number];

export const LIFECYCLE_STATES = list(['activo', 'baja', 'retenido', 'suprimido', 'conservado'] as const);
export type LifecycleState = (typeof LIFECYCLE_STATES)[number];

/** Razones de decisión (§6). El orden de esta lista NO es el orden de nivel; el nivel lo fija el motor (§5.2). */
export const REASON_CODES = list([
  'rule-permit',
  'exception-permit',
  'rule-deny',
  'default-deny',
  'indeterminate',
  'condition-false',
  'missing-grant',
  'grant-expired',
  'grant-revoked',
  'grant-not-yet-valid',
  'sod-violation',
  'unauthorized-approver',
  'out-of-scope',
  'exception-expired',
  'exception-rejected',
  'structural-deny',
  'indirect-use',
  'differencing-blocked',
  'obligation-unfulfillable',
  'obligation-incompatible',
  'legal-hold',
  'invalid-request',
] as const);
export type ReasonCode = (typeof REASON_CODES)[number];

export const AUDIT_KINDS = list(['decision', 'lifecycle'] as const);
export type AuditKind = (typeof AUDIT_KINDS)[number];

export const INCIDENT_IDS = list([
  'excessive-permissions',
  'unauthorized-access',
  'purpose-change',
  'misclassification',
  'revocation-not-applied',
  'expired-exception',
  'retention-exceeded',
  'improper-deletion',
  'indirect-exposure',
  'missing-audit-evidence',
] as const);
export type IncidentId = (typeof INCIDENT_IDS)[number];

/** Rango de una clasificación en la retícula (0 = público). */
export function classificationRank(c: Classification): number {
  return CLASSIFICATIONS.indexOf(c);
}
