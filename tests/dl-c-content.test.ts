import { describe, expect, it } from 'vitest';
import { CHAPTER_MODULES, CHAPTERS } from '../src/simulations/data-lineage/content/chapters';
import { ELEMENT_KEYS, concealedKeys, QUESTIONS } from '../src/simulations/data-lineage/content/questions';
import { TEACHER_GUIDE } from '../src/simulations/data-lineage/content/teacherGuide';
import { STAGE_IDS } from '../src/simulations/data-lineage/content/stages';
import { DATASET_KIND_OF, formatTableId, getGraphIndex, queryLineage, runPipeline, scenarioConfig, type DatasetId, type NodeId } from '../src/simulations/data-lineage/domain';
import { fmtInt } from '../src/simulations/data-lineage/content/format';
import { traceFacts } from '../src/simulations/data-lineage/state/facts';
import { buildView } from '../src/simulations/data-lineage/state/view';
import { GLOSSARY, termById } from '../src/shared/glossary/glossary';

const S0Result = runPipeline(scenarioConfig('S0'));
if (S0Result.status !== 'ok') throw new Error('S0 no se ejecutó');
const S0 = S0Result.run;
const tbl = (d: string) => formatTableId(d as DatasetId) as NodeId;

describe('dl-c: contenido de los capítulos 1 a 3', () => {
  it('hay tres capítulos con ≤ 2 conceptos núcleo, términos existentes en el glosario y guía docente', () => {
    expect(CHAPTERS.map((c) => c.id)).toEqual([1, 2, 3]);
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
