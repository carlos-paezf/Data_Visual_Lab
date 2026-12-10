import { describe, expect, it } from 'vitest';
import { CHAPTERS } from '../src/simulations/data-lineage/content/chapters';
import { queryLineage, type NodeId } from '../src/simulations/data-lineage/domain';
import { buildView, type ViewSelection } from '../src/simulations/data-lineage/state/view';
import { lineage, traceRunFor } from '../src/simulations/data-lineage/state/runs';
import { consumerNodes, cellChoices, columnChoices, runChoices } from '../src/simulations/data-lineage/state/model';
import { nameLines } from '../src/simulations/data-lineage/components/graph/LineageCanvas';

const selOf = (v: (typeof CHAPTERS)[number]['variants'][number], role: ViewSelection['role'] = 'analista'): ViewSelection => ({ role, graph: v.graph, record: v.record, cell: v.cell, edge: null, column: v.column, run: v.run });
const plain = (x: unknown) => JSON.stringify(x, (_k, val) => (val instanceof Map ? [...val] : val instanceof Set ? [...val] : val));

describe('dl-c: modelo de vista (I9, I15)', () => {
  it('al final de la reproducción las aristas de la vista son exactamente las del resultado de la consulta (I15)', () => {
    for (const c of CHAPTERS) for (const v of c.variants) {
      if (!c.stages.includes('graph')) continue;
      const view = buildView(c.id, v.id, selOf(v), Number.MAX_SAFE_INTEGER);
      const g = view.graph!;
      expect(g.status).toBe('ok');
      expect(new Set(g.edges.map((e) => e.id)), `${c.id}/${v.id}`).toEqual(new Set(g.resultEdgeIds));
      expect(g.counts.pendingEdges).toBe(0);
    }
  });

  it('en cualquier paso las aristas de la vista son un subconjunto de las del resultado y crecen sin retroceder', () => {
    for (const c of CHAPTERS) for (const v of c.variants) {
      if (!c.stages.includes('graph')) continue;
      const total = buildView(c.id, v.id, selOf(v), 0).total;
      let previous = new Set<string>();
      for (let k = 0; k <= total; k++) {
        const g = buildView(c.id, v.id, selOf(v), k).graph!;
        const ids = new Set(g.edges.map((e) => e.id));
        for (const id of ids) expect(g.resultEdgeIds, `${c.id}/${v.id} paso ${k}`).toContain(id);
        for (const id of previous) expect(ids.has(id), `${id} no puede desaparecer en el paso ${k}`).toBe(true);
        expect(g.counts.shownEdges + g.counts.pendingEdges).toBe(g.resultEdgeIds.length);
        previous = ids;
      }
    }
  });

  it('el resultado de la vista coincide con la consulta directa al dominio', () => {
    const t = traceRunFor('S0');
    const c = CHAPTERS[0];
    const v = c.variants[0];
    const g = buildView(c.id, v.id, selOf(v), Number.MAX_SAFE_INTEGER).graph!;
    const direct = queryLineage(t.run, { kind: 'upstream', from: v.graph.node as NodeId, levels: ['table'] }, { role: 'analista' });
    expect(direct.status).toBe('ok');
    if (direct.status !== 'ok') return;
    expect(new Set(g.resultEdgeIds)).toEqual(new Set(direct.data.edges.map((e) => e.id as string)));
    expect(g.counts.reachedNodes).toBe(direct.data.nodes.length);
    expect(lineage(t, { kind: 'upstream', from: v.graph.node as NodeId, levels: ['table'] }, 'analista').status).toBe('ok');
  });

  it('saltar a un paso o llegar avanzando de uno en uno da el mismo modelo (I9)', () => {
    for (const c of CHAPTERS) for (const v of c.variants) {
      const total = buildView(c.id, v.id, selOf(v), 0).total;
      const walked: string[] = [];
      for (let k = 0; k <= total; k++) walked.push(plain({ ...buildView(c.id, v.id, selOf(v), k), trace: undefined, replay: undefined }));
      for (const k of [total, Math.floor(total / 2), 0, total - 1, 7, total]) {
        const jumped = plain({ ...buildView(c.id, v.id, selOf(v), k), trace: undefined, replay: undefined });
        expect(jumped, `${c.id}/${v.id} paso ${k}`).toBe(walked[k]);
      }
    }
  });

  it('el recorrido con profundidad limitada cuenta lo oculto y lo ocultó nunca es negativo', () => {
    const c = CHAPTERS[0];
    const v = c.variants[0];
    const full = buildView(c.id, v.id, { ...selOf(v), graph: { ...v.graph, depth: null } }, 1_000).graph!;
    const d1 = buildView(c.id, v.id, { ...selOf(v), graph: { ...v.graph, depth: 1 } }, 1_000).graph!;
    expect(full.counts.hiddenByDepth).toBe(0);
    expect(d1.counts.hiddenByDepth).toBe(full.counts.reachedNodes - d1.counts.reachedNodes);
    expect(d1.counts.hiddenByDepth).toBeGreaterThan(0);
    expect(d1.nodes.some((n) => n.hiddenBeyond > 0)).toBe(true);
  });

  it('el grafo completo reúne las aristas de todos los consumidores y cada arista de E6 declarada trae su motivo', () => {
    const t = traceRunFor('E6');
    expect(consumerNodes(t).length).toBeGreaterThan(1);
    const c = CHAPTERS[2];
    const v = c.variants[1];
    const g = buildView(c.id, v.id, selOf(v), Number.MAX_SAFE_INTEGER).graph!;
    const declared = g.edges.filter((e) => e.status === 'declared');
    expect(declared).toHaveLength(2);
    for (const e of declared) { expect(e.reason).toBe('evidence-lost'); expect(e.evidence).toHaveLength(0); }
    expect(g.byStatus.declared).toBe(2);
  });

  it('el modelo de contribuciones separa contribuyentes distintos de aportes (S0: 2 y 2 para Bogotá)', () => {
    const c = CHAPTERS[0];
    const v = c.variants[0];
    const m = buildView(c.id, v.id, selOf(v), Number.MAX_SAFE_INTEGER).contributions!;
    expect(m.status).toBe('ok');
    expect(m.distinct).toBe(m.items.length);
    expect(m.contributions).toBe(m.items.reduce((s, i) => s + i.multiplicity, 0));
    expect(m.sum).toBe(m.items.reduce((s, i) => s + i.contribution, 0));
    expect(m.reconstruction?.kind).toBe('exact');
  });

  it('F2: lo no emitido se dibuja aparte como pendiente y nunca se mezcla con las aristas del resultado (I15)', () => {
    for (const c of CHAPTERS) for (const v of c.variants) {
      if (!c.stages.includes('graph')) continue;
      const total = buildView(c.id, v.id, selOf(v), 0).total;
      for (let k = 0; k <= total; k++) {
        const g = buildView(c.id, v.id, selOf(v), k).graph!;
        const shown = new Set(g.edges.map((e) => e.id as string));
        const ghost = new Set(g.ghostEdges.map((e) => e.id as string));
        for (const id of ghost) expect(shown.has(id), `${id} no puede ser visible y pendiente a la vez`).toBe(false);
        expect(new Set([...shown, ...ghost]), `${c.id}/${v.id} paso ${k}`).toEqual(new Set(g.resultEdgeIds));
        expect(g.counts.pendingEdges).toBe(ghost.size);
        const real = new Set(g.nodes.map((n) => n.id));
        for (const n of g.ghostNodes) expect(real.has(n.id)).toBe(false);
        for (const e of g.ghostEdges) { expect(e.active).toBe(false); expect(real.has(e.from) || g.ghostNodes.some((n) => n.id === e.from)).toBe(true); }
      }
      const last = buildView(c.id, v.id, selOf(v), total).graph!;
      expect(last.ghostEdges).toHaveLength(0);
      expect(last.ghostNodes).toHaveLength(0);
    }
    const c1 = CHAPTERS[0];
    const first = buildView(c1.id, c1.variants[0].id, selOf(c1.variants[0]), 0).graph!;
    expect(first.edges).toHaveLength(0);
    expect(first.ghostEdges).toHaveLength(first.resultEdgeIds.length);
    expect(first.ghostEdges.length).toBeGreaterThan(0);
  });

  it('F6: lo oculto por profundidad lo cuenta el dominio (nodos, aristas y atDepth)', () => {
    const t = traceRunFor('S0');
    const c = CHAPTERS[0];
    const v = c.variants[0];
    const g = buildView(c.id, v.id, { ...selOf(v), graph: { ...v.graph, depth: 1 } }, Number.MAX_SAFE_INTEGER).graph!;
    const direct = queryLineage(t.run, { kind: 'upstream', from: v.graph.node as NodeId, levels: ['table'], maxDepth: 1 }, { role: 'analista' });
    expect(direct.status).toBe('ok');
    if (direct.status !== 'ok') return;
    expect(direct.data.truncation.hiddenNodes).toBeGreaterThan(0);
    expect(g.counts.hiddenByDepth).toBe(direct.data.truncation.hiddenNodes);
    expect(g.counts.hiddenEdgesByDepth).toBe(direct.data.truncation.hiddenEdges);
    expect(g.counts.atDepth).toBe(2);
    expect(g.counts.hiddenByBudget).toBe(0);
    expect(g.counts.shownNodes + g.counts.hiddenByDepth).toBe(direct.data.truncation.totalNodes);
  });

  it('F4: Bogotá relaciona T004 (rechazada) y T001#2 (duplicada) con clave, relación y motivo; Medellín ninguna', () => {
    const c = CHAPTERS[0];
    const v = c.variants[0];
    const rel = (rowKey: string) => buildView(c.id, v.id, { ...selOf(v), cell: { dataset: 'gold.ventas_ciudad', rowKey, column: 'total_cop' } }, Number.MAX_SAFE_INTEGER).contributions!.related;
    const bogota = rel('Bogotá');
    expect(bogota.map((r) => `${r.identity}:${r.relation}`)).toEqual(['T001#2:duplicate-of', 'T004:rejected-by']);
    expect(bogota.find((r) => r.identity === 'T004')!.reason).toContain('importe-positivo@1');
    expect(bogota.find((r) => r.identity === 'T001#2')!.reason).toContain('T001#1');
    expect(rel('Medellín')).toEqual([]);
    const total = buildView(c.id, v.id, selOf(v), Number.MAX_SAFE_INTEGER).contributions!;
    expect(total.cell.rowKey).toBe('Bogotá');
  });
});


describe('dl-c: capítulos 4 a 9 (modelos de columnas, ejecuciones y celdas)', () => {
  const view = (cid: number, vid: string, pos = Number.MAX_SAFE_INTEGER) => {
    const c = CHAPTERS.find((x) => x.id === cid)!;
    const v = c.variants.find((x) => x.id === vid)!;
    return buildView(c.id, v.id, selOf(v), pos);
  };

  it('I15: las aristas del explorador de columnas son las del resultado del dominio', () => {
    const t = traceRunFor('S0');
    const m = view(4, 'silver').columns!;
    expect(m.status).toBe('ok');
    const direct = queryLineage(t.run, { kind: 'upstream', from: 'col:silver.ventas.cliente_id' as NodeId, levels: ['column'], maxDepth: 1 }, { role: 'analista' });
    expect(direct.status).toBe('ok');
    if (direct.status !== 'ok') return;
    expect(m.incoming.map((e) => e.id).sort()).toEqual(direct.data.edges.map((e) => e.id as string).sort());
  });

  it('el recorrido de total_cop de Gold llega a las columnas de origen y las claves de grupo no aportan valor', () => {
    const m = view(4, 'gold').columns!;
    expect(m.up.ends.length).toBeGreaterThan(0);
    for (const h of m.up.hops) if (h.role === 'group-key' || h.kind === 'integration' || h.kind === 'filter') expect(h.bearsValue).toBe(false);
  });

  it('I9: avanzar paso a paso o saltar da el mismo modelo de columnas y de ejecuciones', () => {
    for (const [cid, vid] of [[4, 'silver'], [6, 'validacion'], [8, 's0'], [9, 's0'], [9, 'e7'], [9, 'e6']] as const) {
      const total = view(cid, vid, 0).total;
      const walked: string[] = [];
      for (let k = 0; k <= total; k++) { const v = view(cid, vid, k); walked.push(plain({ columns: v.columns, runs: v.runs, contributions: v.contributions })); }
      for (const k of [total, Math.floor(total / 2), 0, Math.max(0, total - 1)]) {
        const v = view(cid, vid, k);
        expect(plain({ columns: v.columns, runs: v.runs, contributions: v.contributions }), `${cid}/${vid} paso ${k}`).toBe(walked[k]);
      }
    }
  });

  it('ejecuciones: las ejecuciones pasan de pendiente a terminada con la reproducción y E6 declara (no confirma) las aristas de la integración', () => {
    const t0 = view(9, 's0', 0).runs!;
    expect(t0.rows.every((r) => r.state === 'pendiente')).toBe(true);
    const end = view(9, 's0').runs!;
    expect(end.rows.every((r) => r.state === 'terminada')).toBe(true);
    expect(end.edges.length).toBeGreaterThan(0);
    const e6 = view(9, 'e6').runs!;
    expect(e6.selected?.runId).toBe('R5');
    expect(e6.edges).toHaveLength(3);
    expect(e6.edges.every((e) => e.status === 'declared')).toBe(true);
    const e7 = view(9, 'e7').runs!;
    expect(e7.rows.find((r) => r.runId === 'R9')!.status).toBe('omitida');
  });

  it('cuenta de ventas: Gold ofrece celdas de n_ventas y su contribución por fila es la unidad', () => {
    const t = traceRunFor('S0');
    const cells = cellChoices(t);
    const n = cells.filter((c) => c.column === 'n_ventas');
    expect(n.length).toBeGreaterThan(0);
    const c8 = CHAPTERS.find((x) => x.id === 8)!;
    const v = c8.variants[0];
    const m = buildView(8, v.id, { ...selOf(v), cell: { dataset: 'gold.ventas_ciudad', rowKey: 'Bogotá', column: 'n_ventas' } }, Number.MAX_SAFE_INTEGER).contributions!;
    expect(m.status).toBe('ok');
    expect(m.items.every((i) => i.contribution === 1)).toBe(true);
    expect(m.sum).toBe(m.items.reduce((s, i) => s + i.multiplicity, 0));
  });

  it('las opciones de columnas y ejecuciones de cada variante existen en su escenario', () => {
    for (const c of CHAPTERS) for (const v of c.variants) {
      const t = traceRunFor(v.scenario);
      if (c.stages.includes('columns')) expect(columnChoices(t).some((x) => x.dataset === v.column!.dataset && x.columns.includes(v.column!.column))).toBe(true);
      if (c.stages.includes('runs')) expect(runChoices(t)).toContain(v.run);
    }
  });

  it('G1: ningún nombre de nodo del grafo necesita más de dos líneas en el ancho mínimo (11 caracteres)', () => {
    const names = new Set<string>();
    for (const c of CHAPTERS) for (const v of c.variants) {
      if (!c.stages.includes('graph')) continue;
      const g = buildView(c.id, v.id, { ...selOf(v), graph: { ...v.graph, depth: null } }, Number.MAX_SAFE_INTEGER).graph!;
      for (const n of [...g.nodes, ...g.ghostNodes]) names.add(n.name);
    }
    expect(names.size).toBeGreaterThan(5);
    for (const name of names) {
      const lines = nameLines(name, 11);
      expect(lines.length, `${name} → ${lines.join(' | ')}`).toBeLessThanOrEqual(2);
      for (const l of lines) expect(l.length, `${name} → ${l}`).toBeLessThanOrEqual(11);
    }
  });});
