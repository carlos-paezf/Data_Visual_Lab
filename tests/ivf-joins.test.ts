import { describe, expect, it } from 'vitest';
import { baseCatalog, salesByCity } from '../src/simulations/integration-vs-federation/domain/catalog';
import { DEFAULT_COST, transferBytes } from '../src/simulations/integration-vs-federation/domain/execute';
import {
  DIST_STRATEGIES, DUPLICATE_C01, caseInput, catalogJoinInput, compareJoinStrategies, hashKey, joinCases, partitionOf, planJoin,
  type DistJoinStrategy, type Endpoint, type JoinCase, type JoinInput,
} from '../src/simulations/integration-vs-federation/domain/joins';
import { aggregate, join } from '../src/simulations/integration-vs-federation/domain/operators';
import type { Capabilities, Relation } from '../src/simulations/integration-vs-federation/domain/types';
import { IvfError } from '../src/simulations/integration-vs-federation/domain/types';

const canon = (rel: Relation) => rel.rows.map((r) => JSON.stringify(rel.columns.map((c) => r[c.name] ?? null))).sort();
const sameJoin = (a: Relation, b: Relation) => {
  expect(a.columns).toEqual(b.columns);
  expect(canon(a)).toEqual(canon(b));
};
const cases = joinCases();
const byId = (id: string): JoinCase => cases.find((c) => c.id === id)!;
const ALL: DistJoinStrategy[] = [...DIST_STRATEGIES];
const ORDERED: DistJoinStrategy[] = ['centralized', 'ship-small', 'semi-join', 'delegated'];
const FULL: Capabilities = { predicate: true, projection: true, aggregation: true, join: true, ops: ['=', '!=', '>', '>=', '<', '<='] };
const EQ_ONLY: Capabilities = { predicate: true, projection: true, aggregation: false, join: false, ops: ['='] };
const NO_PRED: Capabilities = { predicate: false, projection: false, aggregation: false, join: false, ops: [] };

describe('equivalencia con join() de operators.ts', () => {
  const valid = cases.filter((c) => c.id !== 'tipos-incompatibles');
  for (const c of valid) for (const type of ['left', 'inner'] as const) {
    it(`${c.id} · ${type}: toda estrategia da el mismo resultado`, () => {
      const expected = join(c.left, c.right, type, c.leftKey, c.rightKey);
      for (const strategy of ALL) {
        for (const P of [1, 3, 4]) {
          const o = planJoin(caseInput(c, type, strategy, { partitions: P }));
          sameJoin(o.result, expected);
          expect(o.stats.resultRows).toBe(expected.rows.length);
          if (ORDERED.includes(strategy)) expect(o.result.rows).toEqual(expected.rows); // mismo orden
        }
      }
    });
  }

  it('también cuando la izquierda es la pequeña y en el mismo sistema (delegado)', () => {
    const c = byId('N:M');
    const swapped: JoinCase = { ...c, left: c.right, right: c.left, leftKey: 'cust', rightKey: 'cust' };
    for (const type of ['left', 'inner'] as const) {
      const expected = join(swapped.left, swapped.right, type, 'cust', 'cust');
      for (const strategy of ALL) {
        const base = caseInput(swapped, type, strategy);
        const sameSystem: JoinInput = { ...base, right: { ...base.right, system: base.left.system } };
        sameJoin(planJoin(sameSystem).result, expected);
        sameJoin(planJoin(base).result, expected);
      }
    }
  });
});

describe('casos con nombre: cardinalidad', () => {
  it('1:1', () => {
    const s = planJoin(caseInput(byId('1:1'), 'left', 'centralized')).stats;
    expect(s).toMatchObject({ cardinality: '1:1', leftRows: 3, rightRows: 3, resultRows: 3, matchedLeft: 3, matchedRight: 3, orphansLeft: 0, orphansRight: 0, fanOut: 1 });
  });

  it('1:N: una fila izquierda se multiplica por sus parejas', () => {
    const s = planJoin(caseInput(byId('1:N'), 'left', 'centralized')).stats;
    expect(s.cardinality).toBe('1:N');
    expect(s.resultRows).toBe(3);
    expect(s.maxRightPerKey).toBe(2);
    expect(s.duplicateKeysRight).toBe(1);
    expect(s.perKey.find((k) => k.key === 'C1')).toEqual({ key: 'C1', leftRows: 1, rightRows: 2, resultRows: 2 });
  });

  it('N:M: filas por clave = izquierda × derecha', () => {
    const o = planJoin(caseInput(byId('N:M'), 'inner', 'centralized'));
    expect(o.stats.cardinality).toBe('N:M');
    expect(o.stats.perKey.find((k) => k.key === 'C1')).toEqual({ key: 'C1', leftRows: 2, rightRows: 3, resultRows: 6 });
    expect(o.stats.resultRows).toBe(7);
    expect(o.stats.fanOut).toBeCloseTo(7 / 3);
  });

  it('claves nulas: nunca emparejan; LEFT conserva la fila izquierda con NULL, INNER la descarta', () => {
    const left = planJoin(caseInput(byId('claves-nulas'), 'left', 'centralized'));
    expect(left.stats).toMatchObject({ nullKeysLeft: 2, nullKeysRight: 1, matchedLeft: 1, orphansLeft: 0, orphansRight: 0, resultRows: 3 });
    expect(left.result.rows.filter((r) => r.cust === null && r.city === null)).toHaveLength(2);
    expect(left.stats.perKey.find((k) => k.key === null)).toEqual({ key: null, leftRows: 2, rightRows: 1, resultRows: 2 });
    const inner = planJoin(caseInput(byId('claves-nulas'), 'inner', 'centralized'));
    expect(inner.stats.resultRows).toBe(1);
    expect(inner.result.rows.every((r) => r.cust !== null)).toBe(true);
  });

  it('claves duplicadas: la dimensión repite C1 y las ventas de C1 se cuentan dos veces', () => {
    const o = planJoin(caseInput(byId('claves-duplicadas'), 'left', 'centralized'));
    expect(o.stats).toMatchObject({ cardinality: 'N:M', duplicateKeysRight: 1, duplicateKeysLeft: 1, resultRows: 5 });
    const total = o.result.rows.reduce((a, r) => a + Number(r.amount), 0);
    expect(total).toBe(2 * 100 + 50 + 2 * 75);
  });

  it('huérfanos: C99 a la izquierda, C7 a la derecha', () => {
    const left = planJoin(caseInput(byId('huerfanos'), 'left', 'centralized'));
    expect(left.stats).toMatchObject({ orphansLeft: 1, orphansRight: 1, matchedLeft: 1, matchedRight: 1, resultRows: 2 });
    expect(left.result.rows.find((r) => r.cust === 'C99')).toMatchObject({ city: null });
    const inner = planJoin(caseInput(byId('huerfanos'), 'inner', 'centralized'));
    expect(inner.stats.resultRows).toBe(1);
  });

  it('sin coincidencias: cardinalidad «none»', () => {
    const c: JoinCase = { ...byId('1:1'), right: { columns: byId('1:1').right.columns, rows: [{ cust: 'Z', city: 'X' }] } };
    expect(planJoin(caseInput(c, 'inner', 'centralized')).stats).toMatchObject({ cardinality: 'none', resultRows: 0 });
  });

  it('tipos incompatibles: error explícito con código estable, en toda estrategia', () => {
    const c = byId('tipos-incompatibles');
    for (const strategy of ALL) for (const type of ['left', 'inner'] as const) {
      let err: unknown;
      try { planJoin(caseInput(c, type, strategy)); } catch (e) { err = e; }
      expect(err).toBeInstanceOf(IvfError);
      expect((err as IvfError).code).toBe('incompatible-types');
      expect((err as IvfError).message).toContain('number');
      expect((err as IvfError).message).toContain('string');
    }
  });

  it('columna de clave inexistente: error con código', () => {
    expect(() => planJoin(caseInput(byId('1:1'), 'left', 'centralized', { leftKey: 'nada' }))).toThrowError(expect.objectContaining({ code: 'unknown-column' }));
  });
});

describe('estrategias: transferencias y ubicación del join', () => {
  const big = (n: number): Relation => ({ columns: [{ name: 'cust', type: 'string' }, { name: 'amount', type: 'number' }], rows: Array.from({ length: n }, (_, i) => ({ cust: `C${i}`, amount: i })) });
  const small = (n: number): Relation => ({ columns: [{ name: 'cust', type: 'string' }, { name: 'city', type: 'string' }], rows: Array.from({ length: n }, (_, i) => ({ cust: `C${i}`, city: `Ciudad ${i}` })) });
  const ep = (system: string, rel: Relation, caps: Capabilities = FULL, rowBytes = 100): Endpoint => ({ system, name: system, relation: rel, capabilities: caps, rowBytes });
  const input = (l: Endpoint, r: Endpoint, strategy: DistJoinStrategy, over: Partial<JoinInput> = {}): JoinInput => ({ left: l, right: r, leftKey: 'cust', rightKey: 'cust', type: 'inner', strategy, ...over });

  it('centralized: ambas tablas viajan al motor y allí corre el join; los bytes salen de transferBytes', () => {
    const l = ep('a', big(100));
    const r = ep('b', small(10), FULL, 80);
    const o = planJoin(input(l, r, 'centralized'));
    expect(o.joinSystem).toBe('fed');
    expect(o.transfers.map((t) => [t.from, t.to, t.rows])).toEqual([['a', 'fed', 100], ['b', 'fed', 10]]);
    expect(o.transfers[0].bytes).toBe(transferBytes(l.relation, 100, 2));
    expect(o.transfers[1].bytes).toBe(transferBytes(r.relation, 80, 2));
    expect(o.totals.externalBytes).toBe(100 * 100 + 10 * 80);
    expect(o.totals.externalRows).toBe(110);
    expect(o.fallback).toBeNull();
    expect(o.transfers[0].ms).toBeCloseTo(DEFAULT_COST.netLatencyMs + (100 * 100) / DEFAULT_COST.bytesPerMs);
  });

  it('ship-small: la pequeña viaja a la ubicación de la grande si esta declara join; el resultado vuelve al motor', () => {
    const o = planJoin(input(ep('a', big(100)), ep('b', small(10)), 'ship-small'));
    expect(o.used).toBe('ship-small');
    expect(o.joinSystem).toBe('a');
    expect(o.transfers[0]).toMatchObject({ from: 'b', to: 'a', rows: 10 });
    expect(o.transfers[1]).toMatchObject({ from: 'a', to: 'fed', rows: 10 });
    expect(o.notes.join(' ')).toContain('No es un «broadcast join» real');
    // La izquierda pequeña también se mueve.
    const o2 = planJoin(input(ep('a', small(10)), ep('b', big(100)), 'ship-small'));
    expect(o2.joinSystem).toBe('b');
    expect(o2.transfers[0]).toMatchObject({ from: 'a', to: 'b', rows: 10 });
  });

  it('ship-small: si la grande no declara join, cae a centralizado y lo explica', () => {
    const o = planJoin(input(ep('a', big(100), EQ_ONLY), ep('b', small(10)), 'ship-small'));
    expect(o.used).toBe('centralized');
    expect(o.requested).toBe('ship-small');
    expect(o.fallback).toMatchObject({ from: 'ship-small', to: 'centralized' });
    expect(o.fallback!.reason).toContain('capacidad de join');
    expect(o.joinSystem).toBe('fed');
    expect(o.transfers).toHaveLength(2);
  });

  it('semi-join: viajan solo las claves distintas y las filas que coinciden', () => {
    // Izquierda pequeña (10 filas, 5 claves distintas); derecha grande (1.000 filas) en una fuente que filtra.
    const left: Relation = { columns: big(1).columns, rows: Array.from({ length: 10 }, (_, i) => ({ cust: `C${i % 5}`, amount: i })) };
    const l = ep('fed', left);
    const r = ep('b', small(1000), FULL, 100);
    const semi = planJoin(input(l, r, 'semi-join'));
    const central = planJoin(input(l, r, 'centralized'));
    expect(semi.used).toBe('semi-join');
    const [keys, rows] = semi.transfers;
    expect(keys).toMatchObject({ from: 'fed', to: 'b', rows: 5, columns: 1, requests: 1 });
    expect(rows).toMatchObject({ from: 'b', to: 'fed', rows: 5 });
    expect(semi.totals.externalBytes).toBeLessThan(central.totals.externalBytes);
    sameJoin(semi.result, join(left, r.relation, 'inner', 'cust', 'cust'));
  });

  it('semi-join contra una fuente que solo admite «=»: una solicitud por clave, o un lote declarado', () => {
    const left: Relation = { columns: big(1).columns, rows: Array.from({ length: 12 }, (_, i) => ({ cust: `C${i % 6}`, amount: i })) };
    const crm = ep('crm', small(50), EQ_ONLY);
    const perKey = planJoin(input(ep('fed', left), crm, 'semi-join'));
    expect(perKey.transfers[0].requests).toBe(6);
    expect(perKey.notes.join(' ')).toContain('una solicitud por clave');
    const batched = planJoin(input(ep('fed', left), crm, 'semi-join', { lookupBatch: 3 }));
    expect(batched.transfers[0].requests).toBe(2);
    expect(batched.notes.join(' ')).toContain('lotes de 3 claves');
    expect(perKey.totals.estimatedMs).toBeGreaterThan(batched.totals.estimatedMs);
    // Una fuente con varios operadores recibe la lista en una sola solicitud.
    expect(planJoin(input(ep('fed', left), ep('b', small(50), FULL), 'semi-join')).transfers[0].requests).toBe(1);
  });

  it('semi-join con LEFT JOIN solo reduce la derecha: no pierde filas izquierdas sin pareja', () => {
    const left: Relation = { columns: big(1).columns, rows: [{ cust: 'C1', amount: 1 }, { cust: 'ZZ', amount: 2 }, { cust: null, amount: 3 }] };
    const o = planJoin(input(ep('a', left), ep('b', small(100)), 'semi-join', { type: 'left' }));
    expect(o.used).toBe('semi-join');
    expect(o.transfers.find((t) => t.what.startsWith('claves'))).toMatchObject({ rows: 2, from: 'fed', to: 'b' });
    expect(o.result.rows).toHaveLength(3);
    sameJoin(o.result, join(left, small(100), 'left', 'cust', 'cust'));
  });

  it('semi-join cae a centralizado si la fuente no filtra o si la reducida ya está en el motor', () => {
    const l = ep('a', big(10));
    const noPred = planJoin(input(l, ep('b', small(100), NO_PRED), 'semi-join'));
    expect(noPred.fallback).toMatchObject({ from: 'semi-join', to: 'centralized' });
    expect(noPred.fallback!.reason).toContain('igualdad');
    const atEngine = planJoin(input(l, ep('fed', small(100)), 'semi-join'));
    expect(atEngine.used).toBe('centralized');
    expect(atEngine.fallback!.reason).toContain('ya está en el motor');
  });

  it('delegated: ambas tablas en la misma fuente compatible; solo viaja el resultado', () => {
    const o = planJoin(input(ep('dbx', big(100)), ep('dbx', small(10)), 'delegated'));
    expect(o.used).toBe('delegated');
    expect(o.joinSystem).toBe('dbx');
    expect(o.transfers).toHaveLength(1);
    expect(o.transfers[0]).toMatchObject({ from: 'dbx', to: 'fed', rows: 10 });
    const apart = planJoin(input(ep('a', big(100)), ep('b', small(10)), 'delegated'));
    expect(apart.fallback!.reason).toContain('sistemas distintos');
    const noJoin = planJoin(input(ep('dbx', big(100), EQ_ONLY), ep('dbx', small(10), EQ_ONLY), 'delegated'));
    expect(noJoin.fallback!.reason).toContain('capacidad de join');
  });

  it('el CRM del catálogo base no admite join ni «>»: delegated y ship-small caen a centralizado', () => {
    const base = catalogJoinInput(baseCatalog(), salesByCity());
    expect(base.right.system).toBe('crm');
    expect(planJoin({ ...base, strategy: 'delegated' }).used).toBe('centralized');
    // La izquierda (hechos) ya está en el motor, así que ship-small mueve la pequeña (CRM, 4 filas) allí.
    const ss = planJoin({ ...base, strategy: 'ship-small' });
    expect(ss.used).toBe('ship-small');
    expect(ss.joinSystem).toBe('fed');
    expect(ss.transfers).toHaveLength(1);
    expect(ss.transfers[0]).toMatchObject({ from: 'crm', to: 'fed', rows: 4, columnNames: ['customer_id', 'city'] });
    // CRM: 200 B por fila completa, 2 de 4 columnas → 100 B por fila.
    expect(ss.transfers[0].bytes).toBe(400);
  });

  it('compareJoinStrategies devuelve una salida por estrategia, todas con el mismo resultado', () => {
    const base = catalogJoinInput(baseCatalog(), salesByCity());
    const all = compareJoinStrategies(base);
    expect(all.map((o) => o.requested)).toEqual(ALL);
    const expected = join(base.left.relation, base.right.relation, 'left', 'customer_id', 'customer_id');
    for (const o of all) sameJoin(o.result, expected);
  });
});

describe('broadcast y repartition (variantes ilustrativas)', () => {
  const c = byId('N:M');

  it('hash determinista y misma clave → misma partición', () => {
    expect(hashKey('C01')).toBe(hashKey('C01'));
    expect(hashKey('C01')).not.toBe(hashKey('C02'));
    expect(hashKey(1)).not.toBe(hashKey('1'));
    for (const P of [1, 2, 7, 16]) {
      expect(partitionOf('C01', P)).toBe(partitionOf('C01', P));
      expect(partitionOf('C01', P)).toBeLessThan(P);
      expect(partitionOf(null, P)).toBe(0);
    }
    expect(hashKey('abc')).toBe(1_887_265_266) // FNV-1a 32 bits de «string:abc»: fija el hash entre ejecuciones;
  });

  it('repartition: muestra filas por partición, las mismas claves caen juntas y la unión es el join centralizado', () => {
    const P = 4;
    for (const type of ['left', 'inner'] as const) {
      const o = planJoin(caseInput(c, type, 'repartition', { partitions: P }));
      expect(o.partitions).toHaveLength(P);
      expect(o.partitions!.reduce((a, p) => a + p.leftRows, 0)).toBe(c.left.rows.length);
      expect(o.partitions!.reduce((a, p) => a + p.rightRows, 0)).toBe(c.right.rows.length);
      expect(o.partitions!.reduce((a, p) => a + p.resultRows, 0)).toBe(join(c.left, c.right, type, 'cust', 'cust').rows.length);
      sameJoin(o.result, join(c.left, c.right, type, 'cust', 'cust'));
      // Cada clave de la izquierda y de la derecha va a la misma partición.
      const p1 = partitionOf('C1', P);
      expect(o.partitions![p1].leftRows).toBeGreaterThanOrEqual(2);
      expect(o.partitions![p1].rightRows).toBeGreaterThanOrEqual(3);
      expect(o.transfers.filter((t) => t.scope === 'internal')).toHaveLength(2);
      expect(o.totals.internalBytes).toBeGreaterThan(0);
    }
  });

  it('broadcast: la difundida se copia P veces; la unión de los joins por partición es el join centralizado', () => {
    for (const type of ['left', 'inner'] as const) for (const P of [1, 2, 5]) {
      const o = planJoin(caseInput(c, type, 'broadcast', { partitions: P }));
      expect(o.partitions).toHaveLength(P);
      sameJoin(o.result, join(c.left, c.right, type, 'cust', 'cust'));
      const cast = o.transfers.find((t) => t.scope === 'internal')!;
      // LEFT difunde la derecha (4 filas); INNER difunde la menor (la izquierda, 3 filas).
      expect(cast.rows).toBe((type === 'left' ? c.right.rows.length : c.left.rows.length) * P);
    }
  });

  it('broadcast con LEFT JOIN difunde la derecha (difundir la izquierda duplicaría filas sin pareja)', () => {
    const o = planJoin(caseInput(byId('huerfanos'), 'left', 'broadcast', { partitions: 3 }));
    expect(o.transfers.find((t) => t.scope === 'internal')!.what).toContain('B difundida');
    expect(o.result.rows).toHaveLength(2);
  });

  it('con claves nulas, ninguna fila se pierde ni se duplica en LEFT JOIN', () => {
    for (const strategy of ['broadcast', 'repartition'] as const) {
      const o = planJoin(caseInput(byId('claves-nulas'), 'left', strategy, { partitions: 4 }));
      expect(o.result.rows).toHaveLength(3);
    }
  });

  it('particiones inválidas: error con código', () => {
    for (const p of [0, 65, 2.5, Number.NaN]) {
      expect(() => planJoin(caseInput(c, 'left', 'repartition', { partitions: p }))).toThrowError(expect.objectContaining({ code: 'bad-partitions' }));
    }
  });
});

describe('caso del encargo: C01 duplicado en el CRM infla Bogotá', () => {
  const q = salesByCity();
  const byCity = (rel: Relation) => aggregate(rel, 'city', q.aggregates, { nullLabel: q.unmatchedLabel });
  const asObj = (rel: Relation) => Object.fromEntries(rel.rows.map((r) => [String(r.city), { n: r.transacciones, v: r.ventas }]));

  it('sin duplicado: Bogotá 2 filas / 175.000', () => {
    const base = catalogJoinInput(baseCatalog(), q);
    const o = planJoin({ ...base, strategy: 'centralized' });
    expect(asObj(byCity(o.result)).Bogotá).toEqual({ n: 2, v: 175_000 });
    expect(o.stats).toMatchObject({ cardinality: 'N:1', duplicateKeysRight: 0, resultRows: 6, orphansLeft: 1 });
  });

  it('con C01 duplicado: Bogotá 4 filas / 350.000; el total pasa a 8 / 575.000 con LEFT JOIN', () => {
    const base = catalogJoinInput(baseCatalog(), q, { extraDimRows: [DUPLICATE_C01] });
    for (const strategy of ALL) {
      const o = planJoin({ ...base, strategy });
      const g = asObj(byCity(o.result));
      expect(g.Bogotá).toEqual({ n: 4, v: 350_000 });
      expect(g.Medellín).toEqual({ n: 1, v: 50_000 });
      expect(g['Sin correspondencia']).toEqual({ n: 1, v: 80_000 });
      expect(o.result.rows).toHaveLength(8);
      expect(o.result.rows.reduce((a, r) => a + Number(r.amount), 0)).toBe(575_000);
      expect(o.stats).toMatchObject({ resultRows: 8, leftRows: 6, duplicateKeysRight: 1, cardinality: 'N:M', fanOut: 8 / 6 });
    }
  });

  it('conserva la evidencia: qué filas de hechos se emparejaron con qué filas del CRM', () => {
    const base = catalogJoinInput(baseCatalog(), q, { extraDimRows: [DUPLICATE_C01] });
    const o = planJoin({ ...base, strategy: 'centralized' });
    const c01 = o.pairs.filter((p) => p.key === 'C01');
    expect(c01).toHaveLength(4);
    // T001 y T003 (hechos) × las dos filas C01 del CRM (la original, índice 0, y la duplicada, índice 4).
    expect(c01.map((p) => [p.left.tx_id, p.rightIndex]).sort()).toEqual([['T001', 0], ['T001', 4], ['T003', 0], ['T003', 4]]);
    expect(base.right.relation.rows[4]).toEqual(DUPLICATE_C01);
    expect(c01.reduce((a, p) => a + Number(p.left.amount), 0)).toBe(2 * (100_000 + 75_000));
    // Una fila izquierda sin pareja (C99) queda marcada con rightIndex null.
    const orphan = o.pairs.filter((p) => p.rightIndex === null);
    expect(orphan).toHaveLength(1);
    expect(orphan[0].left.tx_id).toBe('T005');
    // Una pareja por fila del resultado, en el mismo orden.
    expect(o.pairs).toHaveLength(o.result.rows.length);
    o.pairs.forEach((p, i) => expect(o.result.rows[i].tx_id).toBe(p.left.tx_id));
    // Estadística por clave: C01 → 2 × 2 = 4.
    expect(o.stats.perKey.find((k) => k.key === 'C01')).toEqual({ key: 'C01', leftRows: 2, rightRows: 2, resultRows: 4 });
  });

  it('con INNER JOIN y duplicado: 7 filas y 575.000 − 80.000', () => {
    const qi = salesByCity('inner');
    const base = catalogJoinInput(baseCatalog(), qi, { extraDimRows: [DUPLICATE_C01] });
    const o = planJoin({ ...base, strategy: 'centralized' });
    expect(o.result.rows).toHaveLength(7);
    expect(o.result.rows.reduce((a, r) => a + Number(r.amount), 0)).toBe(495_000);
  });
});



