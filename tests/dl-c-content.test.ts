import { describe, expect, it } from 'vitest';
import { CHAPTER_MODULES, CHAPTERS } from '../src/simulations/data-lineage/content/chapters';
import { ELEMENT_KEYS, concealedKeys, QUESTIONS } from '../src/simulations/data-lineage/content/questions';
import { TEACHER_GUIDE } from '../src/simulations/data-lineage/content/teacherGuide';
import { STAGE_IDS } from '../src/simulations/data-lineage/content/stages';
import { readCell, DATASET_KIND_OF, INCIDENT4_CONFLICTING, INCIDENT4_JOIN_DUPLICATION, INCIDENT4_RECOVERED, formatTableId, getGraphIndex, queryLineage, runPipeline, scenarioConfig, type DatasetId, type NodeId, type ScenarioId } from '../src/simulations/data-lineage/domain';
import { fmtInt } from '../src/simulations/data-lineage/content/format';
import { traceFacts } from '../src/simulations/data-lineage/state/facts';
import { buildView } from '../src/simulations/data-lineage/state/view';
import { GLOSSARY, termById } from '../src/shared/glossary/glossary';

const S0Result = runPipeline(scenarioConfig('S0'));
if (S0Result.status !== 'ok') throw new Error('S0 no se ejecutó');
const S0 = S0Result.run;
const tbl = (d: string) => formatTableId(d as DatasetId) as NodeId;

describe('dl-c: contenido de los capítulos 1 a 16', () => {
  it('hay dieciséis capítulos con ≤ 2 conceptos núcleo, términos existentes en el glosario y guía docente', () => {
    expect(CHAPTERS.map((c) => c.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
    for (const c of CHAPTERS) {
      expect(c.terms.core.length, `capítulo ${c.id}`).toBeLessThanOrEqual(2);
      expect(c.terms.core.length).toBeGreaterThan(0);
      for (const id of [...c.terms.core, ...c.terms.support]) expect(termById(id), `${c.id}: ${id}`).toBeDefined();
      expect(TEACHER_GUIDE[c.id]).toBeDefined();
      for (const s of c.stages) expect(STAGE_IDS).toContain(s);
      expect(new Set(c.variants.map((v) => v.id)).size).toBe(c.variants.length);
    }
  });

  it('los términos del módulo en el glosario tienen módulo data-lineage y no se tocó link-status', () => {
    const dl = GLOSSARY.filter((t) => t.modules.includes('data-lineage')).map((t) => t.id);
    for (const id of ['upstream-lineage', 'downstream-lineage', 'metadata', 'provenance', 'metadata-catalog', 'lineage-graph', 'lineage-confidence', 'data-lineage', 'data-classification', 'data-masking', 'data-product']) expect(dl).toContain(id);
    expect(termById('link-status')?.modules).toEqual(['medallion']);
    expect(termById('lineage-confidence')?.note).toContain('Medallion');
  });

  it('las cifras de las respuestas del capítulo 1 son las del motor', () => {
    const f = traceFacts('S0');
    const idx = getGraphIndex(S0).structural;
    const up = queryLineage(S0, { kind: 'upstream', from: tbl('ind.total_ventas'), levels: ['table'] }, { role: 'analista' });
    expect(up.status).toBe('ok');
    if (up.status !== 'ok') return;
    const upTables = up.data.nodes.filter((n) => n.id.startsWith('tbl:') && n.id !== tbl('ind.total_ventas'));
    expect(f.up.tables).toHaveLength(upTables.length);
    expect(f.up.edges).toBe(up.data.edges.length);
    expect(f.up.sources).toEqual(f.up.tables.filter((d) => DATASET_KIND_OF[d] === 'source'));
    expect(f.tableEdges).toBe(idx.edges.filter((e) => e.from.startsWith('tbl:') || e.to.startsWith('tbl:')).filter((e) => (e.from.startsWith('tbl:') || e.from.startsWith('rule:')) && e.to.startsWith('tbl:')).length);
    const q11 = QUESTIONS.find((q) => q.id === 'q1-1')!;
    expect(q11.answer).toContain(String(f.up.sources.length));
    for (const s of f.up.sources) expect(q11.answer).toContain(s);
    const q13 = QUESTIONS.find((q) => q.id === 'q1-3')!;
    expect(q13.answer).toContain(`${fmtInt(f.up.hiddenAtDepth1)} nodos ocultos`);
    expect(f.up.hiddenAtDepth1).toBeGreaterThan(0);
    const ch1 = CHAPTERS[0];
    const text = ch1.conclusion({ variant: ch1.variants[0], facts: f });
    expect(text).toContain(fmtInt(f.total!));
    expect(f.total).toBe(280000);
  });

  it('la conclusión del capítulo 3 nombra las aristas declaradas de E6 y ninguna en S0', () => {
    const ch3 = CHAPTERS[2];
    const e6 = traceFacts('E6');
    expect(e6.byStatus.declared).toBe(2);
    expect(e6.byStatus.confirmed + e6.byStatus.declared).toBe(e6.tableEdges);
    const t6 = ch3.conclusion({ variant: ch3.variants[1], facts: e6 });
    expect(t6).toContain('raw.clientes → silver.ventas');
    expect(t6).toContain('dedup.transacciones → silver.ventas');
    const t0 = ch3.conclusion({ variant: ch3.variants[0], facts: traceFacts('S0') });
    expect(t0).toContain('Ninguna queda sin respaldo');
    expect(traceFacts('S0').tableEdges).toBe(e6.tableEdges);
  });

  it('las preguntas declaran elementos válidos y ninguna respuesta queda visible bajo el candado', () => {
    for (const q of QUESTIONS) {
      for (const k of [...q.evidence, ...q.reveals]) expect(ELEMENT_KEYS[k], `${q.id}: ${k}`).toBeDefined();
      expect(q.answer.length).toBeGreaterThan(10);
      expect(q.leaks.length).toBeGreaterThan(0);
    }
    for (const m of CHAPTER_MODULES) {
      const hidden = concealedKeys(m.chapter.id, true);
      for (const q of m.questions) for (const k of q.evidence) expect(hidden.has(k), `${q.id}: la evidencia ${k} no puede ocultarse`).toBe(false);
      expect(hidden.has('chapter:conclusion')).toBe(true);
      expect(concealedKeys(m.chapter.id, false).size).toBe(0);
    }
  });

  it('bajo el candado ninguna superficie de texto contiene la respuesta (fragmentos `leaks`)', async () => {
    const { presentStep, stepLine } = await import('../src/simulations/data-lineage/content/present');
    for (const m of CHAPTER_MODULES) {
      const hidden = concealedKeys(m.chapter.id, true);
      for (const v of m.chapter.variants) {
        const total = buildView(m.chapter.id, v.id, { role: 'analista', graph: v.graph, record: v.record, cell: v.cell, edge: null }, 0).total;
        for (let k = 0; k <= total; k++) {
          const view = buildView(m.chapter.id, v.id, { role: 'analista', graph: v.graph, record: v.record, cell: v.cell, edge: null }, k);
          const surface = [stepLine(view.step, k, total, hidden), view.step ? JSON.stringify(presentStep(view, hidden)) : ''].join(' ');
          for (const q of m.questions) for (const leak of q.leaks) expect(surface, `${q.id} paso ${k}`).not.toContain(leak);
        }
      }
    }
  });

  it('F1: ningún texto visible generado contiene los estados del motor en inglés (succeeded, failed, skipped)', async () => {
    const { presentStep, stepLine } = await import('../src/simulations/data-lineage/content/present');
    const { SCENARIO_IDS } = await import('../src/simulations/data-lineage/domain');
    const { traceRunFor } = await import('../src/simulations/data-lineage/state/runs');
    const { nodeMetadata } = await import('../src/simulations/data-lineage/state/model');
    const { STATUS_ES } = await import('../src/simulations/data-lineage/domain');
    const FORBIDDEN = /succeeded|failed|skipped/i;
    for (const id of SCENARIO_IDS) {
      const t = traceRunFor(id);
      for (const s of t.steps) expect(`${s.title} ${s.detail}`, `${id} paso ${s.seq}`).not.toMatch(FORBIDDEN);
      for (const n of t.layout.layerOf.keys()) for (const k of [0, t.steps.length]) {
        const m = nodeMetadata(t, n, k);
        const status = m?.operational?.status;
        if (status) expect(STATUS_ES[status]).toBeDefined();
      }
    }
    for (const m of CHAPTER_MODULES) for (const v of m.chapter.variants) {
      const sel = { role: 'analista' as const, graph: v.graph, record: v.record, cell: v.cell, edge: null };
      const total = buildView(m.chapter.id, v.id, sel, 0).total;
      for (let k = 0; k <= total; k++) {
        const view = buildView(m.chapter.id, v.id, sel, k);
        const surface = [stepLine(view.step, k, total, new Set()), view.step ? JSON.stringify(presentStep(view, new Set())) : '', m.chapter.conclusion(view.facts)].join(' ');
        expect(surface, `capítulo ${m.chapter.id}/${v.id} paso ${k}`).not.toMatch(FORBIDDEN);
      }
    }
    // El motivo de una ejecución fallida u omitida tampoco sale como código (E-escenarios con fallas).
    expect(STATUS_ES.succeeded).toBe('exitosa');
    expect(STATUS_ES.failed).toBe('fallida');
    expect(STATUS_ES.skipped).toBe('omitida');
  });});


describe('dl-c: capítulos 4 a 9 (Incremento D, tramo 1)', () => {

  it('cada capítulo nuevo tiene ≥ 3 preguntas con su guía, a lo sumo 2 conceptos nuevos y variantes con selecciones válidas', async () => {
    const { DL_TERMS } = await import('../src/shared/glossary/dl');
    const { traceRunFor } = await import('../src/simulations/data-lineage/state/runs');
    const { columnChoices, runChoices } = await import('../src/simulations/data-lineage/state/model');
    const { versionChoices } = await import('../src/simulations/data-lineage/state/analysis');
    const dlIds = new Set(DL_TERMS.map((t) => t.id));
    for (const m of CHAPTER_MODULES.filter((x) => x.chapter.id >= 4)) {
      const c = m.chapter;
      expect(m.questions.length, `capítulo ${c.id}`).toBeGreaterThanOrEqual(3);
      expect(new Set(m.questions.map((x) => x.id)).size).toBe(m.questions.length);
      for (const x of m.questions) expect(x.chapter).toBe(c.id);
      expect(m.guide.steps.length).toBeGreaterThan(2);
      expect(m.guide.assess.length).toBeGreaterThan(0);
      const fresh = [...c.terms.core, ...c.terms.support].filter((id) => dlIds.has(id) && !['data-lineage', 'provenance', 'metadata', 'metadata-catalog', 'lineage-graph', 'lineage-confidence', 'data-product', 'data-classification', 'data-masking', 'upstream-lineage', 'downstream-lineage'].includes(id));
      expect(c.terms.core.length).toBeLessThanOrEqual(2);
      // Conceptos nuevos del capítulo = términos de su archivo del glosario.
      const own = DL_TERMS.filter((t) => fresh.includes(t.id) && c.terms.core.includes(t.id));
      expect(own.length, `capítulo ${c.id}: núcleo nuevo`).toBeLessThanOrEqual(2);
      for (const v of c.variants) {
        const t = traceRunFor(v.scenario);
        if (c.stages.includes('columns')) expect(columnChoices(t).some((x) => x.dataset === v.column?.dataset && x.columns.includes(v.column.column)), `${c.id}/${v.id} columna`).toBe(true);
        if (c.stages.includes('runs')) expect(runChoices(t), `${c.id}/${v.id} ejecución`).toContain(v.run);
        if (c.stages.includes('versions')) expect(versionChoices(t).some((x) => x.dataset === v.analysis?.compare?.dataset && x.versions.includes(v.analysis.compare.from) && x.versions.includes(v.analysis.compare.to)), `${c.id}/${v.id} versiones`).toBe(true);
        if (c.stages.includes('impact')) expect(v.analysis?.change, `${c.id}/${v.id} cambio`).toBeDefined();
        expect(v.note.length).toBeGreaterThan(40);
      }
    }
    const NEW = ['value-dependency', 'informative-evidence', 'control-dependency', 'filter-dependency', 'integration-dependency', 'contribution', 'process-execution', 'dataset-version', 'content-versioning', 'impact-analysis', 'potential-effective-impact', 'root-cause-analysis', 'incomplete-lineage', 'catalog-discrepancy', 'role-based-redaction', 'restricted-propagation', 'lineage-event', 'column-lineage-facet', 'incident-diagnosis'];
    for (const [n, expected] of [[4, 1], [5, 1], [6, 2], [7, 1], [8, 1], [9, 1], [10, 1], [11, 2], [12, 1], [13, 2], [14, 2], [15, 2], [16, 1]] as const) {
      const c = CHAPTERS.find((x) => x.id === n)!;
      const nuevos = c.terms.core.filter((id) => NEW.includes(id));
      expect(nuevos.length, `capítulo ${n}`).toBe(expected);
    }
    expect(CHAPTERS.length).toBe(16);
  });

  it('capítulo 4: las transformaciones de columna del texto son las aristas de columna del motor', () => {
    const idx = getGraphIndex(S0).structural;
    const edge = (from: string, to: string, kind: string, role: string) => idx.edges.some((e) => e.level === 'column' && e.from === `col:${from}` && e.to === `col:${to}` && e.kind === kind && e.role === role);
    expect(edge('dedup.transacciones.cliente', 'silver.ventas.cliente_id', 'value', 'rename')).toBe(true);
    expect(edge('dedup.transacciones.fecha', 'silver.ventas.mes', 'value', 'compute')).toBe(true);
    expect(edge('raw.clientes.cliente', 'silver.ventas.cliente_id', 'integration', 'join-key')).toBe(true);
    expect(edge('silver.ventas.ciudad', 'gold.ventas_ciudad.total_cop', 'integration', 'group-key')).toBe(true);
    expect(edge('raw.transacciones.importe_cop', 'val.transacciones.importe_cop', 'filter', 'predicate')).toBe(true);
    const c = CHAPTERS[3];
    const text = c.conclusion({ variant: c.variants[0], facts: traceFacts('S0') });
    expect(text).toContain('cliente_id se obtiene por renombre de dedup.transacciones.cliente');
    expect(text).toContain('mes se calcula a partir de dedup.transacciones.fecha');
    expect(text).toContain('5 columnas son copias directas de 7');
    expect(text).toContain('ventas.transacciones.importe_cop');
    expect(text).toContain('crm.clientes.ciudad');
    const q42 = QUESTIONS.find((x) => x.id === 'q4-2')!;
    expect(q42.answer).toContain('3 aristas desde 2 columnas');
    expect(q42.answer).toContain('solo 1 transporta valor (renombre)');
  });

  it('capítulo 5: Bogotá = 175.000 ← T001 + T003 y la evidencia aparte son T004 y la segunda T001', () => {
    const q = queryLineage(S0, { kind: 'contributions', cell: { dataset: 'gold.ventas_ciudad', rowKey: 'Bogotá', column: 'total_cop' } }, { role: 'analista' });
    expect(q.status).toBe('ok');
    if (q.status !== 'ok') return;
    expect(q.data.value).toEqual({ kind: 'value', value: 175000 });
    expect(q.data.contributions.map((x) => `${x.source.key}:${x.value}`).sort()).toEqual(['T001:100000', 'T003:75000']);
    const a1 = QUESTIONS.find((x) => x.id === 'q5-1')!.answer;
    expect(a1).toContain('T001 (100.000)');
    expect(a1).toContain('T003 (75.000)');
    expect(a1).toContain('175.000');
    const a2 = QUESTIONS.find((x) => x.id === 'q5-2')!.answer;
    expect(a2).toContain('T004');
    expect(a2).toContain('importe-positivo@1');
    expect(a2).toContain('T001#2');
    expect(a2).not.toContain('T006');
    const concl = CHAPTERS[4].conclusion({ variant: CHAPTERS[4].variants[0], facts: traceFacts('S0') });
    expect(concl).toContain('175.000');
    expect(concl).toContain('280.000');
  });

  it('capítulo 6: la regla es control y no aporta valor; importe_cop llega por una copia y un predicado', () => {
    const up = queryLineage(S0, { kind: 'upstream', from: tbl('val.transacciones'), levels: ['table'], maxDepth: 1 }, { role: 'analista' });
    expect(up.status).toBe('ok');
    if (up.status !== 'ok') return;
    const control = up.data.edges.filter((e) => e.kind === 'control');
    expect(control.map((e) => `${e.from}:${e.role}`)).toEqual(['rule:importe-positivo@1:rule']);
    const col = queryLineage(S0, { kind: 'upstream', from: 'col:val.transacciones.importe_cop' as NodeId, levels: ['column'], maxDepth: 1 }, { role: 'analista' });
    expect(col.status).toBe('ok');
    if (col.status !== 'ok') return;
    expect(col.data.edges.map((e) => `${e.kind}/${e.role}`).sort()).toEqual(['filter/predicate', 'value/copy']);
    const a2 = QUESTIONS.find((x) => x.id === 'q6-2')!.answer;
    expect(a2).toContain('1 transporta valor de 2 (copia)');
    const e4 = runPipeline(scenarioConfig('E4'));
    expect(e4.status).toBe('ok');
    if (e4.status !== 'ok') return;
    const rules = e4.run.emitted.nodes.filter((n) => n.id.startsWith('rule:')).map((n) => n.id).sort();
    expect(rules).toEqual(['rule:importe-positivo@1', 'rule:importe-positivo@2']);
    const a3 = QUESTIONS.find((x) => x.id === 'q6-3')!.answer;
    expect(a3).toContain('importe-positivo@1 y importe-positivo@2');
  });

  it('capítulo 7: las cifras del incidente 4, su recuperación y la variante contradictoria salen del motor', () => {
    const cell = (cfg: Parameters<typeof runPipeline>[0], dataset: DatasetId, rowKey: string) => {
      const r = runPipeline(cfg);
      if (r.status !== 'ok') throw new Error('rechazado');
      const q = queryLineage(r.run, { kind: 'contributions', cell: { dataset, rowKey, column: 'total_cop' } }, { role: 'analista' });
      if (q.status !== 'ok') throw new Error(q.reason);
      return q.data;
    };
    const dup = cell(INCIDENT4_JOIN_DUPLICATION, 'gold.ventas_ciudad', 'Bogotá');
    expect(dup.value).toEqual({ kind: 'value', value: 275000 });
    expect(dup.distinctSources).toBe(2);
    expect(dup.contributions.reduce((a, c) => a + c.multiplicity, 0)).toBe(3);
    expect(cell(INCIDENT4_RECOVERED, 'gold.ventas_ciudad', 'Bogotá').value).toEqual({ kind: 'value', value: 175000 });
    expect(cell(INCIDENT4_RECOVERED, 'ind.total_ventas', '*').value).toEqual({ kind: 'value', value: 280000 });
    expect(cell(INCIDENT4_CONFLICTING, 'gold.ventas_ciudad', 'Medellín').value).toEqual({ kind: 'value', value: 150000 });
    const a1 = QUESTIONS.find((x) => x.id === 'q7-1')!.answer;
    expect(a1).toContain('2 contribuyentes distintos y 3 aportes');
    expect(a1).toContain('275.000');
    expect(a1).toContain('175.000');
    expect(QUESTIONS.find((x) => x.id === 'q7-2')!.answer).toContain('dedup.clientes');
    const a3 = QUESTIONS.find((x) => x.id === 'q7-3')!.answer;
    expect(a3).toContain('150.000');
    expect(a3).toContain('380.000');
    expect(a3).toContain('280.000');
  });

  it('capítulo 8: el total es la suma de sus contribuciones y n_ventas no cambia con E8', () => {
    const total = (id: 'S0' | 'E8', rowKey: string, dataset: DatasetId, column: string) => {
      const r = runPipeline(scenarioConfig(id));
      if (r.status !== 'ok') throw new Error('rechazado');
      const q = queryLineage(r.run, { kind: 'contributions', cell: { dataset, rowKey, column } }, { role: 'analista' });
      if (q.status !== 'ok') throw new Error(q.reason);
      return q.data;
    };
    const t0 = total('S0', '*', 'ind.total_ventas', 'total_cop');
    expect(t0.value).toEqual({ kind: 'value', value: 280000 });
    expect(t0.contributions.reduce((a, c) => a + c.value * c.multiplicity, 0)).toBe(280000);
    expect(total('E8', '*', 'ind.total_ventas', 'total_cop').value).toEqual({ kind: 'value', value: 775000 });
    expect(total('S0', 'Cali', 'gold.ventas_ciudad', 'n_ventas').value).toEqual({ kind: 'value', value: 1 });
    expect(total('E8', 'Cali', 'gold.ventas_ciudad', 'n_ventas').value).toEqual({ kind: 'value', value: 1 });
    expect(total('S0', 'Bogotá', 'gold.ventas_ciudad', 'n_ventas').value).toEqual({ kind: 'value', value: 2 });
    const a1 = QUESTIONS.find((x) => x.id === 'q8-1')!.answer;
    expect(a1).toContain('4 contribuyentes distintos');
    expect(a1).toContain('280.000');
    const a3 = QUESTIONS.find((x) => x.id === 'q8-3')!.answer;
    expect(a3).toContain('775.000');
    const a2 = QUESTIONS.find((x) => x.id === 'q8-2')!.answer;
    expect(a2).toContain('silver.ventas.txn');
    expect(a2).toContain('silver.ventas.ciudad');
    expect(a2).not.toContain('depende de silver.ventas.importe_cop');
  });

  it('capítulo 9: las ejecuciones, sus versiones y su evidencia salen de los registros del motor', () => {
    const run = (id: ScenarioId) => { const r = runPipeline(scenarioConfig(id)); if (r.status !== 'ok') throw new Error('rechazado'); return r.run; };
    const s0 = run('S0');
    const r5 = s0.runs.find((r) => r.runId === 'R5')!;
    expect(r5.processId).toBe('integrate');
    expect(r5.inputs.map((i) => `${i.dataset} v${i.version}`)).toEqual(['dedup.transacciones v1', 'raw.clientes v1']);
    expect(r5.outputs.map((i) => `${i.dataset} v${i.version}`)).toEqual(['silver.ventas v1']);
    const a1 = QUESTIONS.find((x) => x.id === 'q9-1')!.answer;
    expect(a1).toContain('R5 (integrate)');
    expect(a1).toContain('dedup.transacciones v1 y raw.clientes v1');
    expect(a1).toContain('2 aristas «consumida» y 1 «producida»');
    const e7 = run('E7');
    expect(e7.runs.find((r) => r.runId === 'R9')?.status).toBe('skipped');
    const r13 = e7.runs.find((r) => r.runId === 'R13')!;
    expect(r13.inputs.map((i) => `${i.dataset} v${i.version}`)).toContain('raw.clientes v1');
    const a2 = QUESTIONS.find((x) => x.id === 'q9-2')!.answer;
    expect(a2).toContain('omitida');
    expect(a2).toContain('raw.clientes v1');
    expect(run('E6').runs.find((r) => r.runId === 'R5')?.evidencePresent).toBe(false);
    expect(QUESTIONS.find((x) => x.id === 'q9-3')!.answer).toContain('3 aristas de ejecución aparecen como declaradas');
  });

  it('ningún texto de los capítulos 4 a 13 muestra estados ni roles del motor como códigos', () => {
    const FORBIDDEN = /succeeded|failed|skipped|rejected-by|duplicate-of|orphan-of|join-key|group-key|\bpredicate\b|\bconsumed\b|\bproduced\b/i;
    for (const m of CHAPTER_MODULES.filter((x) => x.chapter.id >= 4)) {
      const c = m.chapter;
      const surfaces = [c.objective, c.guide, c.intro, ...c.limitations, ...c.notes, ...m.guide.steps, ...m.guide.discuss, ...m.guide.pitfalls, ...m.guide.assess, ...m.guide.prepare,
        ...c.variants.flatMap((v) => [v.label, v.note, c.conclusion({ variant: v, facts: traceFacts(v.scenario) })]),
        ...m.questions.flatMap((x) => [x.prompt, x.objective, x.context, x.demo, x.answer, x.why, ...x.misconceptions])];
      for (const s of surfaces) expect(s, `capítulo ${c.id}: ${s.slice(0, 50)}`).not.toMatch(FORBIDDEN);
    }
  });
});

describe('dl-c: capítulos 10 a 13 (Incremento D, tramo 2)', () => {
  const run = (id: ScenarioId) => { const r = runPipeline(scenarioConfig(id)); if (r.status !== 'ok') throw new Error('rechazado'); return r.run; };
  const answer = (id: string) => QUESTIONS.find((x) => x.id === id)!.answer;
  const variants = (n: number) => CHAPTERS.find((c) => c.id === n)!.variants;

  it('capítulo 10: las versiones, las filas y las celdas comparadas salen de los registros del motor', () => {
    const e7 = run('E7');
    const total = (v: number) => readCell(e7, { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop', version: v });
    expect(total(1)).toEqual({ kind: 'value', value: 280000 });
    expect(total(2)).toEqual({ kind: 'value', value: 295000 });
    const a1 = answer('q10-1');
    expect(a1).toContain(fmtInt(280000));
    expect(a1).toContain(fmtInt(295000));
    expect(a1).toContain('1 fila');
    const v1 = e7.versions.find((v) => v.dataset === 'ind.total_ventas' && v.version === 1)!;
    const v2 = e7.versions.find((v) => v.dataset === 'ind.total_ventas' && v.version === 2)!;
    expect(v1.contentHash).not.toBe(v2.contentHash);
    const a2 = answer('q10-2');
    expect(a2).toContain('T002');
    expect(a2).toContain(`${fmtInt(50000)} → ${fmtInt(65000)}`);
    expect(a2).toContain('3 filas quedan iguales');
    expect(answer('q10-3')).toContain('R13 reutiliza raw.clientes v1');
    expect(e7.runs.find((r) => r.runId === 'R9')?.reason).toBe('no-change');
  });

  it('capítulo 10: el comparador distingue filas retiradas, cambio de esquema y versiones idénticas', async () => {
    const { versionsFacts } = await import('../src/simulations/data-lineage/state/chapterFacts');
    const e3 = versionsFacts(variants(10).find((v) => v.id === 'e3')!);
    expect(e3.rowCounts).toEqual({ same: 3, changed: 0, added: 0, removed: 1 });
    const e5 = versionsFacts(variants(10).find((v) => v.id === 'e5')!);
    expect(e5.columns).toEqual({ added: ['monto_cop'], removed: ['importe_cop'] });
    expect(e5.skipped.length).toBeGreaterThan(0);
    // R3-M2: el fallo es R11 (validate, columna no encontrada); solo las ejecuciones omitidas POR ese fallo se atribuyen a él (no R9, que es no-change).
    expect(e5.failed.map((f) => [f.runId, f.process, f.reason])).toEqual([['R11', 'validate', expect.stringMatching(/columna/i)]]);
    expect(e5.skipped.filter((s) => s.cause === 'upstream-failed').map((s) => s.runId)).toEqual(['R12', 'R13', 'R14', 'R15', 'R16']);
    expect(e5.skipped.filter((s) => s.cause === 'no-change').map((s) => s.runId)).toEqual(['R9']);
    const { staleDatasets } = await import('../src/simulations/data-lineage/domain');
    const { traceRunFor } = await import('../src/simulations/data-lineage/state/runs');
    expect(e5.stale).toEqual(staleDatasets(traceRunFor('E5').run));
    expect(e5.stale.length).toBeGreaterThan(0);
    const conclusion = CHAPTERS.find((c) => c.id === 10)!.conclusion({ variant: variants(10).find((v) => v.id === 'e5')!, facts: undefined as never });
    expect(conclusion).toContain('R11');
    expect(conclusion).not.toMatch(/omitidas por ese fallo[^.]*R9/);
    expect(conclusion).toContain('ninguna fila ni celda cambia de valor');
    const same = versionsFacts({ ...variants(10)[0], analysis: { compare: { dataset: 'raw.clientes', from: 1, to: 1 } } });
    expect(same.identical).toBe(true);
  });

  it('capítulo 11: el impacto potencial y el efectivo de la respuesta son los del dominio, y solo el incidente 11 tiene falsos negativos', async () => {
    const { impactFacts } = await import('../src/simulations/data-lineage/state/chapterFacts');
    const c02 = impactFacts(variants(11).find((v) => v.id === 'c02')!);
    expect([c02.potential, c02.effective, c02.falsePositives, c02.falseNegatives]).toEqual([12, 8, 4, 0]);
    expect(c02.precision).toEqual({ num: 8, den: 12 });
    expect(answer('q11-1')).toContain('12 nodos');
    expect(answer('q11-1')).toContain('8 (efectivo)');
    expect(answer('q11-2')).toContain('ind.total_ventas');
    expect(answer('q11-3')).toContain('2 falsos negativos');
    for (const v of variants(11)) {
      const m = impactFacts(v);
      expect(m.status).toBe('ok');
      expect(m.falseNegatives > 0, v.id).toBe(v.id === 'inc11');
      expect(m.confirmed + m.falseNegatives, v.id).toBe(m.effective);
      expect(m.confirmed + m.falsePositives, v.id).toBe(m.potential);
    }
  });

  it('capítulo 11: restrictedToGold hace que el cambio del documento llegue a Gold y la interfaz nunca imprime el valor nuevo', async () => {
    const { impactFacts } = await import('../src/simulations/data-lineage/state/chapterFacts');
    const gold = (id: string) => impactFacts(variants(11).find((v) => v.id === id)!).byDataset.find((d) => d.dataset === 'gold.ventas_ciudad')!.effective;
    expect(gold('doc')).toBe(0);
    expect(gold('doc-rg')).toBe(1);
    for (const id of ['doc', 'doc-rg']) expect(impactFacts(variants(11).find((v) => v.id === id)!).changeText).not.toContain('documento nuevo');
  });

  it('capítulo 12: la causa raíz de cada incidente es la fila que reconstruye la diferencia', async () => {
    const { rootCauseFacts } = await import('../src/simulations/data-lineage/state/chapterFacts');
    const explained = (id: string) => rootCauseFacts(variants(12).find((v) => v.id === id)!);
    const m5 = explained('inc5');
    expect(m5.candidates.filter((c) => c.explains).map((c) => c.identity)).toEqual(['T007']);
    expect(m5.delta).toBe(495000);
    expect(m5.consumers).toEqual(['consumer.reporte', 'consumer.tablero']);
    const m4 = explained('inc4');
    expect(m4.candidates.filter((c) => c.explains).map((c) => c.identity)).toEqual(['T001']);
    expect(m4.delta).toBe(100000);
    const m3 = explained('e7');
    expect(m3.candidates.filter((c) => c.explains).map((c) => c.identity)).toEqual(['T002']);
    expect(m3.delta).toBe(15000);
    // El incidente 3 (versión equivocada) ya no se presenta como un reprocesamiento: no hay variante suya en el capítulo 12.
    expect(variants(12).some((v) => v.scenario === 'INC3')).toBe(false);
    expect(answer('q12-3')).toContain('15.000');
    expect(answer('q12-1')).toContain('T007');
    expect(answer('q12-2')).toContain('T001');
  });

  it('capítulos 12 y 13: ninguna experiencia combina incidentes incompatibles', async () => {
    const { INCIDENT_RUNS } = await import('../src/simulations/data-lineage/state/runs');
    const { comboProblem, INCOMPATIBLE_PAIRS } = await import('../src/simulations/data-lineage/domain');
    expect(INCOMPATIBLE_PAIRS.length).toBe(8);
    for (const [key, ids] of Object.entries(INCIDENT_RUNS)) expect(comboProblem([...ids]), key).toBeNull();
    for (const n of [12, 13]) for (const v of variants(n)) {
      if (!v.scenario.startsWith('INC')) continue;
      expect(Object.keys(INCIDENT_RUNS), v.scenario).toContain(v.scenario);
      expect((INCIDENT_RUNS as Record<string, readonly number[]>)[v.scenario].length, `${n}/${v.id}: un solo incidente por experiencia`).toBe(1);
    }
    expect(new Set(variants(12).map((v) => v.scenario)).size).toBeGreaterThanOrEqual(3);
  });

  it('capítulo 13: discrepancias, aristas declaradas y falsos negativos son los del motor', async () => {
    const { catalogFacts } = await import('../src/simulations/data-lineage/state/chapterFacts');
    const f = (id: string) => catalogFacts(variants(13).find((v) => v.id === id)!);
    const e6 = f('e6');
    expect(e6.byLevel.table.declared + e6.byLevel.column.declared + e6.byLevel.run.declared).toBe(14);
    expect(e6.runsWithoutEvidence).toEqual(['R5']);
    expect(e6.unknownRecord?.unknownEdges).toBe(2);
    expect(f('inc1').discrepancies).toEqual({ notInCatalog: 1, contradicted: 0, unverifiable: 0 });
    expect(f('inc2').discrepancies).toEqual({ notInCatalog: 0, contradicted: 1, unverifiable: 0 });
    const i11 = f('inc11');
    expect(i11.discrepancies).toEqual({ notInCatalog: 0, contradicted: 0, unverifiable: 0 });
    expect(i11.falseNegatives).toBe(2);
    expect(i11.runsWithIncompleteReads.length).toBeGreaterThan(0);
    expect(f('inc12').byLevel.column.inferred).toBe(2);
    expect(answer('q13-1')).toContain('14 aristas quedan declaradas');
  });
});

describe('dl-c: capítulos 14 a 16 (Incremento D, tramo 3)', () => {
  const answer = (id: string) => QUESTIONS.find((x) => x.id === id)!.answer;
  const variants = (n: number) => CHAPTERS.find((c) => c.id === n)!.variants;

  it('la frase del panel de paso empieza cada oración con mayúscula (sin «. visibles»)', async () => {
    const { presentStep } = await import('../src/simulations/data-lineage/content/present');
    const sel = { role: 'analista' as const, graph: variants(1)[0].graph, record: variants(1)[0].record, cell: variants(1)[0].cell, edge: null };
    let seen = 0;
    for (const id of ['s0', 'e6']) {
      const v = variants(1)[0];
      const total = buildView(1, v.id, sel, 0).total;
      for (let p = 1; p <= total; p++) {
        const text = presentStep(buildView(1, v.id, sel, p), new Set()).changed ?? '';
        expect(text, `${id}/${p}`).toMatch(/Visibles hasta aquí: \d[\d.]* de \d[\d.]*\.$/);
        expect(text).not.toMatch(/\. [a-záéíóúñ]/);
        seen += 1;
      }
    }
    expect(seen).toBeGreaterThan(10);
    expect(variants(1).length).toBeGreaterThan(0);
  });

  it('capítulo 14: la restricción de «documento» y su propagación a Gold son las del motor', async () => {
    const { governanceFacts } = await import('../src/simulations/data-lineage/state/chapterFacts');
    const s0 = governanceFacts(variants(14).find((v) => v.id === 's0')!);
    const i10 = governanceFacts(variants(14).find((v) => v.id === 'inc10')!);
    expect(s0.columns.filter((c) => c.classification === 'restricted').map((c) => c.name)).toEqual(['documento']);
    expect(s0.restrictedInGold).toBe(0);
    expect(i10.restrictedInGold).toBeGreaterThanOrEqual(1);
    expect(i10.propagation.some((p) => p.node.startsWith('gold.') && p.classification === 'restricted')).toBe(true);
    const doc = s0.columns.find((c) => c.name === 'documento')!;
    expect(doc.byRole).toEqual({ analista: 'hidden', auditor: 'masked', custodio: 'visible' });
    expect(s0.echo).toBe('[restringido]');
    expect(answer('q14-1')).toContain('Oculta para analista');
    expect(answer('q14-2')).toContain('gold.');
    expect(answer('q14-3')).toContain('[restringido]');
  });

  it('capítulo 14: el valor restringido no aparece en el modelo de ningún rol sin permiso', async () => {
    const { governanceFacts } = await import('../src/simulations/data-lineage/state/chapterFacts');
    const DOC = /(?<![\d.])9\d{8}(?!\d)/;
    for (const v of variants(14)) {
      for (const role of ['analista', 'auditor'] as const) expect(DOC.test(JSON.stringify(governanceFacts(v, role))), `${v.id}/${role}`).toBe(false);
      expect(DOC.test(JSON.stringify(governanceFacts(v, 'custodio'))), `${v.id}/custodio (con permiso)`).toBe(true);
    }
  });

  it('capítulo 15: el JSON sale del motor, dice «inspirado en» y las facetas de columna son las aristas de columna', async () => {
    const { exportFacts } = await import('../src/simulations/data-lineage/state/chapterFacts');
    const { EXPORT_NOTICE } = await import('../src/simulations/data-lineage/state/lineageExport');
    expect(EXPORT_NOTICE).toContain('inspirado en OpenLineage');
    expect(EXPORT_NOTICE).toContain('no una implementación ni una validación');
    const ch = CHAPTERS.find((c) => c.id === 15)!;
    expect(ch.intro).toContain('inspirado en OpenLineage');
    expect(ch.limitations.join(' ')).toContain('inspirado en OpenLineage');
    const s0 = exportFacts(variants(15).find((v) => v.id === 's0')!, 'R5');
    const e6 = exportFacts(variants(15).find((v) => v.id === 'e6')!, 'R5');
    const doc = JSON.parse(s0.json) as { _aviso: string; events: { eventType: string; run: { runId: string }; job: { name: string }; inputs: unknown[]; outputs: { name: string; facets: { columnLineage?: { fields: Record<string, { inputFields: unknown[] }> } } }[] }[] };
    expect(doc._aviso).toBe(EXPORT_NOTICE);
    expect(doc.events.map((e) => e.eventType)).toEqual(['START', 'COMPLETE']);
    expect(doc.events[1].run.runId).toBe('R5');
    expect(doc.events[0].outputs).toEqual([]);
    const edges = getGraphIndex(S0).structural.edges.filter((e) => e.level === 'column' && doc.events[1].outputs.some((o) => e.to.endsWith(`:${o.name}.${e.to.slice(e.to.lastIndexOf('.') + 1)}`)));
    const fields = doc.events[1].outputs.flatMap((o) => Object.values(o.facets.columnLineage?.fields ?? {}));
    expect(fields.reduce((n, f) => n + f.inputFields.length, 0)).toBe(edges.length);
    expect(s0.counts.columnFields).toBe(edges.length);
    expect(s0.counts.declaredFields).toBe(0);
    expect(e6.events[1].run.facets.evidence.present).toBe(false);
    expect(e6.counts.declaredFields).toBeGreaterThan(0);
    expect(answer('q15-3')).toContain('Recibe «oculto»');
  });

  it('capítulo 15: el JSON pasa por la redacción de cada rol y la exportación no cambia con el rol salvo en lo protegido', async () => {
    const { exportFacts } = await import('../src/simulations/data-lineage/state/chapterFacts');
    const DOC = /(?<![\d.])9\d{8}(?!\d)/;
    for (const v of variants(15)) for (const run of ['R1', 'R3', 'R5', 'R8']) {
      const a = exportFacts(v, run, 'analista');
      const au = exportFacts(v, run, 'auditor');
      const c = exportFacts(v, run, 'custodio');
      if (a.status !== 'ok') continue;
      expect(DOC.test(a.json), `${v.id}/${run}/analista`).toBe(false);
      expect(DOC.test(au.json), `${v.id}/${run}/auditor`).toBe(false);
      expect(a.counts).toEqual(c.counts);
      expect(a.events.map((e) => e.eventType)).toEqual(c.events.map((e) => e.eventType));
    }
    expect(exportFacts(variants(15)[0], 'R99').status).toBe('invalid');
  });

  it('capítulo 16: doce incidentes, casos neutros y ninguna combinación de los ocho pares incompatibles', async () => {
    const { LAB_CASES, labTruth, choiceProblem, evaluateDiagnosis } = await import('../src/simulations/data-lineage/state/lab');
    const { INCIDENTS, INCOMPATIBLE_PAIRS, comboProblem } = await import('../src/simulations/data-lineage/domain');
    expect(INCIDENTS.length).toBe(12);
    expect(INCOMPATIBLE_PAIRS.map((p) => p.ids.join('+')).sort()).toEqual(['11+12', '2+11', '4+12', '5+6', '6+11', '7+11', '7+12', '9+12']);
    const v16 = variants(16);
    expect(v16.length).toBe(LAB_CASES.length);
    expect(new Set(v16.map((v) => v.scenario)).size).toBe(v16.length);
    for (const c of LAB_CASES) expect(comboProblem([...labTruth(c.key)]), c.key).toBeNull();
    expect(new Set(LAB_CASES.flatMap((c) => [...labTruth(c.key)])).size).toBe(12);
    for (const v of v16) {
      const text = JSON.stringify({ id: v.id, label: v.label, note: v.note });
      expect(text, v.id).not.toMatch(/ncidente|INC\d/);
    }
    for (const p of INCOMPATIBLE_PAIRS) {
      expect(choiceProblem([p.ids[0]], p.ids[1]), p.ids.join('+')).not.toBeNull();
      expect(choiceProblem([p.ids[1]], p.ids[0]), p.ids.join('+')).not.toBeNull();
    }
    expect(choiceProblem([1], 4)).toBeNull();
    expect(choiceProblem([5], 9)).toBeNull();
    expect(evaluateDiagnosis([1, 4], [4, 1])).toEqual({ correct: true, hits: [1, 4], missing: [], extra: [] });
    expect(evaluateDiagnosis([1, 4], [4, 2])).toEqual({ correct: false, hits: [4], missing: [1], extra: [2] });
    expect(evaluateDiagnosis([9], [])).toEqual({ correct: false, hits: [], missing: [9], extra: [] });
    expect(answer('q16-2')).toContain('No:');
  });

  it('capítulo 16: el experimento de predicción es determinista y el oráculo coincide con el motor', async () => {
    const { runHypothesis, HYPOTHESIS_PRESETS } = await import('../src/simulations/data-lineage/state/lab');
    for (const p of HYPOTHESIS_PRESETS) {
      const a = runHypothesis(p.id, 'changes');
      const b = runHypothesis(p.id, 'changes');
      expect(a).toEqual(b);
      expect(a.status).toBe('ok');
      expect(a.agree, p.id).toBe(true);
      expect(a.effective!).toBeLessThanOrEqual(a.potential!);
    }
    expect(runHypothesis('borrar', 'changes').prediction).toBe('correct');
    expect(runHypothesis('ciudad-total', 'changes').prediction).toBe('incorrect');
    expect(runHypothesis('nada', 'changes').status).toBe('rejected');
  });
});
