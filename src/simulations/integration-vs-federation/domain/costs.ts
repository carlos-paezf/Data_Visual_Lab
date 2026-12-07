import { salesByCity } from './catalog';
import { run } from './execute';
import { NO_PUSHDOWN, plan, type PlanConfig } from './planner';
import type { Catalog, CostModel, PushdownConfig, Query } from './types';

/**
 * Costos en UNIDADES ILUSTRATIVAS configurables (no son tarifas de ningún proveedor).
 * Los volúmenes (bytes, filas, solicitudes) salen de ejecuciones reales del motor; los precios unitarios son supuestos.
 */
export interface UnitPrices {
  /** Por MB transferido. */
  perMB: number;
  /** Por solicitud a una fuente (Scan en origen). */
  perRequest: number;
  /** Por 1.000 filas procesadas en el motor o el DWH. */
  perKRows: number;
  /** Por MB almacenado y por hora (DWH o caché). */
  perMBHour: number;
}

export const DEFAULT_PRICES: UnitPrices = { perMB: 2, perRequest: 0.1, perKRows: 0.5, perMBHour: 0.05 };

export interface Horizon {
  /** Consultas en el horizonte. */
  queries: number;
  /** Sincronizaciones del DWH en el horizonte. */
  syncs: number;
  /** Horas del horizonte (almacenamiento). */
  hours: number;
  /** Fracción de consultas federadas servidas desde caché (0–1). */
  cacheHitRate: number;
}

export interface CostBreakdown { label: string; update: number; transfer: number; storage: number; requests: number; processing: number; total: number }

const MB = 1_000_000;
const r2 = (x: number) => Math.round(x * 100) / 100;

const MAX_COUNT = 1e9;
const finite = (x: unknown, fallback: number): number => (typeof x === 'number' && Number.isFinite(x) ? x : fallback);
const count = (x: unknown, fallback: number): number => Math.min(MAX_COUNT, Math.max(0, Math.round(finite(x, fallback))));

/** Horizonte saneado: conteos enteros no negativos y acotados; tasa de caché entre 0 y 1. Nunca lanza. */
export function sanitizeHorizon(h: Partial<Horizon> | null | undefined): Horizon {
  const x = h ?? {};
  return { queries: count(x.queries, 0), syncs: count(x.syncs, 0), hours: count(x.hours, 0), cacheHitRate: Math.min(1, Math.max(0, finite(x.cacheHitRate, 0))) };
}

/** Precios saneados: números finitos no negativos; un valor inválido vuelve al precio por omisión. */
export function sanitizePrices(p: Partial<UnitPrices> | null | undefined): UnitPrices {
  const x = p ?? {};
  const k = (key: keyof UnitPrices) => { const v = finite(x[key], DEFAULT_PRICES[key]); return v < 0 ? DEFAULT_PRICES[key] : Math.min(v, 1e6); };
  return { perMB: k('perMB'), perRequest: k('perRequest'), perKRows: k('perKRows'), perMBHour: k('perMBHour') };
}

/**
 * Compara integración y federación en un horizonte de varias consultas, a partir de una ejecución de cada una.
 * Sanea el horizonte y los precios (gate F5): una entrada fuera de rango nunca produce NaN ni costos negativos.
 */
export function compareCosts(catalog: Catalog, cost: CostModel, hIn: Horizon, pricesIn: UnitPrices = DEFAULT_PRICES, q: Query = salesByCity(), pushdown: PushdownConfig = NO_PUSHDOWN): { integration: CostBreakdown; federation: CostBreakdown; assumptions: string[] } {
  const h = sanitizeHorizon(hIn);
  const prices = sanitizePrices(pricesIn);
  const cfg = (strategy: PlanConfig['strategy']): PlanConfig => ({ strategy, pushdown });
  const integ = run(plan(catalog, q, cfg('integration')), { catalog, queryAt: 0, syncAt: 0, cost });
  const fed = run(plan(catalog, q, cfg('federation')), { catalog, queryAt: 0, syncAt: 0, cost });
  const rowsProcessed = (r: typeof integ, phase: 'load' | 'query') => r.steps.filter((s) => s.node.phase === phase && s.node.location !== 'source' && s.node.location !== 'network').reduce((a, s) => a + s.input.reduce((b, x) => b + x.rows.length, 0), 0);
  const sourceRequests = (r: typeof integ, phase: 'load' | 'query') => r.steps.filter((s) => s.node.phase === phase && s.node.op === 'scan' && s.node.location === 'source').length;
  const storedBytes = integ.steps.filter((s) => s.node.op === 'materialize').reduce((a, s) => a + s.output.rows.length * 100, 0);

  const iUpdate = h.syncs * (sourceRequests(integ, 'load') * prices.perRequest + (rowsProcessed(integ, 'load') / 1000) * prices.perKRows);
  const iTransfer = h.syncs * (integ.metrics.observed.loadBytes / MB) * prices.perMB;
  const iStorage = (storedBytes / MB) * h.hours * prices.perMBHour;
  const iProcessing = h.queries * (rowsProcessed(integ, 'query') / 1000) * prices.perKRows;
  const integration: CostBreakdown = { label: 'Integración física', update: r2(iUpdate), transfer: r2(iTransfer), storage: r2(iStorage), requests: 0, processing: r2(iProcessing), total: r2(iUpdate + iTransfer + iStorage + iProcessing) };

  const misses = h.queries * (1 - Math.min(1, Math.max(0, h.cacheHitRate)));
  const resultBytes = fed.result.rows.length * 100;
  const fRequests = misses * sourceRequests(fed, 'query') * prices.perRequest;
  const fTransfer = misses * (fed.metrics.observed.queryBytes / MB) * prices.perMB;
  const fProcessing = misses * (rowsProcessed(fed, 'query') / 1000) * prices.perKRows;
  const fStorage = h.cacheHitRate > 0 ? (resultBytes / MB) * h.hours * prices.perMBHour : 0;
  const federation: CostBreakdown = { label: 'Federación', update: 0, transfer: r2(fTransfer), storage: r2(fStorage), requests: r2(fRequests), processing: r2(fProcessing), total: r2(fRequests + fTransfer + fProcessing + fStorage) };

  return {
    integration, federation,
    assumptions: [
      'Precios unitarios ilustrativos y configurables; no son tarifas reales.',
      'Bytes, filas y solicitudes por consulta y por carga salen de una ejecución del motor con el escenario elegido.',
      'Almacenamiento estimado con 100 B por fila materializada.',
      'Cada sincronización vuelve a extraer todo (sin carga incremental).',
    ],
  };
}
