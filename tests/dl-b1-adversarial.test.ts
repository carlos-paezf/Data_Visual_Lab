/**
 * B1 · adversariales: configuración hostil, columnas inexistentes, NaN, tamaños fuera de cota → `rejected` con motivos,
 * nunca una excepción. Los motivos llevan rutas, nunca valores (I13).
 */
import { describe, expect, it } from 'vitest';
import { parsePipelineConfig, runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { SCENARIOS } from '../src/simulations/data-lineage/domain/data/scenario';
import { MAX_CATALOG_EDGES, MAX_SOURCE_ROWS_EXPERIMENTAL } from '../src/simulations/data-lineage/domain';
import type { PipelineConfig } from '../src/simulations/data-lineage/domain';
import { createRng } from '../src/shared/random/rng';
import { ok } from './dl-b1-util';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const base = (): Any => structuredClone(SCENARIOS.S0) as unknown as Any;
const run = (c: unknown) => runPipeline(c as PipelineConfig);
function rejected(c: unknown, pattern?: RegExp): readonly string[] {
  const r = run(c);
  expect(r.status).toBe('rejected');
  if (r.status !== 'rejected') return [];
  expect(r.reasons.length).toBeGreaterThan(0);
  if (pattern) expect(r.reasons.join(' | ')).toMatch(pattern);
  return r.reasons;
}

describe('entradas que no son una configuración', () => {
  it.each([null, undefined, 0, 7, 'texto', true, [], [1, 2], () => 1, Symbol('x'), 10n])('%s → rejected', (v) => {
    expect(() => run(v)).not.toThrow();
    expect(run(v).status).toBe('rejected');
  });
  it('objeto vacío y versión de esquema equivocada', () => {
    rejected({}, /schemaVersion|sources/);
    const c = base();
    c.schemaVersion = 2;
    rejected(c, /schemaVersion/);
  });
  it('instancias de clase, Date, Map y objetos con prototipo ajeno no se aceptan como filas', () => {
    for (const bad of [new Date(0), new Map(), new Set(), Object.create({ x: 1 })]) {
      const c = base();
      c.sources.ventas.rows[0] = bad;
      rejected(c, /fila/);
    }
  });
});

describe('valores numéricos hostiles', () => {
  const cases: [string, unknown][] = [
    ['NaN', NaN],
    ['Infinity', Infinity],
    ['-Infinity', -Infinity],
    ['decimal', 1.5],
    ['fuera del rango seguro', 2 ** 60],
    ['mayor que la cota', 1_000_000_001],
    ['BigInt', 5n],
    ['objeto', {}],
    ['arreglo', [1]],
    ['booleano', true],
    ['indefinido', undefined],
  ];
  it.each(cases)('importe %s en una fila → rejected sin eco del valor', (_name, value) => {
    const c = base();
    c.sources.ventas.rows[1].importe_cop = value;
    const reasons = rejected(c, /\$\.sources\.ventas\.rows\[1\]\.importe_cop/);
    for (const r of reasons) expect(r).not.toMatch(/1\.5|1000000001|NaN|Infinity/);
  });
  it.each(cases)('semilla %s → rejected o ajustada, nunca excepción', (_name, value) => {
    const c = base();
    c.seed = value;
    expect(() => run(c)).not.toThrow();
  });
  it('semilla fuera de [0, 2^32−1] se ajusta (con ajuste explicado) y la ejecución sigue', () => {
    const c = base();
    c.seed = 2 ** 40;
    const p = parsePipelineConfig(c);
    expect(p.ok).toBe(true);
    if (p.ok) {
      expect(p.config.seed).toBe(4294967295);
      expect(p.adjustments.join(' ')).toMatch(/seed/);
    }
    expect(run(c).status).toBe('ok');
  });
  it('min de la regla y versión fuera de cota', () => {
    for (const patch of [{ min: NaN }, { min: 2 ** 55 }, { version: 0 }, { version: 1.5 }, { inclusive: 'sí' }, { column: 'no válida' }, { id: 'otra-regla' }]) {
      const c = base();
      c.rule = { ...c.rule, ...patch };
      rejected(c, /\$\.rule/);
    }
  });
});

describe('columnas inexistentes y nombres hostiles', () => {
  it('nombres de columna no válidos o peligrosos en el esquema', () => {
    for (const name of ['', 'con espacio', 'a.b', '1abc', '__proto__', 'constructor', 'prototype', 'x'.repeat(65), 'ñandú', 'a|b', 'a#b']) {
      const c = base();
      c.sources.ventas.schema = ['txn', 'cliente', name, 'fecha'];
      c.sources.ventas.rows = [];
      rejected(c, /schema\[2\]/);
    }
  });
  it('columna repetida y esquema vacío', () => {
    const c = base();
    c.sources.ventas.schema = ['txn', 'txn'];
    c.sources.ventas.rows = [];
    rejected(c, /repetida/);
    const d = base();
    d.sources.clientes.schema = [];
    d.sources.clientes.rows = [];
    rejected(d, /vacío/);
  });
  it('una fila con una columna que no está en el esquema', () => {
    const c = base();
    c.sources.ventas.rows[0].extra = 1;
    rejected(c, /no está en el esquema/);
  });
  it('un set-cell sobre una columna inexistente rechaza al ejecutar (ruta del cambio, sin nombre de la columna ajena)', () => {
    const c = base();
    c.epochs = [{ label: 'x', at: 10, reprocess: true, changes: [{ kind: 'set-cell', source: 'ventas', row: { key: 'T001' }, column: 'columna_fantasma', value: 1 }] }];
    const reasons = rejected(c, /\$\.epochs\[0\]\.changes\[0\].*no existe/);
    expect(reasons.join(' ')).not.toContain('fantasma');
  });
  it('un renombre de una columna inexistente o hacia una existente rechaza', () => {
    for (const [from, to] of [['nada', 'otra'], ['importe_cop', 'fecha']]) {
      const c = base();
      c.epochs = [{ label: 'x', at: 10, reprocess: true, changes: [{ kind: 'rename-column', source: 'ventas', from, to }] }];
      rejected(c, /changes\[0\]/);
    }
  });
  it('una regla sobre una columna que no existe NO es una configuración inválida: la validación falla con column-not-found (E5)', () => {
    const c = base();
    c.rule.column = 'monto_cop';
    const r = ok(c as PipelineConfig);
    const v = r.runs.find((x) => x.processId === 'validate');
    expect(v).toMatchObject({ status: 'failed', reason: 'column-not-found' });
    expect(v?.ops[0].column).toBe('monto_cop');
    expect(r.runs.filter((x) => x.status === 'skipped').map((x) => x.reason)).toEqual(Array(5).fill('upstream-failed'));
  });
  it('falta de columnas que consumen otras operaciones: fallo localizado, no excepción', () => {
    for (const [source, drop, process, column] of [
      ['ventas', 'txn', 'dedupe', 'txn'],
      ['clientes', 'cliente', 'integrate', 'cliente'],
      ['clientes', 'ciudad', 'integrate', 'ciudad'],
    ] as const) {
      const c = base();
      const s = c.sources[source];
      s.schema = s.schema.filter((x: string) => x !== drop);
      s.rows = s.rows.map((r: Any) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== drop)));
      const r = ok(c as PipelineConfig);
      const failed = r.runs.find((x) => x.status === 'failed');
      expect(failed?.processId, `${source}.${drop}`).toBe(process);
      expect(failed?.reason).toBe('column-not-found');
      expect(failed?.ops.find((o) => o.status === 'failed')?.column).toBe(column);
    }
  });
  it('una regla sobre una columna de texto: ninguna fila la cumple, todas quedan rechazadas y el total queda ausente (no 0)', () => {
    const c = base();
    c.rule = { ...c.rule, column: 'cliente' }; // la regla mira otra columna: ninguna fila numérica la cumple → todas rechazadas
    const r = ok(c as PipelineConfig);
    expect(r.runs.find((x) => x.processId === 'validate')?.ops[0].rejected).toBe(7);
    expect(r.tables['ind.total_ventas@1']).toEqual([]);
  });
});

describe('tamaños fuera de cota', () => {
  it('más filas que MAX_SOURCE_ROWS_EXPERIMENTAL → rejected sin recorrerlas', () => {
    const c = base();
    c.sources.ventas.rows = Array.from({ length: MAX_SOURCE_ROWS_EXPERIMENTAL + 1 }, () => ({ txn: 'T', cliente: 'C01', importe_cop: 1, fecha: 'x' }));
    rejected(c, /demasiados elementos/);
  });
  it('más columnas, épocas, cambios, selectores y aristas de catálogo que las cotas', () => {
    const wide = base();
    wide.sources.ventas.schema = Array.from({ length: 40 }, (_, i) => `c${i}`);
    wide.sources.ventas.rows = [];
    rejected(wide, /demasiados/);
    const eps = base();
    eps.epochs = Array.from({ length: 9 }, (_, i) => ({ label: 'x', at: 10 + i, reprocess: false, changes: [] }));
    rejected(eps, /epochs/);
    const chg = base();
    chg.epochs = [{ label: 'x', at: 10, reprocess: false, changes: Array.from({ length: 65 }, () => ({ kind: 'drop-source', source: 'ventas' })) }];
    rejected(chg, /changes/);
    const loss = base();
    loss.options.evidenceLoss = Array.from({ length: 65 }, () => ({ processId: 'validate', epoch: 0 }));
    rejected(loss, /evidenceLoss/);
    const cat = base();
    cat.options.catalog.extra = Array.from({ length: MAX_CATALOG_EDGES + 1 }, () => ({ from: 'tbl:raw.clientes', to: 'tbl:silver.ventas', level: 'table', kind: 'value', role: 'copy' }));
    rejected(cat, /catalog\.extra/);
  });
  it('cadenas enormes y etiquetas de época larguísimas', () => {
    const c = base();
    c.sources.ventas.rows[0].txn = 'x'.repeat(10_000);
    rejected(c, /demasiado largo/);
    const d = base();
    d.epochs = [{ label: 'y'.repeat(100_000), at: 10, reprocess: false, changes: [] }];
    rejected(d, /label/);
  });
  it('un duplicate-row que superaría el máximo de filas rechaza al ejecutar', () => {
    const c = base();
    c.sources.ventas.rows = Array.from({ length: MAX_SOURCE_ROWS_EXPERIMENTAL }, (_, i) => ({ txn: `T${i}`, cliente: 'C01', importe_cop: 1, fecha: '2026-01-01' }));
    c.epochs = [{ label: 'x', at: 10, reprocess: false, changes: [{ kind: 'duplicate-row', source: 'ventas', row: { key: 'T0' } }] }];
    rejected(c, /máximo de filas/);
  });
});

describe('estructura hostil', () => {
  it('épocas fuera de orden, instantes no enteros y negativos', () => {
    for (const at of [[10, 10], [20, 10], [-1], [1.5], [NaN]]) {
      const c = base();
      c.epochs = at.map((x) => ({ label: 'x', at: x, reprocess: false, changes: [] }));
      rejected(c, /\.at/);
    }
  });
  it('una época con at ≤ loadedAt de las fuentes', () => {
    const c = base();
    c.epochs = [{ label: 'x', at: 0, reprocess: false, changes: [] }];
    rejected(c, /posterior/);
  });
  it('cambios mal formados', () => {
    for (const ch of [null, 3, {}, { kind: 'explota' }, { kind: 'set-cell' }, { kind: 'set-cell', source: 'otra', row: { key: 'T001' }, column: 'txn', value: 1 }, { kind: 'delete-row', source: 'ventas', row: { key: '' } }, { kind: 'delete-row', source: 'ventas', row: { key: 'a#b' } }, { kind: 'delete-row', source: 'ventas', row: { key: 'T001', occurrence: 0 } }, { kind: 'set-cell', source: 'ventas', row: { key: 'T001' }, column: 'txn', value: {} }]) {
      const c = base();
      c.epochs = [{ label: 'x', at: 10, reprocess: false, changes: [ch] }];
      rejected(c, /changes\[0\]/);
    }
  });
  it('opciones mal formadas y selectores de proceso desconocidos', () => {
    const patches: Any[] = [
      { dedupePolicy: 'keep-middle' },
      { dimensionDedupe: 'sí' },
      { inference: 1 },
      { evidenceLoss: [{ processId: 'no-existe', epoch: 0 }] },
      { evidenceLoss: [{ processId: 'validate', epoch: 5 }] },
      { evidenceLoss: [{ processId: 'validate', epoch: -1 }] },
      { emissionGaps: [{ processId: 'validate', epoch: 0, kind: 'nada' }] },
      { emissionGaps: 'x' },
      { catalog: { extra: [{ from: 'x', to: 'y', level: 'table', kind: 'value', role: 'copy' }] } },
      { catalog: { extra: [{ from: 'tbl:raw.clientes', to: 'tbl:silver.ventas', level: 'table', kind: 'value', role: 'rule' }] } },
      { catalog: { extra: [{ from: 'tbl:raw.clientes', to: 'tbl:silver.ventas', level: 'table', kind: 'execution', role: 'consumed' }] } },
      { catalog: { extra: [{ from: 'tbl:raw.clientes', to: 'tbl:silver.ventas', level: 'fila', kind: 'value', role: 'copy' }] } },
    ];
    for (const p of patches) {
      const c = base();
      c.options = { ...c.options, ...p };
      rejected(c, /options/);
    }
  });
  it('getters y proxies hostiles que lanzan se capturan', () => {
    const c = base();
    Object.defineProperty(c.sources.ventas, 'rows', {
      get() {
        throw new Error('boom');
      },
      enumerable: true,
    });
    expect(() => run(c)).not.toThrow();
    rejected(c, /no se pudo leer/);
    const proxy = new Proxy(base(), {
      get() {
        throw new Error('boom');
      },
      getPrototypeOf() {
        throw new Error('boom');
      },
    });
    expect(() => run(proxy)).not.toThrow();
    expect(run(proxy).status).toBe('rejected');
  });
  it('referencias circulares en valores de celda se rechazan (no son escalares)', () => {
    const cyc: Any = {};
    cyc.self = cyc;
    const c = base();
    c.sources.ventas.rows[0].fecha = cyc;
    rejected(c, /valor de celda no admitido/);
  });
  it('contaminación de prototipo: `__proto__` como clave no altera Object.prototype ni entra al esquema', () => {
    const c = JSON.parse(JSON.stringify(base()));
    const row = JSON.parse('{"txn":"T1","cliente":"C01","importe_cop":5,"fecha":"2026-01-01","__proto__":{"polluted":true}}');
    c.sources.ventas.rows = [row];
    run(c);
    expect(({} as Any).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
  });
  it('un ejecutor con entrada hostil de ganchos no lanza', () => {
    expect(() => runPipeline(SCENARIOS.S0, { skipDedupe: 'sí' } as never)).not.toThrow();
    expect(() => runPipeline(SCENARIOS.S0, null as never)).not.toThrow();
  });
  it('retirar la fuente (incidente 7): la ingesta falla con source-unavailable y el resto se omite', () => {
    const c = base();
    c.epochs = [{ label: 'sin Ventas', at: 10, reprocess: true, changes: [{ kind: 'drop-source', source: 'ventas' }] }];
    const r = ok(c as PipelineConfig);
    const e1 = r.runs.filter((x) => x.epoch === 1);
    expect(e1.find((x) => x.processId === 'ingest-ventas')).toMatchObject({ status: 'failed', reason: 'source-unavailable', inputs: [], outputs: [] });
    expect(e1.filter((x) => x.status === 'skipped').map((x) => `${x.processId}:${x.reason}`)).toEqual([
      'ingest-crm:no-change',
      'validate:upstream-failed',
      'dedupe:upstream-failed',
      'integrate:upstream-failed',
      'aggregate:upstream-failed',
      'indicators:upstream-failed',
      'consume:upstream-failed',
    ]);
  });
});

describe('fuzz: mutaciones aleatorias de una configuración válida', () => {
  const GARBAGE: unknown[] = [null, undefined, NaN, Infinity, -0, 'x', '', 'x'.repeat(5000), [], {}, [null], { a: 1 }, 1e300, -1, 2 ** 53, true, 5n, () => 0];
  function paths(v: unknown, prefix: (string | number)[] = [], out: (string | number)[][] = []): (string | number)[][] {
    out.push(prefix);
    if (Array.isArray(v)) v.forEach((x, i) => paths(x, [...prefix, i], out));
    else if (typeof v === 'object' && v !== null) for (const k of Object.keys(v)) paths((v as Any)[k], [...prefix, k], out);
    return out;
  }
  it('400 mutaciones: siempre ok o rejected con motivos; nunca una excepción', () => {
    const rng = createRng(20261210);
    const original = { ...base(), epochs: structuredClone(SCENARIOS.E7.epochs) } as Any;
    const all = paths(original).filter((p) => p.length > 0);
    let rejects = 0;
    for (let i = 0; i < 400; i++) {
      const c = structuredClone(original) as Any;
      const n = rng.int(1, 3);
      for (let k = 0; k < n; k++) {
        const path = rng.pick(all);
        let node: Any = c;
        for (const seg of path.slice(0, -1)) node = node?.[seg];
        if (node !== undefined && node !== null && typeof node === 'object') node[path[path.length - 1]] = rng.pick(GARBAGE);
      }
      let result: ReturnType<typeof run> | undefined;
      expect(() => {
        result = run(c);
      }, `mutación ${i}`).not.toThrow();
      if (result?.status === 'rejected') {
        rejects++;
        expect(result.reasons.length).toBeGreaterThan(0);
        expect(result.reasons.length).toBeLessThanOrEqual(24);
        for (const m of result.reasons) expect(typeof m).toBe('string');
      } else expect(result?.status).toBe('ok');
    }
    expect(rejects).toBeGreaterThan(50);
  });
});
