/**
 * Modelo puro de la vista `audit` (agente D3, Incremento D): cadena de registros con hash, verificación, huecos de `pepSeq`,
 * conciliación y hallazgos. Sin React. Es una PROYECCIÓN de la ejecución congelada: copia lo que `runScenario` produjo (los registros,
 * la verificación, los huecos, la conciliación, los hallazgos y el registro de incidentes) y solo les da forma de lectura (I16).
 *
 * Dos excepciones acotadas, ambas con funciones puras del dominio y sin ejecutar el motor:
 *  - «Estado al detectar» (incidente 10): los registros reprocesados llegan al final de la cadena con su `pepSeq` original. Los
 *    verificadores del dominio (`verifyChain`, `pepSeqGaps`, `reconcile`) se aplican a la cadena tal como estaba justo antes de reprocesar.
 *  - Reevaluación (I7): `reevaluate` vuelve a decidir con lo guardado (la versión de la política del registro y el contexto de la
 *    ejecución) y compara. Es una demostración explícita de reproducibilidad, no una vista que recalcule por su cuenta.
 *
 * I3 y I8: ningún campo contiene valores originales ni literales; la forma de la solicitud es la que guardó la auditoría.
 */
import {
  GENESIS_HASH, INCIDENT_CATALOG, INCIDENT_IDS, POLICIES, incidentById, pepSeqGaps, reconcile, verifyChain,
  type AuditRecord, type ChainVerification, type FindingKind, type IncidentId, type Outcome, type PolicyException, type ReconciliationFinding, type RunResult, type Scope,
} from '../../domain';
import { evaluate } from '../../domain/impact';
import { decide } from '../../domain/policy';
import { OUTCOME_GLYPH, OUTCOME_LABEL, reasonCode } from '../../content/format';
import { auditId } from '../model';

export const FINDING_LABEL: Readonly<Record<FindingKind, string>> = {
  'no-decision': 'Acceso sin registro de decisión',
  'delivered-after-deny': 'Entrega tras una decisión registrada como denegación',
  'recomputed-deny': 'Entrega que un punto de decisión sano denegaría',
};

export const FINDING_WHY: Readonly<Record<FindingKind, string>> = {
  'no-decision': 'El punto de aplicación atendió el acceso y no hay un registro de decisión propio: no consultó al punto de decisión, usó una decisión guardada en caché o perdió el registro.',
  'delivered-after-deny': 'El registro guardó una denegación y, aun así, el punto de aplicación entregó el dato.',
  'recomputed-deny': 'El registro no respalda la entrega: recalculada por un punto de decisión sano, la solicitud se deniega.',
};

/** Qué incidente explica un acceso servido de forma distinta a la decisión: se lee de cómo sirvió el punto de aplicación (`via`). */
const CAUSE_OF_VIA: Readonly<Record<string, IncidentId>> = { bypass: 'unauthorized-access', cache: 'revocation-not-applied', stale: 'expired-exception' };

export interface ChainRow {
  readonly seq: number;
  readonly id: string;
  readonly kind: 'decision' | 'lifecycle';
  readonly pep: string;
  readonly pepSeq: number;
  readonly t: number;
  readonly requestId: string;
  readonly shape: string;
  readonly policyVersion: string;
  readonly policyHash: string;
  readonly hash: string;
  readonly prevHash: string;
  /** El `prevHash` coincide con el hash del registro anterior (o con el génesis). */
  readonly linked: boolean;
  readonly outcome: Outcome;
  readonly outcomeLabel: string;
  readonly outcomeGlyph: string;
  readonly reasons: readonly string[];
  /** Llegó tarde a la cadena, con su `pepSeq` original (recuperación del incidente 10). */
  readonly reprocessed: boolean;
  /** Registro de la solicitud de la variante activa. */
  readonly current: boolean;
}

export interface GapRow { readonly pep: string; readonly missing: readonly number[] }

export interface ReconRow {
  readonly kind: FindingKind;
  readonly label: string;
  readonly why: string;
  readonly pep: string;
  readonly t: number;
  readonly requestId: string;
  readonly auditId: string | null;
  /** Incidente que explica el acceso, si el punto de aplicación sirvió de otra manera o perdió el registro. */
  readonly cause: IncidentId | null;
}

export interface ChainState {
  readonly rows: readonly ChainRow[];
  readonly verification: ChainVerification;
  readonly gaps: readonly GapRow[];
  readonly findings: readonly ReconRow[];
}

export interface AccessRow { readonly pep: string; readonly t: number; readonly requestId: string; readonly delivered: boolean; readonly auditId: string | null }

export interface IncidentRow {
  readonly id: IncidentId;
  readonly number: number;
  readonly title: string;
  readonly activation: string;
  readonly effect: string;
  readonly recovery: string;
  readonly activeFrom: number;
  readonly recoveredAt: number | null;
  readonly state: 'activo' | 'recuperado';
  /** Hallazgos del detector sobre lo que ocurrió mientras el incidente estuvo activo. */
  readonly detected: number;
  /** Hallazgos posteriores a la recuperación; `null` si el incidente sigue activo. */
  readonly afterRecovery: number | null;
  readonly evidenceOnActivation: string;
  readonly evidenceOnRecovery: string;
}

export interface FindingsRow { readonly kind: string; readonly label: string; readonly items: readonly string[] }

export interface ExceptionItem {
  readonly id: string;
  readonly approvedBy: string;
  readonly approvedAt: number;
  readonly validity: string;
  readonly scope: string;
  readonly overrides: string;
  readonly createdUnder: string;
}

export interface RejectedItem { readonly requestId: string; readonly draft: string; readonly rule: string }

export interface BreachItem { readonly label: string; readonly pep: string; readonly t: number; readonly requestId: string; readonly cause: number | null }

export interface KindsModel {
  readonly exceptions: readonly ExceptionItem[];
  readonly rejected: readonly RejectedItem[];
  readonly breaches: readonly BreachItem[];
  readonly incidents: readonly IncidentRow[];
}

export interface AuditModel {
  readonly current: string | null;
  /** Estado final de la cadena (tras cualquier recuperación). */
  readonly final: ChainState;
  /** Estado de la cadena al detectar el incidente 10 (justo antes de reprocesar); `null` si no hubo recuperación. */
  readonly detected: ChainState | null;
  readonly recoveredAt: number | null;
  readonly reprocessed: readonly number[];
  readonly monotone: boolean;
  readonly head: string;
  readonly access: readonly AccessRow[];
  readonly incidents: readonly IncidentRow[];
  readonly findings: readonly FindingsRow[];
  readonly kinds: KindsModel;
  readonly policyVersions: readonly string[];
}

const scopeText = (s: Scope): string => {
  const resources = s.resources.map((r) => `${r.assets.join(' + ')}${r.columns === '*' ? '' : ` (${r.columns.join(', ')})`}`).join('; ');
  return `${s.subjects.join(', ')} · ${s.operations.join(', ')} · ${resources} · ${s.purposes.join(', ')}`;
};

const exceptionItem = (e: PolicyException): ExceptionItem => ({
  id: e.id, approvedBy: e.approvedBy, approvedAt: e.approvedAt, validity: `[${e.validity.from}, ${e.validity.to})`, scope: scopeText(e.scope),
  overrides: e.overrides.length === 0 ? 'ninguna (solo suple la ausencia de permiso)' : e.overrides.join(', '), createdUnder: e.createdUnder,
});

function chainRows(records: readonly AuditRecord[], reprocessed: ReadonlySet<number>, current: string | null): ChainRow[] {
  return records.map((r, i) => ({
    seq: r.seq, id: auditId(r.seq), kind: r.kind, pep: r.pep, pepSeq: r.pepSeq, t: r.t, requestId: r.requestId, shape: r.requestShape,
    policyVersion: r.policyVersion, policyHash: r.policyHash, hash: r.hash, prevHash: r.prevHash,
    linked: r.prevHash === (i === 0 ? GENESIS_HASH : records[i - 1].hash),
    outcome: r.outcome, outcomeLabel: OUTCOME_LABEL[r.outcome], outcomeGlyph: OUTCOME_GLYPH[r.outcome], reasons: r.reasons.map(reasonCode),
    reprocessed: reprocessed.has(r.seq), current: current !== null && r.requestId === current,
  }));
}

function reconRows(findings: readonly ReconciliationFinding[], run: RunResult, fallbackCause: IncidentId | null): ReconRow[] {
  return findings.map((f) => ({
    kind: f.kind, label: FINDING_LABEL[f.kind], why: FINDING_WHY[f.kind], pep: f.pep, t: f.t, requestId: f.requestId,
    auditId: f.auditSeq !== undefined ? auditId(f.auditSeq) : null,
    cause: CAUSE_OF_VIA[run.evidence[f.requestId]?.via ?? 'pdp'] ?? fallbackCause,
  }));
}

const gapRows = (records: readonly AuditRecord[]): GapRow[] => pepSeqGaps(records).map((g) => ({ pep: g.pep, missing: g.missing }));

/** Tick de la última recuperación de un incidente, o `null`. */
function recoveredAtOf(run: RunResult, id: IncidentId): number | null {
  const log = run.incidentLog.filter((x) => x.incident === id);
  const last = log[log.length - 1];
  return last !== undefined && !last.active ? last.t : null;
}

export function auditModel(run: RunResult, requestId: string | null = null): AuditModel {
  const reprocessedSet = new Set(run.audit.reprocessed);
  const records = run.audit.records;
  const final: ChainState = {
    rows: chainRows(records, reprocessedSet, requestId),
    verification: run.audit.verification,
    gaps: run.audit.gaps.map((g) => ({ pep: g.pep, missing: g.missing })),
    findings: reconRows(run.reconciliation, run, null),
  };

  // Estado al detectar el incidente 10: la cadena justo antes de reprocesar y los accesos observados hasta la recuperación.
  const recoveredAt = recoveredAtOf(run, 'missing-audit-evidence');
  let detected: ChainState | null = null;
  if (run.audit.reprocessed.length > 0 && recoveredAt !== null) {
    const prefix = records.slice(0, Math.min(...run.audit.reprocessed));
    const truth = Object.fromEntries(run.order.map((id) => [id, run.evidence[id].honest]));
    const seen = run.accessLog.filter((a) => a.t <= recoveredAt && !a.requestId.startsWith('lifecycle:'));
    detected = {
      rows: chainRows(prefix, new Set(), requestId),
      verification: verifyChain(prefix),
      gaps: gapRows(prefix),
      findings: reconRows(reconcile(prefix, seen, truth), run, 'missing-audit-evidence'),
    };
  }

  const incidents = incidentRows(run, detected);
  const personal = run.findings;
  const findings: FindingsRow[] = [
    { kind: 'access-review', label: 'Revisión de accesos: roles fuera de la base', items: personal.accessReview.map((x) => `${x.subject} · rol ${x.role}`) },
    { kind: 'classification-drift', label: 'Deriva de clasificación', items: personal.classificationDrift.map((d) => `${d.asset}.${d.column}: ${d.was} → ${d.now}`) },
    { kind: 'purpose-deviation', label: 'Uso con una finalidad distinta de la decidida', items: personal.purposeDeviations.map((d) => `${d.requestId} · decidida ${d.decided ?? 'ninguna'}, usada ${d.used ?? 'ninguna'}`) },
    { kind: 'overdue', label: 'Registros fuera de retención', items: personal.overdue.length === 0 ? [] : [`${personal.overdue.length} registro${personal.overdue.length === 1 ? '' : 's'} fuera de retención`] },
  ];

  const rejected: RejectedItem[] = run.order.flatMap((id) => {
    const d = run.requests[id].decision;
    const req = run.evidence[id].request;
    if (d.reasons[0]?.code !== 'exception-rejected' || req.operation !== 'grant-approve') return [];
    return [{ requestId: id, draft: req.target.draft.id, rule: d.reasons[0].ruleId ?? 'prohibición estructural' }];
  });
  const breaches: BreachItem[] = [
    ...final.findings.map((f) => ({ label: f.label, pep: f.pep, t: f.t, requestId: f.requestId, cause: f.cause ? INCIDENT_IDS.indexOf(f.cause) + 1 : null })),
    ...run.findings.purposeDeviations.map((d) => ({ label: 'Uso con una finalidad distinta de la decidida', pep: d.pep, t: d.t, requestId: d.requestId, cause: INCIDENT_IDS.indexOf('purpose-change') + 1 })),
  ];

  return {
    current: requestId,
    final, detected, recoveredAt, reprocessed: [...run.audit.reprocessed], monotone: run.audit.monotone, head: run.audit.head,
    access: run.accessLog.map((a) => ({ pep: a.pep, t: a.t, requestId: a.requestId, delivered: a.delivered, auditId: a.auditSeq !== undefined ? auditId(a.auditSeq) : null })),
    incidents, findings,
    kinds: { exceptions: run.state.context.exceptions.map(exceptionItem), rejected, breaches, incidents },
    policyVersions: [...new Set(records.map((r) => r.policyVersion))],
  };
}

function incidentRows(run: RunResult, detected: ChainState | null): IncidentRow[] {
  const ids = [...new Set(run.incidentLog.map((x) => x.incident))];
  return ids.map((id) => {
    const def = incidentById(id);
    const cat = INCIDENT_CATALOG.find((c) => c.id === id)!;
    const log = run.incidentLog.filter((x) => x.incident === id);
    const recoveredAt = recoveredAtOf(run, id);
    const activeFrom = log.find((x) => x.active)?.t ?? log[0].t;
    let before: number;
    let after: number | null;
    if (id === 'missing-audit-evidence' && detected !== null) {
      before = detected.gaps.reduce((n, g) => n + g.missing.length, 0) + detected.findings.filter((f) => f.kind === 'no-decision').length;
      after = def.detect(run).evidence.length;
    } else {
      before = def.detect(run).evidence.length;
      after = recoveredAt === null ? null : def.detect(run, { since: recoveredAt }).evidence.length;
    }
    return {
      id, number: INCIDENT_IDS.indexOf(id) + 1, title: cat.title, activation: cat.activation, effect: cat.effect, recovery: cat.recovery,
      activeFrom, recoveredAt, state: recoveredAt === null ? 'activo' : 'recuperado', detected: before, afterRecovery: after,
      evidenceOnActivation: def.evidenceOnActivation, evidenceOnRecovery: def.evidenceOnRecovery,
    };
  });
}

// ── Reevaluación (I7) ────────────────────────────────────────────────────────────────────────────────────────────────────

export interface Reevaluation {
  readonly requestId: string;
  readonly savedVersion: string;
  readonly savedHash: string;
  /** Hash de la versión de la política guardada, tal como lo registró la ejecución. */
  readonly versionHash: string | null;
  readonly hashMatches: boolean;
  readonly savedOutcome: Outcome;
  readonly savedOutcomeLabel: string;
  readonly savedReasons: readonly string[];
  readonly savedRules: readonly string[];
  readonly redoneOutcome: Outcome;
  readonly redoneOutcomeLabel: string;
  readonly redoneReasons: readonly string[];
  readonly redoneRules: readonly string[];
  readonly digestMatches: boolean;
  readonly sameOutcome: boolean;
  readonly sameReasons: boolean;
  readonly sameRules: boolean;
  /** I7: con lo guardado, la decisión se reproduce. */
  readonly reproduces: boolean;
}

/**
 * Reevalúa una solicitud con lo que guardó su registro: la versión de la política (por el identificador guardado, no por «la vigente»),
 * el contexto de la ejecución y la solicitud. Devuelve `null` si la solicitud no es una decisión del registro.
 */
export function reevaluate(run: RunResult, requestId: string): Reevaluation | null {
  const record = run.audit.records.find((r) => r.kind === 'decision' && r.requestId === requestId);
  const evidence = run.evidence[requestId];
  const decision = run.requests[requestId]?.decision;
  const policy = record ? POLICIES.find((p) => p.version === record.policyVersion) : undefined;
  if (!record || !evidence || !decision || !policy) return null;
  const req = evidence.request;
  const before = (h: { t: number; seq: number }): boolean => h.t < req.t || (h.t === req.t && h.seq < req.seq);
  const ctx = { ...run.state.context, policy, history: run.state.context.history.filter(before) };
  const redo = decide(req, ctx);
  const final = evaluate(req, ctx, run.state.lifecycle.tables);
  const savedReasons = record.reasons.map(reasonCode);
  const redoneReasons = final.reasons.map(reasonCode);
  const savedRules = record.rules.map((r) => `${r.ruleId}:${r.status}`);
  const redoneRules = redo.considered.map((r) => `${r.ruleId}:${r.status}`);
  const versionHash = run.policyHashes.byVersion[record.policyVersion] ?? null;
  const hashMatches = versionHash === record.policyHash && redo.policyHash === record.policyHash;
  const digestMatches = redo.contextDigest === decision.contextDigest;
  const sameOutcome = final.outcome === record.outcome;
  const sameReasons = JSON.stringify(redoneReasons) === JSON.stringify(savedReasons);
  const sameRules = JSON.stringify(redoneRules) === JSON.stringify(savedRules);
  return {
    requestId, savedVersion: record.policyVersion, savedHash: record.policyHash, versionHash, hashMatches,
    savedOutcome: record.outcome, savedOutcomeLabel: OUTCOME_LABEL[record.outcome], savedReasons, savedRules,
    redoneOutcome: final.outcome, redoneOutcomeLabel: OUTCOME_LABEL[final.outcome], redoneReasons, redoneRules,
    digestMatches, sameOutcome, sameReasons, sameRules, reproduces: hashMatches && digestMatches && sameOutcome && sameReasons && sameRules,
  };
}

/** I8: texto de la cadena que un estudiante puede leer (la forma de la solicitud y los identificadores), para barrer fugas. */
export const chainText = (m: AuditModel): string => JSON.stringify([m.final, m.detected, m.access, m.kinds, m.findings]);
