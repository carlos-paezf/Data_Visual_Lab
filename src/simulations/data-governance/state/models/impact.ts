/**
 * Modelo puro de la vista `impact` (agente D3, Incremento D): v1 frente a v2 sobre los consumidores registrados (M15) y excepciones
 * por revisar. Sin React. Proyección de `run.impact` (un informe por evento `impact-analysis`, con la comprobación de I18) y de los
 * registros de auditoría; no vuelve a evaluar nada. El análisis de impacto es una simulación aparte: no toca decisiones pasadas ni la auditoría.
 */
import { CONSUMERS, type Outcome, type PolicyException, type RunResult } from '../../domain';
import { exceptionStateAt } from '../../domain/exceptions';
import { OPERATION_LABEL, OUTCOME_GLYPH, OUTCOME_LABEL, reasonCode } from '../../content/format';

export interface ConsumerRow {
  readonly id: string;
  readonly label: string;
  readonly subject: string;
  readonly operation: string;
  readonly purpose: string | null;
  readonly pep: string;
}

export interface ImpactEntryRow {
  readonly consumer: ConsumerRow;
  readonly before: Outcome;
  readonly after: Outcome;
  readonly beforeLabel: string;
  readonly afterLabel: string;
  readonly beforeGlyph: string;
  readonly afterGlyph: string;
  /** El resultado cambia, o cambia cuántos grupos se suprimen. */
  readonly changes: boolean;
  readonly outcomeChanges: boolean;
  readonly suppressedBefore: number;
  readonly suppressedAfter: number;
  readonly reasonsAfter: readonly string[];
}

export type ExceptionStateLabel = 'vigente' | 'vencida' | 'todavía no rige';

export interface ReviewRow {
  readonly id: string;
  readonly createdUnder: string;
  readonly validity: string;
  readonly state: ExceptionStateLabel;
  readonly overrides: readonly string[];
  /** El informe de impacto la señala: cancela una regla que cambia entre las dos versiones. */
  readonly flagged: boolean;
  /** Sigue viva y se creó con otra versión: la métrica «excepciones por revisar» la cuenta. */
  readonly liveUnderOtherVersion: boolean;
}

export interface ImpactReportModel {
  readonly t: number;
  readonly from: string;
  readonly to: string;
  readonly entries: readonly ImpactEntryRow[];
  readonly changed: number;
  readonly outcomeChanged: number;
  readonly flagged: readonly string[];
  readonly exceptions: readonly ReviewRow[];
  /** I18: ninguna decisión pasada cambió. */
  readonly pastUnchanged: boolean;
  /** Decisiones ya guardadas, por versión de política con la que se tomaron. */
  readonly pastByVersion: readonly { readonly version: string; readonly count: number }[];
}

export interface ImpactModel {
  readonly consumers: readonly ConsumerRow[];
  readonly reports: readonly ImpactReportModel[];
}

const STATE_LABEL: Readonly<Record<'active' | 'expired' | 'not-yet-valid', ExceptionStateLabel>> = { active: 'vigente', expired: 'vencida', 'not-yet-valid': 'todavía no rige' };

function consumerRows(): ConsumerRow[] {
  return CONSUMERS.flatMap((c) => {
    if (c.event.kind !== 'request') return [];
    const r = c.event.request;
    return [{ id: c.id, label: c.label, subject: r.subject, operation: OPERATION_LABEL[r.operation] ?? r.operation, purpose: r.purpose, pep: r.pep }];
  });
}

export function impactModel(run: RunResult): ImpactModel {
  const consumers = consumerRows();
  const byVersion = new Map<string, number>();
  for (const r of run.audit.records) if (r.kind === 'decision') byVersion.set(r.policyVersion, (byVersion.get(r.policyVersion) ?? 0) + 1);
  const exceptionRow = (e: PolicyException, t: number, flagged: ReadonlySet<string>, to: string): ReviewRow => {
    const state = exceptionStateAt(e, t);
    return {
      id: e.id, createdUnder: e.createdUnder, validity: `[${e.validity.from}, ${e.validity.to})`, state: STATE_LABEL[state], overrides: [...e.overrides],
      flagged: flagged.has(e.id), liveUnderOtherVersion: state !== 'expired' && e.createdUnder !== to,
    };
  };
  const reports = run.impact.map((rep): ImpactReportModel => {
    const entries = rep.entries.map((e): ImpactEntryRow => {
      const consumer = consumers.find((c) => c.id === e.consumer) ?? { id: e.consumer, label: e.consumer, subject: '—', operation: '—', purpose: null, pep: '—' };
      const outcomeChanges = e.before !== e.after;
      return {
        consumer, before: e.before, after: e.after, beforeLabel: OUTCOME_LABEL[e.before], afterLabel: OUTCOME_LABEL[e.after],
        beforeGlyph: OUTCOME_GLYPH[e.before], afterGlyph: OUTCOME_GLYPH[e.after],
        changes: outcomeChanges || e.suppressedGroupsBefore !== e.suppressedGroupsAfter, outcomeChanges,
        suppressedBefore: e.suppressedGroupsBefore, suppressedAfter: e.suppressedGroupsAfter, reasonsAfter: e.reasonsAfter.map(reasonCode),
      };
    });
    const flagged = new Set<string>(rep.exceptionsToReview);
    return {
      t: rep.t, from: rep.from, to: rep.to, entries, changed: entries.filter((e) => e.changes).length, outcomeChanged: entries.filter((e) => e.outcomeChanges).length,
      flagged: [...rep.exceptionsToReview], exceptions: run.state.context.exceptions.map((e) => exceptionRow(e, rep.t, flagged, rep.to)),
      pastUnchanged: rep.pastDecisionsUnchanged, pastByVersion: [...byVersion].map(([version, count]) => ({ version, count })),
    };
  });
  return { consumers, reports };
}
