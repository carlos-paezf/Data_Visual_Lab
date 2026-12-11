/**
 * PDP (§5.2): `decide(req, ctx, hooks?)` es PURA (sin datos de filas), no lanza y siempre devuelve `phase: 'decide'`.
 * La fase `enforce` (B2) puede degradar después a DENY (`differencing-blocked`, `obligation-unfulfillable`).
 *
 * Fórmula única: `permit ⇔ ¬S ∧ ¬D ∧ (P ∨ E)` (véase `combine.ts`). Aquí se evalúa cada regla (objetivo, condición en
 * tres valores), se calculan las excepciones que cubren, la vista efectiva (D-FINALIDAD), los usos (D-USO-INDIRECTO), las
 * prohibiciones estructurales y la supresión por unidades, y se ensamblan razones y obligaciones en su orden canónico.
 */
import { classificationRank, type RuleStatus } from '../contract';
import type { ColumnRef, Decision, DecisionContext, DeletionUnit, Obligation, PermitRule, Reason, Request, ResourceSelector, Rule, RuleEval } from '../types';
import { combine, type RuleOutcome } from './combine';
import { evalCondition, type ConditionResult } from './condition';
import { contextDigestOf, policyHashOf } from './digest';
import { planDeletion, type UnitPlan } from './deletion';
import { cancels, fitExceptions, type ExceptionFit } from './exceptionScope';
import { effectiveView, projectionOf, purposeViolations } from './exposure';
import { checkGrants, type GrantCheck } from './grantStatus';
import { resolveHooks, type EngineHooks, type ResolvedHooks } from './hooks';
import { canonicalObligations, type SourcedObligation } from './obligations';
import { leveled, LEVEL, orderReasons, type LeveledReason } from './reasons';
import { buildProfile, fitTarget, inScope, scopeOf, type Profile, type TargetFit } from './target';
import { validateRequest } from './validate';

interface PermitInfo {
  readonly rule: PermitRule;
  readonly status: RuleStatus;
  readonly fit: TargetFit;
  readonly cond?: ConditionResult;
  /** El objetivo coincidía en todo salvo en las columnas. */
  readonly scopeMiss: boolean;
  /** Alcance de la autorización que respalda el permiso (A.18, R1-3): el alcance efectivo es el de la regla ∩ este. */
  readonly grantResources?: readonly ResourceSelector[];
}

const QUERY_OPS = ['read', 'read-aggregate', 'export'];

const uniq = <T>(xs: readonly T[]): T[] => [...new Set(xs)];
const sameSet = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x) => b.includes(x));

function invalidDecision(req: Request, ctx: DecisionContext): Decision {
  const safe = <T>(f: () => T, fallback: T): T => {
    try {
      return f();
    } catch {
      return fallback;
    }
  };
  const t = Number.isSafeInteger((req as { t?: unknown } | undefined)?.t) ? (req as { t: number }).t : 0;
  return {
    requestId: typeof (req as { id?: unknown } | undefined)?.id === 'string' ? (req as { id: string }).id : '',
    t,
    policyVersion: safe(() => ctx.policy.version, 'v1'),
    policyHash: safe(() => policyHashOf(ctx.policy), ''),
    outcome: 'DENY',
    phase: 'decide',
    reasons: [{ code: 'invalid-request' }],
    considered: [],
    obligations: [],
    contextDigest: safe(() => contextDigestOf(req, ctx, []), ''),
  };
}

export function decide(req: Request, ctx: DecisionContext, hooks?: EngineHooks): Decision {
  try {
    return run(req, ctx, resolveHooks(hooks));
  } catch {
    return invalidDecision(req, ctx);
  }
}

function run(req: Request, ctx: DecisionContext, hooks: ResolvedHooks): Decision {
  if (!validateRequest(req, ctx).ok) return invalidDecision(req, ctx);

  const policyHash = policyHashOf(ctx.policy);
  const rules = ctx.policy.rules;
  const subject = ctx.subjects.find((s) => s.id === req.subject)!;
  const p = buildProfile(req, subject, ctx);
  const disabled = new Set(ctx.disabledRules);
  const isQuery = QUERY_OPS.includes(req.operation);
  const origin = req.operation === 'export' && req.derivedFrom !== undefined ? ctx.decisions[req.derivedFrom] : undefined;

  // ── Permisos: objetivo + condición (tres valores) ──────────────────────────────────────────────────────────────────
  let grantCheck: GrantCheck | undefined;
  const sourceQuality = req.operation === 'publish' ? ctx.assets.find((a) => a.id === req.from)?.quality : undefined;
  const ownsAll = p.origins.length > 0 && p.origins.every((o) => ctx.assets.find((a) => a.id === o)?.owner === subject.id);
  const env = { subject, grants: () => (grantCheck ??= checkGrants(ctx.grants, p, hooks.ignoreRevocation)), sourceQuality, ownsAll };

  const permits = new Map<string, PermitInfo>();
  for (const rule of rules) {
    if (rule.effect !== 'permit') continue;
    const none: TargetFit = { base: false, columns: false, effective: [] };
    if (disabled.has(rule.id)) {
      permits.set(rule.id, { rule, status: 'no-aplica', fit: none, scopeMiss: false });
      continue;
    }
    const fit = fitTarget(rule.target, p);
    if (!fit.columns) {
      permits.set(rule.id, { rule, status: 'no-aplica', fit, scopeMiss: fit.base });
      continue;
    }
    const cond = evalCondition(rule.condition, env);
    const status: RuleStatus = cond.value === 'true' ? 'aplica' : cond.value === 'false' ? 'condicion-falsa' : 'indeterminada';
    // A.18 (R1-3, I2): si el permiso aplica gracias a una autorización G, el alcance es el objetivo de la regla ∩ `G.scope.resources`.
    const grant = status === 'aplica' && cond.grantId !== undefined ? ctx.grants.find((g) => g.id === cond.grantId) : undefined;
    if (grant !== undefined) {
      const effective = fit.effective.filter((c) => inScope(scopeOf(grant.scope.resources, c.asset), c.column));
      permits.set(rule.id, { rule, status, fit: { ...fit, effective }, cond, scopeMiss: false, grantResources: grant.scope.resources });
      continue;
    }
    permits.set(rule.id, { rule, status, fit, cond, scopeMiss: false });
  }
  const permitList = [...permits.values()];
  const applicable = permitList.filter((i) => i.status === 'aplica' || (hooks.indeterminateAsPermit && i.status === 'indeterminada'));

  // ── Excepciones que cubren ─────────────────────────────────────────────────────────────────────────────────────────
  const exFits = fitExceptions(ctx.exceptions, p);
  const covering = exFits.filter((f) => f.covers);
  const E = covering.length > 0;
  const hasCover = applicable.length > 0 || E;

  // ── Obligaciones acumuladas (permisos, excepciones y origen) ───────────────────────────────────────────────────────
  const sourced: SourcedObligation[] = [];
  for (const i of applicable) for (const o of i.rule.obligations) sourced.push({ obligation: o, ruleId: i.rule.id });
  for (const f of covering) for (const o of f.exception.obligations) sourced.push({ obligation: o, ruleId: f.exception.id });
  if (origin) for (const o of origin.obligations) sourced.push({ obligation: o, ruleId: '~origen' });
  const accumulated = sourced.map((s) => s.obligation);

  // ── Vista efectiva y D-FINALIDAD (S-10) ────────────────────────────────────────────────────────────────────────────
  const purposeRules = rules.filter((r) => r.effect === 'deny' && r.builtin === 'purpose-mismatch' && !disabled.has(r.id));
  const purposeLive = purposeRules.filter((r) => !covering.some((f) => cancels(f.exception, r)));
  let violations: ColumnRef[] = [];
  let synthetic: SourcedObligation | undefined;
  let unfulfillable: Reason | undefined;
  if (isQuery) {
    const projection = projectionOf(accumulated);
    if (p.wildcard) {
      // Comodín: se entregan las columnas efectivas; las que D-FINALIDAD vetaría se eliminan (no hay denegación parcial).
      const pool = hasCover ? dedupe([...applicable.flatMap((i) => i.fit.effective), ...covering.flatMap((f) => f.fit.effective)]) : [...p.exposed];
      const afterProjection = pool.filter((r) => projection === null || projection.has(r.column));
      const exposedNow = effectiveView(afterProjection, accumulated).exposed;
      const dropIds = new Set(purposeLive.length > 0 ? purposeViolations(exposedNow, ctx.assets, p.purpose).map((r) => r.column) : []);
      const effectiveIds = uniq(afterProjection.filter((r) => !dropIds.has(r.column)).map((r) => r.column));
      const requestedIds = uniq(p.exposed.map((r) => r.column));
      if (hasCover && effectiveIds.length === 0) unfulfillable = { code: 'obligation-unfulfillable' };
      if (hasCover && effectiveIds.length > 0 && !sameSet(effectiveIds, requestedIds)) {
        const alreadyProjected = projection !== null && sameSet(effectiveIds, [...projection].filter((c) => requestedIds.includes(c)));
        if (!alreadyProjected) synthetic = { obligation: { kind: 'project-only', columns: effectiveIds }, ruleId: purposeLive[0]?.id ?? '~efectiva' };
      }
    } else {
      const view = effectiveView(p.exposed, accumulated);
      violations = purposeLive.length > 0 ? purposeViolations(view.exposed, ctx.assets, p.purpose) : [];
      const dropped = view.droppedByProjection[0];
      if (dropped) unfulfillable = { code: 'obligation-unfulfillable', column: dropped.column };
    }
  }

  // ── Supresión por unidades ─────────────────────────────────────────────────────────────────────────────────────────
  const holdRule = rules.find((r) => r.effect === 'deny' && r.builtin === 'legal-hold');
  let plan: UnitPlan | undefined;
  if (req.operation === 'delete') plan = planDeletion(req.assets, req.dataSubject, req.t, ctx, holdRule !== undefined && !disabled.has(holdRule.id));

  // ── Denegaciones ───────────────────────────────────────────────────────────────────────────────────────────────────
  const outcomes: RuleOutcome[] = [];
  const evals: RuleEval[] = [];
  const denyReasons = new Map<string, Reason[]>();
  for (const rule of rules) {
    if (rule.effect === 'permit') {
      const i = permits.get(rule.id)!;
      outcomes.push({ ruleId: rule.id, effect: 'permit', structural: false, status: i.status });
      evals.push({ ruleId: rule.id, status: i.status, ...(i.cond?.missing !== undefined ? { missing: i.cond.missing } : {}) });
      continue;
    }
    const reasons = disabled.has(rule.id) ? [] : evalDeny(rule, req, ctx, { p, applicable, permitList, covering, plan, violations });
    denyReasons.set(rule.id, reasons);
    const status: RuleStatus = reasons.length > 0 ? 'aplica' : 'no-aplica';
    const cancelled = !rule.structural && covering.some((f) => cancels(f.exception, rule));
    outcomes.push({ ruleId: rule.id, effect: rule.builtin === 'legal-hold' ? 'defer' : 'deny', structural: rule.structural, status, cancelled });
    evals.push({ ruleId: rule.id, status });
  }

  // ── Decisiones forzadas (no son reglas de la política) ─────────────────────────────────────────────────────────────
  const forced: LeveledReason[] = [];
  if (req.operation === 'grant-approve' && req.target.kind === 'exception') {
    for (const id of req.target.draft.overrides) {
      const r = rules.find((x) => x.id === id);
      if (!r || r.effect !== 'deny' || r.structural || !r.exceptionable) forced.push(leveled({ code: 'exception-rejected', ruleId: id }));
    }
  }
  if (origin && origin.obligations.some((o) => o.kind === 'no-export')) forced.push(leveled({ code: 'obligation-incompatible' }));

  // ── Combinación ────────────────────────────────────────────────────────────────────────────────────────────────────
  const c = combine(outcomes, E, hooks);
  let permit = c.permit;
  const extra: LeveledReason[] = [];
  if (permit && !hooks.permitOverrides && forced.length > 0) permit = false;
  if (permit && unfulfillable) {
    permit = false;
    extra.push(leveled(unfulfillable));
  }
  const allDeferred = plan !== undefined && plan.deferred.length > 0 && plan.executed.length === 0;
  // A.18 (R1-1): un DENY solo lleva `units` si la combinación HABRÍA permitido y lo único que falla es la conservación.
  const holdOnly = permit && allDeferred;
  if (permit && allDeferred) {
    permit = false;
    extra.push(leveled({ code: 'legal-hold', ruleId: holdRule?.id, holdId: plan!.holdId }, LEVEL.structural));
  }

  // ── Razones ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const rs: LeveledReason[] = [...forced, ...extra];
  if (permit) {
    for (const f of covering) rs.push(leveled({ code: 'exception-permit', exceptionId: f.exception.id }));
    for (const i of applicable) rs.push(leveled({ code: 'rule-permit', ruleId: i.rule.id, ...(i.cond?.grantId !== undefined ? { grantId: i.cond.grantId } : {}) }));
    if (plan && plan.deferred.length > 0) rs.push(leveled({ code: 'legal-hold', ruleId: holdRule?.id, holdId: plan.holdId }));
  } else {
    // A.15: un DENY también muestra los permisos y las excepciones que aplicaban (la denegación prevaleció).
    for (const f of covering) rs.push(leveled({ code: 'exception-permit', exceptionId: f.exception.id }));
    for (const i of applicable) rs.push(leveled({ code: 'rule-permit', ruleId: i.rule.id, ...(i.cond?.grantId !== undefined ? { grantId: i.cond.grantId } : {}) }));
    for (const rule of rules) {
      if (rule.effect !== 'deny') continue;
      const o = outcomes.find((x) => x.ruleId === rule.id)!;
      if (o.effect !== 'deny' || o.status !== 'aplica' || (!rule.structural && o.cancelled)) continue;
      for (const r of denyReasons.get(rule.id) ?? []) rs.push(leveled(r));
    }
    if (c.noGrant) {
      if (req.operation === 'grant-approve') {
        rs.push(leveled({ code: 'unauthorized-approver' }));
      } else {
        for (const i of permitList) {
          if (i.status === 'condicion-falsa' && i.cond?.failure) {
            const f = i.cond.failure;
            rs.push(leveled({ code: f.code, ruleId: i.rule.id, ...(f.grantId !== undefined ? { grantId: f.grantId } : {}), ...(f.attribute !== undefined ? { attribute: f.attribute } : {}) }));
            for (const gid of f.outOfScope ?? []) rs.push(leveled({ code: 'out-of-scope', ruleId: i.rule.id, grantId: gid }));
          } else if (i.status === 'indeterminada') {
            rs.push(leveled({ code: 'indeterminate', ruleId: i.rule.id, ...(i.cond?.missing !== undefined ? { attribute: i.cond.missing } : {}) }));
          }
        }
        rs.push(leveled({ code: 'default-deny' }));
      }
      for (const i of permitList) if (i.scopeMiss) rs.push(leveled({ code: 'out-of-scope', ruleId: i.rule.id }));
      for (const f of exFits) if (f.outOfScope) rs.push(leveled({ code: 'out-of-scope', exceptionId: f.exception.id }));
    }
    if (!E) for (const f of exFits) if (f.expired) rs.push(leveled({ code: 'exception-expired', exceptionId: f.exception.id }));
  }

  // ── Resultado ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const obligations: Obligation[] = permit ? canonicalObligations(synthetic ? [...sourced, synthetic] : sourced) : [];
  const pendingUnits = permit && plan !== undefined && plan.deferred.length > 0;
  const grantId = permit ? applicable.find((i) => i.cond?.grantId !== undefined)?.cond?.grantId : undefined;
  const units: readonly DeletionUnit[] | undefined = plan !== undefined && (permit || holdOnly) ? plan.units : undefined;
  const touched = [...p.origins, ...(p.publishTo !== undefined ? [p.publishTo] : [])];

  return {
    requestId: req.id,
    t: req.t,
    policyVersion: ctx.policy.version,
    policyHash,
    outcome: !permit ? 'DENY' : obligations.length > 0 || pendingUnits ? 'PERMIT+O' : 'PERMIT',
    phase: 'decide',
    reasons: orderReasons(rs),
    considered: evals,
    obligations,
    ...(grantId !== undefined ? { grantId } : {}),
    ...(permit && covering.length > 0 ? { exceptionId: covering[0].exception.id } : {}),
    ...(units !== undefined ? { units } : {}),
    ...(permit && synthetic !== undefined && synthetic.obligation.kind === 'project-only' ? { derivedProjection: synthetic.obligation.columns } : {}),
    contextDigest: contextDigestOf(req, ctx, touched),
  };
}

function dedupe(refs: readonly ColumnRef[]): ColumnRef[] {
  const seen = new Set<string>();
  return refs.filter((r) => {
    const k = `${r.asset}|${r.column}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

interface DenyView {
  readonly p: Profile;
  readonly applicable: readonly PermitInfo[];
  readonly permitList: readonly PermitInfo[];
  readonly covering: readonly ExceptionFit[];
  readonly plan: UnitPlan | undefined;
  readonly violations: readonly ColumnRef[];
}

/** Razones con las que una denegación predefinida aplica a la solicitud; lista vacía = no aplica. */
function evalDeny(rule: Extract<Rule, { effect: 'deny' }>, req: Request, ctx: DecisionContext, v: DenyView): Reason[] {
  const { p } = v;
  switch (rule.builtin) {
    case 'purpose-mismatch': {
      const cols = uniq(v.violations.map((r) => r.column));
      return cols.map((column) => ({ code: 'rule-deny' as const, ruleId: rule.id, column }));
    }
    case 'gold-restricted': {
      if (req.operation !== 'publish') return [];
      const to = ctx.assets.find((a) => a.id === req.to);
      const from = ctx.assets.find((a) => a.id === req.from);
      if (to?.layer !== 'gold' || !from) return [];
      const floor = classificationRank('confidencial');
      const bad = req.columns.filter((name) => {
        const spec = from.columns.find((c) => c.id === name);
        return spec !== undefined && (classificationRank(spec.classification) >= floor || spec.tags.includes('identificador-directo'));
      });
      return bad.map((column) => ({ code: 'structural-deny' as const, ruleId: rule.id, column }));
    }
    case 'indirect-use': {
      if (!QUERY_OPS.includes(req.operation) || p.uses.length === 0) return [];
      // A.15: el alcance sale solo de permisos y excepciones con condición verdadera; si no queda ninguno, la regla no aplica.
      // A.18 (R1-3): el de un permiso respaldado por una autorización es la intersección del objetivo de la regla con la de la autorización.
      const scopes: ((asset: string, column: string) => boolean)[] = [
        ...v.applicable.map((i) => (asset: string, column: string): boolean =>
          inScope(scopeOf(i.rule.target.resources, asset), column) && (i.grantResources === undefined || inScope(scopeOf(i.grantResources, asset), column)),
        ),
        ...v.covering.map((f) => (asset: string, column: string): boolean => inScope(scopeOf(f.exception.scope.resources, asset), column)),
      ];
      if (scopes.length === 0) return [];
      return p.uses.filter((u) => !scopes.some((inside) => inside(u.col.asset, u.col.column))).map((u) => ({ code: 'indirect-use' as const, ruleId: rule.id, usage: u.usage, column: u.col.column }));
    }
    case 'segregation-of-duties':
      return req.operation === 'grant-approve' && req.target.draft.requestedBy === req.subject ? [{ code: 'sod-violation', ruleId: rule.id }] : [];
    case 'legal-hold':
      return v.plan !== undefined && v.plan.deferred.length > 0 ? [{ code: 'legal-hold', ruleId: rule.id, ...(v.plan.holdId !== undefined ? { holdId: v.plan.holdId } : {}) }] : [];
    default:
      return [];
  }
}

