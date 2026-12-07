import { describe, expect, it } from 'vitest';
import { baseCatalog } from '../src/simulations/integration-vs-federation/domain/catalog';
import { compareCosts, DEFAULT_PRICES, sanitizeHorizon, sanitizePrices, type Horizon, type UnitPrices } from '../src/simulations/integration-vs-federation/domain/costs';
import { DEFAULT_COST } from '../src/simulations/integration-vs-federation/domain/execute';

// Gate F5: el dominio de costos sanea sus entradas (antes solo lo hacía la interfaz).
describe('compareCosts sanea horizonte y precios', () => {
  const good: Horizon = { queries: 100, syncs: 4, hours: 24, cacheHitRate: 0.5 };

  it('sanitizeHorizon acota, redondea y descarta valores no finitos', () => {
    expect(sanitizeHorizon({ queries: -5, syncs: 2.6, hours: Infinity, cacheHitRate: 1.5 })).toEqual({ queries: 0, syncs: 3, hours: 0, cacheHitRate: 1 });
    expect(sanitizeHorizon({ queries: NaN, cacheHitRate: -0.2 } as Partial<Horizon>)).toEqual({ queries: 0, syncs: 0, hours: 0, cacheHitRate: 0 });
    expect(sanitizeHorizon(null)).toEqual({ queries: 0, syncs: 0, hours: 0, cacheHitRate: 0 });
    expect(sanitizeHorizon({ queries: 1e15 }).queries).toBe(1e9);
  });

  it('sanitizePrices devuelve el precio por omisión ante negativos o no numéricos', () => {
    expect(sanitizePrices({ perMB: -1, perRequest: NaN, perKRows: 'x' as unknown as number, perMBHour: 3 })).toEqual({ ...DEFAULT_PRICES, perMBHour: 3 });
    expect(sanitizePrices(undefined)).toEqual(DEFAULT_PRICES);
  });

  it('con entradas hostiles no hay NaN ni costos negativos', () => {
    const hostile = [
      { queries: NaN, syncs: -1, hours: -Infinity, cacheHitRate: 7 },
      { queries: Infinity, syncs: Infinity, hours: Infinity, cacheHitRate: NaN },
    ] as Horizon[];
    const prices = { perMB: -10, perRequest: Infinity, perKRows: NaN, perMBHour: -0 } as UnitPrices;
    for (const h of hostile) {
      const r = compareCosts(baseCatalog(), DEFAULT_COST, h, prices);
      for (const b of [r.integration, r.federation]) {
        for (const v of Object.values(b)) if (typeof v === 'number') { expect(Number.isFinite(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(0); }
      }
    }
  });

  it('las entradas válidas no cambian el resultado', () => {
    expect(compareCosts(baseCatalog(), DEFAULT_COST, good)).toEqual(compareCosts(baseCatalog(), DEFAULT_COST, sanitizeHorizon(good), sanitizePrices(DEFAULT_PRICES)));
  });
});
