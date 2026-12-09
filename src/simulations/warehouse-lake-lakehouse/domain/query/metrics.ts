/**
 * Métricas de consulta (D.13) derivadas de la traza ejecutada. «No disponible» = `null` con motivo, nunca 0.
 * Ningún valor es un byte leído por el navegador: son bytes SIMULADOS.
 */
import type { TraceEvent, TraceLocation } from '../contract';
import type { OperatorKind, Plan, QueryResult } from '../types';

export interface QueryMetrics {
  readonly values: Readonly<Record<string, number | null>>;
  /** Motivo por métrica no disponible. */
  readonly reasons: Readonly<Record<string, string>>;
}

const METRIC_KEYS = [
  'filesCandidates',
  'filesOpened',
  'footersRead',
  'filesSkippedByPartition',
  'filesSkippedByStats',
  'statsIgnoredStale',
  'groupsRead',
  'groupsSkipped',
  'columnsRead',
  'rowsExamined',
  'rowsAfterPushdown',
  'rowsReturned',
  'deleteFilesRead',
  'bytesSimulated',
] as const;

export function queryMetrics(result: QueryResult): QueryMetrics {
  if (result.status === 'ok') return { values: { ...result.trace.totals }, reasons: {} };
  const why = result.status === 'unavailable' ? `consulta no disponible: ${result.detail}` : `consulta con error (${result.kind}): ${result.detail}`;
  const values: Record<string, number | null> = {};
  const reasons: Record<string, string> = {};
  for (const k of METRIC_KEYS) {
    values[k] = null;
    reasons[k] = why;
  }
  return { values, reasons };
}

const LOCATION: Readonly<Record<OperatorKind, TraceLocation>> = {
  ResolveTable: 'catalog',
  ResolveMetadata: 'metadata',
  ListOrSelectFiles: 'storage',
  PartitionPrune: 'engine',
  FileSkip: 'metadata',
  OpenFile: 'storage',
  RowGroupSkip: 'engine',
  Scan: 'storage',
  Filter: 'engine',
  Join: 'engine',
  Aggregate: 'engine',
  Sort: 'engine',
  Result: 'engine',
};

/** Eventos de traza (insumo de los pasos de reproducción) de una consulta ejecutada: uno por operador del plan. */
export function traceEvents(plan: Plan, result: QueryResult): readonly TraceEvent[] {
  if (result.status !== 'ok') return [];
  return plan.operators.map((op, i) => ({
    component: op.kind,
    location: LOCATION[op.kind],
    operation: op.description,
    metadataUsed: plan.source === 'table' ? ['snapshot', 'manifest'] : plan.source === 'lake-catalog' ? ['catalog'] : [],
    metrics: { ...result.trace.operators[i].counters },
  }));
}

/** I22: el conjunto y el orden de ids del plan son los de la traza. */
export function planMatchesTrace(plan: Plan, result: QueryResult): boolean {
  return result.status === 'ok' && result.trace.operators.length === plan.operators.length && result.trace.operators.every((o, i) => o.id === plan.operators[i].id && o.kind === plan.operators[i].kind);
}
