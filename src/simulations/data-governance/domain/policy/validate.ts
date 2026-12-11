/**
 * Validación pura que nunca lanza (§6): devuelve el motivo del primer defecto.
 *  - `validatePolicy`: al cargar una política (ids duplicados, vocabulario desconocido, estructural exceptuable, patrón sin activo).
 *  - `validateRequest`: una solicitud mal formada se decide como DENY `invalid-request`; el motor no la «arregla».
 */
import { ATTRIBUTES, BUILTIN_DENIALS, MASK_METHODS, OBLIGATION_KINDS, OPERATIONS, PSEUDONYM_MODES, PURPOSES, QUALITY_STATES, ROLES } from '../contract';
import { matchesAny } from '../ids';
import { ASSET_LIST } from '../data/scenario';
import type { Asset, DecisionContext, ExceptionDraft, GrantDraft, PolicySet, QueryShape, Request, ResourceSelector } from '../types';

export type Verdict = { readonly ok: true } | { readonly ok: false; readonly reason: string };

const OK: Verdict = { ok: true };
const bad = (reason: string): Verdict => ({ ok: false, reason });

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const isScalar = (v: unknown): boolean => v === null || ['string', 'number', 'boolean'].includes(typeof v);
const inList = (list: readonly string[], v: unknown): boolean => typeof v === 'string' && list.includes(v);
const strArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

// ── Obligaciones y condiciones ───────────────────────────────────────────────────────────────────────────────────────

export function validateObligation(o: unknown): Verdict {
  if (!isRec(o)) return bad('obligación no es un objeto');
  if (!inList(OBLIGATION_KINDS, o.kind)) return bad(`obligación desconocida: ${String(o.kind)}`);
  switch (o.kind) {
    case 'project-only':
      return strArray(o.columns) && o.columns.length > 0 && o.columns.every(isStr) ? OK : bad('project-only exige columnas');
    case 'mask':
      return isStr(o.column) && inList(MASK_METHODS, o.method) ? OK : bad('mask exige columna y método conocido');
    case 'pseudonymize':
      return isStr(o.column) && inList(PSEUDONYM_MODES, o.mode) ? OK : bad('pseudonymize exige columna y modo conocido');
    case 'generalize':
      return isStr(o.column) && isInt(o.level) && o.level >= 1 ? OK : bad('generalize exige columna y nivel entero ≥ 1');
    case 'suppress-small-groups':
      return isInt(o.k) && o.k >= 1 ? OK : bad('suppress-small-groups exige k entero ≥ 1');
    case 'row-filter':
      return isStr(o.column) && 'equals' in o && isScalar(o.equals) ? OK : bad('row-filter exige columna y valor');
    default:
      return OK;
  }
}

function validateObligations(list: unknown): Verdict {
  if (!Array.isArray(list)) return bad('obligaciones no es un arreglo');
  for (const o of list) {
    const v = validateObligation(o);
    if (!v.ok) return v;
  }
  return OK;
}

function validateCondition(c: unknown): Verdict {
  if (!isRec(c)) return bad('condición no es un objeto');
  switch (c.kind) {
    case 'attr-eq':
      if (!inList(ATTRIBUTES, c.attr)) return bad(`atributo desconocido: ${String(c.attr)}`);
      return 'value' in c && isScalar(c.value) ? OK : bad('attr-eq exige un valor');
    case 'grant-active':
    case 'is-asset-owner':
      return OK;
    case 'source-quality':
      return inList(QUALITY_STATES, c.value) ? OK : bad('source-quality exige una calidad conocida');
    case 'all': {
      if (!Array.isArray(c.of)) return bad('all exige una lista');
      for (const sub of c.of) {
        const v = validateCondition(sub);
        if (!v.ok) return v;
      }
      return OK;
    }
    default:
      return bad(`condición desconocida: ${String(c.kind)}`);
  }
}

// ── Política ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const patternHasAsset = (pattern: string, assets: readonly Asset[]): boolean => assets.some((a) => matchesAny([pattern], a.id));

function validateSelectors(sel: unknown, assets: readonly Asset[], where: string): Verdict {
  if (!Array.isArray(sel) || sel.length === 0) return bad(`${where}: recursos vacíos`);
  for (const s of sel as ResourceSelector[]) {
    if (!isRec(s) || !strArray(s.assets) || s.assets.length === 0) return bad(`${where}: selector sin activos`);
    for (const pat of s.assets) if (!patternHasAsset(pat, assets)) return bad(`${where}: el patrón «${pat}» no encaja con ningún activo`);
    if (s.columns !== '*' && !(strArray(s.columns) && s.columns.length > 0)) return bad(`${where}: columnas inválidas`);
  }
  return OK;
}

export function validatePolicy(p: PolicySet): Verdict {
  try {
    if (!isRec(p) || !Array.isArray(p.rules)) return bad('política sin reglas');
    if (!isStr(p.version) || !isInt(p.validFrom)) return bad('versión o vigencia inválidas');
    const ids = new Set<string>();
    for (const rule of p.rules as unknown[]) {
      if (!isRec(rule) || !isStr(rule.id)) return bad('regla sin identificador');
      const where = `regla ${rule.id}`;
      if (ids.has(rule.id)) return bad(`${where}: identificador duplicado`);
      ids.add(rule.id);
      if (typeof rule.structural !== 'boolean' || typeof rule.exceptionable !== 'boolean') return bad(`${where}: faltan structural o exceptionable`);
      if (rule.structural && rule.exceptionable) return bad(`${where}: una regla estructural no puede ser exceptuable`);
      if (rule.effect === 'deny') {
        if (!inList(BUILTIN_DENIALS, rule.builtin)) return bad(`${where}: denegación desconocida ${String(rule.builtin)}`);
        continue;
      }
      if (rule.effect !== 'permit') return bad(`${where}: efecto desconocido`);
      const t = rule.target;
      if (!isRec(t)) return bad(`${where}: sin objetivo`);
      if (t.roles !== '*' && !(Array.isArray(t.roles) && t.roles.every((r) => inList(ROLES, r)))) return bad(`${where}: rol desconocido`);
      if (!Array.isArray(t.operations) || t.operations.length === 0 || !t.operations.every((o) => inList(OPERATIONS, o))) return bad(`${where}: operación desconocida`);
      if (t.purposes !== '*' && !(Array.isArray(t.purposes) && t.purposes.every((x) => inList(PURPOSES, x)))) return bad(`${where}: finalidad desconocida`);
      const res = validateSelectors(t.resources, ASSET_LIST, where);
      if (!res.ok) return res;
      if (t.publishTo !== undefined) {
        if (!strArray(t.publishTo) || t.publishTo.length === 0) return bad(`${where}: publishTo inválido`);
        for (const pat of t.publishTo) if (!patternHasAsset(pat, ASSET_LIST)) return bad(`${where}: el destino «${pat}» no encaja con ningún activo`);
      }
      if (rule.condition !== undefined) {
        const c = validateCondition(rule.condition);
        if (!c.ok) return bad(`${where}: ${c.reason}`);
      }
      const o = validateObligations(rule.obligations);
      if (!o.ok) return bad(`${where}: ${o.reason}`);
    }
    return OK;
  } catch {
    return bad('política malformada');
  }
}

// ── Solicitud ────────────────────────────────────────────────────────────────────────────────────────────────────────

function validateRefs(refs: unknown, assets: readonly Asset[], source: readonly string[], where: string): Verdict {
  if (!Array.isArray(refs)) return bad(`${where}: no es una lista de columnas`);
  for (const r of refs) {
    if (!isRec(r) || !isStr(r.asset) || !isStr(r.column)) return bad(`${where}: referencia de columna inválida`);
    if (!source.includes(r.asset)) return bad(`${where}: el activo ${r.asset} no es un origen de la consulta`);
    if (!assets.find((a) => a.id === r.asset)?.columns.some((c) => c.id === r.column)) return bad(`${where}: columna desconocida ${r.asset}.${r.column}`);
  }
  return OK;
}

function validateShape(shape: unknown, assets: readonly Asset[]): Verdict {
  if (!isRec(shape)) return bad('consulta sin forma');
  const s = shape as unknown as QueryShape;
  if (!strArray(s.source) || s.source.length < 1 || s.source.length > 2) return bad('la consulta exige uno o dos orígenes');
  for (const a of s.source) if (!assets.some((x) => x.id === a)) return bad(`origen desconocido: ${a}`);
  if (s.projection !== 'all') {
    const v = validateRefs(s.projection, assets, s.source, 'proyección');
    if (!v.ok) return v;
  }
  if (!Array.isArray(s.predicates)) return bad('predicados inválidos');
  for (const p of s.predicates) {
    if (!isRec(p) || !inList(['eq', 'neq', 'in'], p.op)) return bad('predicado inválido');
    const v = validateRefs([p.col], assets, s.source, 'predicado');
    if (!v.ok) return v;
  }
  if (s.join !== undefined) {
    if (!isRec(s.join)) return bad('unión inválida');
    const v = validateRefs([s.join.left, s.join.right], assets, s.source, 'unión');
    if (!v.ok) return v;
  }
  if (s.sort !== undefined) {
    const v = validateRefs(s.sort, assets, s.source, 'orden');
    if (!v.ok) return v;
  }
  if (s.aggregate !== undefined) {
    if (!isRec(s.aggregate) || !Array.isArray(s.aggregate.measures)) return bad('agregación inválida');
    const g = validateRefs(s.aggregate.groupBy, assets, s.source, 'agrupación');
    if (!g.ok) return g;
    for (const m of s.aggregate.measures) {
      if (!isRec(m) || !inList(['count', 'count-distinct', 'sum'], m.fn) || !isStr(m.as)) return bad('medida inválida');
      if (m.col !== undefined) {
        const v = validateRefs([m.col], assets, s.source, 'medida');
        if (!v.ok) return v;
      }
    }
  }
  return OK;
}

function validateDraftBase(d: GrantDraft | ExceptionDraft, assets: readonly Asset[], t: number): Verdict {
  if (!isRec(d) || !isStr(d.id) || !isStr(d.requestedBy)) return bad('borrador sin identificador o solicitante');
  const sc = d.scope;
  if (!isRec(sc)) return bad('borrador sin alcance');
  if (!strArray(sc.subjects) || sc.subjects.length === 0) return bad('alcance sin sujetos');
  if (!Array.isArray(sc.operations) || sc.operations.length === 0 || !sc.operations.every((o) => inList(OPERATIONS, o))) return bad('alcance con operaciones inválidas');
  if (!Array.isArray(sc.purposes) || sc.purposes.length === 0 || !sc.purposes.every((x) => inList(PURPOSES, x))) return bad('alcance con finalidades inválidas');
  const res = validateSelectors(sc.resources, assets, 'alcance');
  if (!res.ok) return res;
  const v = d.validity;
  if (!isRec(v) || !isInt(v.from) || !isInt(v.to) || v.to <= v.from) return bad('vigencia inválida');
  // Retroactividad (§5.5): una autorización existe solo desde su aprobación.
  if (v.from < t) return bad('vigencia retroactiva: desde < tick de aprobación');
  return OK;
}

/** Validación estructural de una solicitud contra el contexto. Nunca lanza. */
export function validateRequest(req: Request, ctx: DecisionContext): Verdict {
  try {
    const r = req as unknown;
    if (!isRec(r)) return bad('la solicitud no es un objeto');
    if (!isStr(r.id)) return bad('solicitud sin identificador');
    if (!isInt(r.t) || !isInt(r.seq)) return bad('tick o secuencia no enteros');
    if (!isStr(r.pep)) return bad('solicitud sin PEP');
    if (!isStr(r.subject) || !ctx.subjects.some((s) => s.id === r.subject)) return bad('sujeto desconocido');
    if (r.purpose !== null && !inList(PURPOSES, r.purpose)) return bad('finalidad desconocida');
    if (!inList(OPERATIONS, r.operation)) return bad('operación desconocida');
    if (r.derivedFrom !== undefined && !isStr(r.derivedFrom)) return bad('derivedFrom inválido');
    const assets = ctx.assets;
    switch (r.operation) {
      case 'read':
      case 'read-aggregate':
      case 'export': {
        const v = validateShape(r.shape, assets);
        if (!v.ok) return v;
        if (r.operation === 'export' && r.derivedFrom !== undefined && !Object.prototype.hasOwnProperty.call(ctx.decisions, r.derivedFrom)) return bad('la decisión de origen (derivedFrom) no consta en el contexto');
        return OK;
      }
      case 'publish': {
        const from = assets.find((a) => a.id === r.from);
        if (!from || !assets.some((a) => a.id === r.to) || r.from === r.to) return bad('publicación con origen o destino inválidos');
        if (!strArray(r.columns) || r.columns.length === 0) return bad('publicación sin columnas');
        for (const c of r.columns) if (!from.columns.some((x) => x.id === c)) return bad(`columna desconocida en el origen: ${c}`);
        return OK;
      }
      case 'delete': {
        if (!isStr(r.dataSubject)) return bad('supresión sin titular');
        if (!strArray(r.assets) || r.assets.length === 0) return bad('supresión sin activos');
        const units = assets.some((a) => a.dataSubjectColumn !== null && matchesAny(r.assets as string[], a.id));
        return units ? OK : bad('la supresión no alcanza ningún activo con titulares');
      }
      case 'grant-approve': {
        const target = r.target;
        if (!isRec(target) || !isRec(target.draft)) return bad('aprobación sin borrador');
        if (target.kind !== 'grant' && target.kind !== 'exception') return bad('tipo de aprobación desconocido');
        const base = validateDraftBase(target.draft as unknown as GrantDraft, assets, r.t);
        if (!base.ok) return base;
        if (target.kind === 'exception') {
          const d = target.draft as unknown as ExceptionDraft;
          if (!strArray(d.overrides)) return bad('overrides inválidos');
          const o = validateObligations(d.obligations);
          if (!o.ok) return o;
        }
        return OK;
      }
      case 'catalog-view':
        return assets.some((a) => a.id === r.asset) ? OK : bad('activo desconocido');
      default:
        return bad('operación desconocida');
    }
  } catch {
    return bad('solicitud malformada');
  }
}

