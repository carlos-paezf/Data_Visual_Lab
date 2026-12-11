/**
 * Motor de ejecución (B5, §5.2 y §7): compone el PDP (`decide`), el PEP (`enforce`), el ciclo de vida, la auditoría y los incidentes
 * sobre un estado que avanza evento a evento. `execute` (aquí, `processRequest`) es lo ÚNICO que escribe en la auditoría y siempre
 * con el resultado final, tras la fase `enforce`.
 *
 * Es un módulo con estado interno mutable PERO cerrado: `createEngine` no comparte nada con el exterior; `finish()` entrega las
 * piezas que `runScenario` congela. El resultado no depende del reloj ni del azar (I11).
 *
 * Qué pasa en una solicitud:
 *   1. Versión de política vigente en `t`; si cambió, el historial de diferenciación se vacía (A.13).
 *   2. PDP: `decide`. PEP: `enforce` con `clearColumnsFor(s, a, ctx, t)` inyectado.
 *   3. Si un incidente de PEP está activo, el PEP SIRVE de otra manera (sin PDP, desde caché o con una copia local desactualizada):
 *      `decision` sigue siendo la del PDP; lo entregado es lo servido.
 *   4. Auditoría y registro de accesos. 5. Efectos de estado: aprobaciones, supresión, historial de diferenciación.
 */
import { createAuditLog, requestShapeOf, type AuditDraft, type AuditLog } from './audit';
import { activateContext, CACHE_TTL, CAMPAIGN_USED_PURPOSE, INCIDENT_PEPS, lifecycleOptions, recoverContext, staleCopy, type PurposeDeviation } from './incidents';
import { impactReport, type ConsumerSource, type Hooks, type ImpactRecord } from './impact';
import { ASSET_LIST, HOLDS, RETENTION, SUBJECT_LIST, TABLES } from './data/scenario';
import { POLICIES } from './data/policies';
import { CONSUMERS } from './data/matrix';
import { applyDeletion, initialLifecycle, liftHold, restoreUnits, runLifecycle, subjectExit, type LifecycleResult, type LifecycleState, type SavedUnit } from './lifecycle';
import { PEPS, matchesAsset } from './ids';
import { clearColumnsFor, decide, policyHashOf } from './policy';
import { answeredPopulation, enforce, type EnforceDeps } from './enforce';
import { pseudonymize } from './enforce/pseudonym';
import { registerApproval, revoke, isRevokeFailure } from './grants';
import { canonicalStringify } from './util/canonical';
import { fingerprintOf } from './util/hash';
import type { IncidentId, Outcome } from './contract';
import type {
  AccessLogEntry,
  AnsweredPopulation,
  Asset,
  Decision,
  DecisionContext,
  EnforcedResult,
  Grant,
  LegalHold,
  LifecycleEvent,
  PolicyException,
  PolicySet,
  PolicyVersionId,
  Request,
  RequestId,
  RetentionRule,
  RuleId,
  ScenarioEvent,
  Subject,
  Table,
} from './types';

/** Todo lo que define una ejecución antes de sus eventos (el escenario canónico por defecto; el laboratorio lo sustituye). */
export interface Base {
  readonly subjects: readonly Subject[];
  readonly assets: readonly Asset[];
  readonly tables: readonly Table[];
  readonly policies: readonly PolicySet[];
  readonly holds: readonly LegalHold[];
  readonly retention: readonly RetentionRule[];
  readonly consumers: readonly ConsumerSource[];
}

export const DEFAULT_BASE: Base = { subjects: SUBJECT_LIST, assets: ASSET_LIST, tables: TABLES, policies: POLICIES, holds: HOLDS, retention: RETENTION, consumers: CONSUMERS };

/** Lo entregado al solicitante: el resultado del PEP SIN la población (A.14, I3). */
export type Delivered = Omit<EnforcedResult, 'population'>;

export type ServedVia = 'pdp' | 'bypass' | 'cache' | 'stale';

export interface RequestRecord {
  readonly request: Request;
  /** Decisión autoritativa del PDP (resultado final tras `enforce`). */
  readonly decision: Decision;
  /** Lo que el PEP entregó; `null` si no entregó nada. Con un incidente de PEP puede diferir de la decisión. */
  readonly delivered: Delivered | null;
  /** Evidencia interna (diferenciación y vista docente): nunca se entrega al solicitante. */
  readonly population: readonly string[];
  readonly via: ServedVia;
  readonly trace: readonly string[];
  /** Resultado que daría un PDP sano (sin ganchos de mutación). */
  readonly honest: Outcome;
  /** Titulares en cuarentena tras procesar la solicitud (A.3). */
  readonly quarantinedAfter: readonly string[];
}

export interface LifecycleRun {
  readonly at: number;
  readonly executedUnits: readonly string[];
  readonly deferredUnits: readonly string[];
  readonly quarantined: readonly string[];
  readonly events: readonly LifecycleEvent[];
}

export interface IncidentLogEntry {
  readonly t: number;
  readonly incident: IncidentId;
  readonly active: boolean;
}

export interface EngineInput {
  readonly base?: Partial<Base>;
  readonly hooks?: Hooks;
  readonly incidents?: readonly IncidentId[];
}

export interface EngineOutput {
  readonly base: Base;
  readonly records: readonly RequestRecord[];
  readonly audit: AuditLog;
  readonly accessLog: readonly AccessLogEntry[];
  readonly lifecycle: LifecycleState;
  readonly lifecycleEvents: readonly LifecycleEvent[];
  readonly lifecycleRuns: readonly LifecycleRun[];
  readonly impacts: readonly ImpactRecord[];
  readonly uses: readonly PurposeDeviation[];
  readonly incidentLog: readonly IncidentLogEntry[];
  readonly active: readonly IncidentId[];
  readonly tickHashes: Readonly<Record<number, string>>;
  readonly notes: readonly string[];
  readonly world: {
    readonly subjects: readonly Subject[];
    readonly assets: readonly Asset[];
    readonly grants: readonly Grant[];
    readonly exceptions: readonly PolicyException[];
    readonly disabledRules: readonly RuleId[];
    readonly decisions: Readonly<Record<RequestId, Decision>>;
    readonly history: readonly AnsweredPopulation[];
    readonly policy: PolicySet;
  };
  /** Tick del último evento procesado. */
  readonly lastT: number;
  /** Tick del primer evento (los incidentes iniciales se activan ahí). */
  readonly firstT: number;
}

export interface Engine {
  step(event: ScenarioEvent): void;
  finish(): EngineOutput;
}

const QUERY_LIKE: readonly string[] = ['read', 'read-aggregate', 'export', 'catalog-view'];

const unique = <T>(xs: readonly T[]): T[] => [...new Set(xs)];

function stripPopulation(r: EnforcedResult | null): Delivered | null {
  if (r === null) return null;
  const { population: _population, ...rest } = r;
  return rest;
}

export function createEngine(input: EngineInput = {}, startT = 0): Engine {
  const base: Base = { ...DEFAULT_BASE, ...input.base };
  const hooks: Hooks = input.hooks ?? {};

  // ── Estado ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  let subjects: Subject[] = base.subjects.map((s) => ({ ...s, roles: [...s.roles] }));
  let assets: Asset[] = [...base.assets];
  let grants: Grant[] = [];
  let exceptions: PolicyException[] = [];
  let lifecycle: LifecycleState = initialLifecycle(base.tables, base.assets, { holds: base.holds, retention: base.retention });
  let disabledRules: RuleId[] = [];
  const decisions: Record<RequestId, Decision> = {};
  let history: AnsweredPopulation[] = [];
  let historyVersion: PolicyVersionId | null = null;
  const activatedAt: Partial<Record<PolicyVersionId, number>> = {};
  const active = new Set<IncidentId>();
  let lastT = startT;
  let firstT: number | null = null;

  const records: RequestRecord[] = [];
  const audit = createAuditLog();
  const accessLog: AccessLogEntry[] = [];
  const lifecycleEvents: LifecycleEvent[] = [];
  const lifecycleRuns: LifecycleRun[] = [];
  const impacts: ImpactRecord[] = [];
  const uses: PurposeDeviation[] = [];
  const incidentLog: IncidentLogEntry[] = [];
  const tickHashes: Record<number, string> = {};
  const notes: string[] = [];

  // Estado de los incidentes de PEP.
  const cache = new Map<string, { readonly decision: Decision; readonly t: number; readonly auditSeq: number | undefined }>();
  let auditOrdinal = 0;
  const droppedAccess = new Map<string, number>(); // requestId -> índice en accessLog
  const preserved = new Map<string, SavedUnit>(); // incidente 8: copia de conservación por unidad

  // ── Política ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  const policyAt = (t: number): PolicySet => {
    const sorted = [...base.policies].sort((a, b) => a.validFrom - b.validFrom);
    let cur = sorted[0];
    for (const p of sorted) if ((activatedAt[p.version] ?? p.validFrom) <= t) cur = p;
    return cur;
  };

  const context = (policy: PolicySet): DecisionContext => ({
    policy,
    subjects,
    assets,
    grants,
    exceptions,
    holds: lifecycle.holds,
    disabledRules,
    decisions,
    history,
    quarantined: lifecycle.quarantined,
  });

  const depsFor = (ctx: DecisionContext, t: number): EnforceDeps => ({ clearColumnsFor: (s, a, purpose) => clearColumnsFor(s, a, ctx, t, purpose) });

  // ── Ciclo de vida y auditoría ────────────────────────────────────────────────────────────────────────────────────────
  const auditDigest = (decisionDigest: string, ctx: DecisionContext): string => fingerprintOf(canonicalStringify({ decision: decisionDigest, history: ctx.history, quarantined: ctx.quarantined }));

  const lifecycleDraft = (ev: LifecycleEvent): AuditDraft => {
    const policy = policyAt(ev.t);
    // A.18 (R1-10): el identificador del titular no llega en claro al registro; se usa su seudónimo (como la clase del literal en `decision`).
    const unit = ev.unit !== undefined && ev.dataSubject !== undefined ? ev.unit.split(ev.dataSubject).join(pseudonymize('con-clave', ev.dataSubject, null)) : ev.unit;
    const text = `lifecycle ${ev.action} cause=${ev.cause}${unit !== undefined ? ` unit=${unit}` : ''}${ev.holdId !== undefined ? ` hold=${ev.holdId}` : ''}${ev.ignoredHold ? ' ignored-hold' : ''}`;
    return {
      pep: PEPS.lifecycle,
      kind: 'lifecycle',
      t: ev.t,
      requestId: ev.requestId ?? `lifecycle:${ev.action}:${ev.t}${unit !== undefined ? `:${unit}` : ''}`,
      requestShape: text,
      policyVersion: policy.version,
      policyHash: policyHashOf(policy),
      rules: [],
      outcome: 'PERMIT',
      reasons: ev.action === 'deferred' && ev.holdId !== undefined ? [{ code: 'legal-hold', holdId: ev.holdId }] : [],
      effects: [],
      contextDigest: fingerprintOf(canonicalStringify({ unit: ev.unit ?? null, action: ev.action, holds: lifecycle.holds, quarantined: lifecycle.quarantined })),
    };
  };

  const commit = (res: LifecycleResult, t: number): void => {
    lifecycle = res.state;
    if (res.rejected !== undefined) notes.push(`t=${t}: ciclo de vida rechazado: ${res.rejected}`);
    for (const ev of res.events) {
      lifecycleEvents.push(ev);
      audit.write(lifecycleDraft(ev));
    }
  };

  const summarize = (res: LifecycleResult, at: number): LifecycleRun => ({
    at,
    executedUnits: res.events.filter((e) => e.action === 'executed').map((e) => e.unit as string),
    deferredUnits: res.state.units.filter((u) => u.status === 'diferida').map((u) => u.key),
    quarantined: res.state.quarantined,
    events: res.events,
  });

  // ── Solicitudes ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const cacheKey = (req: Request): string => {
    const subject = req.operation === 'catalog-view' ? { asset: req.asset } : 'shape' in req ? req.shape : {};
    return canonicalStringify([req.pep, req.subject, req.purpose, req.operation, subject]);
  };

  function processRequest(req: Request): void {
    const policy = policyAt(req.t);
    if (historyVersion !== policy.version) {
      history = []; // una versión nueva empieza con el historial vacío (A.13)
      historyVersion = policy.version;
    }
    const ctx = context(policy);
    const tables = lifecycle.tables;
    const deps = depsFor(ctx, req.t);

    const truth = decide(req, ctx, hooks.engine);
    const out = enforce(truth, req, tables, ctx, deps, hooks.enforce);
    const final = out.decision;
    const honest: Outcome = hooks.engine === undefined ? final.outcome : decide(req, ctx).outcome;

    // ── Cómo sirve el PEP ───────────────────────────────────────────────────────────────────────────────────────────────
    let via: ServedVia = 'pdp';
    let served: EnforcedResult | null = out.result;
    let servedTrace: readonly string[] = out.trace;
    let writeAudit = true;
    let auditSeqOverride: number | undefined;
    const queryLike = QUERY_LIKE.includes(req.operation);
    const serve = (decision: Decision, c: DecisionContext): void => {
      const s = enforce(decision, req, tables, c, depsFor(c, req.t), hooks.enforce);
      served = s.result;
      servedTrace = s.trace;
    };
    if (queryLike) {
      if (active.has('unauthorized-access') && req.pep === INCIDENT_PEPS.unauthorizedAccess) {
        via = 'bypass';
        writeAudit = false;
        // Sin PDP no hay obligaciones: el PEP entrega lo que se pide.
        serve({ ...final, outcome: 'PERMIT', phase: 'decide', reasons: [{ code: 'rule-permit' }], considered: [], obligations: [] }, ctx);
      } else if (active.has('revocation-not-applied')) {
        const hit = cache.get(cacheKey(req));
        if (hit && req.t >= hit.t && req.t - hit.t < CACHE_TTL) {
          via = 'cache';
          writeAudit = false;
          auditSeqOverride = hit.auditSeq;
          serve(hit.decision, ctx);
        }
      }
      if (via === 'pdp' && active.has('expired-exception') && ctx.exceptions.length > 0 && final.outcome === 'DENY') {
        const stale: DecisionContext = { ...ctx, exceptions: staleCopy(ctx.exceptions) };
        const local = decide(req, stale, hooks.engine);
        if (local.outcome !== 'DENY') {
          via = 'stale';
          serve(local, stale);
        }
      }
    }
    if (via !== 'pdp') servedTrace = [...servedTrace, `servido por ${via}: el PEP no aplicó la decisión del PDP`];

    // ── Auditoría y accesos ─────────────────────────────────────────────────────────────────────────────────────────────
    let auditSeq: number | undefined = auditSeqOverride;
    if (writeAudit) {
      const draft: AuditDraft = {
        pep: req.pep,
        kind: 'decision',
        t: req.t,
        requestId: req.id,
        requestShape: requestShapeOf(req),
        policyVersion: final.policyVersion,
        policyHash: final.policyHash,
        rules: final.considered,
        ...(final.exceptionId !== undefined ? { exceptionId: final.exceptionId } : {}),
        ...(final.grantId !== undefined ? { grantId: final.grantId } : {}),
        outcome: final.outcome,
        reasons: final.reasons,
        effects: out.result?.effects ?? [],
        contextDigest: auditDigest(final.contextDigest, ctx),
      };
      if (active.has('missing-audit-evidence') && req.pep === INCIDENT_PEPS.missingAudit && ++auditOrdinal % 2 === 0) {
        audit.drop(draft, req.id);
        droppedAccess.set(req.id, accessLog.length);
      } else auditSeq = audit.write(draft).seq;
    }
    accessLog.push({ pep: req.pep, t: req.t, requestId: req.id, delivered: served !== null, ...(auditSeq !== undefined ? { auditSeq } : {}) });
    if (via === 'pdp' && queryLike && active.has('revocation-not-applied') && final.outcome !== 'DENY') cache.set(cacheKey(req), { decision: final, t: req.t, auditSeq });

    if (served !== null) {
      const used = active.has('purpose-change') && req.pep === INCIDENT_PEPS.purposeChange ? CAMPAIGN_USED_PURPOSE : req.purpose;
      if (used !== req.purpose) uses.push({ requestId: req.id, pep: req.pep, t: req.t, decided: req.purpose, used });
    }

    decisions[req.id] = final;


    // ── Efectos de estado (siguen a la decisión autoritativa) ──────────────────────────────────────────────────────────
    if (req.operation === 'grant-approve') {
      const approval = registerApproval(final, req, policy.version);
      if (approval?.grants) grants = [...grants, approval.grants];
      if (approval?.exception) exceptions = [...exceptions, approval.exception];
    }
    if (req.operation === 'delete' && final.units !== undefined) {
      // A.18 (R1-1): un DENY programa lo diferido solo si lo único que falla es la conservación (razón principal `legal-hold`).
      // Sin permiso de supresión no se planifica ninguna unidad.
      const holdOnly = final.units.length > 0 && final.units.every((u) => u.status === 'deferred') && final.reasons[0]?.code === 'legal-hold';
      if (final.outcome !== 'DENY' || holdOnly) {
        const opts = lifecycleOptions(active);
        const effective: Decision = final.outcome === 'DENY' ? { ...final, outcome: 'PERMIT+O' } : final;
        // Unidad por unidad: la copia de conservación (incidente 8) debe tomarse justo antes de cada unidad que se ejecuta.
        for (const unit of final.units) {
          const before = lifecycle.tables;
          const res = applyDeletion(lifecycle, { ...effective, units: [unit] }, req.t, { ignoreHolds: opts.ignoreHolds });
          for (const ev of res.events) {
            if (ev.ignoredHold !== true || ev.unit === undefined || ev.asset === undefined) continue;
            preserved.set(ev.unit, { key: ev.unit, rows: before.find((tb) => tb.asset === ev.asset)?.rows ?? [] });
          }
          commit(res, req.t);
        }
      }
    }
    if (policy.differencing.enabled) {
      const entry = answeredPopulation(req, out.result);
      if (entry !== null) history = [...history, entry];
    }
    records.push({
      request: req,
      decision: final,
      delivered: stripPopulation(served),
      population: (served as EnforcedResult | null)?.population ?? [],
      via,
      trace: servedTrace,
      honest,
      quarantinedAfter: lifecycle.quarantined,
    });
  }

  // ── Incidentes ───────────────────────────────────────────────────────────────────────────────────────────────────────
  function toggle(id: IncidentId, on: boolean, t: number): void {
    if (active.has(id) === on) return;
    incidentLog.push({ t, incident: id, active: on });
    if (on) {
      active.add(id);
      const parts = activateContext(id, { subjects, assets, disabledRules });
      subjects = [...parts.subjects];
      assets = [...parts.assets];
      disabledRules = [...parts.disabledRules];
      if (id === 'revocation-not-applied') cache.clear();
      return;
    }
    active.delete(id);
    const parts = recoverContext(id, { subjects, assets, disabledRules }, base);
    subjects = [...parts.subjects];
    assets = [...parts.assets];
    disabledRules = [...parts.disabledRules];
    switch (id) {
      case 'revocation-not-applied':
        cache.clear(); // «invalidar la caché»
        break;
      case 'retention-exceeded': {
        const res = runLifecycle(lifecycle, t, { skip: false });
        commit(res, t);
        lifecycleRuns.push(summarize(res, t));
        break;
      }
      case 'improper-deletion': {
        const saved = [...preserved.values()];
        const res = restoreUnits(lifecycle, saved, t);
        preserved.clear();
        commit(res, t);
        break;
      }
      case 'missing-audit-evidence': {
        const fixed = audit.reprocess();
        for (const [requestId, seq] of fixed) {
          const i = droppedAccess.get(requestId);
          if (i !== undefined) accessLog[i] = { ...accessLog[i], auditSeq: seq };
        }
        droppedAccess.clear();
        auditOrdinal = 0;
        break;
      }
      default:
        break;
    }
  }

  // Incidentes presentes desde el inicio.
  const initial = unique(input.incidents ?? []);
  let pendingInitial = initial.length > 0;

  function step(ev: ScenarioEvent): void {
    if (firstT === null) firstT = ev.t;
    if (pendingInitial) {
      pendingInitial = false;
      for (const id of initial) toggle(id, true, ev.t);
    }
    lastT = Math.max(lastT, ev.t);
    tickHashes[ev.t] = policyHashOf(policyAt(ev.t));
    switch (ev.kind) {
      case 'request':
        processRequest(ev.request);
        break;
      case 'revoke-grant': {
        const r = revoke(grants, ev.grantId, ev.t, ev.by);
        if (isRevokeFailure(r)) notes.push(`t=${ev.t}: revocación rechazada: ${r.reason}`);
        else grants = [...r];
        break;
      }
      case 'activate-policy':
        activatedAt[ev.version] = ev.t;
        break;
      case 'lift-hold':
        commit(liftHold(lifecycle, ev.holdId, ev.t), ev.t);
        break;
      case 'reclassify':
        assets = assets.map((a) => (matchesAsset(ev.asset, a.id) ? { ...a, columns: a.columns.map((c) => (c.id === ev.column ? { ...c, classification: ev.classification } : c)) } : a));
        break;
      case 'assign-role':
        subjects = subjects.map((s) => (s.id === ev.subject && !s.roles.includes(ev.role) ? { ...s, roles: [...s.roles, ev.role] } : s));
        break;
      case 'set-quality':
        assets = assets.map((a) => (a.id === ev.asset ? { ...a, quality: ev.quality } : a));
        break;
      case 'subject-exit':
        commit(subjectExit(lifecycle, ev.dataSubject, ev.t), ev.t);
        break;
      case 'lifecycle-run': {
        const res = runLifecycle(lifecycle, ev.t, { skip: lifecycleOptions(active).skip });
        commit(res, ev.t);
        lifecycleRuns.push(summarize(res, ev.t));
        break;
      }
      case 'incident':
        toggle(ev.incident, ev.active, ev.t);
        break;
      case 'impact-analysis': {
        // I18 (A.18): se comparan las decisiones REEVALUADAS antes y después del informe (no el mismo arreglo consigo mismo), además de las guardadas.
        const snapshot = (): string =>
          canonicalStringify(
            records.map((r) => {
              const again = decide(r.request, context(policyAt(r.request.t)), hooks.engine);
              return [r.request.id, r.decision.outcome, r.decision.reasons.map((x) => x.code), again.outcome, again.reasons.map((x) => x.code)];
            }),
          );
        const before = snapshot();
        const rep = impactReport({ at: ev.t, to: ev.version, policies: base.policies, ctx: context(policyAt(ev.t)), tables: lifecycle.tables, consumers: base.consumers, hooks });
        if (rep) impacts.push({ ...rep, pastDecisionsUnchanged: snapshot() === before });
        else notes.push(`t=${ev.t}: análisis de impacto sobre una versión desconocida: ${ev.version}`);
        break;
      }
      default:
        break;
    }
  }

  function finish(): EngineOutput {
    if (pendingInitial) {
      pendingInitial = false;
      for (const id of initial) toggle(id, true, startT);
    }
    return {
      base,
      records,
      audit,
      accessLog,
      lifecycle,
      lifecycleEvents,
      lifecycleRuns,
      impacts,
      uses,
      incidentLog,
      active: [...active],
      tickHashes,
      notes,
      world: { subjects, assets, grants, exceptions, disabledRules, decisions, history, policy: policyAt(lastT) },
      lastT,
      firstT: firstT ?? startT,
    };
  }

  return { step, finish };
}
