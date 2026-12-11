/**
 * Modelo puro de la vista `grants` (agente D2, Incremento D): sin React, derivado de la ejecución congelada (I16).
 *
 * Línea temporal de autorizaciones y excepciones: quién las pidió y las aprobó, su alcance (sujeto, operación, recurso, columnas y
 * FINALIDAD), su vigencia semiabierta `[desde, hasta)` y su estado en cada tick (§5.5). Las autorizaciones y excepciones salen del
 * estado final de la ejecución (`run.state.context`); los estados por tick los calculan `grantTimeline` y `exceptionTimeline`
 * (B4, pensadas para esta vista). Las solicitudes que cada una cubrió, o dejó de cubrir, salen de las decisiones de la ejecución.
 */
import type { Obligation, Outcome, PolicyException, ReasonCode, ResourceSelector, RunResult, Scope } from '../../domain';
import { exceptionTimeline } from '../../domain/exceptions';
import { grantTimeline } from '../../domain/grants';
import { obligationText } from '../../content/format';

export type TemporalState = 'active' | 'expired' | 'revoked' | 'not-yet-valid' | 'not-approved';

export const STATE_LABEL: Readonly<Record<TemporalState, string>> = { active: 'Vigente', expired: 'Vencida', revoked: 'Revocada', 'not-yet-valid': 'Aún no rige', 'not-approved': 'Sin aprobar' };
export const STATE_GLYPH: Readonly<Record<TemporalState, string>> = { active: '✓', expired: '⌛', revoked: '✗', 'not-yet-valid': '…', 'not-approved': '–' };

export interface ScopeView {
  readonly subjects: readonly string[];
  readonly operations: readonly string[];
  readonly resources: readonly string[];
  readonly purposes: readonly string[];
}

export interface TemporalRow {
  readonly id: string;
  readonly kind: 'autorizacion' | 'excepcion';
  readonly requestedBy: string;
  readonly approvedBy: string;
  readonly approvedAt: number;
  readonly from: number;
  readonly to: number;
  readonly revokedAt?: number;
  readonly scope: ScopeView;
  readonly obligations: readonly string[];
  readonly overrides: readonly string[];
  readonly justification?: string;
  /** Estado en cada tick de `ticks`, en el mismo orden. */
  readonly states: readonly TemporalState[];
}

export interface Evaluation {
  readonly requestId: string;
  readonly t: number;
  readonly subject: string;
  readonly purpose: string | null;
  readonly outcome: Outcome;
  readonly principal: ReasonCode | null;
  readonly reasons: readonly string[];
  /** Autorización o excepción que cubrió o intentó cubrir la solicitud. */
  readonly covering: string | null;
}

export interface GrantsModel {
  readonly ticks: readonly number[];
  readonly rows: readonly TemporalRow[];
  readonly evaluations: readonly Evaluation[];
}

const COVERAGE: readonly ReasonCode[] = ['exception-permit', 'exception-expired', 'out-of-scope', 'grant-expired', 'grant-revoked', 'grant-not-yet-valid', 'missing-grant'];

const selectorText = (r: ResourceSelector): string => `${r.assets.join(', ')}${r.columns === '*' ? '' : ` (${r.columns.join(', ')})`}`;

function scopeView(s: Scope): ScopeView {
  return { subjects: s.subjects, operations: s.operations, resources: s.resources.map(selectorText), purposes: s.purposes };
}

const cache = new WeakMap<RunResult, GrantsModel>();

export function grantsModel(run: RunResult): GrantsModel {
  const hit = cache.get(run);
  if (hit) return hit;
  const m = build(run);
  cache.set(run, m);
  return m;
}

function build(run: RunResult): GrantsModel {
  const ctx = run.state.context;
  const grants = ctx.grants;
  const exceptions = ctx.exceptions;

  // Solicitudes que una autorización o excepción cubre o deja de cubrir (las aprobaciones se leen en la fila de la autorización).
  const evaluations: Evaluation[] = run.order.flatMap((id): Evaluation[] => {
    const o = run.requests[id];
    const req = run.evidence[id].request;
    if (req.operation === 'grant-approve') return [];
    const codes = o.decision.reasons.map((r) => r.code);
    const withId = o.decision.reasons.find((r) => r.grantId !== undefined || r.exceptionId !== undefined);
    const covering = o.decision.grantId ?? o.decision.exceptionId ?? withId?.grantId ?? withId?.exceptionId ?? null;
    if (covering === null && !codes.some((c) => COVERAGE.includes(c))) return [];
    return [{
      requestId: id, t: req.t, subject: req.subject, purpose: req.purpose, outcome: o.decision.outcome, principal: o.decision.reasons[0]?.code ?? null,
      reasons: o.decision.reasons.map((r) => r.code), covering,
    }];
  });

  const approvals = [...grants.map((g) => [g.approvedAt, g.validity.from, g.validity.to, g.revokedAt ?? g.validity.to] as const), ...exceptions.map((e) => [e.approvedAt, e.validity.from, e.validity.to, e.validity.to] as const)].flat();
  const ticks = [...new Set([...approvals, ...evaluations.map((e) => e.t)])].sort((a, b) => a - b);

  const rows: TemporalRow[] = [
    ...grants.map((g): TemporalRow => {
      const tl = grantTimeline(g, ticks);
      return {
        id: g.id, kind: 'autorizacion', requestedBy: g.requestedBy, approvedBy: g.approvedBy, approvedAt: g.approvedAt, from: g.validity.from, to: g.validity.to,
        ...(g.revokedAt !== undefined ? { revokedAt: g.revokedAt } : {}), scope: scopeView(g.scope), obligations: [], overrides: [],
        states: ticks.map((t, i): TemporalState => (t < g.approvedAt ? 'not-approved' : tl[i].state)),
      };
    }),
    ...exceptions.map((e: PolicyException): TemporalRow => {
      const tl = exceptionTimeline(e, ticks);
      return {
        id: e.id, kind: 'excepcion', requestedBy: e.requestedBy, approvedBy: e.approvedBy, approvedAt: e.approvedAt, from: e.validity.from, to: e.validity.to,
        scope: scopeView(e.scope), obligations: e.obligations.map((o: Obligation) => obligationText(o)), overrides: e.overrides, justification: e.justification,
        states: ticks.map((t, i): TemporalState => (t < e.approvedAt ? 'not-approved' : tl[i].state)),
      };
    }),
  ];
  return { ticks, rows, evaluations };
}

/** Texto compacto de una finalidad o lista (p. ej. el alcance). */
export const listText = (xs: readonly string[]): string => (xs.length === 0 ? '—' : xs.join(', '));
