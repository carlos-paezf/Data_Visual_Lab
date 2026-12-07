import { describe, expect, it } from 'vitest';
import { baseCatalog, baseSources, salesByCity, stateAt, T007_EVENT } from '../src/simulations/integration-vs-federation/domain/catalog';
import { DEFAULT_COST, run, transferBytes } from '../src/simulations/integration-vs-federation/domain/execute';
import { aggregate, join, unionAll } from '../src/simulations/integration-vs-federation/domain/operators';
import { FULL_PUSHDOWN, NO_PUSHDOWN, plan } from '../src/simulations/integration-vs-federation/domain/planner';
import { referenceResult } from '../src/simulations/integration-vs-federation/domain/reference';
import type { Catalog, PushdownConfig, Query, Relation, RunContext, Strategy, Value } from '../src/simulations/integration-vs-federation/domain/types';

const ctx = (catalog: Catalog, over: Partial<RunContext> = {}): RunContext => ({ catalog, queryAt: 0, syncAt: 0, cost: DEFAULT_COST, ...over });
const exec = (strategy: Strategy, q: Query = salesByCity(), pushdown: PushdownConfig = NO_PUSHDOWN, c: Partial<RunContext> = {}, catalog = baseCatalog()) =>
  run(plan(catalog, q, { strategy, pushdown }), ctx(catalog, c));
const byGroup = (rel: Relation, key = 'city') => Object.fromEntries(rel.rows.map((r) => [String(r[key]), { n: r.transacciones, v: r.ventas }]));
const asMap = (rel: Relation, key: string) => new Map<Value, Record<string, Value>>(rel.rows.map((r) => {
  const { [key]: k, ...rest } = r;
  return [k ?? null, rest as Record<string, Value>];
}));
const total = (rel: Relation): { n: number; v: number } => rel.rows.reduce<{ n: number; v: number }>((a, r) => ({ n: a.n + Number(r.transacciones), v: a.v + Number(r.ventas ?? 0) }), { n: 0, v: 0 });

const EXPECTED_LEFT = {
  Bogotá: { n: 2, v: 175_000 }, Medellín: { n: 1, v: 50_000 }, Cali: { n: 1, v: 40_000 },
  Barranquilla: { n: 1, v: 55_000 }, 'Sin correspondencia': { n: 1, v: 80_000 },
};
const PUSHDOWNS: PushdownConfig[] = [NO_PUSHDOWN, FULL_PUSHDOWN, { predicate: true, projection: false, aggregation: false },
  { predicate: false, projection: true, aggregation: false }, { predicate: false, projection: false, aggregation: true }];

describe('escenario obligatorio (§10)', () => {
  const sources = stateAt(baseCatalog(), 0);
  const txs = [...sources[0].tables[0].rows.map((r) => r.amount), ...sources[1].tables[0].rows.map((r) => r.valor)] as number[];

  it('1–2: seis transacciones de origen por 400.000; cuatro clientes', () => {
    expect(txs).toHaveLength(6);
    expect(txs.reduce((a, b) => a + b, 0)).toBe(400_000);
    expect(sources.find((s) => s.id === 'crm')!.tables[0].rows).toHaveLength(4);
  });

  it('3, 5, 6: LEFT JOIN conserva las seis; C99 forma «Sin correspondencia»; agregados por ciudad', () => {
    for (const s of ['integration', 'federation'] as const) {
      const r = exec(s);
      expect(r.status).toBe('complete');
      expect(byGroup(r.result)).toEqual(EXPECTED_LEFT);
      expect(total(r.result)).toEqual({ n: 6, v: 400_000 });
      // C99 sigue identificable en el join antes de agregar.
      const joined = r.steps.find((x) => x.node.op === 'join')!.output;
      expect(joined.rows.filter((x) => x.customer_id === 'C99')).toEqual([expect.objectContaining({ customer_id: 'C99', city: null, amount: 80_000 })]);
    }
  });

  it('4: INNER JOIN da 5 transacciones por 320.000; la diferencia es exactamente C99', () => {
    for (const s of ['integration', 'federation'] as const) {
      const inner = exec(s, salesByCity('inner'));
      expect(total(inner.result)).toEqual({ n: 5, v: 320_000 });
      expect(byGroup(inner.result)['Sin correspondencia']).toBeUndefined();
      const left = total(exec(s).result);
      expect({ n: left.n - 5, v: left.v - 320_000 }).toEqual({ n: 1, v: 80_000 });
    }
  });

  it('7: integración y federación equivalen entre sí y con la referencia independiente', () => {
    for (const jt of ['left', 'inner'] as const) {
      const ref = referenceResult(baseCatalog(), salesByCity(jt), 0);
      for (const s of ['integration', 'federation'] as const) for (const pd of PUSHDOWNS) {
        expect(asMap(exec(s, salesByCity(jt), pd).result, 'city')).toEqual(ref);
      }
    }
  });
});

describe('planificador y delegación (§12–13)', () => {
  it('8: el filtro delegado conserva el resultado y reduce lo transferido', () => {
    const q: Query = { ...salesByCity(), filter: { column: 'amount', op: '>=', value: 55_000 } };
    const a = exec('federation', q, NO_PUSHDOWN);
    const b = exec('federation', q, { ...NO_PUSHDOWN, predicate: true });
    expect(asMap(b.result, 'city')).toEqual(asMap(a.result, 'city'));
    expect(asMap(b.result, 'city')).toEqual(referenceResult(baseCatalog(), q, 0));
    expect(b.metrics.observed.queryBytes).toBeLessThan(a.metrics.observed.queryBytes);
    expect(b.plan.nodes.find((n) => n.id === 'filter:ecommerce')).toMatchObject({ location: 'source', pushed: true });
  });

  it('9: la proyección delegada lee solo las columnas necesarias y conserva las que la consulta usa', () => {
    const r = exec('federation', salesByCity(), { ...NO_PUSHDOWN, projection: true });
    const scanA = r.steps.find((s) => s.node.id === 'scan:ecommerce')!;
    expect(scanA.output.columns.map((c) => c.name).sort()).toEqual(['amount', 'customer_id']);
    const scanCrm = r.steps.find((s) => s.node.id === 'scan:crm')!;
    expect(scanCrm.output.columns.map((c) => c.name).sort()).toEqual(['city', 'customer_id']);
    expect(r.metrics.observed.queryBytes).toBeLessThan(exec('federation').metrics.observed.queryBytes);
  });

  it('10: AVG distribuido = suma total / conteo total, no promedio de promedios', () => {
    const q: Query = { ...salesByCity(), orderBy: null, aggregates: [{ fn: 'avg', column: 'amount', as: 'promedio' }, { fn: 'count', column: null, as: 'transacciones' }] };
    const r = exec('federation', q, FULL_PUSHDOWN);
    expect(r.plan.nodes.some((n) => n.op === 'aggregate' && n.params.mode === 'partial')).toBe(true);
    const bog = r.result.rows.find((x) => x.city === 'Bogotá')!;
    expect(bog.promedio).toBe(87_500);
    const g = exec('federation', { ...q, groupBy: null, join: null, dimension: null }, FULL_PUSHDOWN).result.rows[0];
    expect(g.promedio).toBeCloseTo(400_000 / 6, 6);
    // Con fuentes de distinto tamaño el promedio de promedios se separa del real: A = [100k, 50k, 75k], B = [40k].
    const rel = (vals: number[]): Relation => ({ columns: [{ name: 'v', type: 'number' }], rows: vals.map((v) => ({ v })) });
    const avg = [{ fn: 'avg', column: 'v', as: 'm' }] as const;
    const fin = aggregate(unionAll([aggregate(rel([100_000, 50_000, 75_000]), null, avg, { mode: 'partial' }), aggregate(rel([40_000]), null, avg, { mode: 'partial' })]), null, avg, { mode: 'final' });
    expect(fin.rows[0].m).toBe(66_250);
    expect((75_000 + 40_000) / 2).toBe(57_500); // lo que daría promediar promedios
  });

  it('11: COUNT DISTINCT no se delega; sumar parciales contaría dos veces los clientes compartidos', () => {
    const q: Query = { ...salesByCity(), groupBy: null, join: null, dimension: null, orderBy: null, aggregates: [{ fn: 'count_distinct', column: 'customer_id', as: 'clientes' }] };
    const catalog = baseCatalog();
    const r = run(plan(catalog, q, { strategy: 'federation', pushdown: FULL_PUSHDOWN }), ctx(catalog));
    expect(r.plan.nodes.some((n) => n.params.mode === 'partial')).toBe(false);
    expect(r.plan.decisions.join(' ')).toMatch(/COUNT_DISTINCT|COUNT DISTINCT/i);
    expect(r.result.rows[0].clientes).toBe(5); // C01, C02, C03, C99, C04
    // Con un cliente compartido entre fuentes, la suma de parciales sería incorrecta.
    const shared = baseCatalog([{ at: 1, source: 'erp', table: 'facturas', note: 'C01 compra en tienda', insert: [{ id_txn: 'T008', cliente: 'C01', valor: 10_000, sucursal: 'S1', fecha: 8 }] }]);
    const exact = run(plan(shared, q, { strategy: 'federation', pushdown: FULL_PUSHDOWN }), ctx(shared, { queryAt: 1 })).result.rows[0].clientes;
    const parts = stateAt(shared, 1).slice(0, 2).map((s) => new Set(s.tables[0].rows.map((x) => x.customer_id ?? x.cliente)).size);
    expect(exact).toBe(5);
    expect(parts[0] + parts[1]).toBe(6);
  });

  it('12: las capacidades del conector condicionan el plan (el ERP no agrega; el CRM solo filtra por igualdad)', () => {
    const p = plan(baseCatalog(), salesByCity(), { strategy: 'federation', pushdown: FULL_PUSHDOWN });
    expect(p.nodes.find((n) => n.id === 'pagg:ecommerce')).toMatchObject({ location: 'source', pushed: true });
    expect(p.nodes.find((n) => n.id === 'pagg:erp')).toMatchObject({ location: 'federation-engine' });
    expect(p.decisions.some((d) => /ERP.*no agrega/.test(d))).toBe(true);
    const crmFilter: Query = { ...salesByCity(), facts: [{ source: 'crm', table: 'customers', map: { tx_id: 'customer_id', customer_id: 'customer_id', amount: 'name' } }], dimension: null, join: null, groupBy: null, orderBy: null, aggregates: [{ fn: 'count', column: null, as: 'n' }], filter: { column: 'tx_id', op: '>', value: 'C01' } };
    const p2 = plan(baseCatalog(), crmFilter, { strategy: 'federation', pushdown: FULL_PUSHDOWN });
    expect(p2.nodes.find((n) => n.op === 'filter')).toMatchObject({ location: 'federation-engine' });
  });

  it('13: cada nodo empieza después de sus entradas; las ramas paralelas no se suman', () => {
    for (const s of ['integration', 'federation'] as const) {
      const r = exec(s, salesByCity(), FULL_PUSHDOWN);
      const end = new Map(r.steps.map((x) => [x.node.id, x.end]));
      for (const st of r.steps) for (const i of st.node.inputs) expect(st.start).toBeGreaterThanOrEqual(end.get(i)!);
      expect(r.metrics.estimated.latencyMs).toBeLessThan(r.metrics.estimated.sumOfWorkMs);
    }
  });

  it('14–15: joins 1:1, 1:N, N:M, nulos, huérfanos y tipos incompatibles; una clave duplicada en el CRM infla Bogotá', () => {
    const rel = (rows: Record<string, Value>[], cols: [string, 'string' | 'number'][]): Relation => ({ columns: cols.map(([name, type]) => ({ name, type })), rows });
    const L = rel([{ k: 'a', x: 1 }, { k: 'a', x: 2 }, { k: null, x: 3 }, { k: 'z', x: 4 }], [['k', 'string'], ['x', 'number']]);
    const R = rel([{ k: 'a', y: 10 }, { k: 'a', y: 20 }, { k: null, y: 30 }, { k: 'b', y: 40 }], [['k', 'string'], ['y', 'number']]);
    expect(join(L, R, 'inner', 'k', 'k').rows).toHaveLength(4); // N:M: 2 × 2; la clave nula nunca empareja
    expect(join(L, R, 'left', 'k', 'k').rows).toHaveLength(6); // + nulo + huérfano «z»
    expect(() => join(L, rel([{ k: 1 }], [['k', 'number']]), 'inner', 'k', 'k')).toThrow(/incompatible/);

    const dup = baseCatalog();
    const crm = dup.sources.find((s) => s.id === 'crm')!;
    const t = crm.tables[0];
    const dupCatalog: Catalog = { ...dup, sources: dup.sources.map((s) => (s.id !== 'crm' ? s : { ...s, tables: [{ ...t, rows: [...t.rows, { customer_id: 'C01', city: 'Bogotá', name: 'Ana Rojas (duplicado)', email: 'ana2@ejemplo.test' }] }] })) };
    for (const s of ['integration', 'federation'] as const) {
      const r = run(plan(dupCatalog, salesByCity(), { strategy: s, pushdown: FULL_PUSHDOWN }), ctx(dupCatalog));
      expect(byGroup(r.result).Bogotá).toEqual({ n: 4, v: 350_000 });
      expect(total(r.result)).toEqual({ n: 8, v: 575_000 });
      expect(asMap(r.result, 'city')).toEqual(referenceResult(dupCatalog, salesByCity(), 0));
    }
  });
});

describe('vigencia y versiones (§15)', () => {
  const catalog = baseCatalog([T007_EVENT]);
  it('16–17, 19: instantánea vieja 6/400.000; federada tras T007 7/460.000; integrada tras sincronizar 7/460.000; versiones visibles', () => {
    const old = run(plan(catalog, salesByCity(), { strategy: 'integration', pushdown: NO_PUSHDOWN }), ctx(catalog, { syncAt: 0, queryAt: 120_000 }));
    expect(total(old.result)).toEqual({ n: 6, v: 400_000 });
    expect(old.snapshot.versions['ecommerce.orders']).toBe(1);
    const fed = run(plan(catalog, salesByCity(), { strategy: 'federation', pushdown: NO_PUSHDOWN }), ctx(catalog, { queryAt: 120_000 }));
    expect(total(fed.result)).toEqual({ n: 7, v: 460_000 });
    expect(fed.snapshot.versions['ecommerce.orders']).toBe(2);
    expect(byGroup(fed.result).Medellín).toEqual({ n: 2, v: 110_000 });
    const synced = run(plan(catalog, salesByCity(), { strategy: 'integration', pushdown: NO_PUSHDOWN }), ctx(catalog, { syncAt: 180_000, queryAt: 200_000 }));
    expect(total(synced.result)).toEqual({ n: 7, v: 460_000 });
    expect(asMap(synced.result, 'city')).toEqual(asMap(fed.result, 'city'));
  });
});

describe('disponibilidad (§19)', () => {
  it('20–21: fuente caída → falla o parcial etiquetado; nunca «cero filas» presentado como completo', () => {
    const failed = exec('federation', salesByCity(), NO_PUSHDOWN, { unavailable: new Set(['erp']), onUnavailable: 'fail' });
    expect(failed.status).toBe('failed');
    expect(failed.missing).toEqual(['erp']);
    expect(failed.steps.find((s) => s.node.id === 'scan:erp')!.status).toBe('failed');
    const partial = exec('federation', salesByCity(), NO_PUSHDOWN, { unavailable: new Set(['erp']), onUnavailable: 'partial' });
    expect(partial.status).toBe('partial');
    expect(partial.missing).toEqual(['erp']);
    expect(total(partial.result)).toEqual({ n: 3, v: 225_000 });
    // Sin la dimensión no se puede etiquetar un parcial honesto: todas las ventas quedarían «sin correspondencia».
    const noDim = exec('federation', salesByCity(), NO_PUSHDOWN, { unavailable: new Set(['crm']), onUnavailable: 'partial' });
    expect(noDim.status).toBe('failed');
  });
});

describe('métricas, validación e inmutabilidad', () => {
  it('24: bytes y filas salen de la ejecución; la integración no transfiere durante la consulta', () => {
    const fed = exec('federation');
    const xfers = fed.steps.filter((s) => s.node.op === 'transfer');
    expect(fed.metrics.observed.queryBytes).toBe(xfers.reduce((a, s) => a + s.bytes, 0));
    expect(fed.metrics.observed.rowsRead).toBe(10);
    const integ = exec('integration');
    expect(integ.metrics.observed.queryBytes).toBe(0);
    expect(integ.metrics.observed.loadBytes).toBeGreaterThan(0);
    expect(transferBytes({ columns: [{ name: 'a', type: 'number' }], rows: [{ a: 1 }, { a: 2 }] }, 500, 5)).toBe(200);
  });

  it('27: determinismo: la misma configuración produce la misma traza', () => {
    expect(JSON.stringify(exec('federation', salesByCity(), FULL_PUSHDOWN))).toBe(JSON.stringify(exec('federation', salesByCity(), FULL_PUSHDOWN)));
  });

  it('28: configuraciones inválidas se rechazan con un código', () => {
    const bad: Query = { ...salesByCity(), facts: [{ source: 'erp', table: 'facturas', map: { tx_id: 'id_txn', customer_id: 'no_existe', amount: 'valor' } }] };
    expect(() => plan(baseCatalog(), bad, { strategy: 'federation', pushdown: NO_PUSHDOWN })).toThrow(/no_existe/);
    expect(() => plan(baseCatalog(), { ...salesByCity(), facts: [] }, { strategy: 'federation', pushdown: NO_PUSHDOWN })).toThrow();
    expect(() => plan(baseCatalog(), { ...salesByCity(), orderBy: { column: 'nada', dir: 'asc' } }, { strategy: 'federation', pushdown: NO_PUSHDOWN })).toThrow(/ordenar/);
    expect(() => plan(baseCatalog(), { ...salesByCity(), facts: [{ source: 'x', table: 'y', map: {} }] }, { strategy: 'federation', pushdown: NO_PUSHDOWN })).toThrow(/desconocida/);
    expect(() => unionAll([{ columns: [{ name: 'a', type: 'string' }], rows: [] }, { columns: [{ name: 'a', type: 'number' }], rows: [] }])).toThrow(/esquemas/);
    expect(() => aggregate({ columns: [{ name: 'a', type: 'number' }], rows: [] }, null, [{ fn: 'count_distinct', column: 'a', as: 'x' }], { mode: 'partial' })).toThrow();
  });

  it('29: los datos de origen no se mutan', () => {
    const catalog = baseCatalog([T007_EVENT]);
    const before = JSON.stringify(catalog);
    for (const s of ['integration', 'federation'] as const) run(plan(catalog, salesByCity(), { strategy: s, pushdown: FULL_PUSHDOWN }), ctx(catalog, { queryAt: 90_000 }));
    stateAt(catalog, 90_000);
    expect(JSON.stringify(catalog)).toBe(before);
    expect(JSON.stringify(baseSources())).toBe(JSON.stringify(baseCatalog().sources));
  });
});

describe('agregados: nulos y grupos vacíos', () => {
  const R: Relation = { columns: [{ name: 'g', type: 'string' }, { name: 'v', type: 'number' }], rows: [{ g: 'a', v: null }, { g: 'a', v: 4 }, { g: null, v: 2 }] };
  it('SUM/AVG ignoran nulos; COUNT(*) cuenta filas; grupo nulo rotulado; global vacío da una fila', () => {
    const out = aggregate(R, 'g', [{ fn: 'count', column: null, as: 'n' }, { fn: 'count', column: 'v', as: 'nn' }, { fn: 'avg', column: 'v', as: 'm' }], { nullLabel: 'Sin grupo' });
    expect(out.rows).toEqual([{ g: 'a', n: 2, nn: 1, m: 4 }, { g: 'Sin grupo', n: 1, nn: 1, m: 2 }]);
    expect(aggregate({ ...R, rows: [] }, null, [{ fn: 'count', column: null, as: 'n' }, { fn: 'sum', column: 'v', as: 's' }]).rows).toEqual([{ n: 0, s: null }]);
    expect(aggregate({ ...R, rows: [] }, 'g', [{ fn: 'count', column: null, as: 'n' }]).rows).toEqual([]);
  });
  it('parcial + final = completo, también con nulos', () => {
    const aggs = [{ fn: 'sum', column: 'v', as: 's' }, { fn: 'avg', column: 'v', as: 'm' }, { fn: 'count', column: 'v', as: 'c' }, { fn: 'min', column: 'v', as: 'lo' }] as const;
    const p1 = aggregate({ ...R, rows: R.rows.slice(0, 2) }, 'g', aggs, { mode: 'partial' });
    const p2 = aggregate({ ...R, rows: R.rows.slice(2) }, 'g', aggs, { mode: 'partial' });
    const fin = aggregate(unionAll([p1, p2]), 'g', aggs, { mode: 'final' });
    expect(fin.rows).toEqual(aggregate(R, 'g', aggs).rows);
  });
});
