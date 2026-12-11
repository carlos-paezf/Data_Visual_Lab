/**
 * Modelo de la vista `engine` (puro, sin React). Es una PROYECCIÓN de la ejecución congelada: copia lo que `runScenario` produjo
 * (decisión, razones, obligaciones, efectos de `enforce`, registro de auditoría) y solo le da forma de lectura. No evalúa políticas,
 * no aplica obligaciones y no consulta el escenario: si la ejecución cambia, el modelo cambia con ella (I16).
 *
 * I3: este modelo nunca contiene `evidence.population`, `trace` ni valores originales de columnas protegidas. Las celdas entregadas
 * son las que el PEP ya protegió; la forma de la solicitud sale de `requestShapeOf`, que sustituye los literales por su clase.
 */
import {
  POLICIES, SUBJECT_LIST, requestShapeOf,
  type Obligation, type Outcome, type Reason, type Request, type RuleStatus, type RunResult, type Scalar, type ServedVia,
} from '../domain';
import { ATTRIBUTE_LABEL, OPERATION_LABEL, OUTCOME_GLYPH, OUTCOME_LABEL, REASON_LABEL, ROLE_LABEL, fmtScalar, obligationText, reasonCode } from '../content/format';

export type PhaseId = 'target' | 'condition' | 'combine' | 'obligations' | 'delivery' | 'evidence';
/** Quién hace cada fase: la gobernanza decide, la gestión ejecuta, y la evidencia queda de las dos. */
export type Actor = 'governance' | 'management' | 'both';

export const PHASES: readonly { readonly id: PhaseId; readonly title: string; readonly actor: Actor; readonly key: string; readonly question: string }[] = [
  { id: 'target', title: 'Objetivo', actor: 'governance', key: 'engine:target', question: '¿Qué políticas apuntan a esta solicitud?' },
  { id: 'condition', title: 'Condición', actor: 'governance', key: 'engine:condition', question: '¿Se cumple la condición de cada una?' },
  { id: 'combine', title: 'Combinación', actor: 'governance', key: 'engine:combine', question: '¿Qué decide el motor al combinarlas?' },
  { id: 'obligations', title: 'Obligaciones', actor: 'management', key: 'engine:obligations', question: '¿Qué se hace con el dato antes de entregarlo?' },
  { id: 'delivery', title: 'Entrega', actor: 'management', key: 'engine:delivery', question: '¿Qué recibe quien pidió el dato?' },
  { id: 'evidence', title: 'Evidencia', actor: 'both', key: 'engine:evidence', question: '¿Qué queda registrado?' },
];
export const PHASE_COUNT = PHASES.length;

export const ACTOR_LABEL: Readonly<Record<Actor, string>> = { governance: 'Gobernanza decide', management: 'Gestión ejecuta', both: 'Gobernanza y gestión' };

export type Truth = 'verdadera' | 'falsa' | 'indeterminada';

export interface PolicyRow {
  readonly id: string;
  readonly effect: 'permit' | 'deny';
  readonly structural: boolean;
  readonly description: string;
  readonly status: RuleStatus;
  /** Valor de la condición, o `null` si el objetivo no coincide. */
  readonly truth: Truth | null;
  /** La política no declara condición: su objetivo basta. */
  readonly unconditional: boolean;
  /** Atributo cuya ausencia vuelve indeterminada la condición. */
  readonly missing?: string;
}

export interface SubjectModel {
  readonly id: string;
  readonly label: string;
  readonly roles: readonly string[];
  readonly attributes: readonly { readonly key: string; readonly label: string; readonly value: string }[];
}

export interface RequestModel {
  readonly id: string;
  readonly subject: SubjectModel;
  readonly operation: string;
  readonly operationLabel: string;
  readonly resource: string;
  readonly columns: string;
  readonly purpose: string | null;
  readonly t: number;
  readonly pep: string;
  readonly policyVersion: string;
  readonly policyHash: string;
  /** Forma de la solicitud con los literales sustituidos por su clase (la misma que guarda la auditoría). */
  readonly shape: string;
}

export interface ReasonRow {
  readonly code: string;
  readonly label: string;
  readonly principal: boolean;
}

export interface DecisionModel {
  readonly outcome: Outcome;
  readonly label: string;
  readonly glyph: string;
  readonly reasons: readonly ReasonRow[];
  readonly phase: 'decide' | 'enforce';
}

export interface ObligationRow {
  readonly kind: Obligation['kind'];
  readonly text: string;
}

export interface EffectRow {
  readonly kind: string;
  readonly text: string;
  readonly count: number;
}

export const MAX_ROWS_SHOWN = 8;

export interface DeliveryModel {
  readonly delivered: boolean;
  readonly via: ServedVia;
  readonly columns: readonly string[];
  /** Celdas ya protegidas, tal como las entregó el PEP (a lo sumo `MAX_ROWS_SHOWN` filas). */
  readonly rows: readonly (readonly string[])[];
  readonly rowCount: number;
  readonly suppressedGroups: number;
  readonly dropped: readonly string[];
  readonly effects: readonly EffectRow[];
  readonly watermark: string | null;
  /** Columnas de un catálogo entregado, si la operación era de catálogo. */
  readonly catalogColumns: number | null;
}

export interface EvidenceModel {
  readonly seq: number;
  /** Identificador de auditoría que ve el estudiante. */
  readonly id: string;
  readonly hash: string;
  readonly prevHash: string;
  readonly policyVersion: string;
  readonly policyHash: string;
  readonly outcome: Outcome;
  readonly reasonCount: number;
  readonly chainValid: boolean;
  /** Registros de auditoría de la ejecución. */
  readonly chainLength: number;
}

export interface EngineModel {
  readonly requestId: string;
  readonly request: RequestModel;
  readonly policies: readonly PolicyRow[];
  /** Políticas cuyo objetivo coincide (estado distinto de «no aplica»). */
  readonly targeted: readonly PolicyRow[];
  readonly totalPolicies: number;
  readonly decision: DecisionModel;
  readonly obligations: readonly ObligationRow[];
  readonly delivery: DeliveryModel;
  readonly evidence: EvidenceModel;
}

export const auditId = (seq: number): string => `AUD-${String(seq).padStart(3, '0')}`;

const TRUTH_OF: Readonly<Record<RuleStatus, Truth | null>> = { aplica: 'verdadera', 'condicion-falsa': 'falsa', indeterminada: 'indeterminada', 'no-aplica': null };

function resourceOf(r: Request): { resource: string; columns: string } {
  switch (r.operation) {
    case 'read':
    case 'read-aggregate':
    case 'export':
      return { resource: r.shape.source.join(' ⋈ '), columns: r.shape.projection === 'all' ? 'todas' : r.shape.projection.map((c) => c.column).join(', ') || 'ninguna' };
    case 'catalog-view': return { resource: r.asset, columns: 'metadatos' };
    case 'publish': return { resource: `${r.from} → ${r.to}`, columns: r.columns.join(', ') };
    case 'delete': return { resource: r.assets.join(', '), columns: 'todas' };
    case 'grant-approve': return { resource: r.target.kind === 'grant' ? `autorización ${r.target.draft.id}` : `excepción ${r.target.draft.id}`, columns: '—' };
  }
}

const attrValue = (v: Scalar | undefined): string => (v === true ? 'sí' : v === false ? 'no' : String(v));

function reasonRows(reasons: readonly Reason[]): ReasonRow[] {
  return reasons.map((r, i) => ({ code: reasonCode(r), label: REASON_LABEL[r.code], principal: i === 0 }));
}

function cell(v: Scalar): string {
  return fmtScalar(v);
}

/**
 * Proyección de la solicitud `requestId` de una ejecución. Lanza si la solicitud no existe: el modelo solo se construye para
 * solicitudes que la ejecución decidió.
 */
export function engineModel(run: RunResult, requestId: string): EngineModel {
  const outcome = run.requests[requestId];
  const evidence = run.evidence[requestId];
  if (!outcome || !evidence) throw new Error(`la ejecución no contiene la solicitud ${requestId}`);
  const { decision, delivered } = outcome;
  const req = evidence.request;
  const policySet = POLICIES.find((p) => p.version === decision.policyVersion) ?? POLICIES[0];
  const ruleOf = (id: string) => policySet.rules.find((r) => r.id === id);

  const policies: PolicyRow[] = decision.considered.map((c) => {
    const rule = ruleOf(c.ruleId);
    return {
      id: c.ruleId, effect: rule?.effect ?? 'deny', structural: rule?.structural ?? false, description: rule?.description ?? '', status: c.status, truth: TRUTH_OF[c.status],
      unconditional: !(rule && rule.effect === 'permit' && rule.condition !== undefined), ...(c.missing !== undefined ? { missing: c.missing } : {}),
    };
  });

  const subject = SUBJECT_LIST.find((s) => s.id === req.subject);
  const { resource, columns } = resourceOf(req);
  const audit = run.audit.records.find((a) => a.requestId === requestId && a.kind === 'decision');
  if (!audit) throw new Error(`la auditoría no contiene la decisión de ${requestId}`);

  const effects: EffectRow[] = (delivered?.effects ?? []).map((e) => ({ kind: e.kind, count: e.count, text: `${e.kind}${e.column ? ` · ${e.column}` : ''}: ${e.count}${e.subsumed ? ' (absorbida por otra)' : ''}` }));

  return {
    requestId,
    request: {
      id: req.id,
      subject: {
        id: req.subject, label: subject?.label ?? req.subject,
        roles: (subject?.roles ?? []).map((r) => ROLE_LABEL[r] ?? r),
        attributes: Object.entries(subject?.attributes ?? {}).map(([key, v]) => ({ key, label: ATTRIBUTE_LABEL[key] ?? key, value: attrValue(v) })),
      },
      operation: req.operation, operationLabel: OPERATION_LABEL[req.operation] ?? req.operation, resource, columns, purpose: req.purpose, t: req.t, pep: req.pep,
      policyVersion: decision.policyVersion, policyHash: decision.policyHash, shape: requestShapeOf(req),
    },
    policies,
    targeted: policies.filter((p) => p.status !== 'no-aplica'),
    totalPolicies: policies.length,
    decision: { outcome: decision.outcome, label: OUTCOME_LABEL[decision.outcome], glyph: OUTCOME_GLYPH[decision.outcome], reasons: reasonRows(decision.reasons), phase: decision.phase },
    obligations: decision.obligations.map((o) => ({ kind: o.kind, text: obligationText(o) })),
    delivery: {
      delivered: delivered !== null, via: evidence.via,
      columns: delivered ? [...delivered.columns] : [],
      rows: delivered ? delivered.rows.slice(0, MAX_ROWS_SHOWN).map((row) => delivered.columns.map((c) => cell(row[c] ?? null))) : [],
      rowCount: delivered?.rows.length ?? 0,
      suppressedGroups: delivered?.suppressedGroups ?? 0,
      dropped: (delivered?.columnsDropped ?? []).map((c) => `${c.asset}.${c.column}`),
      effects,
      watermark: delivered?.watermark ?? null,
      catalogColumns: delivered?.catalog ? delivered.catalog.length : null,
    },
    evidence: {
      seq: audit.seq, id: auditId(audit.seq), hash: audit.hash, prevHash: audit.prevHash, policyVersion: audit.policyVersion, policyHash: audit.policyHash,
      outcome: audit.outcome, reasonCount: audit.reasons.length, chainValid: run.audit.verification.ok, chainLength: run.audit.records.length,
    },
  };
}
