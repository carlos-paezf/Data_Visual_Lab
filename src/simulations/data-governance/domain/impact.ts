/**
 * Impacto de un cambio (B5, §5.5, M15, I18). Es una SIMULACIÓN APARTE: evalúa las solicitudes representativas de los consumidores
 * registrados con la política anterior y con la nueva (o antes y después de una reclasificación) y compara. No toca decisiones
 * pasadas, no escribe en la auditoría y no cambia el estado de la ejecución.
 */
import { clearColumnsFor, decide } from './policy';
import { enforce } from './enforce';
import { exceptionsToReview } from './exceptions';
import type { Outcome } from './contract';
import type { DecisionContext, EngineHooks, EnforceHooks, ImpactEntry, ImpactReport, PolicySet, PolicyVersionId, Reason, Request, ScenarioEvent, Table } from './types';

/** Consumidor registrado tal como lo declara `CONSUMERS`: un evento de solicitud. */
export interface ConsumerSource {
  readonly id: string;
  readonly label?: string;
  readonly event: ScenarioEvent;
}

export interface Hooks {
  readonly engine?: EngineHooks;
  readonly enforce?: EnforceHooks;
}

/** Informe de impacto con la comprobación de I18 (ninguna decisión pasada cambió). */
export interface ImpactRecord extends ImpactReport {
  readonly pastDecisionsUnchanged: boolean;
}

export interface Evaluation {
  readonly outcome: Outcome;
  readonly suppressedGroups: number;
  readonly reasons: readonly Reason[];
}

/** Evalúa una solicitud en un contexto: PDP y después PEP, con el resultado final. Sin efectos. */
export function evaluate(req: Request, ctx: DecisionContext, tables: readonly Table[], hooks: Hooks = {}): Evaluation {
  const decision = decide(req, ctx, hooks.engine);
  const out = enforce(decision, req, tables, ctx, { clearColumnsFor: (s, a, purpose) => clearColumnsFor(s, a, ctx, req.t, purpose) }, hooks.enforce);
  return { outcome: out.decision.outcome, suppressedGroups: out.result?.suppressedGroups ?? 0, reasons: out.decision.reasons };
}

/** Solicitud del consumidor, fechada en `at`. Un evento que no es una solicitud no representa a nadie. */
export function consumerRequest(c: ConsumerSource, at: number): Request | null {
  return c.event.kind === 'request' ? ({ ...c.event.request, t: at } as Request) : null;
}

/** Compara a los consumidores entre dos contextos (con historial vacío: el impacto no depende de lo ya respondido). */
export function compareConsumers(consumers: readonly ConsumerSource[], at: number, before: DecisionContext, after: DecisionContext, tables: readonly Table[], hooks: Hooks = {}): readonly ImpactEntry[] {
  const out: ImpactEntry[] = [];
  for (const c of consumers) {
    const req = consumerRequest(c, at);
    if (!req) continue;
    const b = evaluate(req, { ...before, history: [] }, tables, hooks);
    const a = evaluate(req, { ...after, history: [] }, tables, hooks);
    out.push({ consumer: c.id, before: b.outcome, after: a.outcome, suppressedGroupsBefore: b.suppressedGroups, suppressedGroupsAfter: a.suppressedGroups, reasonsAfter: a.reasons });
  }
  return out;
}

/** Política inmediatamente anterior a `target` (la de mayor `validFrom` menor que la suya); `target` si no hay otra. */
export function previousPolicy(policies: readonly PolicySet[], target: PolicySet): PolicySet {
  return [...policies].filter((p) => p.validFrom < target.validFrom).sort((a, b) => b.validFrom - a.validFrom)[0] ?? target;
}

/**
 * Impacto de pasar de la política anterior a `to` en `at` (M15). `ctx` es el estado real (sujetos, autorizaciones, excepciones,
 * cuarentena…); solo se sustituye la política. `exceptionsToReview` lo aporta B4.
 */
export function impactReport(input: {
  readonly at: number;
  readonly to: PolicyVersionId;
  readonly policies: readonly PolicySet[];
  readonly ctx: DecisionContext;
  readonly tables: readonly Table[];
  readonly consumers: readonly ConsumerSource[];
  readonly hooks?: Hooks;
}): ImpactReport | null {
  const target = input.policies.find((p) => p.version === input.to);
  if (!target) return null;
  const earlier = previousPolicy(input.policies, target);
  const entries = compareConsumers(input.consumers, input.at, { ...input.ctx, policy: earlier }, { ...input.ctx, policy: target }, input.tables, input.hooks);
  return { t: input.at, from: earlier.version, to: target.version, entries, exceptionsToReview: exceptionsToReview(input.ctx.exceptions, earlier, target) };
}

/**
 * Impacto de una reclasificación (incidente 4, recuperación «reclasificar y analizar el impacto»): los mismos consumidores antes y
 * después, con la política vigente en `at`.
 */
export function reclassificationImpact(input: {
  readonly at: number;
  readonly before: DecisionContext;
  readonly after: DecisionContext;
  readonly tables: readonly Table[];
  readonly consumers: readonly ConsumerSource[];
  readonly hooks?: Hooks;
}): ImpactReport {
  const v = input.after.policy.version;
  return { t: input.at, from: v, to: v, entries: compareConsumers(input.consumers, input.at, input.before, input.after, input.tables, input.hooks), exceptionsToReview: [] };
}
