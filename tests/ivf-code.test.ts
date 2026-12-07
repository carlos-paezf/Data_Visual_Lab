import { describe, expect, it } from 'vitest';
import { explainFor, linesForNode, nodeLineMap, pythonFor, sqlFor, EXPLAIN_DIALECT, SQL_DIALECT } from '../src/simulations/integration-vs-federation/domain/code';
import { baseCatalog, bogotaSales, salesByCity } from '../src/simulations/integration-vs-federation/domain/catalog';
import { FULL_PUSHDOWN, NO_PUSHDOWN, plan } from '../src/simulations/integration-vs-federation/domain/planner';
import type { Query } from '../src/simulations/integration-vs-federation/domain/types';

const text = (v: { lines: string[] }) => v.lines.join('\n');
const withFilter = (): Query => ({ ...salesByCity(), filter: { column: 'amount', op: '>=', value: 55_000 } });

describe('SQL ilustrativo generado desde la consulta', () => {
  const sql = sqlFor(salesByCity(), 'federation');
  const s = text(sql);

  it('rotula el dialecto y no afirma ningún motor real', () => {
    expect(sql.dialect).toBe(SQL_DIALECT);
    expect(sql.dialect).toBe('SQL ilustrativo');
    for (const v of [sql, sqlFor(salesByCity(), 'integration'), pythonFor(salesByCity()), explainFor(plan(baseCatalog(), salesByCity(), { strategy: 'federation', pushdown: FULL_PUSHDOWN }))]) {
      expect(text(v)).not.toMatch(/trino|spark|postgres/i);
    }
  });

  it('federación: UNION ALL con nombres reales renombrados a canónicos, LEFT JOIN, COALESCE, GROUP BY y ORDER BY', () => {
    expect(s).toContain('UNION ALL');
    expect(s).toContain('order_id AS tx_id');
    expect(s).toContain('id_txn AS tx_id');
    expect(s).toContain('cliente AS customer_id');
    expect(s).toContain('valor AS amount');
    expect(s).toContain('FROM ecommerce.orders');
    expect(s).toContain('FROM erp.facturas');
    expect(s).toContain('FROM crm.customers');
    expect(s).toContain('LEFT JOIN');
    expect(s).toContain("COALESCE(city, 'Sin correspondencia')");
    expect(s).toContain('COUNT(*) AS transacciones');
    expect(s).toContain('SUM(amount) AS ventas');
    expect(s).toContain('GROUP BY');
    expect(s).toContain('ORDER BY ventas DESC');
    expect(s).not.toContain('WHERE');
  });

  it('INNER JOIN: cambia el texto y desaparece el COALESCE', () => {
    const inner = text(sqlFor(salesByCity('inner'), 'federation'));
    expect(inner).toContain('INNER JOIN');
    expect(inner).not.toContain('LEFT JOIN');
    expect(inner).not.toContain('COALESCE');
    expect(inner).not.toBe(s);
  });

  it('el filtro de la consulta aparece en el texto, con su operador y valor, y solo si existe', () => {
    const f = text(sqlFor(withFilter(), 'federation'));
    expect(f).toContain('WHERE amount >= 55000');
    expect(f).not.toBe(s);
    const eq = text(sqlFor({ ...salesByCity(), filter: { column: 'amount', op: '=', value: 1 } }, 'federation'));
    expect(eq).toContain('WHERE amount = 1');
    const str = text(sqlFor({ ...salesByCity(), filter: { column: 'customer_id', op: '=', value: "C'01" } }, 'federation'));
    expect(str).toContain("WHERE h.customer_id = 'C''01'");
  });

  it('el orden y los agregados también se reflejan', () => {
    const asc = text(sqlFor({ ...salesByCity(), orderBy: { column: 'ventas', dir: 'asc' } }, 'federation'));
    expect(asc).toContain('ORDER BY ventas ASC');
    const none = text(sqlFor({ ...salesByCity(), orderBy: null }, 'federation'));
    expect(none).not.toContain('ORDER BY');
    const dist = text(sqlFor({ ...salesByCity(), aggregates: [{ fn: 'count_distinct', column: 'customer_id', as: 'clientes' }] }, 'federation'));
    expect(dist).toContain('COUNT(DISTINCT h.customer_id) AS clientes');
  });

  it('integración: consulta sobre fact_sales y dim_customer del DWH, con la carga como comentario', () => {
    const i = text(sqlFor(withFilter(), 'integration'));
    expect(i).toContain('FROM fact_sales h');
    expect(i).toContain('LEFT JOIN dim_customer d ON h.customer_id = d.customer_id');
    expect(i).toContain('WHERE amount >= 55000');
    expect(i).toContain("COALESCE(city, 'Sin correspondencia')");
    expect(i).toContain('GROUP BY');
    expect(i).not.toContain('UNION ALL');
    expect(i).toContain('-- Carga previa');
    expect(text(sqlFor(salesByCity('inner'), 'integration'))).toContain('INNER JOIN dim_customer');
  });

  it('termina en punto y coma', () => {
    for (const q of [salesByCity(), { ...salesByCity(), orderBy: null }]) for (const st of ['federation', 'integration'] as const) {
      const lines = sqlFor(q, st).lines;
      expect(lines[lines.length - 1].endsWith(';')).toBe(true);
    }
  });
});

describe('pandas ilustrativo', () => {
  it('equivale a la consulta y cambia con ella', () => {
    const p = text(pythonFor(salesByCity()));
    expect(pythonFor(salesByCity()).dialect).toMatch(/ilustrativo/);
    expect(p).toContain('pd.concat');
    expect(p).toContain('"order_id": "tx_id"');
    expect(p).toContain('"valor": "amount"');
    expect(p).toContain('how="left"');
    expect(p).toContain('fillna("Sin correspondencia")');
    expect(p).toContain('groupby("city", dropna=False)');
    expect(p).toContain('transacciones=("tx_id", "size")');
    expect(p).toContain('ventas=("amount", "sum")');
    expect(p).toContain('sort_values("ventas", ascending=False)');
    const inner = text(pythonFor(salesByCity('inner')));
    expect(inner).toContain('how="inner"');
    expect(inner).not.toContain('fillna');
    expect(text(pythonFor(withFilter()))).toContain('hechos["amount"] >= 55000');
    expect(p).not.toContain('hechos["amount"] >=');
  });

  it('agregado global sin GROUP BY', () => {
    const q: Query = { ...salesByCity(), groupBy: null, orderBy: null };
    const p = text(pythonFor(q));
    expect(p).not.toContain('groupby');
    expect(p).toContain('"ventas": unido["amount"].sum()');
    expect(p).toContain('"transacciones": len(unido)');
  });
});

describe('plan tipo EXPLAIN', () => {
  const cat = baseCatalog();
  const pl = plan(cat, withFilter(), { strategy: 'federation', pushdown: { predicate: true, projection: true, aggregation: false } });
  const ex = explainFor(pl);

  it('rotula el plan como educativo y tiene una línea por nodo', () => {
    expect(ex.dialect).toBe(EXPLAIN_DIALECT);
    expect(ex.lines[0]).toBe('Plan educativo (no es la salida de un motor real)');
    for (const n of pl.nodes) {
      expect(ex.nodeLines[n.id]).toHaveLength(1);
      expect(ex.lines[ex.nodeLines[n.id][0]]).toContain(n.label);
    }
    const all = Object.values(ex.nodeLines).flat();
    expect(new Set(all).size).toBe(pl.nodes.length);
  });

  it('indica ubicación y delegación en cada nodo', () => {
    const line = (id: string) => ex.lines[ex.nodeLines[id][0]];
    expect(line('filter:ecommerce')).toContain('origen: ecommerce');
    expect(line('filter:ecommerce')).toContain('delegado a la fuente');
    expect(line('join')).toContain('motor federado: fed');
    expect(line('join')).not.toContain('delegado');
    expect(line('xfer:erp')).toContain('red');
    const withDecisions = explainFor(plan(cat, withFilter(), { strategy: 'federation', pushdown: FULL_PUSHDOWN }));
    expect(text(withDecisions)).toContain('Decisiones del planificador');
  });

  it('la raíz no lleva sangría y los hijos sí', () => {
    expect(ex.lines[ex.nodeLines[pl.root][0]].startsWith(' ')).toBe(false);
    expect(ex.lines[ex.nodeLines['scan:ecommerce'][0]].startsWith('  ')).toBe(true);
  });

  it('cambia al delegar: sin delegación no hay marca', () => {
    const none = explainFor(plan(cat, withFilter(), { strategy: 'federation', pushdown: NO_PUSHDOWN }));
    expect(text(none)).not.toContain('delegado a la fuente');
    expect(none.lines[none.nodeLines['filter:ecommerce'][0]]).toContain('motor federado');
  });

  it('integración: incluye la fase de carga bajo el scan del DWH', () => {
    const ei = explainFor(plan(cat, salesByCity(), { strategy: 'integration', pushdown: NO_PUSHDOWN }));
    expect(text(ei)).toContain('carga');
    expect(ei.nodeLines['load:mat:fact']).toHaveLength(1);
    expect(Object.keys(ei.nodeLines)).toHaveLength(plan(cat, salesByCity(), { strategy: 'integration', pushdown: NO_PUSHDOWN }).nodes.length);
  });
});

describe('mapa nodo → líneas (resaltado)', () => {
  const cat = baseCatalog();
  const q = withFilter();

  it('SQL federado: cada nodo se resalta en la línea de su operador', () => {
    const pl = plan(cat, q, { strategy: 'federation', pushdown: FULL_PUSHDOWN });
    const view = sqlFor(q, 'federation');
    const map = nodeLineMap(view, pl);
    const at = (id: string) => map[id].map((i) => view.lines[i]).join('\n');
    expect(at('join')).toContain('LEFT JOIN');
    expect(at('filter:ecommerce')).toContain('WHERE amount >= 55000');
    expect(at('filter:erp')).toContain('WHERE amount >= 55000');
    expect(at('scan:ecommerce')).toContain('FROM ecommerce.orders');
    expect(at('scan:erp')).toContain('FROM erp.facturas');
    expect(at('scan:crm')).toContain('FROM crm.customers');
    expect(at('union')).toContain('FROM hechos h');
    expect(at('agg')).toContain('GROUP BY');
    expect(at('sort')).toContain('ORDER BY');
    expect(map['xfer:erp'].length).toBeGreaterThan(0);
    expect(Object.keys(map)).toHaveLength(pl.nodes.length);
  });

  it('SQL de integración: fact/dim, join, filtro y carga', () => {
    const pl = plan(cat, q, { strategy: 'integration', pushdown: NO_PUSHDOWN });
    const view = sqlFor(q, 'integration');
    const map = nodeLineMap(view, pl);
    const at = (id: string) => map[id].map((i) => view.lines[i]).join('\n');
    expect(at('scan:fact')).toContain('FROM fact_sales');
    expect(at('scan:dim')).toContain('dim_customer');
    expect(at('filter:fact')).toContain('WHERE');
    expect(at('load:scan:erp')).toContain('erp.facturas');
    expect(at('load:xfer:crm')).toContain('crm.customers');
  });

  it('pandas: join, filtro y agregación tienen su línea; la consulta sin filtro no resalta nada para el filtro', () => {
    const view = pythonFor(q);
    const pl = plan(cat, q, { strategy: 'federation', pushdown: NO_PUSHDOWN });
    const map = nodeLineMap(view, pl);
    expect(map.join.map((i) => view.lines[i]).join('\n')).toContain('merge(');
    expect(map['filter:erp'].map((i) => view.lines[i]).join('\n')).toContain('hechos["amount"] >= 55000');
    expect(map.agg.map((i) => view.lines[i]).join('\n')).toContain('groupby');
    const noFilter = pythonFor(salesByCity());
    expect(linesForNode(noFilter, 'filter:erp')).toEqual(noFilter.marks['src:erp']);
  });

  it('EXPLAIN: el mapa es el propio de cada nodo', () => {
    const pl = plan(cat, q, { strategy: 'federation', pushdown: NO_PUSHDOWN });
    const ex = explainFor(pl);
    expect(nodeLineMap(ex, pl)).toEqual(ex.nodeLines);
  });

  it('un nodo desconocido no resalta nada', () => {
    expect(linesForNode(sqlFor(q, 'federation'), 'nodo-inexistente')).toEqual([]);
  });
});


describe('R4-06: el filtro de la dimensión aparece en el código ilustrativo', () => {
  const q = bogotaSales();
  it('federación: WHERE dentro del CTE de la dimensión, con el nombre de la fuente', () => {
    const s = text(sqlFor(q, 'federation'));
    expect(s).toMatch(/dimension AS \([\s\S]*WHERE \w+ = 'Bogotá'[\s\S]*\)/);
    expect(s).not.toMatch(/^WHERE .*Bogotá/m);
  });
  it('integración: en el ON del join (antes del join, como la referencia)', () => {
    expect(text(sqlFor(q, 'integration'))).toMatch(/JOIN dim_customer d ON .* AND d\.city = 'Bogotá'/);
  });
  it('pandas: filtra la dimensión antes del merge', () => {
    const p = pythonFor(q).lines;
    const dimLine = p.findIndex((l) => l.startsWith('dimension = '));
    expect(p[dimLine]).toMatch(/== "Bogotá"/);
    expect(dimLine).toBeLessThan(p.findIndex((l) => l.includes('.merge(')));
  });
  it('sin dimFilter, el código no cambia', () => {
    expect(text(sqlFor(salesByCity('inner'), 'federation'))).not.toMatch(/Bogotá/);
  });
});
