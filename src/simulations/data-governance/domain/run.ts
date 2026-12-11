/**
 * `runScenario` (B5, §7): ejecución determinista y pura de una lista de eventos. Pliega los eventos en orden `(t, seq)` con el motor
 * (`engine.ts`) y entrega una EJECUCIÓN CONGELADA con las decisiones, lo entregado, la auditoría encadenada, el registro de accesos,
 * el ciclo de vida, el impacto, las métricas y los hallazgos de los incidentes. Las vistas leen esa ejecución y nunca recalculan (I16).
 *
 * Qué NO entrega: `delivered` es el resultado del PEP SIN `population` (A.14, I3: los ids reales de titular no llegan al solicitante).
 * La población vive aparte, en `evidence[requestId].population`, para la diferenciación y la vista docente de evidencia.
 */
import { pepSeqGaps, pepSeqMonotone, reconcile, verifyChain, type ChainVerification, type PepSeqGap, type ReconciliationFinding } from './audit';
import { createEngine, type Base, type Delivered, type IncidentLogEntry, type LifecycleRun, type ServedVia } from './engine';
import { accessReview, classificationDrift, type ClassificationDrift, type ExcessRole, type PurposeDeviation } from './incidents';
import type { Hooks, ImpactRecord } from './impact';
import { MATRIX } from './data/matrix';
import { detectContradictions, overdueRetention, type Contradiction, type LifecycleState, type OverdueEntry, type UnitRecord } from './lifecycle';
import { computeMetrics } from './metrics';
import { policyHashOf, withPolicyHashScope } from './policy';
import { canonicalStringify } from './util/canonical';
import { deepFreeze } from './util/freeze';
import { fingerprintOf } from './util/hash';
import type { IncidentId, Outcome } from './contract';
import type { AccessLogEntry, AuditRecord, Decision, DecisionContext, LifecycleEvent, LifecycleRecord, Metric, PolicyVersionId, Request, RequestId, ScenarioEvent } from './types';

export type { Base } from './engine';
export { DEFAULT_BASE } from './engine';

export interface RunInput {
  readonly events: readonly ScenarioEvent[];
  readonly base?: Partial<Base>;
  readonly hooks?: Hooks;
  /** Incidentes activos desde el inicio; el resto se activa y se recupera con eventos `incident`. */
  readonly incidents?: readonly IncidentId[];
}

export interface RequestOutcome {
  /** Decisión autoritativa del PDP, con el resultado final tras la fase `enforce`. */
  readonly decision: Decision;
  /** Lo que el PEP entregó, sin `population`; `null` si no entregó nada. */
  readonly delivered: Delivered | null;
}

export interface RequestEvidence {
  readonly request: Request;
  /** Titulares que contribuyen a alguna celda entregada: evidencia interna, nunca del solicitante. */
  readonly population: readonly string[];
  /** Cómo sirvió el PEP: `pdp` es lo normal; los demás son incidentes. */
  readonly via: ServedVia;
  /** Resultado que daría un PDP sano (base de la conciliación). */
  readonly honest: Outcome;
  /** Titulares en cuarentena tras la solicitud (A.3). */
  readonly quarantinedAfter: readonly string[];
}

export interface AuditView {
  readonly records: readonly AuditRecord[];
  readonly verification: ChainVerification;
  /** Huecos de `pepSeq` (registros perdidos). */
  readonly gaps: readonly PepSeqGap[];
  readonly monotone: boolean;
  /** `seq` de los registros reprocesados tras el incidente 10. */
  readonly reprocessed: readonly number[];
  /** Hash del último registro (cabeza de la cadena). */
  readonly head: string;
}

export interface LifecycleView {
  readonly records: readonly LifecycleRecord[];
  readonly units: readonly UnitRecord[];
  readonly events: readonly LifecycleEvent[];
  readonly runs: readonly LifecycleRun[];
  readonly quarantined: readonly string[];
}

export interface Findings {
  readonly accessReview: readonly ExcessRole[];
  readonly classificationDrift: readonly ClassificationDrift[];
  readonly purposeDeviations: readonly PurposeDeviation[];
  readonly overdue: readonly OverdueEntry[];
}

export interface RunResult {
  /** Por solicitud: la decisión y lo entregado. */
  readonly requests: Readonly<Record<RequestId, RequestOutcome>>;
  /** Solicitudes en el orden en que se procesaron. */
  readonly order: readonly RequestId[];
  readonly evidence: Readonly<Record<RequestId, RequestEvidence>>;
  readonly audit: AuditView;
  readonly accessLog: readonly AccessLogEntry[];
  /** Conciliación de accesos con la auditoría (I17). */
  readonly reconciliation: readonly ReconciliationFinding[];
  readonly lifecycle: LifecycleView;
  /** Un informe por evento `impact-analysis`, con la comprobación de I18. */
  readonly impact: readonly ImpactRecord[];
  readonly metrics: readonly Metric[];
  /** Traza redactada de cada solicitud (la que ve el solicitante). */
  readonly trace: Readonly<Record<RequestId, readonly string[]>>;
  readonly policyHashes: { readonly byVersion: Readonly<Record<string, string>>; readonly atTick: Readonly<Record<number, string>> };
  /** Detector de I9. */
  readonly contradictions: readonly Contradiction[];
  readonly findings: Findings;
  readonly incidentLog: readonly IncidentLogEntry[];
  /** Notas de eventos rechazados (revocación de una autorización desconocida, etc.). Nunca lanza. */
  readonly notes: readonly string[];
  /** Estado final: lo que leen los detectores que sondean el motor. */
  readonly state: { readonly t: number; readonly context: DecisionContext; readonly lifecycle: LifecycleState };
  /** Huella de toda la ejecución (I11). */
  readonly hash: string;
}

const byTime = (a: { e: ScenarioEvent; i: number }, b: { e: ScenarioEvent; i: number }): number => a.e.t - b.e.t || a.e.seq - b.e.seq || a.i - b.i;

/** Ordena por `(t, seq)`, y por posición de entrada si empatan. */
export function orderEvents(events: readonly ScenarioEvent[]): ScenarioEvent[] {
  return events.map((e, i) => ({ e, i })).sort(byTime).map((x) => x.e);
}

export function runScenario(input: RunInput): RunResult {
  return withPolicyHashScope(() => runScenarioScoped(input));
}

function runScenarioScoped(input: RunInput): RunResult {
  const ordered = orderEvents(input.events);
  const engine = createEngine({ base: input.base, hooks: input.hooks, incidents: input.incidents }, ordered.length > 0 ? ordered[0].t : 0);
  for (const ev of ordered) engine.step(ev);
  const out = engine.finish();
  const base = out.base;

  const auditRecords = [...out.audit.records];
  const requests: Record<RequestId, RequestOutcome> = {};
  const evidence: Record<RequestId, RequestEvidence> = {};
  const trace: Record<RequestId, readonly string[]> = {};
  const truth: Record<RequestId, Outcome> = {};
  const order: RequestId[] = [];
  for (const r of out.records) {
    const id = r.request.id;
    order.push(id);
    requests[id] = { decision: r.decision, delivered: r.delivered };
    evidence[id] = { request: r.request, population: r.population, via: r.via, honest: r.honest, quarantinedAfter: r.quarantinedAfter };
    trace[id] = r.trace;
    truth[id] = r.honest;
  }

  const lifecycle = out.lifecycle;
  const context: DecisionContext = {
    policy: out.world.policy,
    subjects: out.world.subjects,
    assets: out.world.assets,
    grants: out.world.grants,
    exceptions: out.world.exceptions,
    holds: lifecycle.holds,
    disabledRules: out.world.disabledRules,
    decisions: out.world.decisions,
    history: out.world.history,
    quarantined: lifecycle.quarantined,
  };

  const metrics = computeMetrics({
    assets: out.world.assets,
    subjects: out.world.subjects,
    policy: out.world.policy,
    requests: out.records.map((r) => ({ request: r.request, decision: r.decision, effects: r.delivered?.effects ?? [], suppressedGroups: r.delivered?.suppressedGroups ?? 0, delivered: r.delivered !== null })),
    grants: out.world.grants,
    exceptions: out.world.exceptions,
    lifecycle,
    accessLog: out.accessLog,
    auditRecords,
    t: out.lastT,
  });

  const byVersion: Record<string, string> = {};
  for (const p of base.policies) byVersion[p.version as PolicyVersionId] = policyHashOf(p);

  const result: RunResult = {
    requests,
    order,
    evidence,
    audit: {
      records: auditRecords,
      verification: verifyChain(auditRecords),
      gaps: pepSeqGaps(auditRecords),
      monotone: pepSeqMonotone(auditRecords, out.audit.reprocessed),
      reprocessed: [...out.audit.reprocessed],
      head: auditRecords.length > 0 ? auditRecords[auditRecords.length - 1].hash : '',
    },
    accessLog: [...out.accessLog],
    reconciliation: reconcile(auditRecords, out.accessLog, truth),
    lifecycle: { records: lifecycle.records, units: lifecycle.units, events: [...out.lifecycleEvents], runs: [...out.lifecycleRuns], quarantined: lifecycle.quarantined },
    impact: [...out.impacts],
    metrics,
    trace,
    policyHashes: { byVersion, atTick: { ...out.tickHashes } },
    contradictions: detectContradictions(lifecycle),
    findings: {
      accessReview: accessReview(out.world.subjects, base.subjects),
      classificationDrift: classificationDrift(out.world.assets, base.assets),
      purposeDeviations: [...out.uses],
      overdue: overdueRetention(lifecycle, out.lastT),
    },
    incidentLog: [...out.incidentLog],
    notes: [...out.notes],
    state: { t: out.lastT, context, lifecycle },
    hash: '',
  };
  const hash = fingerprintOf(JSON.stringify([order.map((id) => [id, requests[id].decision, requests[id].delivered, evidence[id].via]), auditRecords, out.accessLog, lifecycle.units, lifecycle.tables, metrics, out.impacts, out.incidentLog]));
  return deepFreeze({ ...result, hash });
}

/**
 * Escenario canónico completo: la unión ordenada de los eventos de todos los casos de `MATRIX`, sin duplicados (M05, M01 y las
 * aprobaciones de G1 y EX-01 se repiten entre casos). La especificación no define otra lista. Es una sola ejecución continua, así que
 * no equivale a las filas de la matriz (cada una corre en su propia configuración): se usa para las métricas y para el panel.
 */
export const SCENARIO_EVENTS: readonly ScenarioEvent[] = (() => {
  const seen = new Set<string>();
  const unique: ScenarioEvent[] = [];
  for (const c of MATRIX) {
    for (const ev of c.events) {
      const key = ev.kind === 'request' ? `request:${ev.request.id}` : canonicalStringify(ev);
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(ev);
    }
  }
  return deepFreeze(orderEvents(unique));
})();

export type { Hooks };
