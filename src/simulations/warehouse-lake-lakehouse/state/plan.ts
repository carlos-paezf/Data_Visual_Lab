import type { ExecTrace, OperatorKind, ParamValue, Plan, PlanOperator, Query, Run } from '../domain';
import { OPTIMIZATIONS_ALL, Q_BY_CITY, Q_TOTAL, renderPlanJson, renderSql, resolveOptimizations, S2_QUERY } from '../domain';
import { S2_OPTIMIZATIONS } from '../integration/scenarios-run';
import { asText, filesOf, totalsOf, type QueryRecord } from './runs';

/** Consulta tipada que ejecutó el registro (el escenario las fija: Q-S2, ventas totales o ventas por ciudad). */
export function queryObjectOf(run: Run, q: QueryRecord): Query {
  if (run.scenarioId === 'S2-read') return S2_QUERY;
  // Capítulo 16: la ejecución del laboratorio guarda la consulta tipada que generó el dominio (`labQuery`).
  if (run.scenarioId === 'E16-lab' && run.params['query']) return run.params['query'] as unknown as Query;
  return q.operators.some((o) => o.kind === 'Join') ? Q_BY_CITY : Q_TOTAL;
}

/** SQL genérico ilustrativo, generado por `renderSql` desde el objeto `Query` (K4). */
export const sqlOf = (run: Run, q: QueryRecord): string => renderSql(queryObjectOf(run, q));

/**
 * JSON del plan generado por `renderPlanJson` a partir de un `Plan` reconstruido con los operadores de la ejecución. Con la consulta
 * terminada lleva los contadores de la traza (mismos ids, I22); antes de terminar el plan no tiene contadores (A4).
 */
export function planJsonOf(run: Run, q: QueryRecord, complete: boolean): string {
  const p = run.params;
  const requested = run.scenarioId === 'S2-read'
    ? { ...S2_OPTIMIZATIONS[asText(p['optimization']) as keyof typeof S2_OPTIMIZATIONS], statsPolicy: (p['statsPolicy'] === 'trust-stale' ? 'trust-stale' : 'safe') as 'safe' | 'trust-stale' }
    : run.scenarioId === 'E16-lab' && p['optimizations'] ? { ...OPTIMIZATIONS_ALL, ...(p['optimizations'] as unknown as Partial<typeof OPTIMIZATIONS_ALL>) }
    : OPTIMIZATIONS_ALL;
  const format = run.scenarioId === 'S2-read' || run.scenarioId === 'E16-lab' ? (asText(p['format']) as Parameters<typeof resolveOptimizations>[1]) : run.profile === 'warehouse' ? 'segment' : 'parquet';
  const { effective, ignored } = resolveOptimizations(run.profile, format, requested);
  const operators: PlanOperator[] = q.operators.map((o) => ({ id: o.id, kind: o.kind as OperatorKind, description: o.description, params: o.params as Record<string, ParamValue> }));
  const plan: Plan = { profile: run.profile, source: run.profile === 'lake' ? 'lake-listing' : 'table', query: queryObjectOf(run, q), requested, effective, ignored, operators };
  const trace: ExecTrace | undefined = complete
    ? { operators: q.operators.map((o) => ({ id: o.traceId, kind: o.kind as OperatorKind, counters: o.counters })), totals: totalsOf(q.operators), files: filesOf(q) }
    : undefined;
  return renderPlanJson(plan, trace);
}
