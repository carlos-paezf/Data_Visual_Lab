/** B2 · grafo: CSR, recorrido por niveles, Tarjan iterativo, caminos, capas, catálogo, reconciliación, inferencia y caché. */
import { describe, expect, it } from 'vitest';
import { checkedAdd } from '../src/shared/numeric';
import { buildCsr } from '../src/simulations/data-lineage/domain/graph/csr';
import { traverse } from '../src/simulations/data-lineage/domain/graph/traverse';
import { findCycles, stronglyConnected } from '../src/simulations/data-lineage/domain/graph/scc';
import { countPaths, shortestPaths } from '../src/simulations/data-lineage/domain/graph/paths';
import { layoutLayers } from '../src/simulations/data-lineage/domain/graph/layout';
import { parseCatalog } from '../src/simulations/data-lineage/domain/graph/catalog';
import { reconcile } from '../src/simulations/data-lineage/domain/graph/reconcile';
import { INFERENCE_RULES, inferEdges } from '../src/simulations/data-lineage/domain/graph/infer';
import { buildGraphIndex, getGraphIndex, hasCachedIndex } from '../src/simulations/data-lineage/domain/graph/adjacency';
import { buildRecordLayer, buildProvIndex } from '../src/simulations/data-lineage/domain/graph/records';
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { scenarioConfig } from '../src/simulations/data-lineage/domain/data/scenario';
import { isRoleValidForKind } from '../src/simulations/data-lineage/domain';
import type { PipelineConfig, PipelineRun } from '../src/simulations/data-lineage/domain';
import { buildMiniRun, miniRun } from './dl-helpers';
import { engineRun } from './dl-b2-helpers';

const csr = (n: number, edges: [number, number][]) => buildCsr(n, edges.map((e) => e[0]), edges.map((e) => e[1]));

describe('B2 · traverse', () => {
  const diamond = csr(5, [[0, 1], [0, 2], [1, 3], [2, 3], [3, 4]]);
  it('BFS por niveles: profundidad, orden y totales', () => {
    const r = traverse(diamond, 0, { direction: 'out', maxDepth: 12, maxNodes: 100, maxEdges: 100 });
    expect(r.nodes).toEqual([0, 1, 2, 3, 4]);
    expect(r.depth).toEqual([0, 1, 1, 2, 3]);
    expect(r.totalEdges).toBe(5);
    expect(r.atDepth).toBeNull();
  });
  it('hacia atrás (upstream)', () => {
    expect(traverse(diamond, 4, { direction: 'in', maxDepth: 12, maxNodes: 100, maxEdges: 100 }).nodes).toEqual([4, 3, 1, 2, 0]);
  });
  it('respeta maxDepth', () => {
    const r = traverse(diamond, 0, { direction: 'out', maxDepth: 1, maxNodes: 100, maxEdges: 100 });
    expect(r.nodes).toEqual([0, 1, 2]);
    expect(Math.max(...r.depth)).toBe(1);
  });
  it('maxDepth CUENTA lo que no muestra: nodos y aristas ocultos y atDepth = maxDepth + 1 (I18)', () => {
    const r = traverse(diamond, 0, { direction: 'out', maxDepth: 1, maxNodes: 100, maxEdges: 100 });
    expect(r.nodes).toEqual([0, 1, 2]);
    expect(r.hiddenNodes).toBe(2); // 3 y 4
    expect(r.totalNodes).toBe(5);
    expect(r.edges).toHaveLength(2);
    expect(r.hiddenEdges).toBe(3); // 1→3, 2→3, 3→4
    expect(r.totalEdges).toBe(5);
    expect(r.atDepth).toBe(2);
    expect(r.nodes.length + r.hiddenNodes).toBe(r.totalNodes);
    expect(r.edges.length + r.hiddenEdges).toBe(r.totalEdges);
    const full = traverse(diamond, 0, { direction: 'out', maxDepth: 12, maxNodes: 100, maxEdges: 100 });
    expect(r.totalNodes).toBe(full.totalNodes);
    expect(r.totalEdges).toBe(full.totalEdges);
    // Sin nada más allá de la profundidad pedida no hay truncamiento.
    const two = traverse(diamond, 0, { direction: 'out', maxDepth: 2, maxNodes: 100, maxEdges: 100 });
    expect(two.hiddenNodes).toBe(1);
    expect(two.atDepth).toBe(3);
    const all = traverse(diamond, 0, { direction: 'out', maxDepth: 3, maxNodes: 100, maxEdges: 100 });
    expect(all.hiddenNodes).toBe(0);
    expect(all.atDepth).toBeNull();
  });
  it('presupuesto: completo hasta atDepth−1 y shown + hidden = total (I18)', () => {
    const r = traverse(diamond, 0, { direction: 'out', maxDepth: 12, maxNodes: 4, maxEdges: 100 });
    expect(r.nodes).toEqual([0, 1, 2, 3]);
    expect(r.atDepth).toBe(3);
    expect(r.nodes.length + r.hiddenNodes).toBe(r.totalNodes);
    expect(r.edges.length + r.hiddenEdges).toBe(r.totalEdges);
  });
  it('un nivel partido se trunca de forma determinista', () => {
    const star = csr(6, [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5]]);
    const r = traverse(star, 0, { direction: 'out', maxDepth: 3, maxNodes: 3, maxEdges: 100 });
    expect(r.nodes).toEqual([0, 1, 2]);
    expect(r.atDepth).toBe(1);
    expect(r.hiddenNodes).toBe(3);
  });
  it('tope de aristas', () => {
    const r = traverse(diamond, 0, { direction: 'out', maxDepth: 12, maxNodes: 100, maxEdges: 2 });
    expect(r.edges.length).toBe(2);
    expect(r.hiddenEdges).toBe(3);
    expect(r.atDepth).not.toBeNull();
  });
  it('termina con ciclos y autobucles; el filtro de aristas se respeta', () => {
    const cyc = csr(3, [[0, 1], [1, 2], [2, 0], [1, 1]]);
    const r = traverse(cyc, 0, { direction: 'out', maxDepth: 12, maxNodes: 100, maxEdges: 100 });
    expect(r.nodes).toEqual([0, 1, 2]);
    expect(new Set(r.nodes).size).toBe(r.nodes.length);
    const f = traverse(cyc, 0, { direction: 'out', maxDepth: 12, maxNodes: 100, maxEdges: 100, edgeAllowed: (e) => e !== 0 });
    expect(f.nodes).toEqual([0]);
  });
  it('revisit (gancho) duplica nodos en un ciclo pero termina', () => {
    const cyc = csr(2, [[0, 1], [1, 0]]);
    const r = traverse(cyc, 0, { direction: 'out', maxDepth: 12, maxNodes: 50, maxEdges: 100, revisit: true });
    expect(new Set(r.nodes).size).toBeLessThan(r.nodes.length);
  });
});

describe('B2 · scc (Tarjan iterativo)', () => {
  it('componentes y ciclos con camino testigo cerrado', () => {
    const g = csr(6, [[0, 1], [1, 2], [2, 0], [3, 4], [4, 4], [2, 3]]);
    const s = stronglyConnected(g);
    expect(s.comp[0]).toBe(s.comp[1]);
    expect(s.comp[1]).toBe(s.comp[2]);
    expect(s.comp[3]).not.toBe(s.comp[4]);
    const f = findCycles(g, 5);
    expect(f.cyclicComponents).toBe(2);
    expect(f.cycles[0].witness).toEqual([0, 1, 2, 0]);
    expect(f.cycles[0].size).toBe(3);
    expect(f.cycles[1].witness).toEqual([4, 4]);
  });
  it('maxReports limita los informes pero no el conteo', () => {
    const g = csr(6, [[0, 1], [1, 0], [2, 3], [3, 2], [4, 5], [5, 4]]);
    const f = findCycles(g, 2);
    expect(f.cycles.length).toBe(2);
    expect(f.cyclicComponents).toBe(3);
  });
  it('un DAG no tiene ciclos', () => {
    expect(findCycles(csr(3, [[0, 1], [1, 2]]), 5).cyclicComponents).toBe(0);
  });
});

describe('B2 · paths', () => {
  it('cuenta caminos en un DAG y lista los más cortos en orden', () => {
    const g = csr(5, [[0, 1], [0, 2], [1, 3], [2, 3], [3, 4], [0, 3]]);
    expect(countPaths(g, 0, 4)).toEqual({ value: 3, saturated: false });
    const sp = shortestPaths(g, 0, 4, 10, 12);
    expect(sp.paths.map((p) => p.length)).toEqual([2, 3, 3]);
    expect(sp.complete).toBe(true);
    expect(shortestPaths(g, 0, 4, 1, 12).paths.length).toBe(1);
  });
  it('caso trivial y sin camino', () => {
    const g = csr(3, [[0, 1]]);
    expect(countPaths(g, 0, 0)).toEqual({ value: 1, saturated: false });
    expect(countPaths(g, 0, 2)).toEqual({ value: 0, saturated: false });
    expect(shortestPaths(g, 0, 2, 5, 12).paths).toEqual([]);
  });
  it('con un ciclo entre los extremos el conteo no está disponible, con motivo', () => {
    const g = csr(4, [[0, 1], [1, 2], [2, 1], [2, 3]]);
    const c = countPaths(g, 0, 3);
    expect('unavailable' in c && c.unavailable.length > 0).toBe(true);
    expect(shortestPaths(g, 0, 3, 5, 12).paths.length).toBe(1);
  });
  it('satura con checkedAdd en vez de desbordar (2^60 caminos)', () => {
    const layers = 60;
    const from: number[] = [];
    const to: number[] = [];
    for (let i = 0; i < layers; i++) for (let k = 0; k < 2; k++) {
      from.push(i);
      to.push(i + 1);
    }
    const c = countPaths(buildCsr(layers + 1, from, to), 0, layers);
    expect(c).toEqual({ value: Number.MAX_SAFE_INTEGER, saturated: true });
    expect(checkedAdd(Number.MAX_SAFE_INTEGER, 1).ok).toBe(false);
    const exact = countPaths(buildCsr(51, from.slice(0, 100), to.slice(0, 100)), 0, 50);
    expect(exact).toEqual({ value: 2 ** 50, saturated: false });
  });
  it('maxLen acota la longitud de los caminos listados', () => {
    const g = csr(4, [[0, 1], [1, 2], [2, 3]]);
    expect(shortestPaths(g, 0, 3, 5, 2).paths).toEqual([]);
  });
});

describe('B2 · layout', () => {
  it('capas por camino más largo, ciclos colapsados, determinista', () => {
    const labels = ['a', 'b', 'c', 'd', 'e'];
    const from = [0, 1, 1, 2, 3, 4];
    const to = [1, 2, 3, 4, 4, 1];
    const l1 = layoutLayers(labels, from, to);
    const l2 = layoutLayers(labels, from, to);
    expect(Array.from(l1.layerOf)).toEqual(Array.from(l2.layerOf));
    expect(l1.layers).toEqual(l2.layers);
    expect(l1.layerOf[0]).toBe(0);
    expect(new Set([1, 2, 3, 4].map((i) => l1.layerOf[i])).size).toBe(1); // 1 → 2 → 4 → 1 y 1 → 3 → 4 → 1 forman una sola componente
    expect(l1.layerOf[1]).toBeGreaterThan(l1.layerOf[0]);
    expect(l1.layers.flat().length).toBe(5);
  });
});

describe('B2 · catálogo', () => {
  const e = (over: Record<string, unknown> = {}) => ({ from: 'tbl:gold.ventas_ciudad', to: 'tbl:silver.ventas', level: 'table', kind: 'value', role: 'copy', ...over });
  it('acepta un catálogo válido y avisa del ciclo sin rechazarlo (incidente 8)', () => {
    const r = parseCatalog({ edges: [e(), e({ from: 'tbl:silver.ventas', to: 'tbl:gold.ventas_ciudad' })], classification: { 'crm.clientes.documento': 'restricted' } });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.warnings.join()).toMatch(/cíclica/);
  });
  it.each([
    ['no objeto', 5],
    ['sin edges', {}],
    ['id no canónico', { edges: [e({ from: 'tbl:nope' })] }],
    ['rol que no corresponde', { edges: [e({ role: 'rule' })] }],
    ['nivel incoherente', { edges: [e({ level: 'column' })] }],
    ['autobucle', { edges: [e({ to: 'tbl:gold.ventas_ciudad' })] }],
    ['duplicada', { edges: [e(), e()] }],
    ['kind execution', { edges: [e({ kind: 'execution', role: 'consumed' })] }],
    ['clasificación inválida', { edges: [], classification: { 'crm.clientes.documento': 'secreto' } }],
    ['clave de clasificación inválida', { edges: [], classification: { nada: 'public' } }],
  ])('rechaza con motivo: %s', (_n, input) => {
    const r = parseCatalog(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reasons.length).toBeGreaterThan(0);
  });
  it('rechaza nodos inexistentes y exceso de tamaño, sin eco del contenido', () => {
    const r = parseCatalog({ edges: [e()] }, { knownNodes: new Set(['tbl:gold.ventas_ciudad']) });
    expect(r.ok).toBe(false);
    const big = parseCatalog({ edges: Array.from({ length: 2001 }, () => e()) });
    expect(big.ok).toBe(false);
    const secret = parseCatalog({ edges: [e({ from: '900100001' })] });
    expect(JSON.stringify(secret)).not.toContain('900100001');
  });
});

const withOptions = (id: Parameters<typeof scenarioConfig>[0], o: Partial<PipelineConfig['options']>): PipelineRun => {
  const c = scenarioConfig(id);
  const res = runPipeline({ ...c, options: { ...c.options, ...o } });
  if (res.status !== 'ok') throw new Error('rechazada');
  return res.run;
};

describe('B2 · reconcile', () => {
  it('S0: todo confirmado con evidencia; ninguna discrepancia', () => {
    const r = reconcile(engineRun('S0'));
    expect(r.stats.declared + r.stats.inferred + r.stats.unknown).toBe(0);
    expect(r.edges.every((e) => e.status === 'confirmed' && e.evidence.length > 0 && e.reason === 'run-evidence')).toBe(true);
    expect(r.stats.notInCatalog + r.stats.contradictedByRun + r.stats.unverifiable).toBe(0);
  });
  it('I4: una arista que dice «confirmed» sin evidencia no se confirma', () => {
    const run = buildMiniRun();
    const e0 = run.emitted.edges[0];
    const forged = { ...run, emitted: { ...run.emitted, edges: [{ ...e0, evidence: [], status: 'confirmed' as const }, ...run.emitted.edges.slice(1)] } };
    const r = reconcile(forged);
    const got = r.edges.find((e) => e.id === e0.id);
    expect(got?.status).not.toBe('confirmed');
    expect(got?.status).toBe('declared'); // el catálogo la declara
    expect(got?.reason).toBe('catalog-only');
  });
  it('E6 / I20: se conservan las aristas, solo cambian status y reason', () => {
    const before = reconcile(engineRun('S0'));
    const after = reconcile(engineRun('E6'));
    expect(after.edges.length).toBe(before.edges.length);
    expect(new Set(after.edges.map((e) => e.id))).toEqual(new Set(before.edges.map((e) => e.id)));
    const changed = after.edges.filter((e) => e.status !== 'confirmed');
    expect(changed.length).toBe(after.stats.declared);
    expect(changed.length).toBeGreaterThan(5);
    for (const e of changed) {
      expect(e.status).toBe('declared');
      expect(e.reason).toBe('evidence-lost');
      expect(e.discrepancy).toBe('unverifiable');
      expect(e.evidence).toEqual([]);
    }
    expect(changed.some((e) => e.from === 'tbl:raw.clientes' && e.to === 'tbl:silver.ventas')).toBe(true);
  });
  it('E6: el nivel de registro de Silver queda desconocido hacia un centinela unk:', () => {
    const idx = getGraphIndex(engineRun('E6'));
    const full = idx.full();
    const unk = full.edges.filter((e) => e.status === 'unknown');
    expect(unk.length).toBeGreaterThan(0);
    expect(unk.every((e) => e.from.startsWith('unk:') && e.reason === 'no-evidence' && e.level === 'record')).toBe(true);
    expect(unk.some((e) => e.to.startsWith('rec:silver.ventas@1#'))).toBe(true);
  });
  it('incidente 1: confirmada y ausente del catálogo (not-in-catalog)', () => {
    const run = withOptions('S0', { catalog: { extra: [], remove: [{ from: 'tbl:raw.clientes', to: 'tbl:silver.ventas', level: 'table', kind: 'value', role: 'copy' }] } });
    const e = reconcile(run).edges.find((x) => x.from === 'tbl:raw.clientes' && x.to === 'tbl:silver.ventas' && x.kind === 'value');
    expect(e?.status).toBe('confirmed');
    expect(e?.discrepancy).toBe('not-in-catalog');
  });
  it('incidente 2: declarada y contradicha por la última ejecución completa', () => {
    const run = withOptions('S0', { catalog: { extra: [{ from: 'tbl:ind.total_ventas', to: 'tbl:silver.ventas', level: 'table', kind: 'value', role: 'copy' }], remove: [] } });
    const e = reconcile(run).edges.find((x) => x.from === 'tbl:ind.total_ventas' && x.to === 'tbl:silver.ventas');
    expect(e?.status).toBe('declared');
    expect(e?.reason).toBe('catalog-only');
    expect(e?.discrepancy).toBe('contradicted-by-run');
  });
  it('incidente 8: el catálogo cíclico se reconcilia y el ciclo aparece en el grafo', () => {
    const run = withOptions('S0', { catalog: { extra: [{ from: 'tbl:gold.ventas_ciudad', to: 'tbl:silver.ventas', level: 'table', kind: 'value', role: 'copy' }], remove: [] } });
    const idx = getGraphIndex(run);
    const cyc = findCycles(idx.structural.csr, 5);
    expect(cyc.cyclicComponents).toBeGreaterThan(0);
    expect(cyc.cycles[0].witness[0]).toBe(cyc.cycles[0].witness[cyc.cycles[0].witness.length - 1]);
  });
  it('incidente 11: la brecha de emisión deja la ejecución con lectura incompleta y la arista declarada «no verificable»', () => {
    const run = withOptions('S0', { emissionGaps: [{ processId: 'validate', epoch: 0, kind: 'filter' }] });
    expect(run.runs.some((r) => !r.readsComplete)).toBe(true);
    expect(reconcile(run).edges.some((e) => e.status === 'declared' && e.kind === 'filter' && e.discrepancy === 'unverifiable')).toBe(true);
  });
  it('E4: la regla v2 se compara sin versión con el catálogo: ninguna arista queda fuera de él (cierre E)', () => {
    const r = reconcile(engineRun('E4'));
    expect(r.edges.filter((e) => e.discrepancy === 'not-in-catalog')).toEqual([]);
    expect(r.edges.some((e) => e.from === 'rule:importe-positivo@2' && e.status === 'confirmed')).toBe(true);
  });
  it('es pura: no muta la ejecución congelada y es determinista', () => {
    const run = miniRun();
    expect(reconcile(run)).toEqual(reconcile(run));
  });
  it('descarta aristas hostiles sin lanzar (extremo no canónico, rol inválido)', () => {
    const run = buildMiniRun();
    const bad = { ...run.emitted.edges[0], from: 'basura' as never };
    const bad2 = { ...run.emitted.edges[1], role: 'rule' as never };
    expect(isRoleValidForKind('value', 'rule')).toBe(false);
    const r = reconcile({ ...run, emitted: { ...run.emitted, edges: [bad, bad2, ...run.emitted.edges] } });
    expect(r.stats.dropped).toBe(2);
  });
});

describe('B2 · infer (registro cerrado de 3 reglas)', () => {
  it('el registro está cerrado y descrito', () => {
    expect(INFERENCE_RULES.map((r) => r.id)).toEqual(['name-type', 'rename-position', 'containment']);
    expect(Object.isFrozen(INFERENCE_RULES)).toBe(true);
    for (const r of INFERENCE_RULES) expect(r.description.length).toBeGreaterThan(10);
  });
  it('sin aristas conocidas infiere por nombre y tipo; con todas conocidas no infiere nada', () => {
    const run = engineRun('S0');
    const inferred = inferEdges(run, new Set());
    expect(inferred.length).toBeGreaterThan(5);
    expect(inferred.every((e) => e.reason.startsWith('inference:'))).toBe(true);
    expect(inferEdges(run, new Set(inferred.map((e) => `${e.from.slice(4)}|${e.to.slice(4)}`))).length).toBe(0);
    expect(inferEdges(run, new Set())).toEqual(inferred);
  });
  it('rename-position detecta importe_cop → monto_cop (E5)', () => {
    const run = buildMiniRun();
    const rawV = run.versions.find((v) => v.dataset === 'raw.transacciones') as PipelineRun['versions'][number];
    const renamed = { ...rawV, version: 2, schema: ['txn', 'cliente', 'monto_cop', 'fecha'] };
    const t = { ...run.tables, 'raw.transacciones@2': run.tables['raw.transacciones@1'] };
    const r2 = { ...run, versions: [...run.versions, renamed], tables: t, runs: [...run.runs, { ...run.runs[1], runId: 'R99', inputs: [{ dataset: 'raw.transacciones' as const, version: 1 }], outputs: [{ dataset: 'raw.transacciones' as const, version: 2 }] }] };
    const out = inferEdges(r2, new Set());
    expect(out.some((e) => e.reason === 'inference:rename-position' && e.to === 'col:raw.transacciones.monto_cop' && e.from === 'col:raw.transacciones.importe_cop')).toBe(true);
  });
  it('reconcile solo infiere si la opción está activa, siempre como inferred y sin evidencia', () => {
    const run = buildMiniRun();
    const forged = { ...run, emitted: { ...run.emitted, edges: run.emitted.edges.filter((e) => !(e.level === 'column' && e.to === 'col:silver.ventas.ciudad')) }, catalog: { ...run.catalog, edges: run.catalog.edges.filter((e) => e.to !== 'col:silver.ventas.ciudad') } };
    expect(reconcile(forged).stats.inferred).toBe(0);
    const on = reconcile(forged, { inference: true });
    expect(on.stats.inferred).toBeGreaterThan(0);
    for (const e of on.edges.filter((x) => x.status === 'inferred')) {
      expect(e.evidence).toEqual([]);
      expect(e.reason.startsWith('inference:')).toBe(true);
    }
  });
});

describe('B2 · adjacency (caché por identidad, sin validar por longitud)', () => {
  it('una ejecución congelada se cachea por identidad', () => {
    const run = miniRun();
    expect(getGraphIndex(run)).toBe(getGraphIndex(run));
    expect(hasCachedIndex(run)).toBe(true);
  });
  it('una ejecución sin congelar NO se cachea: un cambio que conserva la longitud se ve (contraejemplo de Medallion)', () => {
    const run = buildMiniRun();
    const a = getGraphIndex(run);
    expect(hasCachedIndex(run)).toBe(false);
    const edges = run.emitted.edges as unknown as { to: string }[];
    const i = edges.findIndex((e) => e.to === 'tbl:gold.ventas_ciudad');
    const old = edges[i].to;
    edges[i] = { ...edges[i], to: 'tbl:ind.total_ventas' } as never;
    const b = getGraphIndex(run);
    expect(b).not.toBe(a);
    expect(old).toBe('tbl:gold.ventas_ciudad');
    expect(b.structural.edges.map((e) => e.id).join()).not.toBe(a.structural.edges.map((e) => e.id).join());
  });
  it('el índice es determinista ante el orden de emisión', () => {
    const run = buildMiniRun();
    const rev = { ...run, emitted: { ...run.emitted, edges: [...run.emitted.edges].reverse() } };
    expect(buildGraphIndex(rev).structural.edges.map((e) => e.id)).toEqual(buildGraphIndex(run).structural.edges.map((e) => e.id));
  });
  it('la capa de registro sale de la procedencia: un valor, un filtro, la decisión y las relaciones', () => {
    const run = engineRun('S0');
    const layer = buildRecordLayer(run, buildProvIndex(run));
    const ids = new Set(layer.edges.map((e) => e.id));
    expect(layer.edges.every((e) => e.level === 'record')).toBe(true);
    expect([...ids].some((i) => i.includes('|informative|rejected-by|'))).toBe(true);
    expect([...ids].some((i) => i.includes('|informative|duplicate-of|'))).toBe(true);
    expect([...ids].some((i) => i.includes('|informative|orphan-of|'))).toBe(true);
    expect(layer.nodes.some((n) => n.id.startsWith('dec:'))).toBe(true);
  });
});
