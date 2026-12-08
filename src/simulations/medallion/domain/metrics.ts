import { buildLineage, contributorsOf, nodeId } from './lineage';
import { cityRowsOf } from './gold';
import { publishedOf } from './versions';
import type { LakeState, Metric, PipelineRun } from './types';

/**
 * Observabilidad derivada del estado. Las métricas de resultado de una ejecución fallida o bloqueada son `null` con
 * motivo, nunca 0: un 0 se leería como «no hubo ventas» cuando en realidad no hubo resultado.
 */

export interface RunMetrics {
  readonly received: Metric;
  readonly persisted: Metric;
  readonly evaluated: Metric;
  readonly accepted: Metric;
  readonly rejected: Metric;
  readonly duplicates: Metric;
  readonly goldRows: Metric;
  readonly goldTotal: Metric;
  readonly goldAverage: Metric;
  readonly coverage: Metric;
  readonly gatesBlocked: Metric;
  readonly checkpoints: Metric;
  /** VB-13: registros del delta repetidos contra la base en APPEND (advertencia; no altera el resultado). 0 = sin evidencia. */
  readonly crossBatchDuplicates: Metric;
}

const ok = (value: number | null, reason?: string): Metric => (value === null ? { value, reason: reason ?? 'no calculable' } : { value });

export function runMetrics(state: LakeState, run: PipelineRun): RunMetrics {
  const ingest = run.operations.filter((o) => o.kind === 'ingest-event');
  const sum = (k: 'received' | 'persisted') => ingest.reduce((t, o) => t + (o.effect.counters[k] ?? 0), 0);
  const noResult = run.outcome === 'failed' || run.outcome === 'blocked' || run.outcome === 'review-required';
  const why = `Ejecución ${run.runId} ${run.outcome}: no produjo un resultado publicable`;
  const result = <T extends Metric>(f: () => T): Metric => (noResult ? { value: null, reason: why } : f());
  const sv = run.silverVersion !== null ? state.silverVersions.find((s) => s.version === run.silverVersion) : undefined;
  const cityVersion = run.goldVersions.ventas_por_ciudad;
  const city = cityVersion !== undefined ? state.goldVersions.find((g) => g.productId === 'ventas_por_ciudad' && g.version === cityVersion) : undefined;
  const silverMetric = (f: (s: NonNullable<typeof sv>) => number): Metric => result(() => (sv ? ok(f(sv)) : ok(null, 'Sin versión de Silver')));
  return {
    received: ok(sum('received')), persisted: ok(sum('persisted')),
    evaluated: silverMetric((s) => s.originals), accepted: silverMetric((s) => s.rows.length),
    rejected: silverMetric((s) => s.quarantine.filter((q) => q.category === 'rejected').length),
    duplicates: silverMetric((s) => s.quarantine.filter((q) => q.category === 'duplicate-excess').length),
    goldRows: result(() => (city ? ok(cityRowsOf(city).length) : ok(null, 'Sin versión de Gold'))),
    goldTotal: result(() => ok(city?.summary?.total ?? null, 'Sin transacciones: total no calculable')),
    goldAverage: result(() => ok(city?.summary?.average ?? null, 'Promedio no calculable: sin transacciones')),
    coverage: result(() => ok(city?.coverage ?? null, 'Cobertura no calculable')),
    gatesBlocked: run.outcome === 'failed' ? { value: null, reason: why } : ok(run.gates.filter((g) => g.decision === 'blocked' || g.decision === 'review-required').length),
    checkpoints: ok(run.checkpoints.length),
    crossBatchDuplicates: run.outcome === 'failed' ? { value: null, reason: why } : ok(run.incidents.filter((i) => i.code === 'cross-batch-business-duplicate').reduce((t, i) => t + (i.crossBatchDuplicates?.length ?? 0), 0)),
  };
}

export interface LakeMetrics {
  readonly bronzeRows: number;
  readonly receipts: number;
  readonly duplicateDeliveries: number;
  readonly versions: { readonly bronze: number; readonly silver: number; readonly gold: number };
  readonly publishedProducts: number;
  readonly incompleteProducts: number;
  readonly failedRuns: number;
  readonly retries: number;
  readonly checkpoints: number;
  /** Antigüedad de la publicación vigente en minutos simulados (estimada); `null` si no hay publicación. */
  readonly publicationAgeMinutes: Metric;
  /** Proporción de registros contribuyentes de la publicación vigente con camino confirmado hasta Bronze. */
  readonly lineageAvailable: Metric;
}

export function lakeMetrics(state: LakeState): LakeMetrics {
  const pub = publishedOf(state, 'ventas_por_ciudad');
  let lineage: Metric = { value: null, reason: 'Sin publicación vigente' };
  if (pub) {
    const g = buildLineage(state);
    const ids = pub.manifest.contributingRecordIds;
    const linked = ids.filter((rid) => {
      const row = cityRowsOf(pub).find((r) => r.contributingRecordIds.includes(rid));
      return row ? contributorsOf(g, nodeId.goldCity(pub.productId, pub.version, row.city), { confirmedOnly: true }).some((n) => n.kind === 'bronze-record' && n.label.startsWith(`${rid} `)) : false;
    }).length;
    lineage = ids.length ? { value: linked / ids.length } : { value: null, reason: 'Sin registros contribuyentes' };
  }
  return {
    bronzeRows: state.bronze.length, receipts: state.receipts.length, duplicateDeliveries: state.receipts.filter((r) => r.outcome === 'duplicate-delivery').length,
    versions: { bronze: state.bronzeVersions.length, silver: state.silverVersions.length, gold: state.goldVersions.length },
    publishedProducts: Object.values(state.published).filter((v) => v !== null).length,
    incompleteProducts: Object.values(state.published).filter((v) => v === null).length,
    failedRuns: state.runs.filter((r) => r.outcome === 'failed').length, retries: state.runs.filter((r) => r.kind === 'retry').length, checkpoints: state.checkpoints.length,
    publicationAgeMinutes: pub && pub.manifest.publishedAt !== null ? { value: state.clock - pub.manifest.publishedAt, reason: 'Estimación pedagógica en minutos simulados' } : { value: null, reason: 'Sin publicación vigente' },
    lineageAvailable: lineage,
  };
}
