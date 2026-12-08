import { buildLineage, contributorsOf, nodeId } from './lineage';
import { cityRowsOf } from './gold';
import { publishedOf } from './versions';
import type { LakeState, Metric, PipelineRun, ProductId } from './types';

/**
 * Observabilidad derivada del estado. Las métricas de resultado de una ejecución fallida o bloqueada son `null` con
 * motivo, nunca 0: un 0 se leería como «no hubo ventas» cuando en realidad no hubo resultado.
 *
 * Regla (N6): ningún indicador no disponible puede ser 0. Un 0 solo se devuelve cuando el dato EXISTE y vale 0. Decisión por campo de `RunMetrics`:
 *  - `received`, `persisted`: existen en cuanto la ingestión se ejecutó (hay versión de Bronze), aunque la ejecución falle después (error técnico,
 *    escritura de Silver, publicación): son conteos de las operaciones de ingestión. Si la ejecución falló ANTES de la ingestión (petición o
 *    configuración inválida, `bronzeVersion === null`) no se procesó ninguna entrega: `null` con motivo. Sin entregas en una ejecución que sí
 *    ingirió (reanudación, incremental vacío) el 0 es un dato real.
 *  - `evaluated`, `accepted`, `rejected`, `duplicates`, `goldRows`, `goldTotal`, `goldAverage`, `coverage`: resultado de la ejecución; `null` si
 *    falló, se bloqueó o quedó pendiente de revisión, y `null` con motivo si no hay versión de Silver o de Gold.
 *  - `gatesBlocked`: `null` si la ejecución falló (los gates pudieron no evaluarse todos); en el resto, el conteo (0 es real: ningún gate bloqueó).
 *  - `checkpoints`: es un hecho registrado de la ejecución (cuántos checkpoints dejó), también en una ejecución fallida: 0 es real.
 *  - `crossBatchDuplicates`: evidencia de estado del Silver que usó la ejecución; `null` si falló (no hay resultado que la respalde).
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
  // La ingestión se ejecutó si la ejecución llegó a fijar la versión de Bronze; una configuración inválida falla antes y no recibe nada.
  const ingestRan = run.bronzeVersion !== null;
  const beforeIngest: Metric = { value: null, reason: `Ejecución ${run.runId} ${run.outcome} antes de la ingestión: no se procesó ninguna entrega` };
  const noResult = run.outcome === 'failed' || run.outcome === 'blocked' || run.outcome === 'review-required';
  const why = `Ejecución ${run.runId} ${run.outcome}: no produjo un resultado publicable`;
  const result = <T extends Metric>(f: () => T): Metric => (noResult ? { value: null, reason: why } : f());
  const sv = run.silverVersion !== null ? state.silverVersions.find((s) => s.version === run.silverVersion) : undefined;
  const cityVersion = run.goldVersions.ventas_por_ciudad;
  const city = cityVersion !== undefined ? state.goldVersions.find((g) => g.productId === 'ventas_por_ciudad' && g.version === cityVersion) : undefined;
  const silverMetric = (f: (s: NonNullable<typeof sv>) => number): Metric => result(() => (sv ? ok(f(sv)) : ok(null, 'Sin versión de Silver')));
  return {
    received: ingestRan ? ok(sum('received')) : beforeIngest, persisted: ingestRan ? ok(sum('persisted')) : beforeIngest,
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

/**
 * Indicadores del lago. Los conteos (`bronzeRows`, `receipts`, `versions`, `failedRuns`, `retries`, `checkpoints`, …) son hechos registrados en el
 * estado: 0 es un valor real («no hay ninguno»), no una ausencia. Los que dependen de una publicación vigente (`publicationAgeMinutes`,
 * `lineageAvailable`) son `Metric` y valen `null` con motivo si no existe.
 */
export interface LakeMetrics {
  readonly bronzeRows: number;
  readonly receipts: number;
  readonly duplicateDeliveries: number;
  readonly versions: { readonly bronze: number; readonly silver: number; readonly gold: number };
  readonly publishedProducts: number;
  /** R2-09: productos CON publicación vigente cuya cobertura declarada es incompleta (fuentes o registros). */
  readonly incompleteProducts: number;
  /** R2-09: productos SIN publicación vigente (lo que antes contaba `incompleteProducts`). */
  readonly unpublishedProducts: number;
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
    // N5: fila de ciudad de cada registro (la primera que lo contiene) y, por ciudad, los registros de Bronze con camino confirmado (una sola consulta de linaje por ciudad).
    const cityOf = new Map<string, string>();
    for (const r of cityRowsOf(pub)) for (const rid of r.contributingRecordIds) if (!cityOf.has(rid)) cityOf.set(rid, r.city);
    const reachable = new Map<string, Set<string>>();
    const bronzeOf = (city: string): Set<string> => {
      let s = reachable.get(city);
      if (!s) {
        s = new Set();
        for (const n of contributorsOf(g, nodeId.goldCity(pub.productId, pub.version, city), { confirmedOnly: true })) {
          if (n.kind === 'bronze-record') s.add(n.label.slice(0, n.label.lastIndexOf(' (')));
        }
        reachable.set(city, s);
      }
      return s;
    };
    const linked = ids.filter((rid) => { const city = cityOf.get(rid); return city !== undefined && bronzeOf(city).has(rid); }).length;
    lineage = ids.length ? { value: linked / ids.length } : { value: null, reason: 'Sin registros contribuyentes' };
  }
  return {
    bronzeRows: state.bronze.length, receipts: state.receipts.length, duplicateDeliveries: state.receipts.filter((r) => r.outcome === 'duplicate-delivery').length,
    versions: { bronze: state.bronzeVersions.length, silver: state.silverVersions.length, gold: state.goldVersions.length },
    publishedProducts: Object.values(state.published).filter((v) => v !== null).length,
    incompleteProducts: (Object.keys(state.published) as ProductId[]).filter((p) => publishedOf(state, p)?.completeness?.complete === false).length,
    unpublishedProducts: Object.values(state.published).filter((v) => v === null).length,
    failedRuns: state.runs.filter((r) => r.outcome === 'failed').length, retries: state.runs.filter((r) => r.kind === 'retry').length, checkpoints: state.checkpoints.length,
    publicationAgeMinutes: pub && pub.manifest.publishedAt !== null ? { value: state.clock - pub.manifest.publishedAt, reason: 'Estimación pedagógica en minutos simulados' } : { value: null, reason: 'Sin publicación vigente' },
    lineageAvailable: lineage,
  };
}
