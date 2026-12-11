/**
 * Oráculo independiente de Data Governance (especificación A.6, I10).
 *
 * Se escribe SOLO a partir del texto de la especificación, de `types.ts` y de los datos de `data/`. No comparte código con
 * el motor (PDP, PEP, consultas, ciclo de vida) ni con `shape.ts`, y no importa VALORES de `contract.ts`: el vocabulario se
 * redeclara aquí como literales (`ORACLE_VOCAB`) y `tests/dg-b3-drift.test.ts` los compara con el contrato.
 *
 * Algoritmos deliberadamente distintos de un recorrido de reglas por niveles:
 *  - Decisión: álgebra booleana de §5.2 (`permit ⇔ ¬S ∧ ¬D ∧ (P ∨ E)`) sobre MÁSCARAS DE BITS (roles, operaciones, finalidades
 *    y columnas por activo). Las razones se acumulan como entradas con nivel y se ordenan al final.
 *  - Datos: el valor visible es una FUNCIÓN POR CELDA (la transformación más fuerte que aplica a esa columna).
 *  - Poblaciones: máscaras de titulares (`Uint32Array`) con `popcount`, contención por AND y diferencia simétrica por XOR.
 *  - Agregados: recalculados desde las tablas base, también `gold.ventas_ciudad`.
 *  - Ejecución: su propio plegador de eventos en orden `(t, seq)`.
 *
 * Alcance (A.6): no cubre los incidentes. Puro y determinista: sin reloj ni azar.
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
import type {
  AnsweredPopulation,
  Asset,
  ColumnRef,
  Condition,
  Decision,
  DecisionContext,
  DeletionUnit,
  ExceptionDraft,
  Grant,
  GrantDraft,
  LegalHold,
  Obligation,
  PermitRule,
  PolicyException,
  PolicySet,
  PolicyVersionId,
  Predicate,
  QueryRequest,
  Reason,
  Request,
  ResourceSelector,
  Row,
  RuleEval,
  Scalar,
  ScenarioEvent,
  Scope,
  Subject,
  Table,
} from './types';

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Vocabulario propio (literales; la prueba de deriva los compara con `contract.ts`)
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

const CLASSIFICATIONS: readonly Classification[] = ['publico', 'interno', 'confidencial', 'restringido'];
const TAGS: readonly Tag[] = ['identificador-directo', 'identificador-interno', 'cuasi-identificador', 'dato-personal', 'metadato-de-autorizacion'];
const ROLES: readonly Role[] = ['owner', 'steward', 'custodian', 'engineer', 'scientist', 'analyst', 'auditor', 'marketing'];
const ATTRIBUTES: readonly Attribute[] = ['area', 'formacion_privacidad', 'vinculo'];
const PURPOSES: readonly Purpose[] = ['analisis-comercial', 'auditoria-cumplimiento', 'operacion-plataforma', 'marketing-directo', 'modelado-analitico', 'atencion-titular'];
const OPERATIONS: readonly Operation[] = ['read', 'read-aggregate', 'export', 'publish', 'delete', 'grant-approve', 'catalog-view'];
const USAGES: readonly Usage[] = ['filter', 'join', 'sort', 'groupBy'];
const LAYERS: readonly Layer[] = ['source', 'bronze', 'silver', 'gold'];
const QUALITY_STATES: readonly QualityState[] = ['aprobada', 'rechazada'];
const EFFECTS: readonly Effect[] = ['permit', 'deny'];
const BUILTIN_DENIALS: readonly BuiltinDenial[] = ['purpose-mismatch', 'gold-restricted', 'indirect-use', 'segregation-of-duties', 'legal-hold'];
const OBLIGATION_KINDS: readonly ObligationKind[] = ['project-only', 'mask', 'pseudonymize', 'generalize', 'suppress-small-groups', 'row-filter', 'no-export', 'watermark', 'redact-metadata'];
const MASK_METHODS: readonly MaskMethod[] = ['ultimos-4', 'dominio', 'total'];
const PSEUDONYM_MODES: readonly PseudonymMode[] = ['con-clave', 'sin-clave'];
const OUTCOMES: readonly Outcome[] = ['PERMIT', 'PERMIT+O', 'DENY'];
const RULE_STATUSES: readonly RuleStatus[] = ['aplica', 'no-aplica', 'condicion-falsa', 'indeterminada'];
const GRANT_STATES: readonly GrantState[] = ['active', 'expired', 'revoked', 'not-yet-valid'];
const LIFECYCLE_STATES: readonly LifecycleState[] = ['activo', 'baja', 'retenido', 'suprimido', 'conservado'];
const REASON_CODES: readonly ReasonCode[] = [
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
];
const AUDIT_KINDS: readonly AuditKind[] = ['decision', 'lifecycle'];
const INCIDENT_IDS: readonly IncidentId[] = [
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
];

/** Escala de fuerza por columna, de menor a mayor (§5.3). Propia del oráculo: el contrato no la tiene. */
const STRENGTH_ASC = ['clear', 'generalize', 'mask-partial', 'pseudo-nokey', 'pseudo-key', 'mask-total', 'eliminated'] as const;
type Strength = (typeof STRENGTH_ASC)[number];

/** Etapas de aplicación (§5.3). `mask` y `pseudonymize` comparten la etapa 4. Las no listadas van al final. */
const STAGE_ORDER = ['row-filter', 'project-only', 'generalize', 'mask', 'pseudonymize', 'suppress-small-groups', 'watermark', 'no-export', 'redact-metadata'] as const;
const STAGE_RANK: Readonly<Record<string, number>> = { 'row-filter': 1, 'project-only': 2, generalize: 3, mask: 4, pseudonymize: 4, 'suppress-small-groups': 6, watermark: 7, 'no-export': 8, 'redact-metadata': 9 };

/** Columnas de contacto: se suprimen primero (A.13). */
const CONTACT_COLUMNS: readonly string[] = ['nombre', 'documento', 'correo'];
/** Clave didáctica del seudónimo con clave (la política no la lleva; viaja en el paquete, I15). */
const PSEUDONYM_KEY = 'clave-didactica-dg';
const DIFF_WINDOW = 30;
const DIFF_HISTORY = 64;
/** Finalidades de las lecturas analíticas que excluyen a los titulares en cuarentena (A.3). */
const QUARANTINE_PURPOSES: readonly Purpose[] = ['analisis-comercial', 'modelado-analitico', 'marketing-directo'];
/** Activos que el oráculo recalcula por su cuenta. */
const ASSET_SILVER_VENTAS = 'silver.ventas';
const ASSET_SILVER_CLIENTES = 'silver.clientes';
const ASSET_GOLD_CIUDAD = 'gold.ventas_ciudad';
const MASK_TOTAL_TEXT = '████';
/** Regiones de la generalización de ciudad (no especificadas en detalle: ver informe). */
const REGIONS: Readonly<Record<string, string>> = { Bogotá: 'Andina', Medellín: 'Andina', Cali: 'Pacífico' };

export const ORACLE_VOCAB = {
  CLASSIFICATIONS,
  TAGS,
  ROLES,
  ATTRIBUTES,
  PURPOSES,
  OPERATIONS,
  USAGES,
  LAYERS,
  QUALITY_STATES,
  EFFECTS,
  BUILTIN_DENIALS,
  OBLIGATION_KINDS,
  MASK_METHODS,
  PSEUDONYM_MODES,
  OUTCOMES,
  RULE_STATUSES,
  GRANT_STATES,
  LIFECYCLE_STATES,
  REASON_CODES,
  AUDIT_KINDS,
  INCIDENT_IDS,
  CONTACT_COLUMNS,
  PSEUDONYM_KEY,
  DIFF_WINDOW,
  DIFF_HISTORY,
  QUARANTINE_PURPOSES,
  STRENGTH_ASC,
  STAGE_ORDER,
} as const;

const classRank = (c: Classification): number => CLASSIFICATIONS.indexOf(c);

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Utilidades propias
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

const patternMatches = (pattern: string, asset: string): boolean => (pattern.endsWith('.*') ? asset.startsWith(pattern.slice(0, -1)) : pattern === asset);

/** Serialización estable con claves ordenadas (comparaciones profundas y llaves). */
function stable(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'undefined';
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  const o = v as Record<string, unknown>;
  return (
    '{' +
    Object.keys(o)
      .sort()
      .filter((k) => o[k] !== undefined)
      .map((k) => JSON.stringify(k) + ':' + stable(o[k]))
      .join(',') +
    '}'
  );
}

/** Hash de 53 bits propio (cyrb53); distinto del FNV del motor a propósito. */
function cyrb53(text: string): number {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** Seudónimo del oráculo. Con clave: depende de clave y finalidad. Sin clave: hash del valor (reversible por diccionario). */
export function oraclePseudonym(value: Scalar, mode: PseudonymMode, purpose: string | null): string {
  const s = String(value);
  return mode === 'con-clave' ? 'k' + cyrb53(`${PSEUDONYM_KEY}\u0000${purpose ?? ''}\u0000${s}`).toString(36) : 'u' + cyrb53(s).toString(36);
}

const pop32 = (x: number): number => {
  let v = x - ((x >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
};

/** Conjunto de titulares como máscara de bits. */
class Bits {
  readonly w: Uint32Array;
  constructor(n: number) {
    this.w = new Uint32Array(Math.max(1, (n + 31) >>> 5));
  }
  set(i: number): void {
    this.w[i >>> 5] |= 1 << (i & 31);
  }
  has(i: number): boolean {
    return (this.w[i >>> 5] & (1 << (i & 31))) !== 0;
  }
  count(): number {
    let c = 0;
    for (let i = 0; i < this.w.length; i++) c += pop32(this.w[i]);
    return c;
  }
  or(o: Bits): void {
    for (let i = 0; i < this.w.length; i++) this.w[i] |= o.w[i];
  }
  subsetOf(o: Bits): boolean {
    for (let i = 0; i < this.w.length; i++) if ((this.w[i] & ~o.w[i]) !== 0) return false;
    return true;
  }
  equals(o: Bits): boolean {
    for (let i = 0; i < this.w.length; i++) if (this.w[i] !== o.w[i]) return false;
    return true;
  }
  xorCount(o: Bits): number {
    let c = 0;
    for (let i = 0; i < this.w.length; i++) c += pop32(this.w[i] ^ o.w[i]);
    return c;
  }
}

/** Índice titular → bit. */
class HolderIndex {
  readonly ids: string[] = [];
  private readonly map = new Map<string, number>();
  add(id: string): void {
    if (!this.map.has(id)) {
      this.map.set(id, this.ids.length);
      this.ids.push(id);
    }
  }
  bit(id: string): number {
    return this.map.get(id) ?? -1;
  }
  fresh(): Bits {
    return new Bits(this.ids.length);
  }
  namesOf(b: Bits): string[] {
    const out: string[] = [];
    for (let i = 0; i < this.ids.length; i++) if (b.has(i)) out.push(this.ids[i]);
    return out.sort();
  }
}

const maskOf = (list: readonly string[], values: readonly string[]): number => values.reduce((m, v) => (list.indexOf(v) < 0 ? m : m | (1 << list.indexOf(v))), 0);
const ALL_ROLES = (1 << ROLES.length) - 1;
const NO_PURPOSE_BIT = 1 << PURPOSES.length;
const ALL_PURPOSE_BITS = (1 << (PURPOSES.length + 1)) - 1;

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Marco de la decisión: índices de bits por activo y columna
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

type ScopeMap = Map<string, number>; // activo → máscara de columnas

interface Frame {
  readonly ctx: DecisionContext;
  readonly assets: ReadonlyMap<string, Asset>;
  readonly bits: ReadonlyMap<string, ReadonlyMap<string, number>>;
  readonly full: ReadonlyMap<string, number>;
}

function makeFrame(ctx: DecisionContext): Frame {
  const assets = new Map<string, Asset>();
  const bits = new Map<string, Map<string, number>>();
  const full = new Map<string, number>();
  for (const a of ctx.assets) {
    assets.set(a.id, a);
    const m = new Map<string, number>();
    a.columns.forEach((c, i) => m.set(c.id, 1 << i));
    bits.set(a.id, m);
    full.set(a.id, a.columns.length >= 31 ? -1 : (1 << a.columns.length) - 1);
  }
  return { ctx, assets, bits, full };
}

const bitOfCol = (fr: Frame, asset: string, col: string): number => fr.bits.get(asset)?.get(col) ?? 0;
const colMask = (fr: Frame, asset: string, cols: readonly string[]): number => cols.reduce((m, c) => m | bitOfCol(fr, asset, c), 0);

function selectorsToScope(fr: Frame, selectors: readonly ResourceSelector[]): ScopeMap {
  const out: ScopeMap = new Map();
  for (const a of fr.ctx.assets) {
    let m = 0;
    let hit = false;
    for (const s of selectors) {
      if (!s.assets.some((p) => patternMatches(p, a.id))) continue;
      hit = true;
      m |= s.columns === '*' ? (fr.full.get(a.id) ?? 0) : colMask(fr, a.id, s.columns);
    }
    if (hit) out.set(a.id, m);
  }
  return out;
}

const scopeCovers = (scope: ScopeMap, sources: readonly string[]): boolean => sources.every((a) => scope.has(a));
const scopeHolds = (scope: ScopeMap, explicit: ReadonlyMap<string, number>): boolean => {
  for (const [a, m] of explicit) if ((m & ~(scope.get(a) ?? 0)) !== 0) return false;
  return true;
};
function scopeAnd(a: ScopeMap, b: ScopeMap): ScopeMap {
  const out: ScopeMap = new Map();
  for (const [k, m] of a) if (b.has(k)) out.set(k, m & (b.get(k) ?? 0));
  return out;
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Vista normalizada de la solicitud
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

interface UseRef {
  readonly usage: Usage;
  readonly asset: string;
  readonly col: string;
}

interface ReqView {
  readonly req: Request;
  readonly subject: Subject;
  readonly roleMask: number;
  readonly opBit: number;
  readonly purposeBit: number;
  readonly sources: readonly string[];
  /** Columnas pedidas explícitamente (proyección, agrupación, medidas, publicación). */
  readonly explicit: ReadonlyMap<string, number>;
  /** Columnas que la respuesta expone (proyección explícita o claves de agrupación). */
  readonly exposed: ReadonlyMap<string, readonly string[]>;
  readonly wildcard: boolean;
  readonly isQuery: boolean;
  readonly aggregated: boolean;
  readonly uses: readonly UseRef[];
  /** Columnas de las medidas del agregado. */
  readonly measureCols: readonly { readonly asset: string; readonly col: string }[];
  readonly qualityAssets: readonly string[];
  readonly publishTo?: string;
}

type Built = { readonly ok: true; readonly v: ReqView } | { readonly ok: false; readonly why: string };

function buildView(req: Request, fr: Frame): Built {
  const subject = fr.ctx.subjects.find((s) => s.id === req.subject);
  if (!subject) return { ok: false, why: 'sujeto desconocido' };
  const opBit = maskOf(OPERATIONS, [req.operation]);
  if (opBit === 0) return { ok: false, why: 'operación desconocida' };
  const purposeBit = req.purpose === null ? NO_PURPOSE_BIT : maskOf(PURPOSES, [req.purpose]);
  const base = { req, subject, roleMask: maskOf(ROLES, subject.roles), opBit, purposeBit, measureCols: [] as { asset: string; col: string }[] };
  const explicit = new Map<string, number>();
  const exposed = new Map<string, string[]>();
  const addExplicit = (a: string, c: string): void => {
    explicit.set(a, (explicit.get(a) ?? 0) | bitOfCol(fr, a, c));
  };
  const checkRef = (r: ColumnRef, sources: readonly string[]): boolean => sources.includes(r.asset) && bitOfCol(fr, r.asset, r.column) !== 0;

  switch (req.operation) {
    case 'read':
    case 'read-aggregate':
    case 'export': {
      const sh = req.shape;
      if (sh.source.length < 1 || sh.source.length > 2 || sh.source.some((a) => !fr.assets.has(a))) return { ok: false, why: 'orígenes inválidos' };
      const refs: ColumnRef[] = [
        ...(sh.projection === 'all' ? [] : sh.projection),
        ...sh.predicates.map((p) => p.col),
        ...(sh.join ? [sh.join.left, sh.join.right] : []),
        ...(sh.sort ?? []),
        ...(sh.aggregate ? [...sh.aggregate.groupBy, ...sh.aggregate.measures.flatMap((m) => (m.col ? [m.col] : []))] : []),
      ];
      if (refs.some((r) => !checkRef(r, sh.source))) return { ok: false, why: 'columna desconocida' };
      const aggregated = sh.aggregate !== undefined;
      // A.18 (R1-2): en una agregación la exposición es la proyección MÁS la agrupación (con comodín, solo la agrupación).
      const exposedRefs: readonly ColumnRef[] = aggregated ? [...(sh.projection === 'all' ? [] : sh.projection), ...(sh.aggregate?.groupBy ?? [])] : sh.projection === 'all' ? [] : sh.projection;
      for (const r of exposedRefs) exposed.set(r.asset, [...(exposed.get(r.asset) ?? []), r.column]);
      if (sh.projection !== 'all') for (const r of sh.projection) addExplicit(r.asset, r.column);
      for (const r of exposedRefs) addExplicit(r.asset, r.column);
      for (const m of sh.aggregate?.measures ?? []) if (m.col) addExplicit(m.col.asset, m.col.column);
      const uses: UseRef[] = [];
      for (const p of sh.predicates) uses.push({ usage: 'filter', asset: p.col.asset, col: p.col.column });
      if (sh.join) for (const r of [sh.join.left, sh.join.right]) uses.push({ usage: 'join', asset: r.asset, col: r.column });
      for (const r of sh.sort ?? []) uses.push({ usage: 'sort', asset: r.asset, col: r.column });
      for (const r of sh.aggregate?.groupBy ?? []) uses.push({ usage: 'groupBy', asset: r.asset, col: r.column });
      return { ok: true, v: { ...base, sources: sh.source, explicit, exposed, wildcard: sh.projection === 'all' && !aggregated, isQuery: true, aggregated, uses, qualityAssets: sh.source, measureCols: (sh.aggregate?.measures ?? []).flatMap((m) => (m.col ? [{ asset: m.col.asset, col: m.col.column }] : [])) } };
    }
    case 'catalog-view':
      if (!fr.assets.has(req.asset)) return { ok: false, why: 'activo desconocido' };
      return { ok: true, v: { ...base, sources: [req.asset], explicit, exposed, wildcard: false, isQuery: false, aggregated: false, uses: [], qualityAssets: [req.asset] } };
    case 'publish': {
      if (!fr.assets.has(req.from) || !fr.assets.has(req.to)) return { ok: false, why: 'activo desconocido' };
      if (req.columns.some((c) => bitOfCol(fr, req.from, c) === 0)) return { ok: false, why: 'columna desconocida' };
      for (const c of req.columns) addExplicit(req.from, c);
      return { ok: true, v: { ...base, sources: [req.from], explicit, exposed, wildcard: false, isQuery: false, aggregated: false, uses: [], qualityAssets: [req.from], publishTo: req.to } };
    }
    case 'delete': {
      const targets = fr.ctx.assets.filter((a) => req.assets.some((p) => patternMatches(p, a.id))).map((a) => a.id);
      if (targets.length === 0) return { ok: false, why: 'sin activos' };
      return { ok: true, v: { ...base, sources: targets, explicit, exposed, wildcard: false, isQuery: false, aggregated: false, uses: [], qualityAssets: targets } };
    }
    case 'grant-approve': {
      const draft = req.target.draft;
      const reached = fr.ctx.assets.filter((a) => draft.scope.resources.some((r) => r.assets.some((p) => patternMatches(p, a.id)))).map((a) => a.id);
      return { ok: true, v: { ...base, sources: reached, explicit, exposed, wildcard: false, isQuery: false, aggregated: false, uses: [], qualityAssets: reached } };
    }
    default:
      return { ok: false, why: 'operación desconocida' };
  }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Estado temporal de las autorizaciones (§5.5)
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** `revoked` si `r ≤ t` y `r < hasta`; si no, `expired` si `t ≥ hasta`; si no, `not-yet-valid` si `t < desde`; si no, `active`. */
export function oracleGrantState(g: { readonly validity: { readonly from: number; readonly to: number }; readonly revokedAt?: number }, t: number): GrantState {
  if (g.revokedAt !== undefined && g.revokedAt <= t && g.revokedAt < g.validity.to) return 'revoked';
  if (t >= g.validity.to) return 'expired';
  if (t < g.validity.from) return 'not-yet-valid';
  return 'active';
}

type ScopeFit = 'covers' | 'out-of-scope' | 'irrelevant';

/** ¿El alcance cubre la solicitud en todas sus dimensiones (sin mirar el tiempo)? */
function scopeFit(scope: Scope, rv: ReqView, fr: Frame): { fit: ScopeFit; map: ScopeMap } {
  const map = selectorsToScope(fr, scope.resources);
  const purposeOk = rv.req.purpose !== null && scope.purposes.includes(rv.req.purpose);
  if (!scope.subjects.includes(rv.req.subject) || (maskOf(OPERATIONS, scope.operations) & rv.opBit) === 0 || !purposeOk || !scopeCovers(map, rv.sources)) return { fit: 'irrelevant', map };
  return { fit: scopeHolds(map, rv.explicit) ? 'covers' : 'out-of-scope', map };
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Condiciones en lógica de tres valores
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

interface CondOut {
  readonly v: 'T' | 'F' | 'U';
  readonly missing?: Attribute;
  readonly grant?: Grant;
  readonly diag: readonly Reason[];
}

function evalCond(c: Condition | undefined, ruleId: string, rv: ReqView, fr: Frame, t: number): CondOut {
  if (!c) return { v: 'T', diag: [] };
  switch (c.kind) {
    case 'attr-eq': {
      const val = rv.subject.attributes[c.attr];
      if (val === undefined) return { v: 'U', missing: c.attr, diag: [{ code: 'indeterminate', ruleId, attribute: c.attr }] };
      return val === c.value ? { v: 'T', diag: [] } : { v: 'F', diag: [{ code: 'condition-false', ruleId }] };
    }
    case 'source-quality': {
      const ok = rv.qualityAssets.length > 0 && rv.qualityAssets.every((a) => fr.assets.get(a)?.quality === c.value);
      return ok ? { v: 'T', diag: [] } : { v: 'F', diag: [{ code: 'condition-false', ruleId }] };
    }
    case 'is-asset-owner': {
      const ok = rv.sources.length > 0 && rv.sources.every((a) => fr.assets.get(a)?.owner === rv.req.subject);
      return ok ? { v: 'T', diag: [] } : { v: 'F', diag: [{ code: 'condition-false', ruleId }] };
    }
    case 'grant-active': {
      const fails: Reason[] = [];
      const outside: Reason[] = [];
      for (const g of fr.ctx.grants) {
        if (g.approvedAt > t) continue;
        const { fit } = scopeFit(g.scope, rv, fr);
        if (fit === 'irrelevant') continue;
        if (fit === 'out-of-scope') {
          outside.push({ code: 'out-of-scope', ruleId, grantId: g.id });
          continue;
        }
        const st = oracleGrantState(g, t);
        if (st === 'active') return { v: 'T', grant: g, diag: [] };
        fails.push({ code: st === 'revoked' ? 'grant-revoked' : st === 'expired' ? 'grant-expired' : 'grant-not-yet-valid', ruleId, grantId: g.id });
      }
      // A.18 (propuesta, F1): con varias autorizaciones cubridoras que fallan se informa UNA sola razón, la más relevante:
      // revocada, luego vencida, luego aún no vigente; sin ninguna cubridora, `missing-grant`. Las que quedan fuera del alcance
      // en columnas añaden `out-of-scope` (secundaria, A.15).
      const best = (['grant-revoked', 'grant-expired', 'grant-not-yet-valid'] as const).map((c) => fails.find((f) => f.code === c)).find((f) => f !== undefined);
      return { v: 'F', diag: [best ?? { code: 'missing-grant', ruleId }, ...outside] };
    }
    case 'all': {
      const parts = c.of.map((x) => evalCond(x, ruleId, rv, fr, t));
      const fs = parts.filter((p) => p.v === 'F');
      if (fs.length > 0) return { v: 'F', diag: fs.flatMap((p) => p.diag) };
      const us = parts.filter((p) => p.v === 'U');
      if (us.length > 0) return { v: 'U', missing: us[0].missing, diag: us.flatMap((p) => p.diag) };
      return { v: 'T', grant: parts.find((p) => p.grant)?.grant, diag: [] };
    }
    default:
      return { v: 'F', diag: [{ code: 'condition-false', ruleId }] };
  }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Permisos
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

interface PermitEval {
  readonly rule: PermitRule;
  readonly index: number;
  readonly status: RuleStatus;
  readonly missing?: Attribute;
  readonly scope?: ScopeMap;
  readonly grant?: Grant;
  readonly diag: readonly Reason[];
}

function evalPermit(rule: PermitRule, index: number, rv: ReqView, fr: Frame, t: number): PermitEval {
  const no = (diag: readonly Reason[] = []): PermitEval => ({ rule, index, status: 'no-aplica', diag });
  const tg = rule.target;
  if (tg.roles !== '*' && (maskOf(ROLES, tg.roles) & rv.roleMask) === 0) return no();
  if ((ALL_ROLES & maskOf(OPERATIONS, tg.operations) & rv.opBit) === 0) return no();
  const purposeMask = tg.purposes === '*' ? ALL_PURPOSE_BITS : maskOf(PURPOSES, tg.purposes);
  if ((purposeMask & rv.purposeBit) === 0) return no();
  if (rv.req.operation === 'publish' && tg.publishTo !== undefined && !(rv.publishTo !== undefined && tg.publishTo.some((p) => patternMatches(p, rv.publishTo as string)))) return no();
  const scope = selectorsToScope(fr, tg.resources);
  if (!scopeCovers(scope, rv.sources)) return no();
  if (!scopeHolds(scope, rv.explicit)) return no([{ code: 'out-of-scope', ruleId: rule.id }]);
  const cond = evalCond(rule.condition, rule.id, rv, fr, t);
  if (cond.v === 'F') return { rule, index, status: 'condicion-falsa', diag: cond.diag };
  if (cond.v === 'U') return { rule, index, status: 'indeterminada', missing: cond.missing, diag: cond.diag };
  const effective = cond.grant ? scopeAnd(scope, selectorsToScope(fr, cond.grant.scope.resources)) : scope;
  return { rule, index, status: 'aplica', scope: effective, grant: cond.grant, diag: [] };
}

interface ExcEval {
  readonly ex: PolicyException;
  readonly index: number;
  readonly state: 'covers' | 'expired' | 'out-of-scope' | 'none';
  readonly scope?: ScopeMap;
}

function evalException(ex: PolicyException, index: number, rv: ReqView, fr: Frame, t: number): ExcEval {
  if (ex.approvedAt > t) return { ex, index, state: 'none' };
  const { fit, map } = scopeFit(ex.scope, rv, fr);
  if (fit === 'irrelevant') return { ex, index, state: 'none' };
  if (fit === 'out-of-scope') return { ex, index, state: 'out-of-scope' };
  if (t >= ex.validity.to) return { ex, index, state: 'expired' };
  if (t < ex.validity.from) return { ex, index, state: 'none' };
  return { ex, index, state: 'covers', scope: map };
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Obligaciones: fusión, perfil por columna y vista efectiva
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

const obColumn = (o: Obligation): string => ('column' in o ? o.column : '');

function mergeObligations(list: readonly Obligation[]): Obligation[] {
  let po: string[] | null = null;
  let k: number | null = null;
  const keep = new Map<string, Obligation>();
  for (const o of list) {
    const kind = (o as { kind: string }).kind;
    if (kind === 'project-only') {
      const cols = (o as Extract<Obligation, { kind: 'project-only' }>).columns;
      po = po === null ? [...cols] : po.filter((c) => cols.includes(c));
    } else if (kind === 'suppress-small-groups') {
      const kk = (o as Extract<Obligation, { kind: 'suppress-small-groups' }>).k;
      k = k === null ? kk : Math.max(k, kk);
    } else {
      keep.set(stable(o), o);
    }
  }
  const out: Obligation[] = [...keep.values()];
  if (po !== null) out.push({ kind: 'project-only', columns: [...po].sort() });
  if (k !== null) out.push({ kind: 'suppress-small-groups', k });
  const rank = (o: Obligation): number => STAGE_RANK[(o as { kind: string }).kind] ?? 99;
  return out.sort((a, b) => rank(a) - rank(b) || obColumn(a).localeCompare(obColumn(b), 'en') || stable(a).localeCompare(stable(b), 'en'));
}

interface Profile {
  readonly kind: Strength;
  readonly method?: MaskMethod;
  readonly level?: number;
}

/** La transformación más fuerte que aplica a una columna (§5.3). */
function profileOf(obl: readonly Obligation[], col: string): Profile {
  let best: Profile = { kind: 'clear' };
  const consider = (p: Profile): void => {
    if (STRENGTH_ASC.indexOf(p.kind) > STRENGTH_ASC.indexOf(best.kind)) best = p;
  };
  for (const o of obl) {
    if (o.kind === 'project-only' && !o.columns.includes(col)) consider({ kind: 'eliminated' });
    else if (o.kind === 'mask' && o.column === col) consider(o.method === 'total' ? { kind: 'mask-total' } : { kind: 'mask-partial', method: o.method });
    else if (o.kind === 'pseudonymize' && o.column === col) consider({ kind: o.mode === 'con-clave' ? 'pseudo-key' : 'pseudo-nokey' });
    else if (o.kind === 'generalize' && o.column === col) consider({ kind: 'generalize', level: o.level });
  }
  return best;
}

/** D-FINALIDAD: columna ≥ confidencial cuya lista de finalidades no incluye la de la solicitud (lista vacía: falla cerrado, A.14). */
function purposeViolation(classification: Classification, purposes: readonly Purpose[], purpose: Purpose | null): boolean {
  if (classRank(classification) < classRank('confidencial')) return false;
  return purpose === null || !purposes.includes(purpose);
}

interface ViewCols {
  readonly columns: ColumnRef[];
  readonly dropped: ColumnRef[];
  readonly blocked: ColumnRef[];
}

/** Columnas que la respuesta entrega, las eliminadas por comodín y las explícitas que la proyección deja fuera. */
function computeView(rv: ReqView, fr: Frame, auth: readonly ScopeMap[] | null, obl: readonly Obligation[]): ViewCols {
  const po = obl.find((o): o is Extract<Obligation, { kind: 'project-only' }> => o.kind === 'project-only');
  const columns: ColumnRef[] = [];
  const dropped: ColumnRef[] = [];
  const blocked: ColumnRef[] = [];
  if (!rv.isQuery) return { columns, dropped, blocked };
  // A.18 (F1): las columnas entregadas siguen el orden de la proyección pedida (con `*`, el del activo).
  const order: { a: string; col: string }[] = [];
  const req = rv.req;
  const explicit = !rv.wildcard && (req.operation === 'read' || req.operation === 'read-aggregate' || req.operation === 'export') && req.shape.projection !== 'all' && !rv.aggregated ? req.shape.projection : null;
  if (explicit !== null) for (const r of explicit) order.push({ a: r.asset, col: r.column });
  else {
    for (const a of rv.sources) {
      const asset = fr.assets.get(a);
      if (!asset) continue;
      const wanted = rv.wildcard ? asset.columns.map((c) => c.id) : (rv.exposed.get(a) ?? []);
      for (const col of asset.columns.map((c) => c.id)) if (wanted.includes(col)) order.push({ a, col });
    }
  }
  const seen = new Set<string>();
  for (const { a, col } of order) {
    const asset = fr.assets.get(a);
    if (!asset || !rv.sources.includes(a) || !asset.columns.some((c) => c.id === col) || seen.has(`${a}\u0001${col}`)) continue;
    seen.add(`${a}\u0001${col}`);
    {
      const ref = { asset: a, column: col };
      const inScope = auth === null || !rv.wildcard || auth.some((s) => ((s.get(a) ?? 0) & bitOfCol(fr, a, col)) !== 0);
      const inProj = po === undefined || po.columns.includes(col);
      // A.14: con `*`, D-FINALIDAD no deniega; la columna vetada por finalidad sale de la vista efectiva.
      const spec = asset.columns.find((c) => c.id === col);
      const kind = profileOf(obl, col).kind;
      const exposedKind = kind !== 'eliminated' && kind !== 'mask-total' && kind !== 'pseudo-key';
      const vetoed = rv.wildcard && inScope && inProj && exposedKind && spec !== undefined && purposeViolation(spec.classification, spec.purposes, rv.req.purpose);
      if (rv.wildcard) (inScope && inProj && !vetoed ? columns : dropped).push(ref);
      else if (!inProj) blocked.push(ref);
      else columns.push(ref);
    }
  }
  return { columns, dropped, blocked };
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Unidades de supresión (§5.6, A.13)
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

const holdActive = (h: LegalHold, t: number): boolean => h.from <= t && (h.liftedAt === undefined || t < h.liftedAt);

function planUnits(holder: string, targets: readonly Asset[], holds: readonly LegalHold[], t: number): DeletionUnit[] {
  const mine = holds.filter((h) => holdActive(h, t) && h.dataSubjects.includes(holder));
  const out: DeletionUnit[] = [];
  for (const a of targets) {
    if (a.dataSubjectColumn === null) continue;
    const ids = a.columns.map((c) => c.id);
    const contact = ids.filter((c) => CONTACT_COLUMNS.includes(c));
    if (contact.length > 0) {
      out.push({ asset: a.id, dataSubject: holder, columns: contact, status: 'executed' });
      const rest = ids.filter((c) => !CONTACT_COLUMNS.includes(c));
      out.push(mine.length > 0 ? { asset: a.id, dataSubject: holder, columns: rest, status: 'deferred', holdId: mine[0].id } : { asset: a.id, dataSubject: holder, columns: rest, status: 'executed' });
      // A.14: si la conservación cubre este mismo activo de clientes, la supresión parcial se hace total y `contacto` también se difiere.
      const direct = mine.find((h) => h.assets.some((p) => patternMatches(p, a.id)));
      if (direct) out[out.length - 2] = { asset: a.id, dataSubject: holder, columns: contact, status: 'deferred', holdId: direct.id };
    } else {
      const heldHere = mine.find((h) => h.assets.some((p) => patternMatches(p, a.id)));
      out.push(heldHere ? { asset: a.id, dataSubject: holder, columns: 'row', status: 'deferred', holdId: heldHere.id } : { asset: a.id, dataSubject: holder, columns: 'row', status: 'executed' });
    }
  }
  return out;
}

const unitKind = (u: DeletionUnit): string => (u.columns === 'row' ? 'fila' : u.columns.some((c) => CONTACT_COLUMNS.includes(c)) ? 'contacto' : 'resto');
/** Clave de una unidad: `activo:titular:contacto|resto|fila` (A.13). */
export const oracleUnitKey = (u: DeletionUnit): string => `${u.asset}:${u.dataSubject}:${unitKind(u)}`;

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Decisión (fase 1)
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export interface OracleDecision {
  readonly outcome: Outcome;
  /** Conjunto de razones, ordenado por nivel; la primera es la principal. */
  readonly reasons: ReasonCode[];
  readonly principal: ReasonCode;
  readonly detail: Reason[];
  readonly obligations: Obligation[];
  readonly units?: DeletionUnit[];
  readonly grantId?: string;
  readonly exceptionId?: string;
  readonly considered: RuleEval[];
  /** Columnas entregadas y descartadas (comodín); lo calcula la decisión porque no necesita datos. */
  readonly view: { readonly columns: ColumnRef[]; readonly dropped: ColumnRef[] };
  readonly messages: string[];
  readonly trace: string[];
}

interface Entry {
  readonly level: number;
  readonly order: number;
  readonly reason: Reason;
}

/** A.18 (R1-8): `condition-false` (4,5) cede ante `indeterminate` y los demás motivos de permiso (4). */
const diagLevel = (c: ReasonCode): number => (c === 'out-of-scope' || c === 'exception-expired' || c.startsWith('grant-') || c === 'missing-grant' ? 3 : c === 'condition-false' ? 4.5 : 4);

function describeReason(r: Reason): string {
  const parts: string[] = [r.code];
  if (r.ruleId) parts.push(`regla ${r.ruleId}`);
  if (r.usage) parts.push(`uso ${r.usage}`);
  if (r.column) parts.push(`columna ${r.column}`);
  if (r.attribute) parts.push(`atributo ${r.attribute}`);
  if (r.grantId) parts.push(`autorización ${r.grantId}`);
  if (r.exceptionId) parts.push(`excepción ${r.exceptionId}`);
  if (r.holdId) parts.push(`conservación ${r.holdId}`);
  return parts.join(' · ');
}

function failed(code: ReasonCode, why: string): OracleDecision {
  const reason: Reason = { code };
  return { outcome: 'DENY', reasons: [code], principal: code, detail: [reason], obligations: [], considered: [], view: { columns: [], dropped: [] }, messages: [`${code}: ${why}`], trace: [`solicitud rechazada: ${why}`] };
}

export function oracleDecide(req: Request, ctx: DecisionContext): OracleDecision {
  const fr = makeFrame(ctx);
  const built = buildView(req, fr);
  if (!built.ok) return failed('invalid-request', built.why);
  const rv = built.v;
  const t = req.t;
  const policy = ctx.policy;
  const disabled = new Set(ctx.disabledRules);

  // Aprobación: validez de las fechas del borrador (§5.5: no se admite `desde` anterior a la aprobación).
  if (req.operation === 'grant-approve') {
    const v = req.target.draft.validity;
    if (v.from < t || v.to <= v.from) return failed('invalid-request', 'vigencia inválida');
  }

  const considered: RuleEval[] = [];
  const entries: Entry[] = [];
  const add = (level: number, order: number, reason: Reason): void => void entries.push({ level, order, reason });

  // ── Permisos (P) ───────────────────────────────────────────────────────────────────────────────────────────────────
  const permits: PermitEval[] = [];
  policy.rules.forEach((rule, i) => {
    if (rule.effect !== 'permit') return;
    if (disabled.has(rule.id)) {
      considered.push({ ruleId: rule.id, status: 'no-aplica' });
      return;
    }
    const p = evalPermit(rule, i, rv, fr, t);
    permits.push(p);
    considered.push(p.missing ? { ruleId: rule.id, status: p.status, missing: p.missing } : { ruleId: rule.id, status: p.status });
  });
  const applying = permits.filter((p) => p.status === 'aplica');

  // ── Excepciones (E) ────────────────────────────────────────────────────────────────────────────────────────────────
  const excs = ctx.exceptions.map((ex, i) => evalException(ex, i, rv, fr, t));
  const covering = excs.filter((e) => e.state === 'covers');
  const authorized = applying.length > 0 || covering.length > 0;

  // ── Herencia de obligaciones de una solicitud derivada (§5.3) ───────────────────────────────────────────────────────
  let inherited: readonly Obligation[] = [];
  let incompatible = false;
  if (req.derivedFrom !== undefined) {
    const parent = ctx.decisions[req.derivedFrom];
    if (!parent) return failed('invalid-request', 'solicitud de origen desconocida');
    inherited = parent.outcome === 'DENY' ? [] : parent.obligations;
    incompatible = req.operation === 'export' && inherited.some((o) => o.kind === 'no-export');
  }

  const merged = mergeObligations(authorized ? [...applying.flatMap((p) => p.rule.obligations), ...covering.flatMap((c) => c.ex.obligations), ...inherited] : []);
  const authScopes: ScopeMap[] = [...applying.flatMap((p) => (p.scope ? [p.scope] : [])), ...covering.flatMap((c) => (c.scope ? [c.scope] : []))];
  const vw = computeView(rv, fr, authorized ? authScopes : null, merged);

  // ── Denegaciones: estructurales (S) y no estructurales (D) ─────────────────────────────────────────────────────────
  const sHits: { rule?: string; reasons: Reason[] }[] = [];
  const dHits: { ruleId: string; exceptionable: boolean; reasons: Reason[] }[] = [];
  let units: DeletionUnit[] | undefined;
  let holdReasons: Reason[] = [];

  policy.rules.forEach((rule) => {
    if (rule.effect !== 'deny') return;
    if (disabled.has(rule.id)) {
      considered.push({ ruleId: rule.id, status: 'no-aplica' });
      return;
    }
    let reasons: Reason[] = [];
    switch (rule.builtin) {
      case 'purpose-mismatch': {
        if (!rv.isQuery) break;
        for (const ref of vw.columns) {
          const spec = fr.assets.get(ref.asset)?.columns.find((c) => c.id === ref.column);
          if (!spec) continue;
          const kind = profileOf(merged, ref.column).kind;
          if (kind === 'eliminated' || kind === 'mask-total' || kind === 'pseudo-key') continue; // no se expone (§5.2)
          if (purposeViolation(spec.classification, spec.purposes, req.purpose)) reasons.push({ code: 'rule-deny', ruleId: rule.id, column: ref.column });
        }
        break;
      }
      case 'gold-restricted': {
        if (req.operation !== 'publish') break;
        if (fr.assets.get(req.to)?.layer !== 'gold') break;
        for (const c of req.columns) {
          const spec = fr.assets.get(req.from)?.columns.find((x) => x.id === c);
          if (spec && (classRank(spec.classification) >= classRank('confidencial') || spec.tags.includes('identificador-directo'))) reasons.push({ code: 'structural-deny', ruleId: rule.id, column: c });
        }
        break;
      }
      case 'indirect-use': {
        if (!rv.isQuery || authScopes.length === 0 || !authorized) break;
        for (const u of rv.uses) {
          const bit = bitOfCol(fr, u.asset, u.col);
          if (!authScopes.some((s) => ((s.get(u.asset) ?? 0) & bit) !== 0)) reasons.push({ code: 'indirect-use', ruleId: rule.id, column: u.col, usage: u.usage });
        }
        break;
      }
      case 'segregation-of-duties': {
        if (req.operation === 'grant-approve' && req.target.draft.requestedBy === req.subject) reasons = [{ code: 'sod-violation', ruleId: rule.id }];
        break;
      }
      case 'legal-hold': {
        if (req.operation !== 'delete' || !authorized) break;
        const targets = ctx.assets.filter((a) => rv.sources.includes(a.id));
        units = planUnits(req.dataSubject, targets, ctx.holds, t);
        holdReasons = units.filter((u) => u.status === 'deferred').map((u) => ({ code: 'legal-hold' as const, ruleId: rule.id, holdId: u.holdId }));
        break;
      }
      default:
        break;
    }
    considered.push({ ruleId: rule.id, status: reasons.length > 0 || (rule.builtin === 'legal-hold' && holdReasons.length > 0) ? 'aplica' : 'no-aplica' });
    if (rule.builtin === 'legal-hold') return;
    if (reasons.length === 0) return;
    if (rule.structural) sHits.push({ rule: rule.id, reasons });
    else dHits.push({ ruleId: rule.id, exceptionable: rule.exceptionable, reasons });
  });

  // Excepción rechazada (I13): una excepción no puede cancelar una prohibición estructural ni algo que no sea una denegación.
  if (req.operation === 'grant-approve' && req.target.kind === 'exception') {
    const draft: ExceptionDraft = req.target.draft;
    const bad = draft.overrides.filter((id) => {
      const r = policy.rules.find((x) => x.id === id);
      return !r || r.effect !== 'deny' || r.structural || !r.exceptionable;
    });
    if (bad.length > 0) sHits.push({ reasons: bad.map((id) => ({ code: 'exception-rejected' as const, ruleId: id })) });
  }
  if (incompatible) sHits.push({ reasons: [{ code: 'obligation-incompatible' }] });

  // D cancelada: una excepción que cubre la solicitud y enumera la regla en `overrides`.
  const activeD = dHits.filter((d) => !(d.exceptionable && covering.some((c) => c.ex.overrides.includes(d.ruleId))));

  // Proyección: una columna explícita que la intersección de proyecciones deja fuera no se concede parcialmente.
  const blockedReasons: Reason[] = vw.blocked.map((b) => ({ code: 'obligation-unfulfillable' as const, column: b.column }));
  // A.15: usar (filtro, unión, orden, agrupación o medida) una columna que `project-only` elimina no se puede cumplir.
  if (authorized && rv.isQuery) {
    for (const u of [...rv.uses, ...rv.measureCols.map((m) => ({ usage: undefined, asset: m.asset, col: m.col }))]) {
      if (profileOf(merged, u.col).kind === 'eliminated') blockedReasons.push(u.usage ? { code: 'obligation-unfulfillable', column: u.col, usage: u.usage } : { code: 'obligation-unfulfillable', column: u.col });
    }
  }

  const S = sHits.length > 0;
  const D = activeD.length > 0;
  // A.16: `obligation-unfulfillable` solo se evalúa si la combinación habría permitido; si ya hay S o D no se añade.
  if (S || D) blockedReasons.length = 0;
  const blocked = blockedReasons.length > 0;
  const preHold = !S && !D && !blocked && authorized;
  let permit = preHold;
  // A.18 (R1-1): un DENY solo lleva unidades si la combinación habría permitido y lo único que falla es la conservación.
  if (!preHold) units = undefined;

  // ── Supresión: se difiere por unidades; si ninguna se ejecuta, no hay nada que conceder ─────────────────────────────
  const deferred = units?.filter((u) => u.status === 'deferred') ?? [];
  const executed = units?.filter((u) => u.status === 'executed') ?? [];
  if (permit && units && executed.length === 0 && deferred.length > 0) permit = false;

  // ── Razones por nivel ──────────────────────────────────────────────────────────────────────────────────────────────
  for (const s of sHits) s.reasons.forEach((r) => add(1, 0, r));
  if (permit || (units !== undefined && authorized && !S && !D)) holdReasons.forEach((r) => add(1, 0, r));
  activeD.forEach((d) => d.reasons.forEach((r, j) => add(2, j, r)));
  if (authorized) {
    covering.forEach((c) => add(3, 10_000 + c.index, { code: 'exception-permit', exceptionId: c.ex.id }));
    applying.forEach((p) => add(4, p.index, p.grant ? { code: 'rule-permit', ruleId: p.rule.id, grantId: p.grant.id } : { code: 'rule-permit', ruleId: p.rule.id }));
    blockedReasons.forEach((r) => add(3, 0, r));
  } else {
    for (const p of permits) for (const d of p.diag) add(diagLevel(d.code), p.index, d);
    for (const e of excs) {
      if (e.state === 'out-of-scope') add(3, 10_000 + e.index, { code: 'out-of-scope', exceptionId: e.ex.id });
      if (e.state === 'expired') add(3, 10_000 + e.index, { code: 'exception-expired', exceptionId: e.ex.id });
    }
    add(5, 0, req.operation === 'grant-approve' ? { code: 'unauthorized-approver' } : { code: 'default-deny' });
  }
  // A.15: `exception-expired`, `out-of-scope` y `legal-hold` son secundarias si hay otra razón de decisión
  // (salvo `legal-hold` cuando no se ejecuta ninguna unidad: entonces es la principal, A.14).
  const holdPrimary = units !== undefined && executed.length === 0 && deferred.length > 0;
  const secondary = (r: Reason): number => (r.code === 'exception-expired' || r.code === 'out-of-scope' || (r.code === 'legal-hold' && !holdPrimary) ? 1 : 0);
  entries.sort((a, b) => secondary(a.reason) - secondary(b.reason) || a.level - b.level || a.order - b.order);
  const detail: Reason[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    const k = stable(e.reason);
    if (!seen.has(k)) {
      seen.add(k);
      detail.push(e.reason);
    }
  }
  const reasons: ReasonCode[] = [];
  for (const r of detail) if (!reasons.includes(r.code)) reasons.push(r.code);

  const outcome: Outcome = !permit ? 'DENY' : merged.length > 0 || deferred.length > 0 ? 'PERMIT+O' : 'PERMIT';
  const grant = applying.find((p) => p.grant)?.grant;
  const base = {
    outcome,
    reasons,
    principal: reasons[0],
    detail,
    obligations: permit ? merged : [],
    considered,
    view: { columns: permit || outcome === 'DENY' ? vw.columns : [], dropped: vw.dropped },
    messages: detail.map(describeReason),
    trace: [
      ...considered.map((c) => `${c.ruleId}: ${c.status}${c.missing ? ` (falta ${c.missing})` : ''}`),
      ...(permit ? merged.map((o) => `obligación ${o.kind}${'column' in o ? `(${o.column})` : ''}`) : []),
      `resultado ${outcome} · principal ${reasons[0]}`,
    ],
  };
  return {
    ...base,
    ...(units ? { units } : {}),
    ...(grant ? { grantId: grant.id } : {}),
    ...(covering[0] ? { exceptionId: covering[0].ex.id } : {}),
  };
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Columnas en claro para el catálogo (M22, M22b)
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** Columnas del activo que el sujeto recibe EN CLARO por algún permiso o excepción de lectura por filas (§5.3, `redact-metadata`). */
export function clearColumnsFor(subjectId: string, assetId: string, ctx: DecisionContext, t: number, purposeOfRequest?: Purpose | null): string[] {
  const fr = makeFrame(ctx);
  const asset = fr.assets.get(assetId);
  const subject = ctx.subjects.find((s) => s.id === subjectId);
  if (!asset || !subject) return [];
  const clear = new Set<string>();
  const synthetic = (purpose: Purpose | null): ReqView | null => {
    const req: QueryRequest = { id: 'clear-probe', t, seq: 0, subject: subjectId, purpose, pep: 'probe', operation: 'read', shape: { source: [assetId], projection: 'all', predicates: [] } };
    const b = buildView(req, fr);
    return b.ok ? b.v : null;
  };
  const take = (scope: ScopeMap, obl: readonly Obligation[]): void => {
    const m = scope.get(assetId) ?? 0;
    for (const c of asset.columns) {
      if ((m & bitOfCol(fr, assetId, c.id)) === 0) continue;
      if (profileOf(obl, c.id).kind === 'clear') clear.add(c.id);
    }
  };
  ctx.policy.rules.forEach((rule, i) => {
    if (rule.effect !== 'permit' || ctx.disabledRules.includes(rule.id)) return;
    if (!rule.target.operations.includes('read')) return;
    const purpose = rule.target.purposes === '*' ? null : (rule.target.purposes[0] ?? null);
    const rv = synthetic(purpose);
    if (!rv) return;
    const p = evalPermit(rule, i, rv, fr, t);
    if (p.status === 'aplica' && p.scope) take(p.scope, rule.obligations);
  });
  for (const ex of ctx.exceptions) {
    if (!ex.scope.operations.includes('read') || ex.approvedAt > t || t < ex.validity.from || t >= ex.validity.to) continue;
    if (!ex.scope.subjects.includes(subjectId)) continue;
    take(selectorsToScope(fr, ex.scope.resources), ex.obligations);
  }
  // A.18 (R1-7): con D-FINALIDAD vigente, las columnas que la finalidad de la solicitud no admite tampoco muestran estadísticas.
  if (purposeOfRequest !== undefined && ctx.policy.rules.some((r) => r.effect === 'deny' && r.builtin === 'purpose-mismatch' && !ctx.disabledRules.includes(r.id))) {
    for (const c of asset.columns) if (purposeViolation(c.classification, c.purposes, purposeOfRequest)) clear.delete(c.id);
  }
  return asset.columns.map((c) => c.id).filter((c) => clear.has(c));
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Aplicación (fase 2): función por celda, agregados desde las tablas base, supresión y diferenciación
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export interface OracleEnforced {
  readonly outcome: Outcome;
  /** Si la fase 2 degradó a DENY, la razón. */
  readonly degradedBy?: ReasonCode;
  readonly columns: string[];
  readonly rows: Row[];
  readonly suppressedGroups: number;
  readonly population: string[];
  readonly columnsDropped: string[];
  /** Celdas transformadas por columna. */
  readonly transformedCells: Record<string, number>;
  /** Columnas entregadas sin transformar. */
  readonly clearColumns: string[];
  readonly watermarkPresent: boolean;
  readonly watermark?: string;
  readonly catalogHidden: string[];
  readonly catalogVisible: string[];
  /** Catálogo: una entrada por columna; `stats: null` cuando `redact-metadata` la oculta. */
  readonly catalogStats?: { readonly column: string; readonly stats: Row | null }[];
  /** Superficies de salida, para el barrido de fugas (I8). */
  readonly surfaces: { readonly result: string; readonly trace: string; readonly messages: string; readonly audit: string; readonly export: string };
}

const litClass = (v: Scalar | readonly Scalar[]): string => {
  if (Array.isArray(v)) return 'literal:list';
  if (v === null) return 'literal:null';
  return typeof v === 'string' ? 'literal:str' : typeof v === 'number' ? 'literal:num' : 'literal:bool';
};

/** Forma de la solicitud con los literales sustituidos por su clase (§5.4). */
function auditShape(req: Request): string {
  switch (req.operation) {
    case 'read':
    case 'read-aggregate':
    case 'export': {
      const s = req.shape;
      const ref = (r: ColumnRef): string => `${r.asset}.${r.column}`;
      const preds = s.predicates.map((p: Predicate) => `${ref(p.col)} ${p.op} ${litClass(p.value)}`);
      return [
        `${req.operation} ${s.source.join('+')}`,
        `proj=${s.projection === 'all' ? '*' : s.projection.map(ref).join(',')}`,
        `where=${preds.join(' and ')}`,
        s.join ? `join=${ref(s.join.left)}=${ref(s.join.right)}` : '',
        s.sort ? `sort=${s.sort.map(ref).join(',')}` : '',
        s.aggregate ? `agg=${s.aggregate.groupBy.map(ref).join(',')}|${s.aggregate.measures.map((m) => `${m.fn}(${m.col ? ref(m.col) : '*'})`).join(',')}` : '',
      ]
        .filter((x) => x !== '')
        .join(' ');
    }
    case 'catalog-view':
      return `catalog-view ${req.asset}`;
    case 'publish':
      return `publish ${req.from}(${req.columns.join(',')}) -> ${req.to}`;
    case 'delete':
      return `delete titular=literal:str ${req.assets.join(',')}`;
    case 'grant-approve':
      return `grant-approve ${req.target.kind} ${req.target.draft.id}`;
    default:
      return 'desconocida';
  }
}

interface SrcRow {
  readonly asset: string;
  readonly idx: number;
  readonly row: Row;
  readonly holder: string | null;
  /** Titulares del grupo, si la fila ya es un grupo (Gold agregado). */
  readonly group?: Bits;
}

const scalarEq = (a: Scalar, b: Scalar): boolean => a === b || (a !== null && b !== null && String(a) === String(b));
const typeRank = (v: Scalar): number => (v === null ? 0 : typeof v === 'boolean' ? 1 : typeof v === 'number' ? 2 : 3);
function compareScalars(a: Scalar, b: Scalar): number {
  const ra = typeRank(a);
  const rb = typeRank(b);
  if (ra !== rb) return ra - rb;
  if (a === b || a === null || b === null) return 0;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** A.18 (R1-5): el mayor `k` de `suppress-small-groups` entre los permisos cuyo objetivo cubre el activo (0 si ninguno). */
function catalogK(policy: PolicySet, asset: string): number {
  let k = 0;
  for (const rule of policy.rules) {
    if (rule.effect !== 'permit' || !rule.target.resources.some((s) => s.assets.some((p) => patternMatches(p, asset)))) continue;
    for (const o of rule.obligations) if (o.kind === 'suppress-small-groups') k = Math.max(k, o.k);
  }
  return k;
}

export function oracleEnforce(req: Request, decision: OracleDecision, tables: readonly Table[], ctx: DecisionContext, clearColumns: readonly string[] = []): OracleEnforced {
  const fr = makeFrame(ctx);
  const surfacesOf = (rows: readonly Row[], cols: readonly string[], extra: string): OracleEnforced['surfaces'] => {
    const result = JSON.stringify({ columns: cols, rows, extra });
    return { result, trace: decision.trace.join('\n'), messages: decision.messages.join('\n'), audit: `${auditShape(req)} | ${decision.outcome} | ${decision.reasons.join(',')}`, export: req.operation === 'export' ? result : '' };
  };
  const empty = (outcome: Outcome, degradedBy?: ReasonCode): OracleEnforced => ({
    outcome,
    ...(degradedBy ? { degradedBy } : {}),
    columns: [],
    rows: [],
    suppressedGroups: 0,
    population: [],
    columnsDropped: [],
    transformedCells: {},
    clearColumns: [],
    watermarkPresent: false,
    catalogHidden: [],
    catalogVisible: [],
    surfaces: surfacesOf([], [], degradedBy ?? ''),
  });
  if (decision.outcome === 'DENY') return empty('DENY');

  const obl = decision.obligations;
  if (obl.some((o) => !OBLIGATION_KINDS.includes((o as { kind: ObligationKind }).kind))) return empty('DENY', 'obligation-unfulfillable');

  if (req.operation !== 'catalog-view' && req.operation !== 'read' && req.operation !== 'read-aggregate' && req.operation !== 'export') return empty(decision.outcome);

  // ── Orígenes (consultas y catálogo) ────────────────────────────────────────────────────────────────────────────────
  const purpose = req.purpose;
  const quarantined = new Set(ctx.quarantined);
  const quarantineOn = purpose !== null && QUARANTINE_PURPOSES.includes(purpose);
  const problems = new Set<ReasonCode>();

  const hx = new HolderIndex();
  for (const a of ctx.assets) {
    if (a.dataSubjectColumn === null) continue;
    for (const r of tables.find((x) => x.asset === a.id)?.rows ?? []) hx.add(String(r[a.dataSubjectColumn]));
  }
  for (const h of ctx.history) h.population.forEach((id) => hx.add(id));
  const holderOf = (asset: string, row: Row): string | null => {
    const col = fr.assets.get(asset)?.dataSubjectColumn;
    return col ? String(row[col]) : null;
  };

  const rowsOf = (asset: string): SrcRow[] => {
    if (asset === ASSET_GOLD_CIUDAD) return goldFromBase();
    const rows = tables.find((x) => x.asset === asset)?.rows ?? [];
    const out: SrcRow[] = [];
    rows.forEach((row, idx) => {
      const holder = holderOf(asset, row);
      if (quarantineOn && holder !== null && quarantined.has(holder)) return;
      out.push({ asset, idx, row, holder });
    });
    return out;
  };

  /** `gold.ventas_ciudad` recalculado desde `silver.ventas` y `silver.clientes` (nunca se lee la tabla Gold). */
  function goldFromBase(): SrcRow[] {
    const cityOf = new Map<string, string>();
    const order: string[] = [];
    for (const c of rowsOfPlain(ASSET_SILVER_CLIENTES)) {
      const city = String(c.row.ciudad);
      cityOf.set(String(c.row.cliente), city);
      if (!order.includes(city)) order.push(city);
    }
    const agg = new Map<string, { holders: Bits; n: number; total: number }>();
    for (const v of rowsOfPlain(ASSET_SILVER_VENTAS)) {
      const holder = String(v.row.cliente);
      const city = cityOf.get(holder);
      if (city === undefined) continue;
      const g = agg.get(city) ?? { holders: hx.fresh(), n: 0, total: 0 };
      g.holders.set(hx.bit(holder));
      g.n += 1;
      g.total += Number(v.row.importe);
      agg.set(city, g);
    }
    return order
      .filter((city) => agg.has(city))
      .map((city, idx) => {
        const g = agg.get(city) as { holders: Bits; n: number; total: number };
        return { asset: ASSET_GOLD_CIUDAD, idx, row: { ciudad: city, n_clientes: g.holders.count(), n_ventas: g.n, total: g.total }, holder: null, group: g.holders };
      });
  }
  function rowsOfPlain(asset: string): SrcRow[] {
    const out: SrcRow[] = [];
    (tables.find((x) => x.asset === asset)?.rows ?? []).forEach((row, idx) => {
      const holder = holderOf(asset, row);
      if (quarantineOn && holder !== null && quarantined.has(holder)) return;
      out.push({ asset, idx, row, holder });
    });
    return out;
  }

  // ── Catálogo ───────────────────────────────────────────────────────────────────────────────────────────────────────
  if (req.operation === 'catalog-view') {
    const asset = fr.assets.get(req.asset);
    const all = asset ? asset.columns.map((c) => c.id) : [];
    const redact = obl.some((o) => o.kind === 'redact-metadata');
    const hidden = redact ? all.filter((c) => !clearColumns.includes(c)) : [];
    const visible = all.filter((c) => !hidden.includes(c));
    // A.18 (R1-5): un activo agregado se calcula por linaje desde las tablas vigentes y solo con los grupos de al menos k titulares distintos.
    let rows: readonly Row[];
    if (req.asset === ASSET_GOLD_CIUDAD) {
      const k = catalogK(ctx.policy, req.asset);
      rows = goldFromBase()
        .filter((g) => (g.group?.count() ?? 0) >= k)
        .map((g) => g.row);
    } else rows = tables.find((x) => x.asset === req.asset)?.rows ?? [];
    const stats: Row[] = visible.map((c) => {
      const vals = rows.map((r) => r[c]).filter((v) => v !== null && v !== undefined);
      const sorted = [...vals].sort(compareScalars);
      return { column: c, distinct: new Set(vals).size, min: sorted[0] ?? null, max: sorted[sorted.length - 1] ?? null };
    });
    // A.15: `columns` lista todas las columnas (metadatos visibles); lo oculto son las estadísticas (`stats: null`).
    const catalogStats = all.map((c) => ({ column: c, stats: hidden.includes(c) ? null : (stats.find((s) => s.column === c) ?? null) }));
    return { ...empty(decision.outcome), columns: all, catalogStats, catalogHidden: hidden, catalogVisible: visible, surfaces: surfacesOf(stats, all, `hidden=${hidden.join(',')}`) };
  }

  // ── Consultas ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const shape = req.shape;
  const specOf = (asset: string, col: string) => fr.assets.get(asset)?.columns.find((c) => c.id === col);

  /** Valor protegido de una celda: la transformación más fuerte que aplica a la columna. */
  const protect = (asset: string, col: string, raw: Scalar): { v: Scalar; transformed: boolean } => {
    const p = profileOf(obl, col);
    if (p.kind === 'clear') return { v: raw, transformed: false };
    if (p.kind === 'eliminated') return { v: null, transformed: false };
    if (raw === null || raw === undefined) return { v: null, transformed: false };
    const spec = specOf(asset, col);
    switch (p.kind) {
      case 'mask-total':
        return { v: MASK_TOTAL_TEXT, transformed: true };
      case 'mask-partial': {
        if (spec?.type !== 'string') {
          problems.add('obligation-unfulfillable');
          return { v: null, transformed: false };
        }
        const s = String(raw);
        if (p.method === 'ultimos-4') return { v: s.length > 4 ? '*'.repeat(s.length - 4) + s.slice(-4) : '*'.repeat(s.length), transformed: true };
        const at = s.indexOf('@');
        if (at < 0) {
          problems.add('obligation-unfulfillable');
          return { v: null, transformed: false };
        }
        return { v: '***' + s.slice(at), transformed: true };
      }
      case 'pseudo-key':
        return { v: oraclePseudonym(raw, 'con-clave', purpose), transformed: true };
      case 'pseudo-nokey':
        return { v: oraclePseudonym(raw, 'sin-clave', purpose), transformed: true };
      case 'generalize': {
        if (col === 'ciudad') return { v: REGIONS[String(raw)] ?? 'Otra', transformed: true };
        const m = /^(\d+)-(\d+)$/.exec(String(raw));
        if (col === 'rango_edad' && m) {
          const size = 20 * Math.max(1, p.level ?? 1);
          const lo = Math.floor(Number(m[1]) / size) * size;
          return { v: `${lo}-${lo + size - 1}`, transformed: true };
        }
        problems.add('obligation-unfulfillable');
        return { v: null, transformed: false };
      }
      default:
        return { v: raw, transformed: false };
    }
  };

  // 1) Orígenes, cuarentena y row-filter (sobre los valores originales: es un uso interno, §5.3)
  const rowFilters = obl.filter((o): o is Extract<Obligation, { kind: 'row-filter' }> => o.kind === 'row-filter');
  const perSource = shape.source.map((a) => rowsOf(a).filter((sr) => rowFilters.every((f) => !(f.column in sr.row) || scalarEq(sr.row[f.column], f.equals))));

  const valueOf = (tuple: readonly SrcRow[], ref: ColumnRef): Scalar => {
    const sr = tuple.find((x) => x.asset === ref.asset);
    return sr ? protect(ref.asset, ref.column, sr.row[ref.column] ?? null).v : null;
  };

  // 2) Unión (sobre valores protegidos)
  let tuples: SrcRow[][];
  if (perSource.length === 1) tuples = perSource[0].map((r) => [r]);
  else {
    tuples = [];
    for (const l of perSource[0]) {
      for (const r of perSource[1]) {
        const tuple = [l, r];
        if (!shape.join) tuples.push(tuple);
        else {
          const a = valueOf(tuple, shape.join.left);
          const b = valueOf(tuple, shape.join.right);
          if (a !== null && b !== null && scalarEq(a, b)) tuples.push(tuple);
        }
      }
    }
  }

  // 3) Filtros del usuario (sobre valores protegidos)
  const matches = (tuple: readonly SrcRow[], p: Predicate): boolean => {
    const v = valueOf(tuple, p.col);
    const lit = Array.isArray(p.value) ? (p.value as readonly Scalar[]) : [p.value as Scalar];
    if (p.op === 'in') return lit.some((x) => scalarEq(v, x));
    return p.op === 'eq' ? scalarEq(v, lit[0]) : !scalarEq(v, lit[0]);
  };
  tuples = tuples.filter((tp) => shape.predicates.every((p) => matches(tp, p)));

  const holderBits = (tuple: readonly SrcRow[]): Bits => {
    const b = hx.fresh();
    for (const sr of tuple) {
      if (sr.group) b.or(sr.group);
      else if (sr.holder !== null) b.set(hx.bit(sr.holder));
    }
    return b;
  };

  // 4) Columnas de salida
  const refs = decision.view.columns;
  const names = refs.map((r) => (refs.filter((x) => x.column === r.column).length > 1 ? `${r.asset}.${r.column}` : r.column));
  const k = obl.reduce((m, o) => (o.kind === 'suppress-small-groups' ? Math.max(m, o.k) : m), 0);
  const hasK = obl.some((o) => o.kind === 'suppress-small-groups');
  const sourceIsGroupRows = shape.source.length === 1 && shape.source[0] === ASSET_GOLD_CIUDAD;
  const transformedCells: Record<string, number> = {};
  const bump = (col: string): void => void (transformedCells[col] = (transformedCells[col] ?? 0) + 1);
  const rowsOut: Row[] = [];
  const population = hx.fresh();
  let suppressedGroups = 0;
  let outColumns: string[] = names;
  const tieKey = (tp: readonly SrcRow[]): number[] => tp.map((s) => s.idx);
  const byTie = (a: readonly SrcRow[], b: readonly SrcRow[]): number => {
    const x = tieKey(a);
    const y = tieKey(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return 0;
  };
  const sortBy = shape.sort ?? [];
  const ordered = [...tuples].sort((a, b) => {
    for (const s of sortBy) {
      const c = compareScalars(valueOf(a, s), valueOf(b, s));
      if (c !== 0) return c;
    }
    return byTie(a, b); // empates: orden de las filas en el origen (A.13)
  });

  if (shape.aggregate) {
    const agg = shape.aggregate;
    const groups = new Map<string, { keys: Scalar[]; rows: SrcRow[][] }>();
    // A.18 (propuesta, F1): una agregación global (sin `groupBy`) tiene siempre un grupo, aun sobre cero filas (semántica SQL);
    // con `suppress-small-groups` ese grupo vacío (0 titulares < k) cuenta como suprimido.
    if (agg.groupBy.length === 0) groups.set('', { keys: [], rows: [] });
    for (const tp of ordered) {
      const keys = agg.groupBy.map((g) => valueOf(tp, g));
      const key = keys.map((x) => `${typeRank(x)}:${String(x)}`).join('\u0001');
      const g = groups.get(key) ?? { keys, rows: [] };
      g.rows.push(tp);
      groups.set(key, g);
    }
    const gnames = agg.groupBy.map((g) => (agg.groupBy.filter((x) => x.column === g.column).length > 1 ? `${g.asset}.${g.column}` : g.column));
    outColumns = [...gnames, ...agg.measures.map((m) => m.as)];
    for (const g of groups.values()) {
      const hb = hx.fresh();
      g.rows.forEach((tp) => hb.or(holderBits(tp)));
      if (hasK && hb.count() < k) {
        suppressedGroups++;
        continue;
      }
      population.or(hb);
      const row: Record<string, Scalar> = {};
      agg.groupBy.forEach((gb, i) => {
        row[gnames[i]] = g.keys[i];
        if (protect(gb.asset, gb.column, g.rows[0].find((s) => s.asset === gb.asset)?.row[gb.column] ?? null).transformed) bump(gb.column);
      });
      for (const m of agg.measures) {
        if (m.fn === 'count') row[m.as] = g.rows.length;
        else if (m.fn === 'count-distinct') row[m.as] = new Set(g.rows.map((tp) => (m.col ? valueOf(tp, m.col) : null)).filter((x) => x !== null).map((x) => `${typeRank(x)}:${String(x)}`)).size;
        else row[m.as] = g.rows.reduce((s, tp) => s + (m.col && typeof valueOf(tp, m.col) === 'number' ? (valueOf(tp, m.col) as number) : 0), 0);
      }
      rowsOut.push(row);
    }
  } else {
    if (hasK && !sourceIsGroupRows && req.operation === 'read') problems.add('obligation-unfulfillable'); // supresión sobre un read por filas (§5.3)
    for (const tp of ordered) {
      const hb = holderBits(tp);
      if (hasK && sourceIsGroupRows && hb.count() < k) {
        suppressedGroups++;
        continue;
      }
      population.or(hb);
      const row: Record<string, Scalar> = {};
      refs.forEach((r, i) => {
        const sr = tp.find((s) => s.asset === r.asset);
        const cell = protect(r.asset, r.column, sr ? (sr.row[r.column] ?? null) : null);
        row[names[i]] = cell.v;
        if (cell.transformed) bump(r.column);
      });
      rowsOut.push(row);
    }
  }

  if (problems.size > 0) return empty('DENY', 'obligation-unfulfillable');

  // 5) Diferenciación (v2): estado del PEP con ventana e historial acotados (§5.4)
  const diff = ctx.policy.differencing;
  if (diff.enabled && hasK && (shape.aggregate !== undefined || sourceIsGroupRows)) {
    const mine = ctx.history
      .filter((h) => h.subject === req.subject && h.purpose === req.purpose && h.requestId !== req.id) // A.18 (R1-6): `(t, seq)` no excluye nada
      .sort((a, b) => a.t - b.t || a.seq - b.seq)
      .slice(-diff.maxHistory)
      .filter((h) => req.t - h.t >= 0 && req.t - h.t < diff.windowTicks);
    for (const h of mine) {
      const q = hx.fresh();
      h.population.forEach((id) => q.set(hx.bit(id)));
      const strict = (population.subsetOf(q) || q.subsetOf(population)) && !population.equals(q);
      const d = population.xorCount(q);
      if (strict && d >= 1 && d <= k - 1) return empty('DENY', 'differencing-blocked');
    }
  }

  const watermarkPresent = obl.some((o) => o.kind === 'watermark');
  const watermark = watermarkPresent ? `wm:${req.id}` : undefined;
  const clearOut = refs.filter((r) => profileOf(obl, r.column).kind === 'clear').map((r, i) => names[refs.indexOf(r)] ?? String(i));
  const clearGroup = shape.aggregate ? shape.aggregate.groupBy.filter((g) => profileOf(obl, g.column).kind === 'clear').map((g) => g.column) : clearOut;
  const cols = shape.aggregate ? outColumns : names;
  return {
    outcome: decision.outcome,
    columns: cols,
    rows: rowsOut,
    suppressedGroups,
    population: hx.namesOf(population),
    columnsDropped: decision.view.dropped.map((d) => d.column),
    transformedCells,
    clearColumns: clearGroup,
    watermarkPresent,
    ...(watermark ? { watermark } : {}),
    catalogHidden: [],
    catalogVisible: [],
    surfaces: surfacesOf(rowsOut, cols, watermark ?? ''),
  };
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Ejecución: plegador de eventos en orden (t, seq)
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export interface OracleBase {
  readonly subjects: readonly Subject[];
  readonly assets: readonly Asset[];
  readonly tables: readonly Table[];
  readonly policies: readonly PolicySet[];
  readonly holds: readonly LegalHold[];
  readonly consumers: readonly { readonly id: string; readonly event: ScenarioEvent }[];
}

export interface OracleCase {
  readonly id: string;
  readonly policy: 'v1' | 'v1→v2';
  readonly events: readonly ScenarioEvent[];
}

export interface OracleRecord {
  readonly request: Request;
  readonly version: PolicyVersionId;
  readonly decision: OracleDecision;
  readonly enforced: OracleEnforced;
  /** Resultado final, tras la fase 2. */
  readonly outcome: Outcome;
  readonly principal: ReasonCode;
  readonly reasons: ReasonCode[];
  readonly detail: Reason[];
  readonly quarantinedAfter: string[];
}

export interface OracleImpact {
  readonly at: number;
  readonly from: PolicyVersionId;
  readonly to: PolicyVersionId;
  readonly entries: readonly { readonly consumer: string; readonly before: Outcome; readonly after: Outcome; readonly suppressedBefore: number; readonly suppressedAfter: number; readonly reasonsAfter: ReasonCode[] }[];
  readonly exceptionsToReview: string[];
  readonly pastDecisionsUnchanged: boolean;
}

export interface OracleLifecycle {
  readonly at: number;
  readonly executedUnits: string[];
  readonly deferredUnits: string[];
  readonly quarantined: string[];
}

export interface OracleRun {
  readonly id: string;
  readonly records: OracleRecord[];
  readonly byRequest: ReadonlyMap<string, OracleRecord>;
  readonly impacts: OracleImpact[];
  readonly lifecycle: OracleLifecycle[];
  readonly grants: Grant[];
  readonly exceptions: PolicyException[];
  readonly tables: Table[];
  readonly quarantined: string[];
  policyAt(t: number): PolicySet;
}

interface State {
  subjects: Subject[];
  assets: Asset[];
  tables: Table[];
  grants: Grant[];
  exceptions: PolicyException[];
  holds: LegalHold[];
  decisions: Record<string, Decision>;
  history: AnsweredPopulation[];
  historyVersion: PolicyVersionId | null;
  pending: DeletionUnit[];
  /** Claves de las unidades ya ejecutadas: una unidad ejecutada no se vuelve a diferir (A.18, R1-F1b). */
  done: Set<string>;
  exits: Map<string, number>;
}

const quarantineOf = (st: State): string[] => [...new Set(st.pending.map((u) => u.dataSubject))].sort();

function stubDecision(req: Request, version: PolicyVersionId, d: OracleDecision, outcome: Outcome): Decision {
  return { requestId: req.id, t: req.t, policyVersion: version, policyHash: '', outcome, phase: 'decide', reasons: d.detail, considered: d.considered, obligations: d.obligations, contextDigest: '' };
}

/** Ejecuta una unidad: borra columnas de contacto, la fila del titular en clientes (`resto`) o sus filas de ventas (`fila`). */
function executeUnit(st: State, u: DeletionUnit): void {
  st.done.add(oracleUnitKey(u));
  // Una unidad ejecutada por una solicitud nueva sustituye a la diferida con la misma clave (A.18, F1).
  st.pending = st.pending.filter((p) => oracleUnitKey(p) !== oracleUnitKey(u));
  const asset = st.assets.find((a) => a.id === u.asset);
  const col = asset?.dataSubjectColumn;
  if (!asset || !col) return;
  st.tables = st.tables.map((tb) => {
    if (tb.asset !== u.asset) return tb;
    if (u.columns === 'row') return { asset: tb.asset, rows: tb.rows.filter((r) => String(r[col]) !== u.dataSubject) };
    const cols = u.columns;
    if (unitKind(u) === 'resto') return { asset: tb.asset, rows: tb.rows.filter((r) => String(r[col]) !== u.dataSubject) };
    return { asset: tb.asset, rows: tb.rows.map((r) => (String(r[col]) === u.dataSubject ? { ...r, ...Object.fromEntries(cols.map((c) => [c, null])) } : r)) };
  });
}

export function oracleRun(c: OracleCase, base: OracleBase): OracleRun {
  const st: State = {
    subjects: base.subjects.map((s) => ({ ...s })),
    assets: base.assets.map((a) => a),
    tables: base.tables.map((tb) => ({ asset: tb.asset, rows: tb.rows })),
    grants: [],
    exceptions: [],
    holds: base.holds.map((h) => ({ ...h })),
    decisions: {},
    history: [],
    historyVersion: null,
    pending: [],
    done: new Set(),
    exits: new Map(),
  };
  const available: PolicySet[] = base.policies.filter((p) => p.version === 'v1' || c.policy === 'v1→v2');
  const policyAt = (t: number): PolicySet => {
    const sorted = [...available].sort((a, b) => a.validFrom - b.validFrom);
    let cur = sorted[0];
    for (const p of sorted) if (p.validFrom <= t) cur = p;
    return cur;
  };
  const events = c.events.map((e, i) => ({ e, i })).sort((a, b) => a.e.t - b.e.t || a.e.seq - b.e.seq || a.i - b.i).map((x) => x.e);

  const records: OracleRecord[] = [];
  const byRequest = new Map<string, OracleRecord>();
  const impacts: OracleImpact[] = [];
  const lifecycle: OracleLifecycle[] = [];

  const ctxFor = (policy: PolicySet, history: readonly AnsweredPopulation[]): DecisionContext => ({
    policy,
    subjects: st.subjects,
    assets: st.assets,
    grants: st.grants,
    exceptions: st.exceptions,
    holds: st.holds,
    disabledRules: [],
    decisions: st.decisions,
    history,
    quarantined: quarantineOf(st),
  });

  const evaluate = (req: Request, policy: PolicySet, history: readonly AnsweredPopulation[]): { decision: OracleDecision; enforced: OracleEnforced; ctx: DecisionContext } => {
    const ctx = ctxFor(policy, history);
    const decision = oracleDecide(req, ctx);
    const clear = req.operation === 'catalog-view' ? clearColumnsFor(req.subject, req.asset, ctx, req.t, req.purpose) : [];
    return { decision, enforced: oracleEnforce(req, decision, st.tables, ctx, clear), ctx };
  };

  const process = (req: Request): void => {
    const policy = policyAt(req.t);
    if (st.historyVersion !== policy.version) {
      st.history = []; // una versión nueva empieza con el historial vacío (A.13)
      st.historyVersion = policy.version;
    }
    const { decision, enforced } = evaluate(req, policy, st.history);
    let outcome = enforced.outcome;
    let detail = decision.detail;
    let reasons = decision.reasons;
    if (enforced.degradedBy) {
      detail = [{ code: enforced.degradedBy }, ...decision.detail];
      reasons = [enforced.degradedBy, ...decision.reasons.filter((r) => r !== enforced.degradedBy)];
    }
    // Efectos
    if (req.operation === 'grant-approve' && outcome !== 'DENY') {
      const draft = req.target.draft;
      if (req.target.kind === 'grant') st.grants.push({ ...(draft as GrantDraft), approvedBy: req.subject, approvedAt: req.t });
      else st.exceptions.push({ ...(draft as ExceptionDraft), approvedBy: req.subject, approvedAt: req.t, createdUnder: policy.version });
    }
    if (req.operation === 'delete' && decision.units) {
      for (const u of decision.units) {
        if (u.status === 'executed' && outcome !== 'DENY') executeUnit(st, u);
        else if (u.status === 'deferred' && !st.done.has(oracleUnitKey(u)) && !st.pending.some((p) => oracleUnitKey(p) === oracleUnitKey(u))) st.pending.push(u);
      }
      if (outcome === 'DENY' && decision.units.every((u) => u.status === 'deferred')) outcome = 'DENY';
    }
    // A.15: toda respuesta entregada con el control activo y población no vacía, con o sin `suppress-small-groups`.
    if (outcome !== 'DENY' && policy.differencing.enabled && enforced.population.length > 0 && (req.operation === 'read' || req.operation === 'read-aggregate' || req.operation === 'export')) {
      st.history.push({ requestId: req.id, subject: req.subject, purpose: req.purpose, t: req.t, seq: req.seq, population: enforced.population });
      st.history = st.history.slice(-DIFF_HISTORY * 8);
    }
    st.decisions[req.id] = stubDecision(req, policy.version, decision, outcome);
    const rec: OracleRecord = { request: req, version: policy.version, decision, enforced, outcome, principal: reasons[0], reasons, detail, quarantinedAfter: quarantineOf(st) };
    records.push(rec);
    byRequest.set(req.id, rec);
  };

  const impact = (at: number, version: PolicyVersionId): void => {
    const target = base.policies.find((p) => p.version === version);
    if (!target) return;
    const earlier = base.policies.filter((p) => p.validFrom < target.validFrom).sort((a, b) => b.validFrom - a.validFrom)[0] ?? target;
    // I18 (A.18): decisiones guardadas y REEVALUADAS (no el mismo arreglo consigo mismo).
    const snap = (): string => stable(records.map((r) => [r.request.id, r.outcome, r.reasons, oracleDecide(r.request, ctxFor(policyAt(r.request.t), [])).reasons]));
    const snapshot = snap();
    const entries = base.consumers.flatMap((cons) => {
      if (cons.event.kind !== 'request') return [];
      const req = { ...cons.event.request, t: at } as Request;
      const before = evaluate(req, earlier, []);
      const after = evaluate(req, target, []);
      return [{ consumer: cons.id, before: before.enforced.outcome, after: after.enforced.outcome, suppressedBefore: before.enforced.suppressedGroups, suppressedAfter: after.enforced.suppressedGroups, reasonsAfter: after.enforced.degradedBy ? [after.enforced.degradedBy, ...after.decision.reasons] : after.decision.reasons }];
    });
    const changed = new Set(target.rules.filter((r) => stable(r) !== stable(earlier.rules.find((x) => x.id === r.id))).map((r) => r.id));
    const review = st.exceptions.filter((ex) => ex.createdUnder !== version && ex.overrides.some((id) => changed.has(id))).map((ex) => ex.id);
    impacts.push({ at, from: earlier.version, to: target.version, entries, exceptionsToReview: review, pastDecisionsUnchanged: snapshot === snap() });
  };

  for (const ev of events) {
    switch (ev.kind) {
      case 'request':
        process(ev.request);
        break;
      case 'revoke-grant': {
        const g = st.grants.find((x) => x.id === ev.grantId);
        if (g && g.revokedAt === undefined && g.approvedAt <= ev.t) st.grants = st.grants.map((x) => (x === g ? { ...x, revokedAt: ev.t } : x));
        break;
      }
      case 'activate-policy': {
        const p = base.policies.find((x) => x.version === ev.version);
        if (p && !available.includes(p)) available.push(p);
        break;
      }
      case 'lift-hold':
        st.holds = st.holds.map((h) => (h.id === ev.holdId && h.liftedAt === undefined ? { ...h, liftedAt: ev.t } : h));
        break;
      case 'reclassify':
        st.assets = st.assets.map((a) => (patternMatches(ev.asset, a.id) ? { ...a, columns: a.columns.map((col) => (col.id === ev.column ? { ...col, classification: ev.classification } : col)) } : a));
        break;
      case 'assign-role':
        st.subjects = st.subjects.map((s) => (s.id === ev.subject && !s.roles.includes(ev.role) ? { ...s, roles: [...s.roles, ev.role] } : s));
        break;
      case 'set-quality':
        st.assets = st.assets.map((a) => (a.id === ev.asset ? { ...a, quality: ev.quality } : a));
        break;
      case 'subject-exit':
        if (!st.exits.has(ev.dataSubject)) st.exits.set(ev.dataSubject, ev.t);
        break;
      case 'lifecycle-run': {
        const executed: string[] = [];
        // Retención vencida: se programa la supresión (respetando las conservaciones).
        for (const [holder, exitAt] of st.exits) {
          const due = st.assets.filter((a) => a.retentionTicks !== null && ev.t >= exitAt + (a.retentionTicks as number) && st.tables.find((tb) => tb.asset === a.id)?.rows.some((r) => String(r[a.dataSubjectColumn ?? '']) === holder));
          for (const u of planUnits(holder, due, st.holds, ev.t)) {
            if (u.status === 'executed') {
              executeUnit(st, u);
              executed.push(oracleUnitKey(u));
            } else if (!st.done.has(oracleUnitKey(u)) && !st.pending.some((p) => oracleUnitKey(p) === oracleUnitKey(u))) st.pending.push(u);
          }
        }
        // Lo diferido se ejecuta cuando se levanta la conservación.
        const still: DeletionUnit[] = [];
        for (const u of st.pending) {
          const hold = st.holds.find((h) => h.id === u.holdId);
          if (hold && hold.liftedAt !== undefined && hold.liftedAt <= ev.t) {
            executeUnit(st, u);
            executed.push(oracleUnitKey(u));
          } else still.push(u);
        }
        st.pending = still;
        lifecycle.push({ at: ev.t, executedUnits: executed, deferredUnits: still.map(oracleUnitKey), quarantined: quarantineOf(st) });
        break;
      }
      case 'impact-analysis':
        impact(ev.t, ev.version);
        break;
      default:
        break; // `incident`: fuera del alcance del oráculo (A.6)
    }
  }

  return { id: c.id, records, byRequest, impacts, lifecycle, grants: st.grants, exceptions: st.exceptions, tables: st.tables, quarantined: quarantineOf(st), policyAt };
}
