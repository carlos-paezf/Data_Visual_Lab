import { describe, expect, it } from 'vitest';
import { createRng } from '../src/simulations/data-quality/domain/rng';
import {
  compareProfiles, dropRows, imputeColumn, profileColumn, profileTable, quantileSorted, shapeOf,
} from '../src/simulations/data-quality/domain/profiling';
import type { Row, Table, Value } from '../src/simulations/data-quality/domain/table';

const SAMPLE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 100];

/** Revisa recursivamente que no haya NaN ni Infinity. */
function assertFinite(x: unknown, path = 'root'): void {
  if (typeof x === 'number') expect(Number.isFinite(x), `${path} = ${x}`).toBe(true);
  else if (Array.isArray(x)) x.forEach((v, i) => assertFinite(v, `${path}[${i}]`));
  else if (x !== null && typeof x === 'object') for (const [k, v] of Object.entries(x)) assertFinite(v, `${path}.${k}`);
}

describe('rng', () => {
  it('es determinista por semilla y distinto entre semillas', () => {
    const a = createRng(7), b = createRng(7), c = createRng(8);
    const sa = Array.from({ length: 20 }, () => a.random());
    expect(Array.from({ length: 20 }, () => b.random())).toEqual(sa);
    expect(Array.from({ length: 20 }, () => c.random())).not.toEqual(sa);
    expect(sa.every((v) => v >= 0 && v < 1)).toBe(true);
  });
  it('int es inclusivo, shuffle no muta y conserva elementos, normal tiene media ~0 y sd ~1', () => {
    const r = createRng(1);
    const ints = Array.from({ length: 500 }, () => r.int(3, 5));
    expect(new Set(ints)).toEqual(new Set([3, 4, 5]));
    const src = [1, 2, 3, 4, 5, 6];
    const sh = r.shuffle(src);
    expect(src).toEqual([1, 2, 3, 4, 5, 6]);
    expect([...sh].sort()).toEqual(src);
    const xs = Array.from({ length: 4000 }, () => r.normal());
    const m = xs.reduce((s, v) => s + v, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((s, v) => s + (v - m) ** 2, 0) / (xs.length - 1));
    expect(Math.abs(m)).toBeLessThan(0.08);
    expect(Math.abs(sd - 1)).toBeLessThan(0.08);
    expect(() => r.pick([])).toThrow();
    expect(Number.isFinite(createRng(Number.NaN).random())).toBe(true);
  });
});

describe('profileColumn: numéricos (cálculo independiente)', () => {
  const p = profileColumn(SAMPLE, 'integer');
  it('estadísticos con cuartiles tipo 7', () => {
    const n = p.numeric!;
    expect(n.n).toBe(10);
    expect(n.min).toBe(1);
    expect(n.max).toBe(100);
    expect(n.mean).toBeCloseTo(14.5, 12);
    expect(n.median).toBeCloseTo(5.5, 12);
    expect(n.q1).toBeCloseTo(3.25, 12); // h = 9·0,25 = 2,25 → 3 + 0,25·(4−3)
    expect(n.q3).toBeCloseTo(7.75, 12); // h = 6,75 → 7 + 0,75·(8−7)
    expect(n.iqr).toBeCloseTo(4.5, 12);
    // sd muestral calculada aparte: Σ(x−14,5)² / 9
    const ss = SAMPLE.reduce((s, v) => s + (v - 14.5) ** 2, 0);
    expect(n.sd).toBeCloseTo(Math.sqrt(ss / 9), 10);
    expect(n.fenceLow).toBeCloseTo(3.25 - 6.75, 12);
    expect(n.fenceHigh).toBeCloseTo(7.75 + 6.75, 12);
  });
  it('un atípico de Tukey solo se marca (con su índice de fila); no cambia ni elimina datos', () => {
    expect(p.numeric!.potentialOutliers).toEqual([{ index: 9, value: 100 }]);
    expect(p.count).toBe(10);
    expect(p.numeric!.n).toBe(10); // sigue contado
    expect('severity' in p || 'errors' in p).toBe(false); // sin veredictos
  });
  it('histograma con intervalos fijos, bordes deterministas y suma = n', () => {
    const h = p.numeric!.histogram;
    expect(h).toHaveLength(10);
    expect(h[0].from).toBe(1);
    expect(h[9].to).toBe(100);
    expect(h.reduce((s, b) => s + b.count, 0)).toBe(10);
    expect(h[0].count).toBe(9); // 1..9 caen en [1, 10,9)
    expect(h[9].count).toBe(1); // el máximo cae en el último intervalo (cerrado)
    expect(profileColumn(SAMPLE, 'integer', { bins: 4 }).numeric!.histogram).toHaveLength(4);
    expect(profileColumn(SAMPLE, 'integer').numeric!.histogram).toEqual(h);
  });
  it('mediana y cuartiles con n impar y con cuantil exacto', () => {
    expect(quantileSorted([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(quantileSorted([1, 2, 3, 4, 5], 0.25)).toBe(2);
    expect(quantileSorted([], 0.5)).toBeNull();
  });
});

describe('profileColumn: conteos, tipos y frecuencias', () => {
  const vals: Value[] = ['a', 'b', 'a', null, '', '  ', 'c', '1250', 'a', 'b'];
  const p = profileColumn(vals, 'string');
  it('recuentos', () => {
    expect(p.count).toBe(10);
    expect(p.nulls).toBe(1);
    expect(p.empty).toBe(1);
    expect(p.blank).toBe(1);
    expect(p.distinct).toBe(6); // a, b, '', '  ', c, '1250'
    expect(p.unique).toBe(4); // '', '  ', c, '1250'
    expect(p.cardinality).toBeCloseTo(6 / 9, 12);
  });
  it('top-k ordenado por frecuencia y desempate lexicográfico', () => {
    expect(p.topValues.slice(0, 2).map((e) => [e.label, e.count])).toEqual([['a', 3], ['b', 2]]);
    const tie = profileColumn(['z', 'y', 'x', 'x', 'y'], 'string', { topK: 3 });
    expect(tie.topValues.map((e) => e.label)).toEqual(['x', 'y', 'z']);
    expect(profileColumn(vals, 'string', { topK: 2 }).topValues).toHaveLength(2);
  });
  it('detecta número guardado como texto y fechas / booleanos / decimales', () => {
    expect(p.numericAsText).toBe(1);
    expect(p.types.text).toBe(9);
    expect(p.types.null).toBe(1);
    const mixed = profileColumn([1, 2.5, '2024-02-30', '2024-02-29', true, null, '1.250,5'], 'string');
    expect(mixed.types).toEqual({ integer: 1, decimal: 1, nonFinite: 0, text: 2, date: 1, boolean: 1, null: 1 });
    expect(mixed.numericAsText).toBe(1);
  });
  it('1 y «1» son valores distintos', () => {
    expect(profileColumn([1, '1'], 'string').distinct).toBe(2);
  });
});

describe('profileColumn: texto y fechas', () => {
  it('longitudes y patrones de forma, con y sin colapso', () => {
    const p = profileColumn(['AB-12', 'CD-34', 'xyz', 'a1'], 'string');
    expect(p.text).toMatchObject({ n: 4, minLength: 2, maxLength: 5, meanLength: 3.75, collapsed: false });
    expect(p.text!.topPatterns[0]).toEqual({ pattern: 'aa-99', count: 2 });
    expect(p.text!.distinctPatterns).toBe(3);
    expect(shapeOf('AB-12')).toBe('aa-99');
    expect(shapeOf('AB-12', true)).toBe('a-9');
    const c = profileColumn(['AB-12', 'CD-34', 'xyz'], 'string', { collapsePatterns: true });
    expect(c.text!.collapsed).toBe(true);
    expect(c.text!.topPatterns[0]).toEqual({ pattern: 'a-9', count: 2 });
  });
  it('fechas: mínimo, máximo, rango e inválidas', () => {
    const p = profileColumn(['2024-03-01', '2023-12-31', '2024-13-01', null, '2024-02-29'], 'date');
    expect(p.date).toEqual({ n: 3, invalid: 1, min: '2023-12-31', max: '2024-03-01', spanDays: 61 });
  });
});

describe('bordes: columna vacía, todo nulo, un solo valor', () => {
  it('vacía y toda nula: estadísticos null, sin NaN', () => {
    for (const vals of [[], [null, null, null]] as Value[][]) {
      const p = profileColumn(vals, 'decimal');
      expect(p.numeric).toMatchObject({ n: 0, min: null, max: null, mean: null, median: null, q1: null, q3: null, iqr: null, sd: null, histogram: [], potentialOutliers: [] });
      expect(p.cardinality).toBeNull();
      expect(p.distinct).toBe(0);
      assertFinite(p);
      for (const kind of ['string', 'date', 'integer', 'boolean'] as const) assertFinite(profileColumn(vals, kind));
    }
    expect(profileColumn([], 'string').text).toMatchObject({ minLength: null, maxLength: null, meanLength: null });
    expect(profileColumn([], 'date').date).toMatchObject({ min: null, max: null, spanDays: null });
  });
  it('un solo valor: sd null, iqr 0, sin atípicos', () => {
    const n = profileColumn([5], 'integer').numeric!;
    expect(n).toMatchObject({ n: 1, min: 5, max: 5, mean: 5, median: 5, q1: 5, q3: 5, iqr: 0, sd: null });
    expect(n.potentialOutliers).toEqual([]);
    expect(n.histogram).toEqual([{ from: 5, to: 5, count: 1 }]);
  });
  it('valores constantes y no finitos se excluyen sin producir NaN', () => {
    const p = profileColumn([3, 3, 3, Number.NaN, Number.POSITIVE_INFINITY], 'decimal');
    expect(p.nonFinite).toBe(2);
    expect(p.numeric!.n).toBe(3);
    expect(p.numeric!.sd).toBe(0);
    assertFinite(p.numeric); // topValues devuelve los valores de entrada tal cual (aquí NaN/Infinity)
  });
});

describe('profileTable', () => {
  it('perfila cada columna y tolera columnas ausentes en la fila', () => {
    const table: Table = {
      id: 't', label: 'T', source: 'test',
      columns: [
        { name: 'id', kind: 'integer', label: 'Id', required: true },
        { name: 'f', kind: 'date', label: 'F', required: false },
      ],
      rows: [{ id: 1, f: '2024-01-01' }, { id: 2 }, { id: 3, f: null }],
    };
    const tp = profileTable(table);
    expect(tp.rowCount).toBe(3);
    expect(tp.columns.map((c) => c.name)).toEqual(['id', 'f']);
    expect(tp.columns[1].profile.nulls).toBe(2);
    assertFinite(tp);
  });
});

describe('tratamientos puros y compareProfiles', () => {
  const rows: Row[] = [{ a: 10, g: 'x' }, { a: null, g: 'y' }, { a: 30, g: 'x' }, { a: 1000, g: 'z' }, { g: 'w' }];
  const snapshot = JSON.stringify(rows);

  it('imputeColumn no muta y rellena con mediana / media / constante', () => {
    const med = imputeColumn(rows, 'a', 'median');
    expect(JSON.stringify(rows)).toBe(snapshot);
    expect(med.fillValue).toBe(30); // mediana de 10, 30, 1000
    expect(med.imputed).toBe(2); // null y columna ausente
    expect(med.rows.map((r) => r.a)).toEqual([10, 30, 30, 1000, 30]);
    expect(med.rows[0]).not.toBe(rows[0]);
    const mean = imputeColumn(rows, 'a', 'mean');
    expect(mean.fillValue).toBeCloseTo((10 + 30 + 1000) / 3, 10);
    const cst = imputeColumn(rows, 'a', 'constant', 0);
    expect(cst.rows.map((r) => r.a)).toEqual([10, 0, 30, 1000, 0]);
    expect(rows[1].a).toBeNull();
  });
  it('imputeColumn sin datos o sin constante no toca nada ni produce NaN', () => {
    const none = imputeColumn([{ a: null }], 'a', 'median');
    expect(none).toMatchObject({ imputed: 0, fillValue: null });
    expect(imputeColumn(rows, 'a', 'constant').imputed).toBe(0);
  });
  it('dropRows no muta y reporta lo eliminado', () => {
    const d = dropRows(rows, (r) => r.a === null || r.a === undefined);
    expect(JSON.stringify(rows)).toBe(snapshot);
    expect(d.dropped).toBe(2);
    expect(d.rows).toHaveLength(3);
  });
  it('compareProfiles muestra el efecto de imputar con la media frente a eliminar', () => {
    const before = profileColumn(rows.map((r) => r.a ?? null), 'integer');
    const imputed = profileColumn(imputeColumn(rows, 'a', 'mean').rows.map((r) => r.a ?? null), 'integer');
    const dropped = profileColumn(dropRows(rows, (r) => r.a == null).rows.map((r) => r.a ?? null), 'integer');
    const dImp = Object.fromEntries(compareProfiles(before, imputed).map((d) => [d.metric, d]));
    expect(dImp.mean.delta).toBeCloseTo(0, 9); // imputar con la media no mueve la media…
    expect(dImp.sd.delta!).toBeLessThan(0); // …pero encoge la dispersión
    expect(dImp.n.delta).toBe(0);
    expect(dImp.nulls.delta).toBe(-2);
    const dDrop = Object.fromEntries(compareProfiles(before, dropped).map((d) => [d.metric, d]));
    expect(dDrop.n.delta).toBe(-2);
    expect(dDrop.sd.delta).toBeCloseTo(0, 9); // eliminar ausentes no cambia sd de los presentes
    const empty = compareProfiles(profileColumn([], 'integer'), before);
    expect(empty.find((d) => d.metric === 'mean')!.delta).toBeNull();
    assertFinite(compareProfiles(before, imputed).map((d) => d.delta ?? 0));
  });
  it('profileColumn no muta su entrada', () => {
    const v: Value[] = [3, 1, 2, null];
    profileColumn(v, 'integer');
    expect(v).toEqual([3, 1, 2, null]);
  });
});

describe('revisión DS (Fase 4): bordes numéricos', () => {
  it('DS-06: un rango que desborda no lanza y da un solo intervalo; DS-07: no finitos tienen su propio tipo', async () => {
    const { profileColumn } = await import('../src/simulations/data-quality/domain/profiling');
    const p = profileColumn([-1.7e308, 1.7e308, 0], 'decimal');
    expect(p.numeric?.histogram).toHaveLength(1);
    expect(p.numeric?.histogram[0].count).toBe(3);
    const t = profileColumn([1, Number.NaN, Number.POSITIVE_INFINITY], 'decimal');
    expect(t.types.nonFinite).toBe(2);
    expect(t.types.decimal).toBe(0);
  });
});
