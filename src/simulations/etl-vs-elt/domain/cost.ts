import type { Trace } from './types';

/**
 * Modelo económico ilustrativo. Trabaja en «unidades de costo» (uc) definidas por el usuario: NO son precios
 * de ningún proveedor. Todos los resultados se derivan de estos parámetros y de la traza del escenario.
 */
export interface CostParams {
  /** Registros de origen por ejecución. */
  volume: number;
  /** uc por cada 1.000 registros que cruzan la red hacia el motor externo o hacia el destino. */
  transfer: number;
  /** uc por cada 1.000 registros-operación en el motor de transformación externo. */
  engineCompute: number;
  /** uc por cada 1.000 registros-operación dentro del destino analítico. */
  destinationCompute: number;
  /** uc por cada 1.000 registros almacenados y mes. */
  storage: number;
  /** Veces al mes que cambia una regla y hay que reprocesar el histórico. */
  reprocessings: number;
  /** Meses de histórico que se reprocesan. */
  historyMonths: number;
}

export const COST_DEFAULTS: CostParams = { volume: 100000, transfer: 2, engineCompute: 1, destinationCompute: 1, storage: 0.5, reprocessings: 1, historyMonths: 3 };
export const COST_LIMITS: Record<keyof CostParams, readonly [number, number]> = {
  volume: [1000, 10000000], transfer: [0, 20], engineCompute: [0, 20], destinationCompute: [0, 20], storage: [0, 20], reprocessings: [0, 30], historyMonths: [1, 36],
};

export function sanitizeCost(input: unknown): CostParams {
  const p = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const out = { ...COST_DEFAULTS };
  for (const key of Object.keys(COST_DEFAULTS) as (keyof CostParams)[]) {
    const v = p[key];
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = Math.min(COST_LIMITS[key][1], Math.max(COST_LIMITS[key][0], v));
  }
  return out;
}

export interface CostBreakdown {
  /** Fracciones medidas en la traza (por registro adquirido). */
  ratios: { toEngine: number; toDestination: number; engineOps: number; destinationOps: number; stored: number; reExtract: boolean };
  transfer: number; compute: number; storage: number; reprocess: number; total: number;
}

/** Costo mensual de una ejecución diaria de la estrategia, en uc. Escala la traza al volumen indicado. */
export function costOf(trace: Trace, params: CostParams): CostBreakdown {
  const p = sanitizeCost(params);
  const last = trace.states[trace.states.length - 1];
  const acquired = Math.max(1, last.records.length);
  // Registros-operación: registros de entrada de cada operación de transformación o validación ejecutada.
  const work = (inDestination: boolean) => trace.ops
    .filter((op) => (op.phase === 'T' || op.phase === 'V') && op.status !== 'skipped' && op.inDestination === inDestination)
    .reduce((n, op) => n + op.inputCount, 0) / acquired;
  const ratios = {
    toEngine: last.transferred.toEngine / acquired,
    toDestination: last.transferred.toDestination / acquired,
    engineOps: work(false), destinationOps: work(true),
    stored: (last.target.length + (last.landing.persistent ? last.landing.rows : 0)) / acquired,
    // Sin copia persistente de los datos originales, reprocesar exige volver a extraer de las fuentes.
    reExtract: !(last.landing.persistent && last.landing.rows > 0),
  };
  const k = p.volume / 1000;
  const days = 30;
  const transfer = k * (ratios.toEngine + ratios.toDestination) * p.transfer * days;
  const compute = k * (ratios.engineOps * p.engineCompute + ratios.destinationOps * p.destinationCompute) * days;
  const storage = k * ratios.stored * days * p.storage;
  const perReprocess = k * days * p.historyMonths * (
    ratios.engineOps * p.engineCompute + ratios.destinationOps * p.destinationCompute
    + (ratios.reExtract ? (ratios.toEngine + ratios.toDestination) * p.transfer : (trace.strategy === 'etl' ? ratios.toDestination * p.transfer : 0)));
  const reprocess = perReprocess * p.reprocessings;
  const round = (n: number) => Math.round(n * 100) / 100;
  return { ratios, transfer: round(transfer), compute: round(compute), storage: round(storage), reprocess: round(reprocess), total: round(transfer + compute + storage + reprocess) };
}
