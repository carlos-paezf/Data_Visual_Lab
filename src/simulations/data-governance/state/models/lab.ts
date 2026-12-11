/**
 * Modelo puro de la vista `lab` (agente D4, Incremento D): sin React, derivado de la ejecución congelada (I16).
 *
 * Un caso del laboratorio es una solicitud del guion del capítulo 16. La verdad de referencia es la del oráculo independiente; el motor
 * se contrasta con ella y, si difieren, la diferencia se muestra (no se oculta).
 */
import type { RunResult } from '../../domain';
import type { OracleRun } from '../../domain/reference';
import { REASON_LABEL } from '../../content/format';
import { contrastRequest, type Discrepancy } from '../lab';
import type { Verdict } from '../labActivities';

export const OBLIGATION_KINDS: readonly { readonly id: string; readonly label: string }[] = [
  { id: 'project-only', label: 'Entregar solo algunas columnas' },
  { id: 'mask', label: 'Enmascarar una columna' },
  { id: 'pseudonymize', label: 'Seudonimizar una columna' },
  { id: 'generalize', label: 'Generalizar una columna' },
  { id: 'suppress-small-groups', label: 'Suprimir grupos pequeños' },
  { id: 'row-filter', label: 'Filtrar filas' },
  { id: 'no-export', label: 'No exportar' },
  { id: 'watermark', label: 'Marca de agua' },
  { id: 'redact-metadata', label: 'Ocultar estadísticas' },
];

export const OUTCOME_CHOICES: readonly { readonly id: 'PERMIT' | 'PERMIT+O' | 'DENY'; readonly label: string }[] = [
  { id: 'PERMIT', label: 'Permitir' },
  { id: 'PERMIT+O', label: 'Permitir con obligaciones' },
  { id: 'DENY', label: 'Denegar' },
];

/** Razones que el estudiante puede elegir como principal: etiquetas en español, nunca los códigos del motor. */
export const REASON_CHOICES: readonly { readonly id: string; readonly label: string }[] = Object.entries(REASON_LABEL).map(([id, label]) => ({ id, label }));

export interface Prediction {
  readonly outcome: 'PERMIT' | 'PERMIT+O' | 'DENY' | null;
  readonly principal: string | null;
  readonly kinds: readonly string[];
}
export const EMPTY_PREDICTION: Prediction = Object.freeze({ outcome: null, principal: null, kinds: [] });

export interface CaseTruth {
  readonly requestId: string;
  readonly engine: Verdict & { readonly kinds: readonly string[] };
  readonly oracle: (Verdict & { readonly kinds: readonly string[] }) | null;
  /** La verdad contra la que se corrige: el oráculo (o el motor si el oráculo no cubre el caso). */
  readonly reference: Verdict & { readonly kinds: readonly string[] };
  readonly agree: boolean;
  readonly discrepancies: readonly Discrepancy[];
}

const kindsOf = (obligations: readonly { readonly kind: string }[]): string[] => [...new Set(obligations.map((o) => o.kind))].sort();

export function caseTruth(engine: RunResult, oracle: OracleRun | null, requestId: string): CaseTruth {
  const d = engine.requests[requestId].decision;
  const e = { outcome: d.outcome, principal: d.reasons[0]?.code ?? 'sin razón', reasons: [...new Set(d.reasons.map((r) => r.code))] as readonly string[], kinds: kindsOf(d.obligations) };
  const rec = oracle?.byRequest.get(requestId);
  const o = rec ? { outcome: rec.outcome, principal: rec.principal as string, reasons: [...new Set(rec.reasons)] as readonly string[], kinds: kindsOf(rec.decision.obligations) } : null;
  const discrepancies = oracle ? contrastRequest(engine, oracle, requestId) : [];
  const semantic = discrepancies.filter((x) => x.severity === 'semantic');
  return { requestId, engine: e, oracle: o, reference: o ?? e, agree: o !== null && semantic.length === 0, discrepancies };
}

export interface PredictionScore { readonly outcome: boolean; readonly principal: boolean; readonly kinds: boolean; readonly all: boolean; readonly answered: boolean }

export function scorePrediction(p: Prediction, t: CaseTruth): PredictionScore {
  const answered = p.outcome !== null && p.principal !== null;
  const outcome = p.outcome === t.reference.outcome;
  const principal = p.principal === t.reference.principal;
  const kinds = [...new Set(p.kinds)].sort().join('|') === t.reference.kinds.join('|');
  return { outcome, principal, kinds, all: answered && outcome && principal && kinds, answered };
}

export const reasonLabel = (code: string): string => (REASON_LABEL as Readonly<Record<string, string>>)[code] ?? code;
export const kindLabel = (id: string): string => OBLIGATION_KINDS.find((k) => k.id === id)?.label ?? id;
