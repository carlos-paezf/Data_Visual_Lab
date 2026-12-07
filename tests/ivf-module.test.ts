import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { Comparator } from '../src/simulations/integration-vs-federation/components/Comparator';
import { MetricsPanel } from '../src/simulations/integration-vs-federation/components/MetricsPanel';
import { PlanDiagram } from '../src/simulations/integration-vs-federation/components/PlanDiagram';
import { ResultCard } from '../src/simulations/integration-vs-federation/components/ResultCard';
import { SidePanel } from '../src/simulations/integration-vs-federation/components/SidePanel';
import { StepCard } from '../src/simulations/integration-vs-federation/components/StepCard';
import { AVAILABLE_CHAPTERS, CHAPTERS, chapterById, isAvailableChapter, variantsOf } from '../src/simulations/integration-vs-federation/content/chapters';
import { fmt } from '../src/simulations/integration-vs-federation/content/format';
import { concealedKeys, ELEMENT_KEYS, QUESTIONS, questionsOf } from '../src/simulations/integration-vs-federation/content/questions';
import { JoinsView } from '../src/simulations/integration-vs-federation/components/JoinsView';
import { PlanningView } from '../src/simulations/integration-vs-federation/components/PlanningView';
import { SourcesView } from '../src/simulations/integration-vs-federation/components/SourcesView';
import { TransferView } from '../src/simulations/integration-vs-federation/components/TransferView';
import { aggregationNote, delegableNote, joinsNote, physicalNote, predicateNote } from '../src/simulations/integration-vs-federation/content/conclusions';
import { aggregateRows, capabilityRows, joinCompareFor, joinFor, JOIN_CASE_IDS, labFor, logicalPlan, physicalSummary, schemaRows, transferRows } from '../src/simulations/integration-vs-federation/state/explore';
import { equivalenceFor, joinDifference, queryFor, runFor } from '../src/simulations/integration-vs-federation/state/scenario';
import { modes, playback, traceOf, useIvf } from '../src/simulations/integration-vs-federation/state/store';
import { observedAt, resultOf, viewAt, type IvfView } from '../src/simulations/integration-vs-federation/state/view';

const store = () => useIvf.getState();
const html = (c: unknown, props: Record<string, unknown>) => renderToStaticMarkup(createElement(c as never, props as never));
const viewNow = (): IvfView => viewAt(chapterById(store().chapterId), store().variantId, store().join, playback.getSnapshot().position);

beforeEach(() => {
  playback.pause();
  store().setJoin('left');
  store().setChapter(1);
  store().set({ question: null, stage: 'plan', fontScale: 1, motion: 'auto' });
});

describe('Integración frente a federación: capítulos y vistas', () => {
  it('declara los 16 capítulos; solo 1 a 8 tienen interfaz y el resto figura como pendiente', () => {
    expect(CHAPTERS.map((c) => c.id)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    expect(AVAILABLE_CHAPTERS.map((c) => c.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    for (const c of CHAPTERS) expect(c.status === 'available').toBe(c.id <= 8);
    for (const id of [9, 12, 16]) expect(isAvailableChapter(id)).toBe(false);
  });

  it('cada capítulo disponible tiene variantes, 2–3 preguntas y la política evidencia/respuesta declarada', () => {
    for (const c of AVAILABLE_CHAPTERS) {
      expect(variantsOf(c).length).toBeGreaterThan(0);
      const qs = questionsOf(c.id);
      expect(qs.length).toBeGreaterThanOrEqual(2);
      expect(qs.length).toBeLessThanOrEqual(3);
      for (const q of qs) {
        expect(q.evidence.length).toBeGreaterThan(0);
        expect(q.reveals.length).toBeGreaterThan(0);
        for (const k of [...q.evidence, ...q.reveals]) expect(ELEMENT_KEYS[k], k).toBeTruthy();
        for (const f of [q.objective, q.context, q.demo, q.answer, q.why]) expect(f.length).toBeGreaterThan(20);
        expect(q.misconceptions.length).toBeGreaterThan(0);
      }
    }
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
  });

  it('el estado de cada operador sale de la posición: pendiente, en curso o hecho', () => {
    const c = chapterById(3);
    const n = viewAt(c, null, 'left', 0).steps;
    const v0 = viewAt(c, null, 'left', 0);
    expect(v0.ops.every((o) => o.state === 'pending')).toBe(true);
    expect(v0.active).toBeNull();
    expect(v0.result).toBeNull();
    const v5 = viewAt(c, null, 'left', 5);
    expect(v5.ops.slice(0, 4).every((o) => o.state === 'done')).toBe(true);
    expect(v5.ops[4].state).toBe('current');
    expect(v5.ops.slice(5).every((o) => o.state === 'pending')).toBe(true);
    expect(v5.result).toBeNull();
    const end = viewAt(c, null, 'left', n);
    expect(end.ops.every((o) => o.state === 'done')).toBe(true);
    expect(end.result).not.toBeNull();
  });

  it('la tabla de resultado y el total son las del enunciado y vienen del motor', () => {
    const r = resultOf(runFor('integration', 'left', 'none'));
    const by = Object.fromEntries(r.rows.map((x) => [x.label, `${x.transacciones}/${fmt(x.ventas)}`]));
    expect(by).toMatchObject({ 'Bogotá': '2/175.000', 'Medellín': '1/50.000', 'Cali': '1/40.000', 'Barranquilla': '1/55.000', 'Sin correspondencia': '1/80.000' });
    expect(`${r.totals.transacciones}/${fmt(r.totals.ventas)}`).toBe('6/400.000');
    const d = joinDifference('federation', 'full');
    expect(`${d.inner.transacciones}/${fmt(d.inner.ventas)}`).toBe('5/320.000');
    expect(d.unmatchedCustomers).toContain('C99');
  });

  it('las dos rutas son equivalentes con la referencia independiente, con LEFT y con INNER', () => {
    for (const join of ['left', 'inner'] as const) {
      const e = equivalenceFor(join, 'none');
      expect(e.sameSnapshot).toBe(true);
      expect(e.integrationMatches && e.federationMatches).toBe(true);
      expect(e.equal).toBe(true);
    }
  });

  it('las métricas observadas al final de la traza son las del motor, en las tres variantes', () => {
    for (const [s, j, p] of [['integration', 'left', 'none'], ['federation', 'left', 'none'], ['federation', 'left', 'full'], ['federation', 'inner', 'full']] as const) {
      const run = runFor(s, j, p);
      const o = observedAt(run, run.steps.length);
      expect(o.bytesTransferred).toBe(run.metrics.observed.bytesTransferred);
      expect(o.rowsRead).toBe(run.metrics.observed.rowsRead);
      expect(o.rowsTransferred).toBe(run.metrics.observed.rowsTransferred);
      expect(observedAt(run, 0).operators).toBe(0);
    }
  });

  it('la federación con delegación mueve menos bytes que sin delegar; integración no mueve bytes al consultar', () => {
    expect(runFor('federation', 'left', 'full').metrics.observed.bytesTransferred).toBeLessThan(runFor('federation', 'left', 'none').metrics.observed.bytesTransferred);
    const i = runFor('integration', 'left', 'none');
    expect(i.metrics.observed.queryBytes).toBe(0);
    expect(i.metrics.observed.loadBytes).toBeGreaterThan(0);
  });
});

describe('Integración frente a federación: saltar equivale a reproducir', () => {
  const sig = (v: IvfView) => JSON.stringify({ p: v.position, s: v.ops.map((o) => o.state), a: v.active?.index ?? null, r: v.result, o: v.observed });

  it('seek(n) da la misma vista que avanzar n veces, en todas las variantes', () => {
    for (const c of AVAILABLE_CHAPTERS) {
      for (const variant of variantsOf(c)) {
        store().setChapter(c.id);
        store().setVariant(variant.id);
        const max = playback.getSnapshot().max;
        const walked: string[] = [];
        playback.seek(0);
        for (let n = 0; n <= max; n++) { walked.push(sig(viewNow())); if (n < max) playback.step(1); }
        for (const n of [max, 0, Math.floor(max / 2), 1, max - 1, 3]) {
          playback.seek(n);
          expect(sig(viewNow()), `${c.id}/${variant.id}@${n}`).toBe(walked[Math.max(0, Math.min(max, n))]);
        }
        // Ida y vuelta: retroceder desde el final repite las vistas ya vistas.
        for (let n = max; n >= 0; n--) { playback.seek(n); expect(sig(viewNow())).toBe(walked[n]); }
      }
    }
  });

  it('cambiar de join conserva la posición y recalcula la traza; INNER no cambia el número de operadores', () => {
    store().setChapter(4);
    playback.seek(7);
    expect(store().setJoin('inner')).toBe(true);
    expect(playback.getSnapshot().position).toBe(7);
    expect(viewNow().join).toBe('inner');
    expect(playback.getSnapshot().max).toBe(traceOf(4, store().variantId, 'inner').steps.length);
    playback.seek(playback.getSnapshot().max);
    expect(`${viewNow().result!.totals.transacciones}/${fmt(viewNow().result!.totals.ventas)}`).toBe('5/320.000');
  });

  it('cambiar de capítulo o de variante reinicia la posición', () => {
    playback.seek(5);
    store().setChapter(3);
    expect(playback.getSnapshot().position).toBe(0);
    playback.seek(4);
    store().setChapter(4);
    store().setVariant(variantsOf(chapterById(4))[1].id);
    expect(playback.getSnapshot().position).toBe(0);
  });

  it('las posiciones hostiles se acotan', () => {
    const c = chapterById(1);
    for (const p of [-5, NaN, Infinity, -Infinity, 1e9, 2.6]) {
      const v = viewAt(c, null, 'left', p);
      expect(v.position).toBeGreaterThanOrEqual(0);
      expect(v.position).toBeLessThanOrEqual(v.steps);
    }
  });
});

describe('Integración frente a federación: candado de evaluación', () => {
  it('sin candado no se oculta nada; con candado se ocultan las conclusiones y nunca la evidencia', () => {
    for (const c of AVAILABLE_CHAPTERS) {
      expect(concealedKeys(c.id, false).size).toBe(0);
      const hidden = concealedKeys(c.id, true);
      expect(hidden.size).toBeGreaterThan(0);
      for (const q of questionsOf(c.id)) for (const k of q.evidence) expect(hidden.has(k), `${c.id}: ${k}`).toBe(false);
    }
  });

  it('el capítulo 1 oculta la equivalencia pero conserva las tablas de resultado', () => {
    const h = concealedKeys(1, true);
    expect(h.has('routes:equivalence')).toBe(true);
    expect(h.has('routes:table')).toBe(false);
    expect(h.has('result:table')).toBe(false);
  });

  it('la vista de comparación bloqueada no filtra la conclusión de equivalencia ni en atributos', () => {
    store().setChapter(1);
    playback.seek(playback.getSnapshot().max);
    const view = viewNow();
    const open = html(Comparator, { view, hidden: new Set<string>() });
    const locked = html(Comparator, { view, hidden: concealedKeys(1, true) });
    expect(open).toContain('data-testid="equivalence"');
    expect(locked).not.toContain('data-testid="equivalence"');
    expect(locked).not.toMatch(/data-(equal|matches)/);
    expect(locked).not.toContain('Equivalentes:');
    // La evidencia sigue ahí.
    expect(locked).toContain('data-testid="route-integration-table"');
    expect(locked).toContain('175.000');
  });

  it('con candado, el diagrama y las métricas ocultan el pie de fases, el aviso de latencia y las decisiones del planificador', () => {
    for (const id of [1, 3, 4]) {
      store().setChapter(id);
      playback.seek(playback.getSnapshot().max);
      const view = viewNow();
      const hidden = concealedKeys(id, true);
      const plan = html(PlanDiagram, { view, hidden });
      const metrics = html(MetricsPanel, { view, hidden });
      for (const k of hidden) {
        if (k === 'text:phases') expect(plan).not.toContain('data-testid="phase-caption"');
        if (k === 'plan:decisions') expect(plan).not.toContain('data-testid="decisions"');
        if (k === 'text:latency') expect(metrics).not.toContain('data-testid="latency-note"');
      }
      // La evidencia declarada se conserva.
      for (const k of questionsOf(id).flatMap((q) => q.evidence)) {
        if (k === 'plan:locations') expect(plan).toContain('data-testid="plan-list"');
        if (k === 'metrics:observed') expect(metrics).toContain('data-testid="m-rows-read"');
        if (k === 'metrics:estimated') expect(metrics).toContain('data-testid="e-latency"');
      }
    }
  });

  it('con candado, la ficha del paso no muestra el texto pedagógico y el panel lateral retira la pestaña Explicación', () => {
    store().setChapter(4);
    playback.seek(9);
    const view = viewNow();
    const hidden = concealedKeys(4, true);
    const step = html(StepCard, { view, locked: true, hidden });
    const open = html(StepCard, { view, locked: false, hidden: new Set<string>() });
    expect(open).toContain('data-testid="step-pedagogy"');
    expect(step).not.toContain('data-testid="step-pedagogy"');
    const side = html(SidePanel, { view, locked: true, hidden });
    expect(side).not.toContain('data-testid="side-explain"');
    expect(html(SidePanel, { view, locked: false, hidden: new Set<string>() })).toContain('data-testid="side-explain"');
  });

  it('con candado, el resultado de INNER no filtra la explicación de la diferencia con LEFT', () => {
    store().setChapter(4);
    store().setJoin('inner');
    playback.seek(playback.getSnapshot().max);
    const view = viewNow();
    const open = html(ResultCard, { view, hidden: new Set<string>() });
    const locked = html(ResultCard, { view, hidden: concealedKeys(4, true) });
    expect(open).toContain('data-testid="join-explain"');
    expect(locked).not.toContain('data-testid="join-explain"');
    expect(locked).not.toContain('C99');
    expect(locked).toContain('data-testid="result-table"');
  });

  it('el candado queda anclado al modo: evaluación bloquea hasta que el docente autoriza', () => {
    expect(modes.setMode('evaluation', 'clave-ivf')).toBe(true);
    expect(modes.getState().answersUnlocked).toBe(false);
    expect(modes.setMode('exploration')).toBe(false);
    expect(modes.setMode('exploration', 'otra')).toBe(false);
    expect(modes.unlockAnswers('otra')).toBe(false);
    expect(modes.unlockAnswers('clave-ivf')).toBe(true);
    expect(modes.getState().answersUnlocked).toBe(true);
    expect(modes.setMode('exploration', 'clave-ivf')).toBe(true);
    expect(modes.getState().mode).toBe('exploration');
  });
});

describe('Integración frente a federación: las respuestas salen de las cifras del motor', () => {
  const answer = (id: string) => QUESTIONS.find((q) => q.id === id)!.answer;
  const integ = runFor('integration', 'left', 'none');
  const plain = runFor('federation', 'left', 'none');
  const full = runFor('federation', 'left', 'full');

  it('las respuestas citan las cifras reales del motor', () => {
    expect(answer('q-ivf-misma-cifra')).toContain('6 transacciones por 400.000');
    expect(answer('q-ivf-federar-copia')).toContain(fmt(integ.metrics.observed.loadBytes));
    expect(answer('q-ivf-federar-copia')).toContain(fmt(plain.metrics.observed.queryBytes));
    expect(answer('q-ivf-sin-delegar')).toContain(fmt(full.metrics.observed.bytesTransferred));
    expect(answer('q-ivf-sin-delegar')).toContain(fmt(plain.metrics.observed.bytesTransferred));
    expect(answer('q-ivf-inner-diferencia')).toContain('320.000');
    expect(answer('q-ivf-inner-diferencia')).toContain('C99');
  });

  it('ninguna respuesta nombra motores reales como si se ejecutaran', () => {
    for (const q of QUESTIONS) for (const t of [q.answer, q.why, q.demo, q.context]) expect(t).not.toMatch(/\b(?:ejecuta|ejecutó|corre)\w*\s+(?:en\s+)?(Trino|Spark|PostgreSQL)/i);
  });
});

describe('Integración frente a federación: el almacén resiste valores hostiles', () => {
  it('set descarta claves y valores fuera de dominio sin alterar el estado', () => {
    const before = JSON.stringify({ ...store(), set: 0, setChapter: 0, setVariant: 0, setJoin: 0 });
    const hostile: unknown[] = [null, undefined, 'x', 7, [], { sideTab: 'nope' }, { stage: 'hack' }, { source: '<img>' }, { codeKind: 3 }, { teacherTab: {} },
      { question: { id: 'no-existe', revealed: true } }, { question: 'q-ivf-fases' }, { fontScale: NaN }, { fontScale: 'grande' }, { fontScale: Infinity }];
    for (const h of hostile) expect(() => store().set(h as never)).not.toThrow();
    expect(JSON.stringify({ ...store(), set: 0, setChapter: 0, setVariant: 0, setJoin: 0 })).toBe(before.replace('"fontScale":1', `"fontScale":${store().fontScale}`));
  });

  it('__proto__ y claves heredadas no contaminan el estado ni el prototipo', () => {
    store().set(JSON.parse('{"__proto__":{"polluted":true},"showSide":false}') as never);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((store() as unknown as Record<string, unknown>).polluted).toBeUndefined();
    expect(store().showSide).toBe(false);
    const inherited = Object.create({ stage: 'sources' });
    store().set(inherited);
    expect(store().stage).not.toBe('sources');
    store().set({ showSide: true });
  });

  it('acota la tipografía y fuerza booleanos y movimiento válido', () => {
    store().set({ fontScale: 9 }); expect(store().fontScale).toBe(1.4);
    store().set({ fontScale: -3 }); expect(store().fontScale).toBe(0.85);
    store().set({ fontScale: 1 });
    store().set({ showMetrics: 'sí' as never }); expect(store().showMetrics).toBe(true);
    store().set({ showMetrics: 0 as never }); expect(store().showMetrics).toBe(false);
    store().set({ motion: 'rapido' as never });
    expect(['auto', 'reduce', 'full']).toContain(store().motion);
  });

  it('acepta una pregunta existente y rechaza el resto', () => {
    store().set({ question: { id: 'q-ivf-fases', revealed: true } });
    expect(store().question).toEqual({ id: 'q-ivf-fases', revealed: true });
    store().set({ question: { id: 'q-ivf-fases', revealed: 'yes' as never } });
    expect(store().question).toEqual({ id: 'q-ivf-fases', revealed: false });
    store().set({ question: { id: 'zzz', revealed: true } });
    expect(store().question).toEqual({ id: 'q-ivf-fases', revealed: false });
    store().set({ question: null });
    expect(store().question).toBeNull();
  });

  it('setChapter, setVariant y setJoin rechazan entradas inválidas y no cambian nada', () => {
    store().setChapter(3);
    for (const bad of [9, 16, 99, 0, -1, NaN, '3', null, undefined, {}, [3]]) {
      expect(store().setChapter(bad as never)).toBe(false);
      expect(store().chapterId).toBe(3);
    }
    const v = store().variantId;
    for (const bad of ['nope', '', null, undefined, 3, {}, '__proto__']) {
      expect(store().setVariant(bad as never)).toBe(false);
      expect(store().variantId).toBe(v);
    }
    for (const bad of ['outer', 'LEFT', null, undefined, 1, {}]) {
      expect(store().setJoin(bad as never)).toBe(false);
      expect(store().join).toBe('left');
    }
  });

  it('la reproducción acota los saltos hostiles a [0, pasos]', () => {
    const max = playback.getSnapshot().max;
    for (const p of [-1, 1e9, NaN]) {
      playback.seek(p);
      const pos = playback.getSnapshot().position;
      expect(pos).toBeGreaterThanOrEqual(0);
      expect(pos).toBeLessThanOrEqual(max);
    }
  });
});


describe('Integración frente a federación: exploradores de los capítulos 2 y 5 a 8', () => {
  it('las capacidades de los conectores son las del dominio: el ERP no agrega, el CRM y la API solo filtran por «=»', () => {
    const by = Object.fromEntries(capabilityRows().map((c) => [c.id, c]));
    expect(by.erp.aggregation).toBe(false);
    expect(by.ecommerce.aggregation).toBe(true);
    expect(by.crm.ops).toEqual(['=']);
    expect(by.segments.projection).toBe(false);
    expect(Object.values(by).filter((c) => c.join).map((c) => c.id)).toEqual(['ecommerce']);
  });

  it('el esquema marca los datos personales del CRM y los nombres canónicos del ERP', () => {
    const crm = schemaRows('crm');
    expect(crm.filter((c) => c.classification === 'personal').map((c) => c.column).sort()).toEqual(['email', 'name']);
    expect(schemaRows('erp').find((c) => c.column === 'valor')?.canonical).toBe('amount');
    expect(schemaRows('nope')).toEqual([]);
  });

  it('el plan lógico es el mismo con y sin delegación; el físico no', () => {
    const q = queryFor('left');
    expect(logicalPlan(q).map((s) => s.id)).toEqual(['read-0', 'read-1', 'union', 'join', 'aggregate', 'sort']);
    const full = physicalSummary(runFor('federation', 'left', 'full'));
    const none = physicalSummary(runFor('federation', 'left', 'none'));
    expect(full.pushed).toBeGreaterThan(none.pushed);
    expect(none.pushed).toBe(0);
    expect(full.total).toBe(runFor('federation', 'left', 'full').plan.nodes.length);
  });

  it('predicate pushdown: filas y bytes por fuente suman las métricas observadas del motor y el CRM no cambia', () => {
    const rows = transferRows('left', 'predicate', 'filtered');
    const plain = runFor('federation', 'left', 'none', 'filtered');
    const pred = runFor('federation', 'left', 'predicate', 'filtered');
    expect(rows.reduce((a, r) => a + r.plainBytes, 0)).toBe(plain.metrics.observed.queryBytes);
    expect(rows.reduce((a, r) => a + r.bytes, 0)).toBe(pred.metrics.observed.queryBytes);
    expect(rows.reduce((a, r) => a + r.rows, 0)).toBe(pred.metrics.observed.rowsTransferred);
    expect(rows.reduce((a, r) => a + r.bytes, 0)).toBeLessThan(rows.reduce((a, r) => a + r.plainBytes, 0));
    const crm = rows.find((r) => r.source === 'crm')!;
    expect(crm.bytes).toBe(crm.plainBytes);
    expect(crm.pushed).toEqual([]);
    // El resultado no cambia al delegar.
    expect(JSON.stringify(plain.result.rows)).toBe(JSON.stringify(pred.result.rows));
  });

  it('el laboratorio: con 100 % de selectividad delegar no ahorra y con 10 % ahorra el 90 %', () => {
    const a = labFor(100, 5);
    expect(a.variants[1].bytes).toBe(a.variants[0].bytes);
    const b = labFor(10, 5);
    expect(b.variants[1].reductionPct).toBe(90);
    expect(b.variants[1].transferred).toBe(b.expectedFinalRows);
    // Valores hostiles se acotan con el saneado del dominio.
    expect(labFor(NaN, 99).accepted.selectivityPct).toBe(10);
    expect(labFor(1e9, 0).accepted.projectedColumns).toBe(1);
  });

  it('agregados: AVG se delega (se descompone en SUM/COUNT) y COUNT DISTINCT no; el ERP agrega siempre en el motor', () => {
    const by = Object.fromEntries(aggregateRows().map((a) => [a.fn, a]));
    expect(by.avg.delegated).toBe(true);
    expect(by.sum.delegated && by.count.delegated && by.min.delegated && by.max.delegated).toBe(true);
    expect(by.count_distinct.delegated).toBe(false);
    expect(by.count_distinct.reason).toContain('COUNT_DISTINCT');
    const avg = runFor('federation', 'left', 'full', 'avg');
    expect(avg.plan.nodes.find((n) => n.id === 'pagg:erp')?.location).toBe('federation-engine');
    expect(avg.plan.nodes.find((n) => n.id === 'pagg:ecommerce')?.location).toBe('source');
    const distinct = runFor('federation', 'left', 'full', 'distinct');
    expect(distinct.plan.nodes.some((n) => n.op === 'aggregate' && n.pushed)).toBe(false);
    expect(distinct.plan.decisions.join(' ')).toContain('COUNT_DISTINCT');
  });

  it('todas las formas de la consulta coinciden con la referencia independiente', async () => {
    const { matchesReference } = await import('../src/simulations/integration-vs-federation/state/scenario');
    for (const shape of ['base', 'filtered', 'avg', 'distinct'] as const) {
      for (const join of ['left', 'inner'] as const) {
        for (const pd of ['none', 'predicate', 'projection', 'full'] as const) {
          expect(matchesReference(runFor('federation', join, pd, shape), join, shape), `${shape}/${join}/${pd}`).toBe(true);
        }
        expect(matchesReference(runFor('integration', join, 'none', shape), join, shape)).toBe(true);
      }
    }
  });

  it('joins: todas las estrategias dan las mismas filas; N:M multiplica; NULL no empareja; delegated cae a centralized con el CRM', () => {
    for (const id of JOIN_CASE_IDS) {
      for (const type of ['left', 'inner'] as const) {
        const all = joinCompareFor(id, type, 4);
        if (id === 'tipos-incompatibles') { expect(all).toEqual([]); continue; }
        expect(all).toHaveLength(6);
        expect(new Set(all.map((o) => o.stats.resultRows)).size, `${id}/${type}`).toBe(1);
      }
    }
    const nm = joinFor('N:M', 'left', 'centralized', 4).outcome!;
    expect(nm.stats.cardinality).toBe('N:M');
    expect(nm.stats.resultRows).toBeGreaterThan(nm.stats.leftRows);
    const nulls = joinFor('claves-nulas', 'inner', 'centralized', 4).outcome!;
    expect(nulls.stats.nullKeysLeft).toBe(2);
    expect(nulls.stats.resultRows).toBe(1);
    const crm = joinFor('escenario', 'left', 'delegated', 4).outcome!;
    expect(crm.used).toBe('centralized');
    expect(crm.fallback?.reason).toContain('sistemas distintos');
    expect(joinFor('escenario-duplicado', 'left', 'centralized', 4).outcome!.stats.resultRows).toBeGreaterThan(joinFor('escenario', 'left', 'centralized', 4).outcome!.stats.resultRows);
    const bad = joinFor('tipos-incompatibles', 'left', 'centralized', 4);
    expect(bad.outcome).toBeNull();
    expect(bad.error).toContain('incompatible');
    // Entradas hostiles: un caso inexistente se informa como error de dominio, no se lanza.
    expect(joinFor('no-existe', 'left', 'centralized', 4).error).toContain('desconocido');
  });

  it('las cifras que muestra cada explorador son las del dominio (interfaz = motor)', () => {
    store().setChapter(6);
    const view = viewNow();
    const t = html(TransferView, { view, hidden: new Set<string>() });
    for (const r of transferRows(view.join, view.variant.pushdown, view.variant.shape ?? 'base')) {
      expect(t).toContain(`data-testid="tr-${r.source}-bytes">${fmt(r.bytes)} B`);
      expect(t).toContain(`data-testid="tr-${r.source}-plain-bytes">${fmt(r.plainBytes)} B`);
    }
    const lab = labFor(store().labSelectivity, store().labColumns);
    expect(t).toContain(`data-testid="lab-none-bytes">${fmt(lab.variants[0].bytes)} B`);
    store().setChapter(8);
    const j = html(JoinsView, { view: viewNow(), hidden: new Set<string>() });
    const o = joinFor(store().joinCase, store().join, store().joinStrategy, store().partitions).outcome!;
    expect(j).toContain(`data-testid="join-ext-bytes">${fmt(o.totals.externalBytes)} B`);
    expect(j).toContain(`data-testid="js-result">${fmt(o.stats.resultRows)}`);
  });
});

describe('Integración frente a federación: candado en los exploradores', () => {
  const set = (c: number) => { store().setChapter(c); playback.seek(playback.getSnapshot().max); return viewNow(); };

  it('capítulo 2: la matriz queda a la vista y el resumen de qué se delega se oculta', () => {
    const view = set(2);
    const open = html(SourcesView, { hidden: new Set<string>() });
    const locked = html(SourcesView, { hidden: concealedKeys(2, true) });
    expect(open).toContain(delegableNote().slice(0, 40));
    expect(locked).not.toContain('data-testid="delegable-note"');
    expect(locked).not.toContain(delegableNote().slice(0, 40));
    expect(locked).toContain('data-testid="caps-matrix"');
    expect(locked).toContain('data-testid="schema-table"');
    void view;
  });

  it('capítulo 5: las decisiones son evidencia (visibles) y la lectura del plan físico se oculta', () => {
    const view = set(5);
    const hidden = concealedKeys(5, true);
    expect(hidden.has('plan:decisions')).toBe(false);
    expect(hidden.has('text:physical')).toBe(true);
    const locked = html(PlanningView, { view, hidden });
    expect(locked).toContain('data-testid="planning-decisions"');
    expect(locked).toContain('data-testid="physical-plan"');
    expect(locked).not.toContain('data-testid="physical-note"');
    expect(locked).not.toContain(physicalNote(view.run).slice(0, 40));
  });

  it('capítulos 6 y 7: tablas visibles; notas de predicado y de agregación ocultas, y el motivo de la columna también', () => {
    const v6 = set(6);
    const l6 = html(TransferView, { view: v6, hidden: concealedKeys(6, true) });
    expect(l6).toContain('data-testid="transfer-table"');
    expect(l6).toContain('data-testid="lab-table"');
    expect(l6).not.toContain('data-testid="predicate-note"');
    expect(l6).not.toContain(predicateNote(transferRows(v6.join, v6.variant.pushdown, v6.variant.shape ?? 'base'), labFor(store().labSelectivity, store().labColumns)).slice(0, 40));
    const v7 = set(7);
    expect(store().setVariant('avg')).toBe(true);
    const o7 = html(TransferView, { view: v7, hidden: new Set<string>() });
    const l7 = html(TransferView, { view: v7, hidden: concealedKeys(7, true) });
    expect(o7).toContain('data-testid="aggregation-note"');
    expect(l7).not.toContain('data-testid="aggregation-note"');
    expect(l7).not.toContain(aggregationNote().slice(0, 40));
    expect(l7).toContain('data-testid="agg-table"');
    // La decisión «no delegado» sigue legible como sí/no, pero su motivo (conclusión) no.
    expect(l7).toMatch(/data-fn="count_distinct" data-delegated="false"/);
    expect(l7).not.toContain('sumar conteos distintos parciales');
    expect(o7).toContain('sumar conteos distintos parciales');
  });

  it('capítulo 8: transferencias, cardinalidades y pares visibles; la lectura del join y la descripción del caso, ocultas', () => {
    const view = set(8);
    store().set({ joinCase: 'claves-nulas', joinStrategy: 'semi-join' });
    const o = joinFor('claves-nulas', view.join, 'semi-join', 4).outcome!;
    const locked = html(JoinsView, { view, hidden: concealedKeys(8, true) });
    const open = html(JoinsView, { view, hidden: new Set<string>() });
    for (const id of ['join-transfers', 'join-stats', 'join-pairs', 'join-perkey', 'join-compare']) expect(locked, id).toContain(`data-testid="${id}"`);
    expect(open).toContain('data-testid="join-note"');
    expect(locked).not.toContain('data-testid="join-note"');
    expect(locked).not.toContain(joinsNote(o).slice(0, 40));
    expect(locked).not.toContain('nunca encuentra pareja');
  });

  it('cada capítulo nuevo declara al menos una clave de conclusión que se oculta y ninguna evidencia choca con ella', () => {
    for (const c of [2, 5, 6, 7, 8]) {
      const h = concealedKeys(c, true);
      expect(h.size, `${c}`).toBeGreaterThan(0);
      for (const q of questionsOf(c)) for (const k of q.evidence) expect(h.has(k), `${c}/${k}`).toBe(false);
    }
  });

  it('las respuestas de los capítulos nuevos citan cifras que calcula el dominio', () => {
    const a = (id: string) => QUESTIONS.find((q) => q.id === id)!.answer;
    const plain = physicalSummary(runFor('federation', 'left', 'none'));
    const full = physicalSummary(runFor('federation', 'left', 'full'));
    expect(a('q-ivf-plan-fisico')).toContain(`${full.total} operadores`);
    expect(a('q-ivf-plan-fisico')).toContain(`${plain.total} operadores`);
    const rows = transferRows('left', 'predicate', 'filtered');
    expect(a('q-ivf-filtro-bytes')).toContain(fmt(rows.reduce((s, r) => s + r.bytes, 0)));
    expect(a('q-ivf-selectividad')).toContain(fmt(labFor(10, 5).variants[1].transferred));
    expect(a('q-ivf-avg-parciales')).toContain('COUNT_DISTINCT');
    expect(a('q-ivf-cardinalidad-nm')).toContain(String(joinFor('N:M', 'left', 'centralized', 4).outcome!.stats.resultRows));
    expect(a('q-ivf-claves-nulas')).toContain('NULL no es igual a NULL');
    expect(a('q-ivf-delegar-conector')).toContain('No agregan: ERP de ventas en tienda');
  });

  it('las preguntas no tienen cifras escritas a mano: cambiar un dato del dominio cambia la respuesta', () => {
    // Las respuestas se componen en tiempo de carga con funciones del dominio; este test fija la regla: no hay números
    // de bytes literales en el código fuente de las preguntas de los exploradores.
    const src = readFileSync('src/simulations/integration-vs-federation/content/explorerQuestions.ts', 'utf8');
    const answers = src.split('\n').filter((l) => l.trim().startsWith('answer:'));
    expect(answers.length).toBeGreaterThanOrEqual(11);
    for (const l of answers) expect(l, l.slice(0, 60)).not.toMatch(/\d[\d.]*\s?B\b/);
  });
});

describe('Integración frente a federación: el almacén resiste valores hostiles en los exploradores', () => {
  it('los parámetros de laboratorio, join y particiones se acotan o se descartan', () => {
    store().setChapter(6);
    store().set({ labSelectivity: NaN as never }); expect(store().labSelectivity).toBe(10);
    store().set({ labSelectivity: '50' as never }); expect(store().labSelectivity).toBe(10);
    store().set({ labSelectivity: 1e9 }); expect(store().labSelectivity).toBe(100);
    store().set({ labSelectivity: -5 }); expect(store().labSelectivity).toBe(1);
    store().set({ labColumns: 2.6 }); expect(store().labColumns).toBe(3);
    store().set({ partitions: 99 }); expect(store().partitions).toBe(8);
    store().set({ partitions: Infinity as never }); expect(store().partitions).toBe(8);
    store().set({ joinCase: JOIN_CASE_IDS[0] });
    store().set({ joinCase: '__proto__' }); expect(store().joinCase).toBe(JOIN_CASE_IDS[0]);
    store().set({ joinCase: 'N:M' }); expect(store().joinCase).toBe('N:M');
    store().set({ joinStrategy: 'centralized' });
    store().set({ joinStrategy: 'mágica' as never }); expect(store().joinStrategy).toBe('centralized');
    store().set({ joinStrategy: 'repartition' }); expect(store().joinStrategy).toBe('repartition');
    store().set({ joinCase: JOIN_CASE_IDS[0], joinStrategy: 'centralized', partitions: 4, labSelectivity: 10, labColumns: 5 });
  });

  it('la pestaña debe existir en el capítulo actual', () => {
    store().setChapter(2);
    store().set({ stage: 'comparison' });
    expect(store().stage).toBe('sources');
    store().setChapter(8);
    expect(store().stage).toBe('joins');
    store().set({ stage: 'transfer' });
    expect(store().stage).toBe('joins');
    store().set({ stage: 'plan' });
    expect(store().stage).toBe('plan');
    store().setChapter(5);
    expect(store().codeKind).toBe('explain');
    store().setChapter(1);
    expect(store().codeKind).toBe('sql');
  });
});
