import { describe, expect, it } from 'vitest';
import { CHAPTERS } from '../src/simulations/data-lineage/content/chapters';
import { queryLineage, runPipeline, type NodeId } from '../src/simulations/data-lineage/domain';
import { buildView, type ViewSelection } from '../src/simulations/data-lineage/state/view';
import { lineage, traceRunFor } from '../src/simulations/data-lineage/state/runs';
import { playback, useDl } from '../src/simulations/data-lineage/state/store';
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

  it('I9: con la reproducción real, avanzar, retroceder y saltar dejan el mismo modelo en cada posición', () => {
    for (const c of CHAPTERS) for (const v of c.variants) {
      useDl.getState().setChapter(c.id);
      useDl.getState().setVariant(v.id);
      playback.restart();
      const at = () => plain({ ...buildView(c.id, v.id, selOf(v), playback.getSnapshot().position), trace: undefined, replay: undefined });
      const total = playback.getSnapshot().max;
      const forward: string[] = [at()];
      for (let k = 1; k <= total; k++) { playback.step(1); expect(playback.getSnapshot().position).toBe(k); forward.push(at()); }
      for (let k = total - 1; k >= 0; k--) { playback.step(-1); expect(at(), `${c.id}/${v.id} retrocediendo a ${k}`).toBe(forward[k]); }
      for (const k of [total, Math.floor(total / 2), 0, total - 1, 7, total]) { playback.seek(k); expect(at(), `${c.id}/${v.id} salto a ${k}`).toBe(forward[Math.min(Math.max(k, 0), total)]); }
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

  it('I9: con la reproducción real, columnas y ejecuciones no dependen del camino seguido hasta la posición', () => {
    for (const [cid, vid] of [[4, 'silver'], [6, 'validacion'], [8, 's0'], [9, 's0'], [9, 'e7'], [9, 'e6']] as const) {
      useDl.getState().setChapter(cid);
      useDl.getState().setVariant(vid);
      playback.restart();
      const at = () => { const v = view(cid, vid, playback.getSnapshot().position); return plain({ columns: v.columns, runs: v.runs, contributions: v.contributions }); };
      const total = playback.getSnapshot().max;
      const forward: string[] = [at()];
      for (let k = 1; k <= total; k++) { playback.step(1); forward.push(at()); }
      for (let k = total - 1; k >= 0; k--) { playback.step(-1); expect(at(), `${cid}/${vid} retrocediendo a ${k}`).toBe(forward[k]); }
      expect(forward[0], `${cid}/${vid}: la posición 0 difiere de la final`).not.toBe(forward[total]);
      for (const k of [total, Math.floor(total / 2), 0, Math.max(0, total - 1)]) { playback.seek(k); expect(at(), `${cid}/${vid} salto a ${k}`).toBe(forward[k]); }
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

describe('dl-c: capítulos 10 a 13 (modelos de análisis)', () => {
  const ch = (n: number) => CHAPTERS.find((c) => c.id === n)!;
  const view = (cid: number, vid: string, role: ViewSelection['role'] = 'analista', pos = Number.MAX_SAFE_INTEGER) => {
    const v = ch(cid).variants.find((x) => x.id === vid)!;
    return buildView(cid, v.id, selOf(v, role), pos);
  };

  it('cada variante de los capítulos 10 a 13 construye el modelo de su vista y solo ese', () => {
    for (const [cid, key] of [[10, 'versions'], [11, 'impact'], [12, 'rootCause'], [13, 'catalog']] as const) {
      for (const v of ch(cid).variants) {
        const w = buildView(cid, v.id, selOf(v), Number.MAX_SAFE_INTEGER);
        const models = { versions: w.versions, impact: w.impact, rootCause: w.rootCause, catalog: w.catalog };
        for (const [k, m] of Object.entries(models)) expect(m === null, `${cid}/${v.id}: ${k}`).toBe(k !== key);
        expect((models[key] as { status?: string }).status ?? 'ok', `${cid}/${v.id}`).toBe('ok');
      }
    }
  });

  it('I7: el impacto potencial contiene al efectivo (sin falsos negativos) salvo con una dependencia oculta, y coincide con la consulta del dominio', () => {
    for (const v of ch(11).variants) {
      const w = buildView(11, v.id, selOf(v), Number.MAX_SAFE_INTEGER).impact!;
      const t = traceRunFor(v.scenario);
      const direct = queryLineage(t.run, { kind: 'impact', change: v.analysis!.change!, mode: 'effective' }, { role: 'analista', rerun: runPipeline });
      expect(direct.status).toBe('ok');
      if (direct.status !== 'ok') return;
      expect(w.potential, v.id).toBe(direct.data.potential.length);
      expect(w.effective, v.id).toBe(direct.data.effective!.length);
      expect(w.falseNegatives, v.id).toBe(direct.data.falseNegatives!.length);
      expect(w.falsePositives, v.id).toBe(direct.data.reachableUnchanged!.length);
      expect(w.rows.filter((r) => r.group === 'false-negative').length > 0, v.id).toBe(v.id === 'inc11');
    }
  });

  it('I9: el modelo de análisis no depende de la posición de la reproducción', () => {
    for (const [cid, vid] of [[10, 'e7-silver'], [11, 'c02'], [12, 'inc5'], [13, 'e6']] as const) {
      const a = plain({ v: view(cid, vid, 'analista', 0).versions, i: view(cid, vid, 'analista', 0).impact, r: view(cid, vid, 'analista', 0).rootCause, c: view(cid, vid, 'analista', 0).catalog });
      const b = plain({ v: view(cid, vid).versions, i: view(cid, vid).impact, r: view(cid, vid).rootCause, c: view(cid, vid).catalog });
      expect(a, `${cid}/${vid}`).toBe(b);
    }
  });

  it('el comparador cuenta las filas y las celdas que cambian y lo reutilizado sale de las ejecuciones del motor (I15)', () => {
    const m = view(10, 'e7-silver').versions!;
    expect(m.rowCounts).toEqual({ same: 3, changed: 1, added: 0, removed: 0 });
    expect(m.changedRows[0].cells).toEqual([{ column: 'importe_cop', before: '50.000', after: '65.000' }]);
    const e7 = traceRunFor('E7').run;
    expect(m.reused.map((r) => `${r.runId}:${r.input}`)).toContain('R13:raw.clientes v1');
    expect(e7.runs.find((r) => r.runId === 'R13')!.inputs.some((i) => i.dataset === 'raw.clientes' && i.version === 1)).toBe(true);
    expect(m.skipped.map((s) => s.runId)).toEqual(['R9']);
  });

  it('el análisis de causa raíz coincide con la consulta del dominio y el ascenso llega a las fuentes', () => {
    const m = view(12, 'inc5').rootCause!;
    const t = traceRunFor('INC5');
    const direct = queryLineage(t.run, { kind: 'rootCause', cell: ch(12).variants[0].cell, baseline: { kind: 'version', dataset: 'gold.ventas_ciudad', version: 1 } }, { role: 'analista' });
    expect(direct.status).toBe('ok');
    if (direct.status !== 'ok') return;
    expect(m.candidates.length).toBe(direct.data.candidates.length);
    expect(m.ascent[m.ascent.length - 1].labels.some((l) => l.includes('(T007)'))).toBe(true);
  });

  it('el catálogo cuenta las aristas del grafo y ningún valor restringido sale en ninguna vista de análisis para el analista', () => {
    const DOC = /(?<![\d.])9\d{8}(?!\d)/;
    for (const c of CHAPTERS.filter((x) => x.id >= 10)) for (const v of c.variants) for (const role of ['analista', 'auditor'] as const) {
      const w = buildView(c.id, v.id, selOf(v, role), Number.MAX_SAFE_INTEGER);
      expect(plain({ a: w.versions, b: w.impact, c: w.rootCause, d: w.catalog }), `${c.id}/${v.id}/${role}`).not.toMatch(DOC);
    }
    const m = view(13, 'e6').catalog!;
    const total = m.byLevel.table.confirmed + m.byLevel.table.declared + m.byLevel.column.confirmed + m.byLevel.column.declared + m.byLevel.run.confirmed + m.byLevel.run.declared;
    expect(total).toBe(m.total);
  });
});

describe('dl-c: capítulos 14 a 16 (modelos de gobierno, exportación y laboratorio)', () => {
  const ch = (n: number) => CHAPTERS.find((c) => c.id === n)!;
  const view = (cid: number, vid: string, role: ViewSelection['role'] = 'analista', pos = Number.MAX_SAFE_INTEGER, run?: string) => {
    const v = ch(cid).variants.find((x) => x.id === vid)!;
    return buildView(cid, v.id, { ...selOf(v, role), run: run ?? v.run }, pos);
  };

  it('cada variante construye el modelo de su vista y solo ese', () => {
    for (const [cid, key] of [[14, 'governance'], [15, 'exportDoc']] as const) for (const v of ch(cid).variants) {
      const w = buildView(cid, v.id, selOf(v), Number.MAX_SAFE_INTEGER);
      const models = { governance: w.governance, exportDoc: w.exportDoc, versions: w.versions, impact: w.impact, rootCause: w.rootCause, catalog: w.catalog };
      for (const [k, m] of Object.entries(models)) expect(m === null, `${cid}/${v.id}: ${k}`).toBe(k !== key);
      expect(models[key]!.status, `${cid}/${v.id}`).toBe('ok');
    }
    for (const v of ch(16).variants) {
      const w = buildView(16, v.id, selOf(v), Number.MAX_SAFE_INTEGER);
      expect(w.governance).toBeNull();
      expect(w.exportDoc).toBeNull();
      for (const m of [w.graph, w.columns, w.records, w.impact, w.rootCause]) expect(m, `16/${v.id}`).not.toBeNull();
    }
  });

  it('I15: la visibilidad que muestra la vista por rol es la de resolveValue del dominio', async () => {
    const { resolveValue } = await import('../src/simulations/data-lineage/domain');
    for (const v of ch(14).variants) {
      const w = view(14, v.id).governance!;
      const t = traceRunFor(v.scenario);
      const ver = t.run.versions.filter((x) => x.dataset === v.record.dataset).sort((a, b) => b.version - a.version)[0];
      for (const c of w.columns) for (const role of ['analista', 'auditor', 'custodio'] as const) {
        const r = resolveValue(t.run, { dataset: ver.dataset, version: ver.version, ordinal: v.record.ordinal, column: c.name }, role);
        expect(c.byRole[role], `${v.id}/${c.name}/${role}`).toBe(r!.visibility);
      }
    }
  });

  it('el modelo de gobierno cambia con el rol solo en lo protegido: mismas columnas, misma propagación, distinta visibilidad', () => {
    const a = view(14, 'inc10', 'analista').governance!;
    const c = view(14, 'inc10', 'custodio').governance!;
    expect(a.columns.map((x) => x.name)).toEqual(c.columns.map((x) => x.name));
    expect(a.propagation).toEqual(c.propagation);
    expect(a.restrictedColumns).toBe(c.restrictedColumns);
    const own = (m: typeof a) => m.columns.map((x) => x.own?.visibility);
    expect(own(a)).not.toEqual(own(c));
    expect(a.echo).not.toBe(c.echo);
  });

  it('la exportación tiene el mismo número de eventos y de aristas en todos los roles y sigue el paso de reproducción solo por la ejecución elegida (I9)', () => {
    for (const v of ch(15).variants) {
      const a = view(15, v.id, 'analista', 0).exportDoc!;
      const b = view(15, v.id, 'custodio', Number.MAX_SAFE_INTEGER).exportDoc!;
      expect(a.counts).toEqual(b.counts);
      expect(a.runId).toBe(b.runId);
    }
    expect(view(15, 's0', 'analista', Number.MAX_SAFE_INTEGER, 'R1').exportDoc!.runId).toBe('R1');
  });

  it('cada celda de las facetas de columna de la exportación es una arista de columna del grafo estructural', async () => {
    const { getGraphIndex } = await import('../src/simulations/data-lineage/domain');
    const t = traceRunFor('S0');
    const col = new Set(getGraphIndex(t.run).structural.edges.filter((e) => e.level === 'column').map((e) => `${e.from.slice(e.from.indexOf(':') + 1)}>${e.to.slice(e.to.indexOf(':') + 1)}`));
    for (const run of t.run.runs.map((r) => r.runId)) {
      const doc = JSON.parse(view(15, 's0', 'analista', Number.MAX_SAFE_INTEGER, run).exportDoc!.json) as { events: { outputs: { name: string; facets: { columnLineage?: { fields: Record<string, { inputFields: { name: string; field: string }[] }> } } }[] }[] };
      for (const o of doc.events[1].outputs) for (const [f, x] of Object.entries(o.facets.columnLineage?.fields ?? {})) for (const i of x.inputFields) expect(col.has(`${i.name}.${i.field}>${o.name}.${f}`), `${run}: ${i.name}.${i.field} → ${o.name}.${f}`).toBe(true);
    }
  });

  it('capítulo 16: cada caso construye un grafo, columnas, registro, impacto y causa raíz sin lanzar', () => {
    for (const v of ch(16).variants) {
      const w = buildView(16, v.id, selOf(v), Number.MAX_SAFE_INTEGER);
      for (const m of [w.impact!, w.rootCause!]) {
        expect(['ok', 'invalid'], v.id).toContain(m.status);
        if (m.status === 'invalid') expect((m.reason ?? '').length, `${v.id}: un modelo inválido explica por qué`).toBeGreaterThan(10);
      }
      expect(w.graph!.status, v.id).toBe('ok');
    }
  });
});
