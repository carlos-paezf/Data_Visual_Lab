import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { baseCatalog, salesByCity } from '../src/simulations/integration-vs-federation/domain/catalog';
import { DEFAULT_COST, run } from '../src/simulations/integration-vs-federation/domain/execute';
import { lineageOf } from '../src/simulations/integration-vs-federation/domain/lineage';
import { FULL_PUSHDOWN, NO_PUSHDOWN, plan } from '../src/simulations/integration-vs-federation/domain/planner';
import { referenceResult } from '../src/simulations/integration-vs-federation/domain/reference';
import type { Catalog, Row } from '../src/simulations/integration-vs-federation/domain/types';

/**
 * Benchmark reproducible del motor de Integración vs. Federación (sin navegador). Catálogo escalado: N transacciones
 * repartidas entre la tienda y el ERP, N/10 clientes en el CRM y un 5 % de clientes inexistentes. Se mide planificar +
 * ejecutar (lo que la interfaz recalcula al cambiar una opción), el linaje de un grupo y la referencia independiente.
 */
const SIZES = [100, 500, 2000, 5000, 10000];
const CITIES = ['Bogotá', 'Medellín', 'Cali', 'Barranquilla', 'Cartagena', 'Bucaramanga'];

function scaled(n: number): Catalog {
  const base = baseCatalog();
  const customers = Math.max(4, Math.floor(n / 10));
  const cid = (i: number) => `C${String(i).padStart(5, '0')}`;
  // Generador determinista simple (LCG) para importes y clientes.
  let s = 42;
  const next = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  const a: Row[] = [];
  const b: Row[] = [];
  for (let i = 0; i < n; i++) {
    const c = next() < 0.05 ? `X${i}` : cid(Math.floor(next() * customers));
    const amount = 1000 * (10 + Math.floor(next() * 190));
    if (i % 2 === 0) a.push({ order_id: `A${i}`, customer_id: c, amount, channel: 'web', created_at: i });
    else b.push({ id_txn: `B${i}`, cliente: c, valor: amount, sucursal: 'S1', fecha: i });
  }
  const crm: Row[] = Array.from({ length: customers }, (_, i) => ({ customer_id: cid(i), city: CITIES[i % CITIES.length], name: `Cliente ${i}`, email: `c${i}@ejemplo.test` }));
  const rows: Record<string, Row[]> = { ecommerce: a, erp: b, crm };
  return { ...base, sources: base.sources.map((src) => (rows[src.id] ? { ...src, tables: src.tables.map((t) => ({ ...t, rows: rows[src.id] })) } : src)) };
}

const ms = (fn: () => void, times = 3): number => { const t = performance.now(); for (let i = 0; i < times; i++) fn(); return (performance.now() - t) / times; };
const r2 = (x: number) => Math.round(x * 100) / 100;

it('benchmark del motor de Integración vs. Federación', () => {
  const out: Record<string, number>[] = [];
  const q = salesByCity();
  for (let i = 0; i < 3; i++) run(plan(scaled(500), q, { strategy: 'federation', pushdown: FULL_PUSHDOWN }), { catalog: scaled(500), queryAt: 0, syncAt: 0, cost: DEFAULT_COST });
  for (const n of SIZES) {
    const catalog = scaled(n);
    const ctx = { catalog, queryAt: 0, syncAt: 0, cost: DEFAULT_COST };
    let last = run(plan(catalog, q, { strategy: 'federation', pushdown: NO_PUSHDOWN }), ctx);
    const fedNo = ms(() => { last = run(plan(catalog, q, { strategy: 'federation', pushdown: NO_PUSHDOWN }), ctx); });
    const fedFull = ms(() => { run(plan(catalog, q, { strategy: 'federation', pushdown: FULL_PUSHDOWN }), ctx); });
    const integ = ms(() => { run(plan(catalog, q, { strategy: 'integration', pushdown: NO_PUSHDOWN }), ctx); });
    const lin = ms(() => { lineageOf(catalog, q, last, 'Bogotá'); });
    const ref = ms(() => { referenceResult(catalog, q, 0); });
    out.push({ registros: n, federacionSinDelegarMs: r2(fedNo), federacionDelegandoMs: r2(fedFull), integracionMs: r2(integ), linajeMs: r2(lin), referenciaMs: r2(ref), pasos: last.steps.length, bytesConsulta: last.metrics.observed.queryBytes });
  }
  mkdirSync('bench-results', { recursive: true });
  writeFileSync('bench-results/ivf-dominio.json', JSON.stringify({ fecha: new Date().toISOString().slice(0, 10), entorno: `${process.platform} node ${process.version}`, resultados: out }, null, 2));
  console.table(out);
});
