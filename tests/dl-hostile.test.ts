/* B2 · adversarial y propiedades: catálogos hostiles, grafos de 50 000 nodos, ciclos, límites y determinismo. */
import { describe, expect, it } from 'vitest';
import { createRng } from '../src/shared/random/rng';
import { buildCsr } from '../src/simulations/data-lineage/domain/graph/csr';
import { traverse } from '../src/simulations/data-lineage/domain/graph/traverse';
import { findCycles, stronglyConnected } from '../src/simulations/data-lineage/domain/graph/scc';
import { countPaths, shortestPaths } from '../src/simulations/data-lineage/domain/graph/paths';
import { layoutLayers } from '../src/simulations/data-lineage/domain/graph/layout';
import { parseCatalog } from '../src/simulations/data-lineage/domain/graph/catalog';
import { reconcile } from '../src/simulations/data-lineage/domain/graph/reconcile';
import { queryLineage } from '../src/simulations/data-lineage/domain/query';
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { scenarioConfig } from '../src/simulations/data-lineage/domain/data/scenario';
import type { LineageQuery, PipelineRun } from '../src/simulations/data-lineage/domain';
import { ctxFor, engineRun } from './dl-b2-helpers';

function randomGraph(seed: number, n: number, m: number, acyclic: boolean): { from: number[]; to: number[] } {
  const rng = createRng(seed);
  const from: number[] = [];
  const to: number[] = [];
  for (let i = 0; i < m; i++) {
    let a = rng.int(0, n - 1);
    let b = rng.int(0, n - 1);
    if (acyclic) {
      if (a === b) continue;
      if (a > b) [a, b] = [b, a];
    }
    from.push(a);
    to.push(b);
  }
  return { from, to };
}

describe('B2 · propiedades sobre grafos aleatorios (con y sin ciclos)', () => {
  const seeds = Array.from({ length: 40 }, (_, i) => i + 1);
  it.each([true, false])('traverse: termina, sin repetidos, cotas y determinismo (acíclico=%s)', (acyclic) => {
    for (const seed of seeds) {
      const n = 5 + (seed % 40);
      const { from, to } = randomGraph(seed, n, n * 3, acyclic);
      const g = buildCsr(n, from, to);
      for (const direction of ['out', 'in'] as const) {
        const maxNodes = 1 + (seed % 17);
        const opts = { direction, maxDepth: 12, maxNodes, maxEdges: 1 + (seed % 23) };
        const r = traverse(g, seed % n, opts);
        expect(new Set(r.nodes).size).toBe(r.nodes.length);
        expect(r.nodes.length).toBeLessThanOrEqual(maxNodes);
        expect(r.edges.length).toBeLessThanOrEqual(opts.maxEdges);
        expect(r.nodes.length + r.hiddenNodes).toBe(r.totalNodes);
        expect(r.edges.length + r.hiddenEdges).toBe(r.totalEdges);
        expect(Math.max(...r.depth)).toBeLessThanOrEqual(12);
        expect(traverse(g, seed % n, opts)).toEqual(r);
        const full = traverse(g, seed % n, { ...opts, maxNodes: n + 1, maxEdges: 3 * n + 1 });
        expect(full.atDepth).toBeNull();
        expect(full.hiddenNodes + full.hiddenEdges).toBe(0);
      }
    }
  });
  it.each([true, false])('scc: los ciclos informados son cerrados y reales; el DAG no tiene ninguno (acíclico=%s)', (acyclic) => {
    for (const seed of seeds) {
      const n = 4 + (seed % 30);
      const { from, to } = randomGraph(seed + 100, n, n * 2, acyclic);
      const g = buildCsr(n, from, to);
      const f = findCycles(g, 50);
      if (acyclic) expect(f.cyclicComponents).toBe(0);
      const edgeSet = new Set(from.map((a, i) => `${a}>${to[i]}`));
      for (const c of f.cycles) {
        expect(c.witness[0]).toBe(c.witness[c.witness.length - 1]);
        for (let i = 0; i + 1 < c.witness.length; i++) expect(edgeSet.has(`${c.witness[i]}>${c.witness[i + 1]}`)).toBe(true);
      }
      const s = stronglyConnected(g);
      expect(f.cyclicComponents).toBe(Array.from({ length: s.count }, (_, k) => k).filter((k) => s.sizes[k] > 1 || from.some((a, i) => a === to[i] && s.comp[a] === k)).length);
      expect(findCycles(g, 50)).toEqual(f);
    }
  });
  it('paths: el conteo coincide con la enumeración en DAG pequeños y los más cortos están ordenados', () => {
    for (const seed of seeds) {
      const n = 6 + (seed % 6);
      const { from, to } = randomGraph(seed + 200, n, n * 2, true);
      const g = buildCsr(n, from, to);
      const c = countPaths(g, 0, n - 1);
      const sp = shortestPaths(g, 0, n - 1, 5000, 12);
      if ('unavailable' in c) continue;
      if (sp.complete) expect(sp.paths.length).toBe(c.value);
      for (let i = 1; i < sp.paths.length; i++) expect(sp.paths[i].length).toBeGreaterThanOrEqual(sp.paths[i - 1].length);
    }
  });
  it('layout: determinista y cada arista acíclica va de una capa menor a una mayor', () => {
    for (const seed of seeds) {
      const n = 4 + (seed % 20);
      const { from, to } = randomGraph(seed + 300, n, n * 2, true);
      const labels = Array.from({ length: n }, (_, i) => `n${i}`);
      const a = layoutLayers(labels, from, to);
      expect(layoutLayers(labels, from, to).layers).toEqual(a.layers);
      from.forEach((f, i) => expect(a.layerOf[f]).toBeLessThan(a.layerOf[to[i]]));
    }
  });
});

describe('B2 · catálogo hostil', () => {
  const edge = (from: string, to: string, over: object = {}) => ({ from, to, level: 'table', kind: 'value', role: 'copy', ...over });
  it('ciclo gold → silver: se acepta con aviso, se reconcilia y se consulta sin colgarse', () => {
    const c = scenarioConfig('S0');
    const cyc = edge('tbl:gold.ventas_ciudad', 'tbl:silver.ventas');
    const res = runPipeline({ ...c, options: { ...c.options, catalog: { extra: [cyc], remove: [] } } } as never);
    if (res.status !== 'ok') throw new Error('rechazada');
    expect(reconcile(res.run).edges.some((e) => e.from === 'tbl:gold.ventas_ciudad' && e.to === 'tbl:silver.ventas')).toBe(true);
    for (const dir of ['upstream', 'downstream'] as const) {
      const r = queryLineage(res.run, { kind: dir, from: 'tbl:silver.ventas' } as unknown as LineageQuery, ctxFor());
      expect(r.status).toBe('ok');
      if (r.status === 'ok') {
        const d = r.data as unknown as { nodes: { id: string }[]; cycles: unknown[] };
        expect(new Set(d.nodes.map((n) => n.id)).size).toBe(d.nodes.length);
        expect(d.cycles.length).toBeGreaterThan(0);
      }
    }
    const e = queryLineage(res.run, { kind: 'explainPath', from: 'tbl:silver.ventas', to: 'tbl:gold.ventas_ciudad' } as unknown as LineageQuery, ctxFor());
    expect(e.status).toBe('ok');
  });
  it('aristas a nodos inexistentes, autobucles, duplicados y basura se rechazan con motivo y sin eco', () => {
    const hostile: unknown[] = [
      { edges: [edge('tbl:gold.ventas_ciudad', 'tbl:no.existe')] },
      { edges: [edge('tbl:gold.ventas_ciudad', 'tbl:gold.ventas_ciudad')] },
      { edges: [edge('tbl:gold.ventas_ciudad', 'tbl:silver.ventas'), edge('tbl:gold.ventas_ciudad', 'tbl:silver.ventas')] },
      { edges: 'x' }, { edges: [null] }, { edges: [[]] }, { edges: [{}] }, null, undefined, 3, 'texto', [],
      { edges: [edge('tbl:gold.ventas_ciudad', 'tbl:silver.ventas', { level: 'planeta' })] },
      { edges: [edge('SECRETO-900100001', 'tbl:silver.ventas')] },
      { edges: [], classification: { 'crm.clientes.documento': 'ultra' } },
      JSON.parse('{"edges":[],"__proto__":{"polluted":true}}'),
    ];
    for (const h of hostile) {
      const r = parseCatalog(h, { knownNodes: new Set(['tbl:gold.ventas_ciudad', 'tbl:silver.ventas']) });
      if (!r.ok) {
        expect(r.reasons.length).toBeGreaterThan(0);
        expect(JSON.stringify(r)).not.toContain('900100001');
      }
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
  it('catálogos de gran tamaño se rechazan por tamaño, no por agotar memoria', () => {
    const big = { edges: Array.from({ length: 50_000 }, (_, i) => edge('tbl:gold.ventas_ciudad', 'tbl:silver.ventas', { role: i % 2 ? 'copy' : 'aggregate' })) };
    const r = parseCatalog(big);
    expect(r.ok).toBe(false);
  });
});

describe('B2 · consultas hostiles sobre una ejecución real', () => {
  it('entradas basura nunca lanzan', () => {
    const run = engineRun('S0');
    const junk: unknown[] = [undefined, null, 0, '', [], {}, { kind: null }, { kind: 'upstream' }, { kind: 'upstream', from: {} }, { kind: 'upstream', from: 'tbl:crm.clientes', maxDepth: 'x' },
      { kind: 'upstream', from: 'tbl:crm.clientes', kinds: 'value' }, { kind: 'upstream', from: 'tbl:crm.clientes', levels: [1] }, { kind: 'contributions' }, { kind: 'contributions', cell: null },
      { kind: 'impact' }, { kind: 'impact', change: {}, mode: 'raro' }, { kind: 'rootCause' }, { kind: 'rootCause', cell: {}, expected: NaN }, { kind: 'explainPath' },
      { kind: 'upstream', from: 'rec:gold.ventas_ciudad@1#9999' }, { kind: 'upstream', from: 'rec:gold.ventas_ciudad@99#1' }, { kind: '__proto__' }, { kind: 'upstream', from: 'x'.repeat(100000) }];
    for (const q of junk) expect(() => queryLineage(run, q as never, ctxFor())).not.toThrow();
    for (const q of junk) expect(['invalid', 'not-evaluable', 'ok']).toContain(queryLineage(run, q as never, ctxFor()).status);
  });
  it('ejecuciones deformadas (aristas con extremos basura, procedencia inconsistente) no lanzan', () => {
    const base = engineRun('S0');
    const bad = {
      ...base,
      emitted: { ...base.emitted, edges: [...base.emitted.edges, { ...base.emitted.edges[0], from: 'basura', id: 'x' }, { ...base.emitted.edges[0], to: 'tbl:gold.ventas_ciudad', from: 'tbl:gold.ventas_ciudad', id: 'y' }] },
      emitted2: undefined,
    } as unknown as PipelineRun;
    for (const q of [{ kind: 'upstream', from: 'tbl:silver.ventas' }, { kind: 'contributions', cell: { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' } }] as unknown as LineageQuery[]) {
      expect(() => queryLineage(bad, q, ctxFor())).not.toThrow();
    }
  });
  it('límites de ctx inválidos se ignoran; los válidos se respetan y no se pueden exceder', () => {
    const run = engineRun('S0');
    const q = { kind: 'upstream', from: 'col:ind.total_ventas.total_cop' } as unknown as LineageQuery;
    const huge = queryLineage(run, q, ctxFor('custodio', { limits: { maxNodes: 1e12, maxEdges: -5, maxDepth: NaN } } as never));
    expect(huge.status).toBe('ok');
    const tiny = queryLineage(run, q, ctxFor('custodio', { limits: { maxNodes: 2 } } as never));
    expect(tiny.status === 'ok' && (tiny.data as unknown as { nodes: unknown[] }).nodes.length).toBe(2);
  });
});

describe('B2 · 50 000 nodos sin desbordar la pila', () => {
  const N = 50_000;
  it('cadena larga: traverse, scc, ciclos, layout y caminos terminan (iterativos)', () => {
    const from = Array.from({ length: N - 1 }, (_, i) => i);
    const to = Array.from({ length: N - 1 }, (_, i) => i + 1);
    const g = buildCsr(N, from, to);
    const t0 = performance.now();
    const r = traverse(g, 0, { direction: 'out', maxDepth: N, maxNodes: N, maxEdges: N });
    const t1 = performance.now();
    const s = stronglyConnected(g);
    const t2 = performance.now();
    console.log(`[B2 50k cadena] traverse ${(t1 - t0).toFixed(1)} ms; scc ${(t2 - t1).toFixed(1)} ms`);
    expect(r.nodes.length).toBe(N);
    expect(r.depth[N - 1]).toBe(N - 1);
    expect(s.count).toBe(N);
    expect(findCycles(g, 5).cyclicComponents).toBe(0);
    expect(countPaths(g, 0, N - 1)).toEqual({ value: 1, saturated: false });
    const layers = layoutLayers(Array.from({ length: N }, (_, i) => `n${i}`), from, to);
    expect(layers.layers.length).toBe(N);
  });
  it('anillo gigante: una sola componente y un testigo cerrado', () => {
    const from = Array.from({ length: N }, (_, i) => i);
    const to = Array.from({ length: N }, (_, i) => (i + 1) % N);
    const g = buildCsr(N, from, to);
    const t0 = performance.now();
    const f = findCycles(g, 3);
    const t1 = performance.now();
    console.log(`[B2 50k anillo] scc + testigo ${(t1 - t0).toFixed(1)} ms`);
    expect(f.cyclicComponents).toBe(1);
    expect(f.cycles[0].size).toBe(N);
    expect(f.cycles[0].witness.length).toBe(N + 1);
    const r = traverse(g, 0, { direction: 'in', maxDepth: N, maxNodes: N, maxEdges: N });
    expect(r.nodes.length).toBe(N);
  });
  it('grafo aleatorio denso con ciclos y autobucles: presupuesto respetado', () => {
    const { from, to } = randomGraph(7, N, N * 4, false);
    const g = buildCsr(N, from, to);
    const t0 = performance.now();
    const r = traverse(g, 0, { direction: 'out', maxDepth: 12, maxNodes: 1000, maxEdges: 3000 });
    const t1 = performance.now();
    const s = stronglyConnected(g);
    const t2 = performance.now();
    console.log(`[B2 50k aleatorio] traverse ${(t1 - t0).toFixed(1)} ms; scc ${(t2 - t1).toFixed(1)} ms`);
    expect(r.nodes.length).toBeLessThanOrEqual(1000);
    expect(r.nodes.length + r.hiddenNodes).toBe(r.totalNodes);
    expect(s.count).toBeGreaterThan(0);
  });
  it('aristas hacia nodos fuera de rango se rechazan al construir el CSR', () => {
    expect(() => buildCsr(3, [0, 1], [1, 7])).toThrow(RangeError);
    expect(() => buildCsr(3, [0, -1], [1, 2])).toThrow(RangeError);
  });
});
