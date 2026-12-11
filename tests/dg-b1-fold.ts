/**
 * Ayudas de prueba de B1: plegador MÍNIMO de los eventos de un caso de `MATRIX` sobre un `DecisionContext`, y comparador de
 * expectativas en la FASE DE DECISIÓN. No es el plegador real (`runScenario`, B5): solo existe para ejercitar `decide`.
 */
import {
  ASSET_LIST,
  HOLDS,
  POLICIES,
  SUBJECT_LIST,
  matchesAsset,
  type Asset,
  type Decision,
  type DecisionContext,
  type Expectation,
  type Grant,
  type LegalHold,
  type MatrixCase,
  type PolicyException,
  type PolicySet,
  type Request,
  type ScenarioEvent,
  type Subject,
} from '../src/simulations/data-governance/domain';
import { decide, unitKey, type EngineHooks } from '../src/simulations/data-governance/domain/policy';

export function baseContext(policy: PolicySet = POLICIES[0]): DecisionContext {
  return {
    policy,
    subjects: SUBJECT_LIST,
    assets: ASSET_LIST,
    grants: [],
    exceptions: [],
    holds: HOLDS,
    disabledRules: [],
    decisions: {},
    history: [],
    quarantined: [],
  };
}

export interface Folded {
  readonly decisions: Readonly<Record<string, Decision>>;
  /** Contexto con el que se decidió cada solicitud. */
  readonly contexts: Readonly<Record<string, DecisionContext>>;
  readonly final: DecisionContext;
}

const policyAt = (t: number, forced: string | undefined): PolicySet => {
  if (forced) return POLICIES.find((p) => p.version === forced)!;
  return [...POLICIES].filter((p) => p.validFrom <= t).sort((a, b) => b.validFrom - a.validFrom)[0];
};

export function foldEvents(events: readonly ScenarioEvent[], hooks?: EngineHooks, start: DecisionContext = baseContext()): Folded {
  const ordered = events.map((e, i) => ({ e, i })).sort((a, b) => a.e.t - b.e.t || a.e.seq - b.e.seq || a.i - b.i).map((x) => x.e);
  let subjects: Subject[] = start.subjects.map((s) => ({ ...s, roles: [...s.roles] }));
  let assets: Asset[] = [...start.assets];
  let grants: Grant[] = [...start.grants];
  let exceptions: PolicyException[] = [...start.exceptions];
  let holds: LegalHold[] = [...start.holds];
  let disabled: string[] = [...start.disabledRules];
  let forcedVersion: string | undefined;
  const decisions: Record<string, Decision> = { ...start.decisions };
  const contexts: Record<string, DecisionContext> = {};
  const ctxNow = (t: number): DecisionContext => ({ ...start, policy: policyAt(t, forcedVersion), subjects, assets, grants, exceptions, holds, disabledRules: disabled, decisions: { ...decisions } });

  for (const ev of ordered) {
    switch (ev.kind) {
      case 'request': {
        const ctx = ctxNow(ev.t);
        const d = decide(ev.request as Request, ctx, hooks);
        decisions[ev.request.id] = d;
        contexts[ev.request.id] = ctx;
        const req = ev.request;
        if (d.outcome !== 'DENY' && req.operation === 'grant-approve') {
          if (req.target.kind === 'grant') grants = [...grants, { ...req.target.draft, approvedBy: req.subject, approvedAt: req.t }];
          else exceptions = [...exceptions, { ...req.target.draft, approvedBy: req.subject, approvedAt: req.t, createdUnder: ctx.policy.version }];
        }
        break;
      }
      case 'revoke-grant':
        grants = grants.map((g) => (g.id === ev.grantId && g.revokedAt === undefined ? { ...g, revokedAt: ev.t } : g));
        break;
      case 'assign-role':
        subjects = subjects.map((s) => (s.id === ev.subject && !s.roles.includes(ev.role) ? { ...s, roles: [...s.roles, ev.role] } : s));
        break;
      case 'set-quality':
        assets = assets.map((a) => (a.id === ev.asset ? { ...a, quality: ev.quality } : a));
        break;
      case 'activate-policy':
        forcedVersion = ev.version;
        break;
      case 'reclassify':
        assets = assets.map((a) => (matchesAsset(ev.asset, a.id) ? { ...a, columns: a.columns.map((c) => (c.id === ev.column ? { ...c, classification: ev.classification } : c)) } : a));
        break;
      case 'lift-hold':
        holds = holds.map((h) => (h.id === ev.holdId ? { ...h, liftedAt: ev.t } : h));
        break;
      case 'incident':
        if (ev.incident === 'indirect-exposure') disabled = ev.active ? [...new Set([...disabled, 'D-USO-INDIRECTO'])] : disabled.filter((r) => r !== 'D-USO-INDIRECTO');
        break;
      default:
        break; // lifecycle-run, subject-exit, impact-analysis: no afectan a la fase de decisión
    }
  }
  const last = ordered.length > 0 ? ordered[ordered.length - 1].t : 0;
  return { decisions, contexts, final: ctxNow(last) };
}

type DecisionExpectation = Extract<Expectation, { kind: 'decision' }>;

/** M19-B-v2 se resuelve en `enforce` (diferenciación): en la fase de decisión sigue siendo PERMIT+O. */
const adapt = (exp: DecisionExpectation): DecisionExpectation => (exp.request === 'M19-B-v2' ? { kind: 'decision', request: exp.request, outcome: 'PERMIT+O' } : exp);

/** Mensajes de desacuerdo entre las expectativas de decisión del caso y lo que decide el motor (vacío = coinciden). */
export function matrixFailures(c: MatrixCase, hooks?: EngineHooks): string[] {
  const { decisions } = foldEvents(c.events, hooks);
  const out: string[] = [];
  for (const raw of c.expect) {
    if (raw.kind !== 'decision') continue;
    const exp = adapt(raw);
    const d = decisions[exp.request];
    if (!d) {
      out.push(`${c.id}/${exp.request}: sin decisión`);
      continue;
    }
    if (d.outcome !== exp.outcome) out.push(`${c.id}/${exp.request}: resultado ${d.outcome}, se esperaba ${exp.outcome}`);
    const codes = d.reasons.map((r) => r.code);
    if (exp.principal && codes[0] !== exp.principal) out.push(`${c.id}/${exp.request}: principal ${codes[0]}, se esperaba ${exp.principal}`);
    for (const code of exp.reasons ?? []) if (!codes.includes(code)) out.push(`${c.id}/${exp.request}: falta la razón ${code} (hay ${codes.join(', ')})`);
    if (d.phase !== 'decide') out.push(`${c.id}/${exp.request}: fase ${d.phase}`);
    const facts = exp.facts;
    if (facts?.executedUnits || facts?.deferredUnits) {
      const units = d.units ?? [];
      const keys = (status: 'executed' | 'deferred'): string[] => units.filter((u) => u.status === status).map(unitKey);
      if (facts.executedUnits && JSON.stringify(keys('executed')) !== JSON.stringify(facts.executedUnits)) out.push(`${c.id}/${exp.request}: unidades ejecutadas ${keys('executed').join(',')}`);
      if (facts.deferredUnits && JSON.stringify(keys('deferred')) !== JSON.stringify(facts.deferredUnits)) out.push(`${c.id}/${exp.request}: unidades diferidas ${keys('deferred').join(',')}`);
    }
  }
  return out;
}

// ── Constructores de solicitudes para las pruebas ───────────────────────────────────────────────────────────────────────

import type { ColumnRef, Purpose, QueryRequest, QueryShape } from '../src/simulations/data-governance/domain';

export const cref = (asset: string, column: string): ColumnRef => ({ asset, column });
export const cols = (asset: string, ...columns: string[]): ColumnRef[] => columns.map((c) => cref(asset, c));
export const shapeOf = (source: string[], projection: ColumnRef[] | 'all', extra: Partial<QueryShape> = {}): QueryShape => ({ source, projection, predicates: [], ...extra });

export function queryReq(id: string, t: number, subject: string, purpose: Purpose | null, operation: QueryRequest['operation'], shape: QueryShape, derivedFrom?: string): QueryRequest {
  return { id, t, seq: 0, subject, purpose, pep: 'pep-app', operation, shape, ...(derivedFrom ? { derivedFrom } : {}) };
}
