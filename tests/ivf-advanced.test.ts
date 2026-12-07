import { describe, expect, it } from 'vitest';
import { simulateCache, simulateMaterialization } from '../src/simulations/integration-vs-federation/domain/cache';
import { baseCatalog, salesByCity, T007_EVENT } from '../src/simulations/integration-vs-federation/domain/catalog';
import { compareCosts } from '../src/simulations/integration-vs-federation/domain/costs';
import { DEFAULT_COST, run } from '../src/simulations/integration-vs-federation/domain/execute';
import { FRESHNESS_VARIANTS, runFreshness } from '../src/simulations/integration-vs-federation/domain/freshness';
import { INCIDENTS, incidentById, LATENCY_BUDGET_MS, runIncident } from '../src/simulations/integration-vs-federation/domain/incidents';
import { lineageOf } from '../src/simulations/integration-vs-federation/domain/lineage';
import { FULL_PUSHDOWN, NO_PUSHDOWN, plan } from '../src/simulations/integration-vs-federation/domain/planner';
import { referenceResult } from '../src/simulations/integration-vs-federation/domain/reference';
import { authorize, exposureOf, secureExecute, type Principal } from '../src/simulations/integration-vs-federation/domain/security';
import type { Catalog, RunContext } from '../src/simulations/integration-vs-federation/domain/types';

const ctx = (catalog: Catalog, over: Partial<RunContext> = {}): RunContext => ({ catalog, queryAt: 0, syncAt: 0, cost: DEFAULT_COST, ...over });
const ANA: Principal = { id: 'u1', role: 'analista', name: 'Analista' };
const ADMIN: Principal = { id: 'u0', role: 'administrador', name: 'Admin' };
const GESTOR: Principal = { id: 'u2', role: 'gestor-bogota', name: 'Gestor Bogotá' };

describe('vigencia y consistencia (§15)', () => {
  const v = Object.fromEntries(FRESHNESS_VARIANTS.map((x) => [x.id, runFreshness(x).report]));
  it('cifras por variante y causa: las versiones leídas', () => {
    expect(v['copia-vieja'].total).toEqual({ transacciones: 6, ventas: 400_000 });
    expect(v['copia-vieja'].reads.find((r) => r.table === 'ecommerce.orders')).toMatchObject({ versionRead: 1, versionCurrent: 2, stale: true, ageMs: 120_000, readAt: 0 });
    expect(v.federada.total).toEqual({ transacciones: 7, ventas: 460_000 });
    expect(v.sincronizada.total).toEqual({ transacciones: 7, ventas: 460_000 });
    expect(v.simultanea.total).toEqual({ transacciones: 8, ventas: 490_000 });
    expect(v.desfasada.total).toEqual({ transacciones: 7, ventas: 460_000 });
    expect(v.desfasada.reads.find((r) => r.table === 'erp.facturas')!.stale).toBe(true);
    expect(v.replica.total).toEqual({ transacciones: 6, ventas: 400_000 });
  });
  it('lecturas en instantes distintos: combinación que nunca existió; sin coordinación no hay instantánea garantizada', () => {
    expect(v['versiones-distintas'].total).toEqual({ transacciones: 7, ventas: 430_000 });
    expect(v['versiones-distintas'].consistentSnapshot).toBe(false);
    expect(v.consistente.consistentSnapshot).toBe(true);
    expect(v['sin-coordinacion'].consistentSnapshot).toBe(false);
    expect(v['sin-coordinacion'].note).toMatch(/instantes distintos/);
  });
});

describe('caché y materialización (§16)', () => {
  const catalog = baseCatalog([T007_EVENT]);
  const cfg = { strategy: 'federation' as const, pushdown: NO_PUSHDOWN };
  it('18: TTL con reloj simulado: fallo, acierto, acierto desactualizado, expiración; con invalidación no se sirve lo viejo', () => {
    const reqs = [0, 30_000, 70_000, 130_000].map((at) => ({ at, principal: ANA }));
    const ttl = simulateCache(catalog, salesByCity(), cfg, { policy: 'ttl', ttlMs: 100_000, hitMs: 1 }, DEFAULT_COST, reqs);
    expect(ttl.events.map((e) => e.outcome)).toEqual(['fallo', 'acierto', 'acierto desactualizado', 'expirada']);
    expect(ttl.events[2].total).toEqual({ transacciones: 6, ventas: 400_000 });
    expect(ttl.events[3].total).toEqual({ transacciones: 7, ventas: 460_000 });
    const inv = simulateCache(catalog, salesByCity(), cfg, { policy: 'ttl-invalidate', ttlMs: 100_000, hitMs: 1 }, DEFAULT_COST, reqs);
    expect(inv.events.map((e) => e.outcome)).toEqual(['fallo', 'acierto', 'invalidada', 'acierto']);
    expect(inv.staleServed).toBe(0);
    expect(ttl.totalBytes).toBeLessThan(simulateCache(catalog, salesByCity(), cfg, { policy: 'none', ttlMs: 0, hitMs: 1 }, DEFAULT_COST, reqs).totalBytes);
  });
  it('23: la caché no sirve un resultado a otro contexto de autorización ni tras una revocación', () => {
    const sim = simulateCache(catalog, salesByCity(), cfg, { policy: 'ttl', ttlMs: 1_000_000, hitMs: 1 }, DEFAULT_COST, [
      { at: 0, principal: ADMIN }, { at: 10, principal: GESTOR }, { at: 20, principal: { ...ANA, revokedAt: 15 } },
    ]);
    expect(sim.events.map((e) => e.outcome)).toEqual(['fallo', 'fallo', 'denegada']);
    expect(sim.events[1].total).toEqual({ transacciones: 2, ventas: 175_000 });
  });
  it('materialización completa, parcial y ninguna', () => {
    const q = [30_000, 90_000];
    const none = simulateMaterialization(catalog, salesByCity(), 'ninguna', [0], q, DEFAULT_COST);
    const full = simulateMaterialization(catalog, salesByCity(), 'completa', [0], q, DEFAULT_COST);
    const part = simulateMaterialization(catalog, salesByCity(), 'parcial', [0], q, DEFAULT_COST);
    expect(none[1].total.ventas).toBe(460_000);
    expect(full[1]).toMatchObject({ queryBytes: 0, stale: true, total: { transacciones: 6, ventas: 400_000 } });
    expect(part[1].queryBytes).toBeGreaterThan(0);
    expect(part[1].queryBytes).toBeLessThan(none[1].queryBytes);
    expect(full[0].stale).toBe(false);
  });
});

describe('seguridad (§20)', () => {
  const catalog = baseCatalog();
  it('22: agregados autorizados para el analista; datos personales individuales, no', () => {
    expect(authorize(ANA, { kind: 'aggregate', query: salesByCity() }, 0).allowed).toBe(true);
    const detail = authorize(ANA, { kind: 'detail', source: 'crm', table: 'customers', columns: ['customer_id', 'name', 'email'] }, 0);
    expect(detail.allowed).toBe(false);
    expect(detail.reasons.join()).toMatch(/agregadas/);
    const aud = secureExecute(catalog, { id: 'a', role: 'auditoria', name: 'Aud' }, { kind: 'detail', source: 'crm', table: 'customers', columns: ['customer_id', 'email'] }, { strategy: 'federation', pushdown: NO_PUSHDOWN }, { queryAt: 0, syncAt: 0, cost: DEFAULT_COST });
    expect(aud.detail!.rows[0].email).toBe('a***@ejemplo.test');
    expect(aud.audit.allowed).toBe(true);
  });
  it('filtro por fila del gestor: se aplica con y sin delegación, en integración y federación', () => {
    for (const strategy of ['integration', 'federation'] as const) for (const pushdown of [NO_PUSHDOWN, FULL_PUSHDOWN]) {
      const out = secureExecute(catalog, GESTOR, { kind: 'aggregate', query: salesByCity() }, { strategy, pushdown }, { queryAt: 0, syncAt: 0, cost: DEFAULT_COST });
      expect(out.run!.result.rows).toEqual([{ city: 'Bogotá', transacciones: 2, ventas: 175_000 }]);
      expect(new Map(out.run!.result.rows.map((r) => [r.city, { transacciones: r.transacciones, ventas: r.ventas }]))).toEqual(referenceResult(catalog, out.decision.query!, 0));
    }
  });
  it('el motor federado expone datos personales sin minimización; con proyección, no', () => {
    const noMin = run(plan(catalog, salesByCity(), { strategy: 'federation', pushdown: NO_PUSHDOWN }), ctx(catalog));
    const min = run(plan(catalog, salesByCity(), { strategy: 'federation', pushdown: { ...NO_PUSHDOWN, projection: true } }), ctx(catalog));
    expect(exposureOf(noMin).length).toBeGreaterThan(0);
    expect(exposureOf(min)).toEqual([]);
  });
});

describe('linaje (§21)', () => {
  it('30: Bogotá 175.000 ← T001, T003 y C01; la celda se reconstruye y las tres clases de linaje están presentes', () => {
    const catalog = baseCatalog();
    for (const strategy of ['integration', 'federation'] as const) {
      const r = run(plan(catalog, salesByCity(), { strategy, pushdown: FULL_PUSHDOWN }), ctx(catalog));
      const l = lineageOf(catalog, salesByCity(), r, 'Bogotá');
      expect(l.provenance.map((c) => c.key).sort()).toEqual(['T001', 'T003']);
      expect(l.dimensionRows.map((d) => d.key)).toEqual(['C01']);
      expect(l.reconstructs).toBe(true);
      expect(l.execution.some((e) => e.op === 'join')).toBe(true);
      expect(l.versions.map((x) => x.table).sort()).toEqual(['crm.customers', 'ecommerce.orders']);
      const unmatched = lineageOf(catalog, salesByCity(), r, 'Sin correspondencia');
      expect(unmatched.provenance).toEqual([expect.objectContaining({ key: 'T005', customer: 'C99', dimKey: null })]);
    }
  });
  it('un cambio de versión del CRM cambia la agrupación y el linaje conserva la versión', () => {
    const moved = baseCatalog([{ at: 10, source: 'crm', table: 'customers', note: 'C02 se muda a Bogotá', update: [{ customer_id: 'C02', city: 'Bogotá', name: 'Luis Gil', email: 'luis@ejemplo.test' }] }]);
    const r = run(plan(moved, salesByCity(), { strategy: 'federation', pushdown: NO_PUSHDOWN }), ctx(moved, { queryAt: 20 }));
    const l = lineageOf(moved, salesByCity(), r, 'Bogotá');
    expect(l.provenance.map((c) => c.key).sort()).toEqual(['T001', 'T002', 'T003']);
    expect(l.dimensionRows.every((d) => d.version === 2)).toBe(true);
    expect(l.reconstructs).toBe(true);
  });
});

describe('incidentes (§19)', () => {
  it('los 18 incidentes se ejecutan con todas sus políticas y el indicador declara su completitud', () => {
    expect(INCIDENTS).toHaveLength(18);
    for (const d of INCIDENTS) for (const p of d.policies.length ? d.policies : [undefined]) {
      const o = runIncident(d.id, p);
      expect(o.indicator).toMatch(/\(/);
      if (o.completeness !== 'completo') expect(o.indicator).not.toMatch(/\(completo\)/);
      if (o.completeness === 'parcial') expect(o.indicator).toMatch(/PARCIAL/);
    }
  });
  it('20–21: fuente caída y timeout no son cero filas; parcial etiquetado', () => {
    expect(runIncident(1, 'fallar')).toMatchObject({ completeness: 'fallido', total: null });
    expect(runIncident(1, 'parcial')).toMatchObject({ completeness: 'parcial', total: { transacciones: 3, ventas: 225_000 }, excluded: ['erp'] });
    const t = runIncident(2, 'fallar');
    expect(t).toMatchObject({ completeness: 'fallido', total: null, excluded: ['crm'] });
    expect(t.runs[0].steps.find((s) => s.node.id === 'scan:crm')!.note).toMatch(/timeout.*No es «cero filas»/);
    expect(runIncident(2, 'reintentar')).toMatchObject({ completeness: 'completo', retries: 1 });
    expect(runIncident(17, 'reintentar')).toMatchObject({ completeness: 'completo', retries: 1, total: { transacciones: 6, ventas: 400_000 } });
  });
  it('clave duplicada, esquema, tipos y vigencia con sus políticas', () => {
    expect(runIncident(7, 'fallar').explanation).toMatch(/C01/);
    expect(runIncident(7, 'reprocesar').total).toEqual({ transacciones: 6, ventas: 400_000 });
    expect(runIncident(4, 'fallar').completeness).toBe('fallido');
    expect(runIncident(4, 'reprocesar').total).toEqual({ transacciones: 6, ventas: 400_000 });
    expect(runIncident(6, 'fallar').explanation).toMatch(/incompatible/i);
    expect(runIncident(9, 'version-anterior').total).toEqual({ transacciones: 6, ventas: 400_000 });
    expect(runIncident(9, 'reprocesar').total).toEqual({ transacciones: 7, ventas: 460_000 });
    expect(runIncident(15).completeness).toBe('denegado');
    expect(runIncident(3).runs[1].metrics.observed.queryBytes).toBeGreaterThan(runIncident(3).runs[0].metrics.observed.queryBytes);
  });
  it('R2-01: el presupuesto de latencia del incidente 12 es alcanzable y la política actúa', () => {
    const c = runIncident(12, 'cancelar');
    expect(c.runs[0].metrics.estimated.latencyMs).toBeGreaterThan(LATENCY_BUDGET_MS);
    expect(c).toMatchObject({ completeness: 'cancelado', total: null, latencyMs: LATENCY_BUDGET_MS });
    expect(runIncident(12, 'fallar')).toMatchObject({ completeness: 'fallido', total: null });
    expect(incidentById(12).description).toContain(`${LATENCY_BUDGET_MS} ms`);
  });
  it('R2-07/R2-08: la versión anterior declara su antigüedad y los reintentos suman ambos intentos', () => {
    const v = runIncident(1, 'version-anterior');
    expect(v.total).toEqual({ transacciones: 6, ventas: 400_000 });
    expect(v.indicator).toMatch(/versión anterior, datos de t = 0 s/);
    for (const id of [10, 16]) {
      const o = runIncident(id, 'reintentar');
      const sum = o.runs.reduce((a, r) => a + r.metrics.estimated.latencyMs, 0);
      expect(o.latencyMs).toBeGreaterThan(sum);
    }
    for (const d of INCIDENTS) for (const p of d.policies) {
      const o = runIncident(d.id, p);
      if (o.completeness === 'versión anterior') expect(o.indicator, `${d.id}/${p}`).toMatch(/datos de t = /);
    }
  });
});

describe('costos (§17)', () => {
  it('24: volúmenes del motor; el horizonte cambia la comparación', () => {
    const catalog = baseCatalog();
    const few = compareCosts(catalog, DEFAULT_COST, { queries: 1, syncs: 24, hours: 24, cacheHitRate: 0 });
    const many = compareCosts(catalog, DEFAULT_COST, { queries: 10_000, syncs: 24, hours: 24, cacheHitRate: 0 });
    expect(few.federation.total).toBeLessThan(few.integration.total);
    expect(many.federation.total).toBeGreaterThan(many.integration.total);
    const cached = compareCosts(catalog, DEFAULT_COST, { queries: 10_000, syncs: 24, hours: 24, cacheHitRate: 0.9 });
    expect(cached.federation.total).toBeLessThan(many.federation.total);
    expect(few.assumptions.join(' ')).toMatch(/ilustrativos/);
  });
});
