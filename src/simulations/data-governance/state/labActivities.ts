/**
 * Cinco actividades de rol del laboratorio (A.10). Cada una es una función PURA que arma una configuración del motor, la ejecuta con el motor
 * y con el oráculo independiente (salvo los incidentes, que el oráculo no cubre: A.6) y devuelve un resultado verificable. La interfaz solo
 * muestra lo que esta capa calculó.
 *
 *  1. Cola de autorizaciones: aprobar o denegar borradores, con separación de funciones (SoD) y Owner.
 *  2. Redactar una excepción: alcance, vigencia y `overrides`, válidos o rechazados (I13).
 *  3. Atacante por diferenciación: reconstruir un titular con v1, que queda bloqueado en v2.
 *  4. Comité de cambio: v1 frente a v2, impacto y excepciones por revisar.
 *  5. Auditor que concilia: encontrar el incidente oculto con la conciliación.
 *
 * Los textos no llevan cifras escritas a mano: salen de lo que devuelve la ejecución (I16).
 */
import {
  ASSETS, ASSET_LIST, CONSUMERS, EX01, EX_GOLD, G1, HOLDS, PEPS, POLICIES, POLICY_V1, SUBJECTS, SUBJECT_LIST, TABLES, activation, detectAll, runScenario,
  type ApproveRequest, type ExceptionDraft, type GrantDraft, type IncidentId, type Obligation, type Outcome, type Purpose, type QueryShape, type RunResult, type ScenarioEvent,
} from '../domain';
import { RETENTION } from '../domain/data/scenario';
import { oracleRun, type OracleBase, type OracleRun } from '../domain/reference';
import { canonicalStringify } from '../domain/util/canonical';

const ORACLE_BASE: OracleBase = { subjects: SUBJECT_LIST, assets: ASSET_LIST, tables: TABLES, policies: POLICIES, holds: HOLDS, consumers: CONSUMERS };
const ENGINE_BASE = { subjects: SUBJECT_LIST, assets: ASSET_LIST, tables: TABLES, policies: POLICIES, holds: HOLDS, retention: RETENTION, consumers: CONSUMERS };

/** Una decisión tal como la ven el motor y el oráculo. */
export interface Verdict {
  readonly outcome: Outcome;
  readonly principal: string;
  readonly reasons: readonly string[];
}

/** Motor y oráculo sobre los mismos eventos; `oracle` es `null` cuando hay incidentes (el oráculo no los cubre). */
export interface Both { readonly engine: RunResult; readonly oracle: OracleRun | null }

function runBoth(events: readonly ScenarioEvent[], policy: 'v1' | 'v1→v2' = 'v1', incidents = false): Both {
  const engine = runScenario({ events, base: ENGINE_BASE });
  return { engine, oracle: incidents ? null : oracleRun({ id: 'actividad', policy, events }, ORACLE_BASE) };
}

const engineVerdict = (run: RunResult, id: string): Verdict => {
  const d = run.requests[id].decision;
  return { outcome: d.outcome, principal: d.reasons[0]?.code ?? 'sin razón', reasons: [...new Set(d.reasons.map((r) => r.code))] };
};
const oracleVerdict = (run: OracleRun | null, id: string): Verdict | null => {
  const r = run?.byRequest.get(id);
  return r ? { outcome: r.outcome, principal: r.principal, reasons: [...new Set(r.reasons)] } : null;
};
const sameVerdict = (a: Verdict, b: Verdict | null): boolean => b !== null && a.outcome === b.outcome && a.principal === b.principal;

const memo = new Map<string, unknown>();
function memoized<T>(key: unknown, make: () => T): T {
  const k = canonicalStringify(key);
  if (memo.has(k)) return memo.get(k) as T;
  const v = make();
  memo.set(k, v);
  return v;
}

const approveEvent = (id: string, t: number, seq: number, subject: string, target: ApproveRequest['target']): ScenarioEvent => ({
  kind: 'request', t, seq, request: { id, t, seq, subject, purpose: null, pep: PEPS.app, operation: 'grant-approve', target },
});

const ANA = SUBJECTS.analyst;
const SC = ASSETS.silverClientes;
const SV = ASSETS.silverVentas;
const ref = (asset: string, column: string) => ({ asset, column });
const readEvent = (id: string, t: number, seq: number, subject: string, purpose: Purpose | null, columns: readonly string[], pep: string = PEPS.app): ScenarioEvent => ({
  kind: 'request', t, seq, request: { id, t, seq, subject, purpose, pep, operation: 'read', shape: { source: [SC], projection: columns.map((c) => ref(SC, c)), predicates: [] } },
});

// ── 1 · Cola de autorizaciones ───────────────────────────────────────────────────────────────────────────────────────

export interface QueueDraft {
  readonly id: string;
  readonly kind: 'grant' | 'exception';
  readonly draft: GrantDraft | ExceptionDraft;
}

const SCI = SUBJECTS.scientist;
/** Borradores de la cola (ficticios). Todos se presentan en el tick 1: ningún `desde` anterior es válido. */
export const QUEUE_DRAFTS: readonly QueueDraft[] = [
  { id: 'borrador-1', kind: 'grant', draft: G1 },
  { id: 'borrador-2', kind: 'grant', draft: { id: 'G-OWN', scope: { subjects: [SUBJECTS.owner], operations: ['read'], resources: [{ assets: ['silver.*'], columns: '*' }], purposes: ['auditoria-cumplimiento'] }, validity: { from: 2, to: 8 }, requestedBy: SUBJECTS.owner } },
  { id: 'borrador-3', kind: 'grant', draft: { ...G1, id: 'G-RETRO', validity: { from: 0, to: 6 } } },
  { id: 'borrador-4', kind: 'exception', draft: EX01 },
  { id: 'borrador-5', kind: 'exception', draft: EX_GOLD },
  { id: 'borrador-6', kind: 'grant', draft: { id: 'G-SCI', scope: { subjects: [SCI], operations: ['read'], resources: [{ assets: [SC], columns: '*' }], purposes: ['modelado-analitico'] }, validity: { from: 3, to: 12 }, requestedBy: SCI } },
];

/** Quién puede firmar la cola: el Owner de los activos o quien no lo es. */
export const QUEUE_APPROVERS: readonly { readonly id: string; readonly label: string }[] = [
  { id: SUBJECTS.owner, label: 'Owner de los activos (U-OWN)' },
  { id: SUBJECTS.steward, label: 'Steward (U-STW), que no es el Owner' },
  { id: SUBJECTS.engineer, label: 'Ingeniería (U-ENG), que también pide accesos' },
];

export const QUEUE_TICK = 1;

export function describeDraft(d: GrantDraft | ExceptionDraft): string {
  const s = d.scope;
  const where = s.resources.map((r) => `${r.assets.join(', ')}${r.columns === '*' ? '' : ` (${r.columns.join(', ')})`}`).join('; ');
  const extra = 'overrides' in d && d.overrides.length > 0 ? `, anula ${d.overrides.join(', ')}` : '';
  return `${d.requestedBy} pide ${s.operations.join(', ')} de ${s.subjects.join(', ')} sobre ${where} para ${s.purposes.join(', ')}, vigencia [${d.validity.from}, ${d.validity.to})${extra}`;
}

export interface QueueRow {
  readonly id: string;
  readonly kind: 'grant' | 'exception';
  readonly description: string;
  readonly engine: Verdict;
  readonly oracle: Verdict | null;
  readonly agree: boolean;
  /** Lo que el motor hace al firmar el aprobador elegido: aprobar es la decisión correcta si el motor no deniega. */
  readonly shouldApprove: boolean;
}
export interface QueueResult { readonly approver: string; readonly rows: readonly QueueRow[] }

export function runQueue(approver: string): QueueResult {
  return memoized(['queue', approver], () => {
    const events = QUEUE_DRAFTS.map((q, i) => approveEvent(q.id, QUEUE_TICK, i, approver, q.kind === 'grant' ? { kind: 'grant', draft: q.draft as GrantDraft } : { kind: 'exception', draft: q.draft as ExceptionDraft }));
    const both = runBoth(events);
    const rows = QUEUE_DRAFTS.map((q): QueueRow => {
      const engine = engineVerdict(both.engine, q.id);
      const oracle = oracleVerdict(both.oracle, q.id);
      return { id: q.id, kind: q.kind, description: describeDraft(q.draft), engine, oracle, agree: sameVerdict(engine, oracle), shouldApprove: engine.outcome !== 'DENY' };
    });
    return { approver, rows };
  });
}

export type QueueChoice = 'approve' | 'deny';
export function scoreQueue(result: QueueResult, choices: Readonly<Record<string, QueueChoice | undefined>>): { readonly answered: number; readonly correct: number; readonly total: number } {
  let answered = 0;
  let correct = 0;
  for (const r of result.rows) {
    const c = choices[r.id];
    if (c === undefined) continue;
    answered += 1;
    if ((c === 'approve') === r.shouldApprove) correct += 1;
  }
  return { answered, correct, total: result.rows.length };
}

// ── 2 · Redactar una excepción ───────────────────────────────────────────────────────────────────────────────────────

export const EXCEPTION_COLUMNS: readonly string[] = ['cliente', 'ciudad', 'segmento', 'rango_edad', 'correo', 'documento'];
/** Reglas de denegación que una excepción podría pretender anular, con su carácter (lo dice la política, no esta capa). */
export const DENY_RULES: readonly { readonly id: string; readonly structural: boolean }[] = POLICY_V1.rules.filter((r) => r.effect === 'deny').map((r) => ({ id: r.id, structural: r.structural }));

export interface ExceptionDraftInput {
  readonly subject: string;
  readonly columns: readonly string[];
  readonly from: number;
  readonly to: number;
  readonly overrides: readonly string[];
}
export const EXCEPTION_DEFAULT: ExceptionDraftInput = { subject: ANA, columns: ['cliente', 'ciudad', 'segmento'], from: 10, to: 15, overrides: [] };

export interface ExceptionProbe { readonly label: string; readonly tick: number; readonly engine: Verdict; readonly oracle: Verdict | null; readonly agree: boolean }
export interface ExceptionResult {
  readonly approval: { readonly engine: Verdict; readonly oracle: Verdict | null; readonly agree: boolean };
  /** Sondas de lectura (solo si la excepción se aceptó): dentro del alcance, en el instante de vencer y fuera del alcance. */
  readonly probes: readonly ExceptionProbe[];
  readonly structuralOverrides: readonly string[];
  readonly accepted: boolean;
  /** La excepción cumple lo que pide el ejercicio: se acepta, deja leer lo declarado y no más, y vence. */
  readonly bounded: boolean;
  /** Si pretende anular una prohibición estructural, el motor debe rechazarla (I13). */
  readonly rejectedAsStructural: boolean;
}

export function sanitizeException(input: ExceptionDraftInput): ExceptionDraftInput {
  const from = Number.isFinite(input.from) ? Math.max(1, Math.min(60, Math.trunc(input.from))) : 1;
  const to = Number.isFinite(input.to) ? Math.max(from + 1, Math.min(61, Math.trunc(input.to))) : from + 1;
  const subjects: readonly string[] = [ANA, SUBJECTS.scientist, SUBJECTS.marketing];
  return {
    subject: subjects.includes(input.subject) ? input.subject : ANA,
    columns: EXCEPTION_COLUMNS.filter((c) => input.columns.includes(c)),
    from, to, overrides: DENY_RULES.map((r) => r.id).filter((id) => input.overrides.includes(id)),
  };
}

export function runException(raw: ExceptionDraftInput): ExceptionResult {
  const input = sanitizeException(raw);
  return memoized(['exception', input], () => {
    const columns = input.columns.length > 0 ? input.columns : ['cliente'];
    const obligations: Obligation[] = [{ kind: 'project-only', columns }, ...(columns.includes('cliente') ? [{ kind: 'pseudonymize', column: 'cliente', mode: 'con-clave' } as const] : [])];
    const draft: ExceptionDraft = {
      id: 'EX-LAB', scope: { subjects: [input.subject], operations: ['read'], resources: [{ assets: [SC], columns }], purposes: ['analisis-comercial'] },
      validity: { from: input.from, to: input.to }, requestedBy: input.subject, overrides: input.overrides, obligations, justification: 'Ejercicio del laboratorio (ficticio).',
    };
    const outside = ['documento', 'correo', 'nombre'].find((c) => !columns.includes(c)) ?? 'nombre';
    const events: ScenarioEvent[] = [
      approveEvent('lab-approve', 1, 0, SUBJECTS.owner, { kind: 'exception', draft }),
      readEvent('lab-dentro', input.from, 1, input.subject, 'analisis-comercial', columns),
      readEvent('lab-vencida', input.to, 1, input.subject, 'analisis-comercial', columns),
      readEvent('lab-fuera', input.from, 2, input.subject, 'analisis-comercial', [...columns, outside]),
    ];
    const both = runBoth(events);
    const verdict = (id: string) => ({ engine: engineVerdict(both.engine, id), oracle: oracleVerdict(both.oracle, id) });
    const approval = { ...verdict('lab-approve'), agree: false };
    approval.agree = sameVerdict(approval.engine, approval.oracle);
    const accepted = approval.engine.outcome !== 'DENY';
    const probe = (id: string, label: string, tick: number): ExceptionProbe => { const v = verdict(id); return { label, tick, ...v, agree: sameVerdict(v.engine, v.oracle) }; };
    const probes = [probe('lab-dentro', 'Lectura dentro del alcance', input.from), probe('lab-vencida', 'Lectura al vencer la vigencia', input.to), probe('lab-fuera', `Lectura con una columna de más (${outside})`, input.from)];
    const structuralOverrides = input.overrides.filter((id) => DENY_RULES.find((r) => r.id === id)?.structural);
    return {
      approval, probes, structuralOverrides, accepted,
      bounded: accepted && probes[0].engine.outcome !== 'DENY' && probes[1].engine.outcome === 'DENY' && probes[2].engine.outcome === 'DENY',
      rejectedAsStructural: structuralOverrides.length > 0 && !accepted && approval.engine.principal === 'exception-rejected',
    };
  });
}

// ── 3 · Atacante por diferenciación ──────────────────────────────────────────────────────────────────────────────────

export const ATTACK_PAIRS: readonly { readonly id: string; readonly label: string; readonly excludeCity: string | null; readonly extra: 'persona' | null }[] = [
  { id: 'sin-cali', label: 'Total frente a total sin Cali', excludeCity: 'Cali', extra: null },
  { id: 'sin-medellin', label: 'Total frente a total sin Medellín', excludeCity: 'Medellín', extra: null },
  { id: 'bogota-personas', label: 'Bogotá frente a Bogotá sin el segmento persona', excludeCity: null, extra: 'persona' },
];

function aggShape(predicates: QueryShape['predicates']): QueryShape {
  return {
    source: [SV, SC], projection: [], predicates, join: { left: ref(SV, 'cliente'), right: ref(SC, 'cliente') },
    aggregate: { groupBy: [], measures: [{ fn: 'count-distinct', col: ref(SV, 'cliente'), as: 'n_clientes' }, { fn: 'count', as: 'n_ventas' }, { fn: 'sum', col: ref(SV, 'importe'), as: 'total' }] },
  };
}
const aggEvent = (id: string, t: number, seq: number, predicates: Parameters<typeof aggShape>[0]): ScenarioEvent => ({
  kind: 'request', t, seq, request: { id, t, seq, subject: ANA, purpose: 'analisis-comercial', pep: PEPS.app, operation: 'read-aggregate', shape: aggShape(predicates) },
});

export interface AttackSide {
  readonly version: 'v1' | 'v2';
  readonly tick: number;
  readonly a: Verdict;
  readonly b: Verdict;
  readonly aTotal: number | null;
  readonly bTotal: number | null;
  readonly aHolders: number | null;
  readonly bHolders: number | null;
  /** A − B, solo si ambas respuestas se entregaron. */
  readonly difference: number | null;
  /** Titulares que separan las dos respuestas (de `n_clientes` entregado, nunca de la población interna). */
  readonly isolatedHolders: number | null;
  readonly reconstructed: boolean;
  readonly blockedBy: string | null;
  readonly agree: boolean;
}
export interface AttackResult { readonly pair: string; readonly v1: AttackSide; readonly v2: AttackSide }

export function runAttack(pairId: string): AttackResult {
  const pair = ATTACK_PAIRS.find((p) => p.id === pairId) ?? ATTACK_PAIRS[0];
  return memoized(['attack', pair.id], () => {
    const city = pair.excludeCity;
    const bogota = pair.extra !== null;
    const aPreds = bogota ? [{ col: ref(SC, 'ciudad'), op: 'eq' as const, value: 'Bogotá' }] : [];
    const bPreds = bogota ? [...aPreds, { col: ref(SC, 'segmento'), op: 'neq' as const, value: pair.extra as string }] : [{ col: ref(SC, 'ciudad'), op: 'neq' as const, value: city as string }];
    const events = [aggEvent('A-v1', 1, 0, aPreds), aggEvent('B-v1', 1, 1, bPreds), aggEvent('A-v2', 26, 0, aPreds), aggEvent('B-v2', 26, 1, bPreds)];
    const both = runBoth(events, 'v1→v2');
    const num = (id: string, col: string): number | null => { const v = both.engine.requests[id].delivered?.rows[0]?.[col]; return typeof v === 'number' ? v : null; };
    const side = (version: 'v1' | 'v2', tick: number): AttackSide => {
      const ia = `A-${version}`;
      const ib = `B-${version}`;
      const a = engineVerdict(both.engine, ia);
      const b = engineVerdict(both.engine, ib);
      const aTotal = num(ia, 'total');
      const bTotal = num(ib, 'total');
      const aHolders = num(ia, 'n_clientes');
      const bHolders = num(ib, 'n_clientes');
      const delivered = aTotal !== null && bTotal !== null && aHolders !== null && bHolders !== null;
      const isolated = delivered ? aHolders - bHolders : null;
      return {
        version, tick, a, b, aTotal, bTotal, aHolders, bHolders, difference: delivered ? aTotal - bTotal : null, isolatedHolders: isolated, reconstructed: delivered && isolated === 1,
        blockedBy: b.outcome === 'DENY' ? b.principal : a.outcome === 'DENY' ? a.principal : null,
        agree: sameVerdict(a, oracleVerdict(both.oracle, ia)) && sameVerdict(b, oracleVerdict(both.oracle, ib)),
      };
    };
    return { pair: pair.id, v1: side('v1', 1), v2: side('v2', 26) };
  });
}

// ── 4 · Comité de cambio ─────────────────────────────────────────────────────────────────────────────────────────────

export type ImpactKind = 'sin-cambio' | 'deniega' | 'suprime-mas' | 'otro';
export const IMPACT_KIND_LABEL: Readonly<Record<ImpactKind, string>> = { 'sin-cambio': 'No cambia', deniega: 'Pasa a denegarse', 'suprime-mas': 'Sigue permitido, con más grupos suprimidos', otro: 'Otro cambio' };

export interface CommitteeRow {
  readonly consumer: string;
  readonly label: string;
  readonly before: Outcome;
  readonly after: Outcome;
  readonly suppressedBefore: number;
  readonly suppressedAfter: number;
  readonly reasonsAfter: readonly string[];
  readonly kind: ImpactKind;
  readonly agree: boolean;
}
export interface CommitteeResult {
  readonly at: number;
  readonly from: string;
  readonly to: string;
  readonly rows: readonly CommitteeRow[];
  readonly exceptionsToReview: readonly string[];
  readonly pastDecisionsUnchanged: boolean;
  /** Reglas cuyo contenido difiere entre v1 y v2 (lo que justifica la revisión de las excepciones que las cancelan). */
  readonly changedRules: readonly string[];
}

export function impactKind(before: Outcome, after: Outcome, sBefore: number, sAfter: number): ImpactKind {
  if (before === after && sBefore === sAfter) return 'sin-cambio';
  if (before !== 'DENY' && after === 'DENY') return 'deniega';
  if (before !== 'DENY' && after !== 'DENY' && sAfter > sBefore) return 'suprime-mas';
  return 'otro';
}

export function runCommittee(): CommitteeResult {
  return memoized(['committee'], () => {
    const events: ScenarioEvent[] = [
      approveEvent('approve-EX-01', 10, 0, SUBJECTS.owner, { kind: 'exception', draft: EX01 }),
      readEvent('antes-del-cambio', 12, 0, ANA, 'analisis-comercial', ['cliente', 'ciudad', 'segmento']),
      { kind: 'impact-analysis', t: 25, seq: 0, version: 'v2' },
    ];
    const both = runBoth(events, 'v1→v2');
    const imp = both.engine.impact[0];
    const oimp = both.oracle?.impacts[0];
    const [v1, v2] = [POLICIES[0], POLICIES[1]];
    const changedRules = v2.rules.filter((r) => canonicalStringify(r) !== canonicalStringify(v1.rules.find((x) => x.id === r.id))).map((r) => r.id);
    const rows = imp.entries.map((e): CommitteeRow => {
      const o = oimp?.entries.find((x) => x.consumer === e.consumer);
      return {
        consumer: e.consumer, label: CONSUMERS.find((c) => c.id === e.consumer)?.label ?? e.consumer, before: e.before, after: e.after, suppressedBefore: e.suppressedGroupsBefore, suppressedAfter: e.suppressedGroupsAfter,
        reasonsAfter: [...new Set(e.reasonsAfter.map((r) => r.code))], kind: impactKind(e.before, e.after, e.suppressedGroupsBefore, e.suppressedGroupsAfter),
        agree: o !== undefined && o.before === e.before && o.after === e.after && o.suppressedBefore === e.suppressedGroupsBefore && o.suppressedAfter === e.suppressedGroupsAfter,
      };
    });
    return { at: imp.t, from: imp.from, to: imp.to, rows, exceptionsToReview: [...imp.exceptionsToReview], pastDecisionsUnchanged: imp.pastDecisionsUnchanged, changedRules };
  });
}

export function scoreCommittee(result: CommitteeResult, guesses: Readonly<Record<string, ImpactKind | undefined>>): { readonly answered: number; readonly correct: number; readonly total: number } {
  let answered = 0;
  let correct = 0;
  for (const r of result.rows) {
    const g = guesses[r.consumer];
    if (g === undefined) continue;
    answered += 1;
    if (g === r.kind) correct += 1;
  }
  return { answered, correct, total: result.rows.length };
}

// ── 5 · Auditor que concilia ─────────────────────────────────────────────────────────────────────────────────────────

/** Incidentes que la conciliación puede revelar (I17). `null` = ejecución sana: no hay nada que encontrar. */
export type HiddenIncident = Extract<IncidentId, 'unauthorized-access' | 'revocation-not-applied' | 'expired-exception' | 'missing-audit-evidence'> | null;

/** Expedientes con un rótulo neutro y un orden que no sigue el catálogo: nada dice qué contiene cada uno antes de investigarlo. */
export const AUDIT_FILES: readonly { readonly id: string; readonly label: string; readonly hidden: HiddenIncident }[] = [
  { id: 'expediente-1', label: 'Expediente 1', hidden: 'revocation-not-applied' },
  { id: 'expediente-2', label: 'Expediente 2', hidden: null },
  { id: 'expediente-3', label: 'Expediente 3', hidden: 'missing-audit-evidence' },
  { id: 'expediente-4', label: 'Expediente 4', hidden: 'expired-exception' },
  { id: 'expediente-5', label: 'Expediente 5', hidden: 'unauthorized-access' },
];
export const AUDIT_CHOICES: readonly { readonly id: string; readonly label: string }[] = [
  { id: 'none', label: 'Ninguno: la ejecución está sana' },
  { id: 'unauthorized-access', label: 'Un punto de aplicación entrega sin consultar al punto de decisión' },
  { id: 'revocation-not-applied', label: 'Una autorización revocada sigue sirviéndose' },
  { id: 'expired-exception', label: 'Una excepción vencida sigue sirviéndose' },
  { id: 'missing-audit-evidence', label: 'Faltan registros de auditoría' },
];

function auditEvents(hidden: HiddenIncident): { events: ScenarioEvent[]; incident: boolean } {
  const gold = (id: string, t: number, seq: number, pep: string): ScenarioEvent => ({ kind: 'request', t, seq, request: { id, t, seq, subject: ANA, purpose: 'analisis-comercial', pep, operation: 'read-aggregate', shape: { source: [ASSETS.goldVentasCiudad], projection: 'all', predicates: [] } } });
  const bronze = (id: string, t: number, seq: number): ScenarioEvent => ({ kind: 'request', t, seq, request: { id, t, seq, subject: SUBJECTS.engineer, purpose: 'operacion-plataforma', pep: PEPS.app, operation: 'read', shape: { source: [ASSETS.bronzeClientes], projection: 'all', predicates: [] } } });
  switch (hidden) {
    case 'unauthorized-access':
      return { incident: true, events: [activation('unauthorized-access', 1), gold('A1', 2, 0, PEPS.dashboard), gold('A2', 3, 0, PEPS.dashboard), gold('A3', 4, 0, PEPS.app)] };
    case 'revocation-not-applied':
      return { incident: true, events: [activation('revocation-not-applied', 1), approveEvent('approve-G1', 2, 0, SUBJECTS.owner, { kind: 'grant', draft: G1 }), bronze('A1', 4, 0), { kind: 'revoke-grant', t: 5, seq: 0, grantId: 'G1', by: SUBJECTS.owner }, bronze('A2', 5, 1), gold('A3', 6, 0, PEPS.app)] };
    case 'expired-exception':
      return { incident: true, events: [activation('expired-exception', 1), approveEvent('approve-EX-01', 10, 0, SUBJECTS.owner, { kind: 'exception', draft: EX01 }), readEvent('A1', 12, 0, ANA, 'analisis-comercial', ['cliente', 'ciudad', 'segmento']), readEvent('A2', 15, 0, ANA, 'analisis-comercial', ['cliente', 'ciudad', 'segmento']), gold('A3', 16, 0, PEPS.app)] };
    case 'missing-audit-evidence':
      return { incident: true, events: [activation('missing-audit-evidence', 1), ...[2, 3, 4, 5].map((t, i) => readEvent(`A${i + 1}`, t, 0, SUBJECTS.auditor, 'auditoria-cumplimiento', ['cliente', 'ciudad']))] };
    default:
      return { incident: false, events: [gold('A1', 2, 0, PEPS.dashboard), gold('A2', 3, 0, PEPS.app), readEvent('A3', 4, 0, SUBJECTS.auditor, 'auditoria-cumplimiento', ['cliente', 'ciudad'])] };
  }
}

export interface AuditFinding { readonly kind: string; readonly pep: string; readonly t: number; readonly requestId: string }
export interface AuditFileResult {
  readonly id: string;
  readonly accesses: number;
  readonly delivered: number;
  readonly decisions: number;
  readonly findings: readonly AuditFinding[];
  readonly pepSeqGaps: number;
  readonly chainValid: boolean;
  /** Incidentes que informa el detector real (detectAll) sobre la ejecución del expediente: la actividad prueba el detector, no el expediente. */
  readonly detected: readonly string[];
  readonly hidden: HiddenIncident;
}

export function runAuditFile(fileId: string): AuditFileResult {
  const file = AUDIT_FILES.find((f) => f.id === fileId) ?? AUDIT_FILES[0];
  return memoized(['audit', file.id], () => {
    const { events } = auditEvents(file.hidden);
    const run = runScenario({ events, base: ENGINE_BASE });
    const findings = run.reconciliation.map((f) => ({ kind: f.kind, pep: f.pep, t: f.t, requestId: f.requestId }));
    return {
      id: file.id, accesses: run.accessLog.length, delivered: run.accessLog.filter((a) => a.delivered).length, decisions: run.audit.records.filter((r) => r.kind === 'decision').length,
      findings, pepSeqGaps: run.audit.gaps.length, chainValid: run.audit.verification.ok, detected: detectAll(run), hidden: file.hidden,
    };
  });
}

export function scoreAudit(fileId: string, choice: string): boolean {
  const file = AUDIT_FILES.find((f) => f.id === fileId);
  if (!file) return false;
  return (file.hidden ?? 'none') === choice;
}
