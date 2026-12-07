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
import { AvailabilityResults } from '../src/simulations/integration-vs-federation/components/AvailabilityView';
import { CacheView } from '../src/simulations/integration-vs-federation/components/CacheView';
import { CostsView } from '../src/simulations/integration-vs-federation/components/CostsView';
import { FreshnessView } from '../src/simulations/integration-vs-federation/components/FreshnessView';
import { aggregationNote, availabilityNote, cacheNote, costsNote, delegableNote, freshnessNote, joinsNote, physicalNote, predicateNote, semanticNote } from '../src/simulations/integration-vs-federation/content/conclusions';
import { fmtMoney } from '../src/simulations/integration-vs-federation/content/format';
import { runFreshness, FRESHNESS_VARIANTS } from '../src/simulations/integration-vs-federation/domain/freshness';
import {
  acceptCost, availabilityRun, cacheFor, costsFor, costSweep, DEFAULT_AVAIL, DEFAULT_COST_REQUEST, FRESHNESS_IDS, freshnessPair, incidentFor, materializationFor,
  routeMetrics, sanitizeCosts, semanticFor, COST_FIELDS,
} from '../src/simulations/integration-vs-federation/state/operate';
import { aggregateRows, capabilityRows, joinCompareFor, joinFor, JOIN_CASE_IDS, labFor, logicalPlan, physicalSummary, schemaRows, transferRows } from '../src/simulations/integration-vs-federation/state/explore';
import { equivalenceFor, joinDifference, matchesReference, queryFor, runFor } from '../src/simulations/integration-vs-federation/state/scenario';
import { modes, playback, traceOf, useIvf } from '../src/simulations/integration-vs-federation/state/store';
import { observedAt, resultOf, viewAt, type IvfView } from '../src/simulations/integration-vs-federation/state/view';

import { HybridView } from '../src/simulations/integration-vs-federation/components/HybridView';
import { LabView } from '../src/simulations/integration-vs-federation/components/LabView';
import { LineageView } from '../src/simulations/integration-vs-federation/components/LineageView';
import { SecurityView } from '../src/simulations/integration-vs-federation/components/SecurityView';
import { TEACHER_GUIDE } from '../src/simulations/integration-vs-federation/content/teacherGuide';
import { hybridNote, labNote, lineageNote, securityNote } from '../src/simulations/integration-vs-federation/content/conclusions';
import {
  bestFor, cacheKeyRows, DEFAULT_LAB_REQUEST, DEFAULT_LAB_SCENARIO, HYBRID_CRITERIA, hybridOptions, labAccept, labExecute, lineageFor, optimizationRows, securityCache, securityFor,
} from '../src/simulations/integration-vs-federation/state/govern';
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
  it('declara los 16 capítulos; los 16 tienen interfaz', () => {
    expect(CHAPTERS.map((c) => c.id)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    expect(AVAILABLE_CHAPTERS.map((c) => c.id)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    for (const c of CHAPTERS) expect(c.status).toBe('available');
    for (const id of [0, 17, 99]) expect(isAvailableChapter(id)).toBe(false);
  });

  it('cada capítulo disponible tiene variantes, 2–4 preguntas y la política evidencia/respuesta declarada', () => {
    for (const c of AVAILABLE_CHAPTERS) {
      expect(variantsOf(c).length).toBeGreaterThan(0);
      const qs = questionsOf(c.id);
      expect(qs.length).toBeGreaterThanOrEqual(2);
      expect(qs.length).toBeLessThanOrEqual(4);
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
    for (const bad of [17, 0, 99, 0, -1, NaN, '3', null, undefined, {}, [3]]) {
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
    for (const c of [2, 5, 6, 7, 8, 9, 10, 11, 12]) {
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


describe('Integración frente a federación: variante semántica (capítulo 6)', () => {
  const set = (c: number) => { store().setChapter(c); playback.seek(playback.getSnapshot().max); return viewNow(); };

  it('el plan correcto filtra en el motor y coincide con la referencia; la delegación insegura agrega el grupo «bogota»', () => {
    const safe = semanticFor('predicate');
    const unsafe = semanticFor('unsafe');
    expect(safe.matches).toBe(true);
    expect(safe.pushedFilter).toBe(false);
    expect(safe.decisions.join(' ')).toContain('se filtra en el motor federado');
    expect(unsafe.matches).toBe(false);
    expect(unsafe.pushedFilter).toBe(true);
    expect(unsafe.rows.find((r) => r.city === 'bogota')?.state).toBe('sobra');
    expect(unsafe.decisions.join(' ')).toContain('configuración insegura');
    expect(matchesReference(runFor('federation', 'left', 'predicate', 'bogota'), 'left', 'bogota')).toBe(true);
    expect(matchesReference(runFor('federation', 'left', 'unsafe', 'bogota'), 'left', 'bogota')).toBe(false);
    expect(matchesReference(runFor('integration', 'left', 'none', 'bogota'), 'left', 'bogota')).toBe(true);
    // La consulta de la variante es fija: el tipo de join no la cambia.
    expect(JSON.stringify(runFor('federation', 'inner', 'predicate', 'bogota').result.rows)).toBe(JSON.stringify(runFor('federation', 'left', 'predicate', 'bogota').result.rows));
  });

  it('la interfaz muestra la comparación con la referencia; con candado oculta la lectura y la decisión, no la tabla', () => {
    set(6);
    expect(store().setVariant('semantic-unsafe')).toBe(true);
    const view = viewNow();
    const c = semanticFor('unsafe');
    const open = html(TransferView, { view, hidden: new Set<string>() });
    const locked = html(TransferView, { view, hidden: concealedKeys(6, true), locked: true });
    expect(open).toContain('data-testid="semantic-table"');
    expect(open).toMatch(/data-group="bogota" data-state="sobra"/);
    expect(open).toContain('data-testid="semantic-note"');
    expect(open).toContain(semanticNote(c).slice(0, 40));
    expect(open).toContain('data-testid="semantic-match"');
    expect(open).toContain('data-variant="semantic-unsafe"');
    expect(locked).toContain('data-testid="semantic-table"');
    expect(locked).toContain('Referencia: ventas');
    // R4-03 y R4-05: solo cifras obtenidas y de referencia; sin veredicto, sin la configuración y sin el nombre de la variante.
    for (const leak of ['data-testid="semantic-match"', 'data-match', 'data-state', 'data-unsafe', 'data-variant', 'semantic-unsafe', 'coincide', 'sobra', 'insegura', 'ignoreSemantics', variantsOf(chapterById(6)).find((v) => v.id === 'semantic-unsafe')!.label]) expect(locked, leak).not.toContain(leak);
    for (const hide of ['data-testid="semantic-note"', 'data-testid="semantic-decisions"', 'configuración insegura', semanticNote(c).slice(0, 40)]) expect(locked, hide).not.toContain(hide);
    expect(open).not.toContain('data-testid="lab-table"');
    // El conmutador LEFT/INNER no se ofrece: la consulta es fija.
    expect(html(ResultCard, { view, hidden: new Set<string>() })).not.toContain('data-testid="join-left"');
  });

  it('la pregunta cita cifras del dominio y declara evidencia y conclusión', () => {
    const q = QUESTIONS.find((x) => x.id === 'q-ivf-semantica-bogota')!;
    const unsafe = semanticFor('unsafe');
    expect(q.answer).toContain(fmt(unsafe.total.ventas));
    expect(q.answer).toContain('«bogota»');
    expect(q.evidence).toEqual(['semantic:table']);
    expect(q.reveals).toEqual(['text:semantic', 'plan:decisions', 'semantic:verdict']);
    expect(concealedKeys(6, true).has('semantic:table')).toBe(false);
    expect(concealedKeys(6, true).has('text:semantic')).toBe(true);
    // Las decisiones del planificador (el motivo de no delegar) tampoco se ven en el plan ni en el EXPLAIN con el candado.
    expect(concealedKeys(6, true).has('plan:decisions')).toBe(true);
  });
});

describe('Integración frente a federación: capítulos 9 a 12', () => {
  const set = (c: number) => { store().setChapter(c); playback.seek(playback.getSnapshot().max); return viewNow(); };
  const reset = () => store().set({
    freshnessId: FRESHNESS_IDS[0], cachePolicy: 'ttl', cacheTtl: 100, materialization: 'completa', costRequest: { ...DEFAULT_COST_REQUEST },
    availDown: [], availPolicy: 'fail', availSlow: '', availFactor: 1, availTimeout: 0, incidentId: 1, incidentPolicy: '',
  });
  beforeEach(reset);

  it('las pestañas de cada capítulo existen y cada uno abre con la suya', () => {
    for (const [c, stage] of [[9, 'freshness'], [10, 'cache'], [11, 'costs'], [12, 'availability']] as const) {
      store().setChapter(c);
      expect(store().stage).toBe(stage);
      expect(playback.getSnapshot().max).toBeGreaterThan(0);
      store().set({ stage: 'plan' }); expect(store().stage).toBe('plan');
      store().set({ stage: 'joins' }); expect(store().stage).toBe('plan');
      store().set({ stage }); expect(store().stage).toBe(stage);
    }
  });

  it('vigencia: cada variante da cifras del dominio; la copia vieja difiere por versiones y sin coordinación no hay instantánea', () => {
    for (const id of FRESHNESS_IDS) {
      const p = freshnessPair(id, 'left');
      expect(p.integration.report.strategy).toBe('integration');
      expect(p.federation.report.strategy).toBe('federation');
    }
    const old = freshnessPair('copia-vieja', 'left');
    expect(old.integration.report.total).toEqual({ transacciones: 6, ventas: 400_000 });
    expect(old.federation.report.total).toEqual({ transacciones: 7, ventas: 460_000 });
    expect(old.differ).toBe(true);
    expect(old.diff).toEqual({ transacciones: 1, ventas: 60_000 });
    expect(old.staleIntegration).toEqual(['ecommerce.orders']);
    expect(old.staleFederation).toEqual([]);
    // La ruta de la variante es exactamente la del dominio.
    const direct = runFreshness(FRESHNESS_VARIANTS.find((v) => v.id === 'copia-vieja')!);
    expect(old.integration.report.total).toEqual(direct.report.total);
    const mixed = freshnessPair('sin-coordinacion', 'left');
    expect(mixed.federation.report.consistentSnapshot).toBe(false);
    expect(freshnessPair('consistente', 'left').federation.report.consistentSnapshot).toBe(true);
  });

  it('vigencia: la interfaz muestra versión, lectura y modificación; con candado oculta la explicación y no las cifras', () => {
    const view = set(9);
    store().set({ freshnessId: 'copia-vieja' });
    const p = freshnessPair('copia-vieja', 'left');
    const open = html(FreshnessView, { view, hidden: new Set<string>() });
    const locked = html(FreshnessView, { view, hidden: concealedKeys(9, true) });
    expect(open).toContain(freshnessNote(p).slice(0, 40));
    expect(open).toContain(`data-testid="fresh-integration-count">${p.integration.report.total.transacciones}`);
    for (const k of ['fresh-integration-table', 'fresh-federation-table', 'fresh-routes']) expect(locked, k).toContain(`data-testid="${k}"`);
    // R4-02: con candado se conserva la evidencia (versiones e instantes) y se retiran los veredictos y sus atributos data-*.
    expect(open).toContain('desactualizada');
    expect(open).toContain('Instantánea consistente');
    expect(open).toContain('data-consistent');
    for (const leak of ['desactualizada', 'vigente</td>', 'Lecturas coordinadas', 'Instantánea consistente</dt>', 'data-consistent', 'data-stale', 'data-variant']) expect(locked, leak).not.toContain(leak);
    expect(locked).toContain('Versión leída');
    expect(locked).toContain('Modificada en');
    expect(locked).not.toContain('data-testid="freshness-note"');
    expect(locked).not.toContain(freshnessNote(p).slice(0, 40));
    expect(locked).not.toContain('no por un defecto del motor');
  });

  it('caché: TTL sirve un dato viejo, con invalidación no; la clave incluye la autorización y la revocación se deniega', () => {
    const ttl = cacheFor('ttl', 100);
    expect(ttl.events.map((e) => e.outcome)).toEqual(['fallo', 'acierto', 'fallo', 'acierto desactualizado', 'expirada', 'denegada']);
    expect(ttl.staleServed).toBe(1);
    const inv = cacheFor('ttl-invalidate', 100);
    expect(inv.events.map((e) => e.outcome)).toEqual(['fallo', 'acierto', 'fallo', 'invalidada', 'acierto', 'denegada']);
    expect(inv.staleServed).toBe(0);
    expect(cacheFor('none', 100).events.slice(0, 5).every((e) => e.outcome === 'sin caché')).toBe(true);
    expect(cacheFor('none', 100).totalBytes).toBeGreaterThan(ttl.totalBytes);
    const [none, parcial, completa] = (['ninguna', 'parcial', 'completa'] as const).map(materializationFor);
    expect(completa.every((m) => m.queryBytes === 0)).toBe(true);
    expect(parcial[0].queryBytes).toBeGreaterThan(0);
    expect(parcial[0].queryBytes).toBeLessThan(none[0].queryBytes);
    expect(completa[1].stale).toBe(true);
    expect(none.every((m) => !m.stale)).toBe(true);
  });

  it('caché: la interfaz muestra los resultados con texto y glifo; con candado se oculta la lectura', () => {
    const view = set(10);
    const open = html(CacheView, { hidden: new Set<string>() });
    const locked = html(CacheView, { hidden: concealedKeys(10, true) });
    const note = cacheNote(cacheFor('ttl', 100), 'ttl', 100, materializationFor('completa'), 'completa');
    expect(open).toContain('acierto desactualizado');
    expect(open).toContain(note.slice(0, 40));
    expect(locked).toContain('data-testid="cache-timeline"');
    expect(locked).toContain('data-testid="mat-table"');
    expect(locked).not.toContain('data-testid="cache-note"');
    expect(locked).not.toContain(note.slice(0, 40));
    void view;
  });

  it('costos: el saneado acota lo solicitado y lo muestra; el modelo no recibe valores fuera de rango', () => {
    const s = sanitizeCosts({ ...DEFAULT_COST_REQUEST, cacheHitPct: 150, queries: -5, perMB: NaN, hours: 0, syncs: 3.6 });
    expect(s.accepted.cacheHitPct).toBe(100);
    expect(s.accepted.queries).toBe(0);
    expect(s.accepted.perMB).toBe(2);
    expect(s.accepted.hours).toBe(1);
    expect(s.accepted.syncs).toBe(4);
    expect(s.adjustments.find((a) => a.key === 'cacheHitPct')).toMatchObject({ requested: 150, accepted: 100, adjusted: true });
    expect(s.adjustments.find((a) => a.key === 'perRequest')?.adjusted).toBe(false);
    for (const f of COST_FIELDS) { expect(acceptCost(f, '5' as never)).toBe(f.default); expect(acceptCost(f, Infinity)).toBe(f.default); expect(acceptCost(f, 1e30)).toBe(f.max); }
    const a = sanitizeCosts(DEFAULT_COST_REQUEST).accepted;
    const c = costsFor(a, 'none');
    expect(c.integration.total).toBeGreaterThan(0);
    const sweep = costSweep(a, 'none');
    expect(sweep.map((x) => x.queries)).toEqual([1, 10, 100, 1000, 10000]);
    // Pocas consultas favorecen a la federación; muchas, a la integración (con los precios por defecto).
    expect(sweep[0].federation).toBeLessThan(sweep[0].integration);
    expect(sweep[4].federation).toBeGreaterThan(sweep[4].integration);
  });

  it('costos: observado, estimado y supuesto son bloques distintos; los observados son los del motor y la interfaz los rotula', () => {
    const view = set(11);
    const m = routeMetrics('left', 'none');
    expect(m.federation.observed).toEqual(runFor('federation', 'left', 'none').metrics.observed);
    expect(m.federation.estimated.sumOfWorkMs).toBeGreaterThan(m.federation.estimated.latencyMs);
    const open = html(CostsView, { view, hidden: new Set<string>() });
    const locked = html(CostsView, { view, hidden: concealedKeys(11, true) });
    for (const kind of ['observed', 'estimated', 'assumed']) expect(open, kind).toContain(`data-kind="${kind}"`);
    expect(open).toContain(`data-testid="co-federation-query-bytes">${fmt(m.federation.observed.queryBytes)} B`);
    // Con los parámetros por defecto nada se ajusta (el caso de un valor fuera de rango se prueba en el navegador).
    expect(open).toMatch(/data-key="cacheHitPct" data-adjusted="false"/);
    expect(open).toContain('data-testid="cost-acc-cacheHitPct">0');
    expect(open).toContain('no son tarifas de ningún proveedor');
    expect(locked).toContain('data-testid="cost-table"');
    expect(locked).not.toContain('data-testid="costs-note"');
    const acc = sanitizeCosts(store().costRequest).accepted;
    expect(locked).not.toContain(costsNote(acc, costsFor(acc, 'none'), costSweep(acc, 'none')).slice(0, 40));
    expect(open).toContain(`data-testid="cost-total-integration">${fmtMoney(costsFor(acc, 'none').integration.total)}`);
  });

  it('disponibilidad: fallar no entrega cifra, el parcial se rotula y el CRM es indispensable; un fallo no son cero filas', () => {
    const P = (over: object) => ({ ...DEFAULT_AVAIL, ...over });
    const fail = availabilityRun(P({ down: ['erp'] }), 'left');
    expect(fail.run.status).toBe('failed');
    expect(fail.run.result.rows).toHaveLength(0);
    const part = availabilityRun(P({ down: ['erp'], policy: 'partial' }), 'left');
    expect(part.run.status).toBe('partial');
    expect(part.run.missing).toEqual(['erp']);
    expect(part.answered).toEqual(['ecommerce', 'crm']);
    expect(part.run.result.rows.length).toBeGreaterThan(0);
    expect(availabilityRun(P({ down: ['crm'], policy: 'partial' }), 'left').run.status).toBe('failed');
    expect(availabilityRun(P({ slow: 'crm', factor: 50, timeoutMs: 200 }), 'left').run.status).toBe('failed');
    expect(availabilityRun(P({ slow: 'ecommerce', factor: 20 }), 'left').run.metrics.estimated.latencyMs).toBeGreaterThan(availabilityRun(DEFAULT_AVAIL, 'left').run.metrics.estimated.latencyMs);
    expect(availabilityRun(DEFAULT_AVAIL, 'left').run.status).toBe('complete');
    const retry = incidentFor(17, '');
    expect(retry.retries).toBe(1);
    expect(retry.completeness).toBe('completo');
    expect(incidentFor(1, 'parcial').completeness).toBe('parcial');
    // Una política que el incidente no admite se sustituye por la del dominio.
    expect(incidentFor(17, 'excluir').policy).toBe(retry.policy);
  });

  it('disponibilidad: la interfaz muestra el estado con glifo y texto, no una tabla vacía; con candado oculta la lectura', () => {
    const view = set(12);
    // La presentación pura recibe los parámetros: el renderizado en servidor no lee el almacén vivo.
    const props = (params: object, hidden: ReadonlySet<string> = new Set<string>()) => ({ view, hidden, params: { ...DEFAULT_AVAIL, ...params }, incidentId: 1, incidentPolicy: '' });
    const failed = html(AvailabilityResults, props({ down: ['erp'], policy: 'fail' }));
    expect(failed).toContain('data-testid="avail-failed"');
    expect(failed).toContain('No es «cero filas»');
    expect(failed).not.toContain('data-testid="avail-table"');
    expect(failed).toContain('FALLIDO');
    expect(failed).toContain('desconocido');
    const open = html(AvailabilityResults, props({ down: ['erp'], policy: 'partial' }));
    const locked = html(AvailabilityResults, props({ down: ['erp'], policy: 'partial' }, concealedKeys(12, true)));
    expect(open).toContain('data-testid="avail-status" data-status="partial"');
    expect(open).toContain('PARCIAL');
    expect(open).toContain('2 de 3');
    const a = availabilityRun({ ...DEFAULT_AVAIL, down: ['erp'], policy: 'partial' }, 'left');
    const note = availabilityNote(a, { ...DEFAULT_AVAIL, down: ['erp'], policy: 'partial' });
    expect(open).toContain(note.slice(0, 40));
    for (const k of ['avail-sources', 'avail-status', 'incident-outcome']) expect(locked, k).toContain(`data-testid="${k}"`);
    for (const hide of ['data-testid="availability-note"', 'data-testid="incident-explanation"', note.slice(0, 40), incidentFor(1, '').explanation.slice(0, 30)]) expect(locked, hide).not.toContain(hide);
  });

  it('las respuestas citan cifras del dominio y no escriben bytes a mano', () => {
    const a = (id: string) => QUESTIONS.find((q) => q.id === id)!.answer;
    const old = freshnessPair('copia-vieja', 'left');
    expect(a('q-ivf-vigencia-copia')).toContain(fmt(old.integration.report.total.ventas));
    expect(a('q-ivf-vigencia-copia')).toContain(fmt(old.federation.report.total.ventas));
    expect(a('q-ivf-cache-obsoleta')).toContain('acierto desactualizado');
    expect(a('q-ivf-materializacion')).toContain(`${fmt(materializationFor('parcial').reduce((s, x) => s + x.queryBytes, 0))} B`);
    const acc = sanitizeCosts(DEFAULT_COST_REQUEST).accepted;
    expect(a('q-ivf-costo-consultas')).toContain(fmtMoney(costsFor(acc, 'none').federation.total));
    expect(a('q-ivf-parametro-aceptado')).toContain('se pidió 150 y se acepta 100');
    expect(a('q-ivf-crm-caido')).toContain('failed');
    expect(a('q-ivf-incidente-reintento')).toContain(incidentFor(17, '').indicator);
    const src = readFileSync('src/simulations/integration-vs-federation/content/operateQuestions.ts', 'utf8');
    const answers = src.split('\n').filter((l) => l.trim().startsWith('answer:'));
    expect(answers.length).toBeGreaterThanOrEqual(12);
    for (const l of answers) expect(l, l.slice(0, 60)).not.toMatch(/\d[\d.]*\s?B\b/);
  });

  it('el almacén descarta valores hostiles de los capítulos 9 a 12', () => {
    store().set({ freshnessId: '__proto__' }); expect(store().freshnessId).toBe(FRESHNESS_IDS[0]);
    store().set({ freshnessId: 'consistente' }); expect(store().freshnessId).toBe('consistente');
    store().set({ cachePolicy: 'mágica' as never }); expect(store().cachePolicy).toBe('ttl');
    store().set({ cacheTtl: 1e9 }); expect(store().cacheTtl).toBe(300);
    store().set({ cacheTtl: -4 }); expect(store().cacheTtl).toBe(10);
    store().set({ cacheTtl: NaN as never }); expect(store().cacheTtl).toBe(10);
    store().set({ materialization: 'x' as never }); expect(store().materialization).toBe('completa');
    store().set({ costRequest: { ...DEFAULT_COST_REQUEST, queries: Infinity, hours: 'x' as never } });
    expect(store().costRequest.queries).toBe(DEFAULT_COST_REQUEST.queries);
    expect(store().costRequest.hours).toBe(DEFAULT_COST_REQUEST.hours);
    store().set({ costRequest: { ...DEFAULT_COST_REQUEST, queries: 1e20 } });
    expect(store().costRequest.queries).toBe(1e12);
    expect(sanitizeCosts(store().costRequest).accepted.queries).toBe(1_000_000);
    store().set({ costRequest: null as never }); expect(store().costRequest.queries).toBe(1e12);
    store().set({ costRequest: JSON.parse('{"__proto__":{"polluted":1},"queries":7}') as never });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    store().set({ availDown: ['erp', '<img>', 'erp', '__proto__', 'crm'] }); expect(store().availDown).toEqual(['erp', 'crm']);
    store().set({ availDown: 'erp' as never }); expect(store().availDown).toEqual(['erp', 'crm']);
    store().set({ availPolicy: 'x' as never }); expect(store().availPolicy).toBe('fail');
    store().set({ availSlow: 'nope' }); expect(store().availSlow).toBe('');
    store().set({ availFactor: 1e9 }); expect(store().availFactor).toBe(50);
    store().set({ availFactor: -3 }); expect(store().availFactor).toBe(1);
    store().set({ availTimeout: 1e9 }); expect(store().availTimeout).toBe(1000);
    store().set({ availTimeout: 333 }); expect(store().availTimeout).toBe(350);
    store().set({ incidentId: 5 }); expect(store().incidentId).toBe(1);
    store().set({ incidentId: 17 }); expect(store().incidentId).toBe(17);
    store().set({ incidentPolicy: 'excluir' }); expect(store().incidentPolicy).toBe('');
    store().set({ incidentPolicy: 'fallar' }); expect(store().incidentPolicy).toBe('fallar');
  });
});

describe('Integración frente a federación: capítulos 13 a 16', () => {
  const set = (c: number) => { store().setChapter(c); playback.seek(playback.getSnapshot().max); return viewNow(); };
  const reset = () => store().set({
    secRole: 'analista', secRequest: 'ventas', lineageGroup: 'Bogotá', lineageColumn: 'ventas', lineageScenario: 'base', hybridCriterion: 'bytes',
    labReq: { ...DEFAULT_LAB_REQUEST }, labStrategy: 'federation', labPushdown: 'none', labDown: [], labCache: 'ttl', labPredRows: null, labPredBest: null, labRegistered: false, labRan: false,
  });
  beforeEach(reset);

  it('las pestañas de cada capítulo existen y cada uno abre con la suya', () => {
    for (const [c, stage] of [[13, 'security'], [14, 'lineage'], [15, 'hybrid'], [16, 'lab']] as const) {
      store().setChapter(c);
      expect(store().stage).toBe(stage);
      expect(playback.getSnapshot().max).toBeGreaterThan(0);
      store().set({ stage: 'plan' }); expect(store().stage).toBe('plan');
      store().set({ stage: 'joins' }); expect(store().stage).toBe('plan');
      store().set({ stage }); expect(store().stage).toBe(stage);
    }
  });

  it('seguridad: la política del gestor añade filtro e INNER; ninguna optimización cambia lo que recibe; el detalle personal se deniega o se enmascara', () => {
    const g = securityFor('gestor-bogota', 'ventas', 'federation', 'none');
    expect(g.effectiveFilter).toBe('city = Bogotá');
    expect(g.effectiveJoin).toBe('INNER');
    expect(g.matchesReference).toBe(true);
    expect(g.total).toEqual({ transacciones: 2, ventas: 175_000 });
    const routes = optimizationRows('gestor-bogota', 'ventas');
    expect(routes).toHaveLength(4);
    for (const r of routes) { expect(r.result.total).toEqual(g.total); expect(r.result.matchesReference).toBe(true); }
    expect(securityFor('analista', 'ventas', 'federation', 'none').total!.transacciones).toBe(6);
    expect(securityFor('analista', 'clientes', 'federation', 'none').outcome.decision.allowed).toBe(false);
    const aud = securityFor('auditoria', 'clientes', 'federation', 'none');
    expect(aud.outcome.decision.masked).toEqual(['name', 'email']);
    expect(String(aud.outcome.detail!.rows[0].email)).toMatch(/^a\*\*\*@/);
    expect(securityFor('administrador', 'clientes', 'federation', 'none').outcome.decision.masked).toEqual([]);
    // Minimización: con la proyección delegada ninguna columna personal llega al motor.
    expect(securityFor('analista', 'ventas', 'federation', 'none').exposure.length).toBeGreaterThan(0);
    expect(securityFor('analista', 'ventas', 'federation', 'full').exposure).toEqual([]);
  });

  it('seguridad: la clave de caché incluye el contexto de autorización y el acceso revocado se deniega', () => {
    const [ana, ges] = cacheKeyRows();
    expect(ana.authContext).not.toBe(ges.authContext);
    expect(ana.key).not.toBe(ges.key);
    expect(ges.effectiveQuery).toContain('@bogota');
    const c = securityCache();
    expect(c.events.find((e) => e.principal === 'u-gestor')!.outcome).toBe('fallo');
    expect(c.events.at(-1)!.outcome).toBe('denegada');
  });

  it('seguridad: la interfaz muestra la decisión y el resultado; con candado oculta el motivo y la lectura, no la evidencia', () => {
    const view = set(13);
    const open = html(SecurityView, { view, hidden: new Set() });
    const locked = html(SecurityView, { view, hidden: concealedKeys(13, true) });
    for (const k of ['sec-decision', 'sec-result', 'sec-optimization', 'sec-cache', 'sec-exposure']) { expect(open, k).toContain(`data-testid="${k}"`); expect(locked, k).toContain(`data-testid="${k}"`); }
    expect(open).toContain('data-testid="security-note"');
    expect(locked).not.toContain('data-testid="security-note"');
    const note = securityNote('Analista comercial', securityFor('analista', 'ventas', 'federation', 'none'), optimizationRows('analista', 'ventas'));
    expect(open).toContain(note.slice(0, 40));
    expect(locked).not.toContain(note.slice(0, 40));
  });

  it('linaje: Bogotá se reconstruye desde T001 y T003; el cambio del CRM separa las versiones leídas por cada ruta', () => {
    const b = lineageFor('federation', 'left', 'base', 'Bogotá');
    expect(b.lineage.provenance.map((c) => c.key).sort()).toEqual(['T001', 'T003']);
    expect(b.lineage.reconstructs).toBe(true);
    expect(b.sum).toBe(175_000);
    expect(lineageFor('federation', 'left', 'base', 'Sin correspondencia').lineage.provenance[0]).toMatchObject({ key: 'T005', dimKey: null });
    const fed = lineageFor('federation', 'left', 'cambio', 'Bogotá');
    const int = lineageFor('integration', 'left', 'cambio', 'Bogotá');
    expect(fed.lineage.versions.find((v) => v.table === 'crm.customers')!.version).toBe(2);
    expect(int.lineage.versions.find((v) => v.table === 'crm.customers')!.version).toBe(1);
    expect(fed.lineage.provenance.length).toBeGreaterThan(int.lineage.provenance.length);
    expect(fed.lineage.reconstructs && int.lineage.reconstructs).toBe(true);
  });

  it('linaje: la interfaz muestra procedencia, ejecución y versiones; con candado oculta la lectura', () => {
    const view = set(14);
    const open = html(LineageView, { view, hidden: new Set() });
    const locked = html(LineageView, { view, hidden: concealedKeys(14, true) });
    for (const k of ['lin-value', 'lin-provenance', 'lin-execution', 'lin-versions']) { expect(open, k).toContain(`data-testid="${k}"`); expect(locked, k).toContain(`data-testid="${k}"`); }
    expect(open).toContain('data-testid="lineage-note"');
    expect(locked).not.toContain('data-testid="lineage-note"');
    expect(open).toContain(lineageNote(lineageFor('federation', 'left', 'base', 'Bogotá'), 'ventas', 'base').slice(0, 40));
    expect(open).toContain('data-record="T001"');
  });

  it('híbridas: cada criterio marca opciones distintas, las cifras sin evaluar son «—» y no hay un ganador universal', () => {
    const options = hybridOptions();
    expect(options.map((o) => o.id)).toEqual(['integration', 'federation', 'federation-full', 'cache-ttl', 'cache-invalidate', 'mat-partial', 'mat-full']);
    // R1-04/R2-05: la disponibilidad no es criterio (cada fila se probó con otro incidente) y la integración no gana en latencia sin su carga.
    expect(HYBRID_CRITERIA.map((c) => c.id)).toEqual(['bytes', 'stale', 'latency', 'cost']);
    expect(options[0].loadLatencyMs).not.toBeNull();
    expect(bestFor('latency', options)).not.toContain('integration');
    expect(bestFor('bytes', options)).toContain('mat-full');
    expect(bestFor('stale', options)).toContain('federation');
    const winners = HYBRID_CRITERIA.map((c) => bestFor(c.id, options).join('|'));
    expect(new Set(winners).size).toBeGreaterThan(2);
    const view = set(15);
    const open = html(HybridView, { hidden: new Set() });
    expect(open).toContain('data-testid="hybrid-table"');
    expect(open).toContain('—');
    expect(open).toContain(hybridNote('bytes', options).slice(0, 40));
    const locked = html(HybridView, { hidden: concealedKeys(15, true) });
    expect(locked).toContain('data-testid="hybrid-table"');
    expect(locked).not.toContain('data-testid="hybrid-note"');
    // R4-01: con candado no se marca la mejor cifra (ni texto ni data-best); abierto sí.
    expect(open).toContain('data-best="true"');
    expect(open).toContain('mejor cifra');
    for (const leak of ['data-best', 'mejor cifra', 'no es la mejor', 'Según el criterio']) expect(locked, leak).not.toContain(leak);
    expect(open).toContain('Latencia de carga');
    expect(view.chapter.id).toBe(15);
  });

  it('laboratorio: lo solicitado se sanea, el resultado es determinista y la semilla solo cambia lo generado', () => {
    const odd = labAccept({ ...DEFAULT_LAB_REQUEST, records: 50, selectivityPct: 250, seed: NaN });
    expect(odd.params.records).toBe(100);
    expect(odd.params.selectivityPct).toBe(100);
    expect(odd.rows.find((r) => r.key === 'records')!.adjusted).toBe(true);
    expect(odd.lab.adjustments.length).toBeGreaterThan(0);
    const a = labExecute(DEFAULT_LAB_REQUEST, DEFAULT_LAB_SCENARIO);
    const b = labExecute({ ...DEFAULT_LAB_REQUEST }, { ...DEFAULT_LAB_SCENARIO });
    expect(JSON.stringify(a.lab.variants.map((v) => [v.id, v.transferred, v.bytes]))).toBe(JSON.stringify(b.lab.variants.map((v) => [v.id, v.transferred, v.bytes])));
    expect(a.generated).toEqual(b.generated);
    const c = labExecute({ ...DEFAULT_LAB_REQUEST, seed: 7 }, DEFAULT_LAB_SCENARIO);
    expect(c.generated.passing).toBe(a.generated.passing);
    expect(c.generated.sample).not.toEqual(a.generated.sample);
    expect(a.predicateTransferred).toBe(a.generated.passing);
    // Fuente caída con «fallar»: el escenario no entrega cifra.
    expect(labExecute(DEFAULT_LAB_REQUEST, { ...DEFAULT_LAB_SCENARIO, down: ['erp'] }).scenario.status).toBe('failed');
  });

  it('laboratorio: la predicción se registra antes de ejecutar; cambiar un parámetro invalida el registro', () => {
    store().set({ labRan: true }); expect(store().labRan).toBe(false);
    store().set({ labRegistered: true }); expect(store().labRegistered).toBe(false);
    store().set({ labPredRows: 1000, labPredBest: 'predicate' });
    store().set({ labRegistered: true }); expect(store().labRegistered).toBe(true);
    store().set({ labPredRows: 5 }); expect(store().labPredRows).toBe(1000);
    store().set({ labRan: true }); expect(store().labRan).toBe(true);
    store().set({ labReq: { ...store().labReq, seed: 99 } });
    expect(store().labRegistered).toBe(false);
    expect(store().labRan).toBe(false);
    store().set({ labRegistered: true, labPredRows: 10, labPredBest: 'none' });
    store().set({ labPushdown: 'full' }); expect(store().labRegistered).toBe(false);
    // El valor pedido se guarda tal cual (acotado a ±1e12); lo hostil se descarta.
    store().set({ labReq: { ...DEFAULT_LAB_REQUEST, records: 1e20 } }); expect(store().labReq.records).toBe(1e12);
    store().set({ labReq: { ...DEFAULT_LAB_REQUEST, records: Infinity, seed: 'x' as never } });
    expect(store().labReq.records).toBe(1e12);
    expect(store().labReq.seed).toBe(DEFAULT_LAB_REQUEST.seed);
    store().set({ labReq: JSON.parse('{"__proto__":{"polluted":1},"records":7}') as never });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    store().set({ labStrategy: 'x' as never }); expect(store().labStrategy).toBe('federation');
    store().set({ labDown: ['erp', '<img>', 'crm', 'erp'] }); expect(store().labDown).toEqual(['erp', 'crm']);
    store().set({ labCache: 'mágica' as never }); expect(store().labCache).toBe('ttl');
    store().set({ labPredBest: '__proto__' as never }); expect(store().labPredBest).toBeNull();
    store().set({ secRole: 'root' as never }); expect(store().secRole).toBe('analista');
    store().set({ secRequest: 'x' }); expect(store().secRequest).toBe('ventas');
    store().set({ lineageGroup: '<b>' }); expect(store().lineageGroup).toBe('Bogotá');
    store().set({ hybridCriterion: 'x' as never }); expect(store().hybridCriterion).toBe('bytes');
  });

  it('laboratorio: la interfaz muestra solicitado, aceptado y «se genera al ejecutar»; el resultado solo aparece tras ejecutar', () => {
    const open = html(LabView, { hidden: new Set() });
    for (const k of ['lab-params', 'lab-prediction', 'lab-acc-records', 'lab-adj-records']) expect(open, k).toContain(`data-testid="${k}"`);
    expect(open).toContain('se genera al ejecutar');
    expect(open).not.toContain('data-testid="lab-result"');
    expect(open).toContain('aria-label="Solicitado: Registros de la fuente de laboratorio"');
    const note = labNote(labExecute(DEFAULT_LAB_REQUEST, DEFAULT_LAB_SCENARIO), 1000, 'predicate');
    expect(note).toContain('Acertó las filas');
  });

  it('las respuestas de los capítulos 13 a 16 citan cifras del dominio y cada capítulo tiene notas extensas', () => {
    const a = (id: string) => QUESTIONS.find((q) => q.id === id)!.answer;
    expect(a('q-ivf-politica-gestor')).toContain('city = Bogotá');
    expect(a('q-ivf-politica-gestor')).toContain(fmt(175_000));
    expect(a('q-ivf-optimizacion-permisos')).toContain('u-gestor');
    expect(a('q-ivf-linaje-bogota')).toContain('T001, T003');
    expect(a('q-ivf-linaje-sin-correspondencia')).toContain('T005');
    expect(a('q-ivf-hibrido-criterio')).toContain('Menor latencia: ');
    expect(a('q-ivf-hibrido-criterio')).not.toContain('Responde con una fuente caída');
    const lab = labExecute(DEFAULT_LAB_REQUEST, DEFAULT_LAB_SCENARIO);
    expect(a('q-ivf-lab-prediccion')).toContain(fmt(lab.predicateTransferred));
    expect(a('q-ivf-lab-saneado')).toContain('aceptado 100');
    for (const q of QUESTIONS.filter((x) => x.chapter >= 13)) {
      expect(q.evidence.length).toBeGreaterThan(0);
      for (const k of [...q.evidence, ...q.reveals]) expect(ELEMENT_KEYS[k], k).toBeTruthy();
    }
    for (const id of Array.from({ length: 16 }, (_, i) => i + 1)) {
      const g = TEACHER_GUIDE[id];
      expect(g, `capítulo ${id}`).toBeTruthy();
      expect(g.minutes).toBeGreaterThan(0);
      for (const list of [g.prepare, g.steps, g.discuss, g.pitfalls, g.assess]) expect(list.length).toBeGreaterThan(0);
    }
    const src = readFileSync('src/simulations/integration-vs-federation/content/governQuestions.ts', 'utf8');
    for (const l of src.split('\n').filter((x) => x.trim().startsWith('answer:'))) expect(l, l.slice(0, 60)).not.toMatch(/\d[\d.]*\s?B\b/);
  });
});

import { securityCode, SEC_PRINCIPALS as SEC_P } from '../src/simulations/integration-vs-federation/state/govern';
import { joinStrategyLabel, spanishStrategies, systemLabel } from '../src/simulations/integration-vs-federation/content/format';
import { sameJson } from '../src/simulations/integration-vs-federation/state/scenario';
import { authorize as authorizeRole } from '../src/simulations/integration-vs-federation/domain/security';
import { queryFor as queryForJoin } from '../src/simulations/integration-vs-federation/state/scenario';

describe('Correcciones de las revisiones independientes', () => {
  it('R4-07: el código del capítulo 13 sale de la consulta efectiva del rol y anota la política', () => {
    const gestor = securityCode('gestor-bogota', 'ventas', 'federation', 'none');
    const analista = securityCode('analista', 'ventas', 'federation', 'none');
    const eff = authorizeRole(SEC_P['gestor-bogota'], { kind: 'aggregate', query: queryForJoin('left') }, 0).query!;
    expect(eff.dimFilter).toBeTruthy();
    expect(gestor.sql.lines.join('\n')).toMatch(/Bogot/);
    expect(gestor.sql.lines.join('\n')).toContain('Filtrado por fila');
    expect(gestor.sql.lines.join('\n')).toContain('La política añadió el filtro city = Bogotá');
    expect(analista.sql.lines.join('\n')).not.toContain('Filtrado por fila');
    expect(gestor.sql.lines.join('\n')).not.toBe(analista.sql.lines.join('\n'));
    const denied = securityCode('analista', 'clientes', 'federation', 'none');
    expect(denied.sql.lines.join('\n')).toContain('Denegada antes de planificar');
    expect(denied.sql.lines.join('\n')).not.toContain('SELECT');
  });

  it('R3-02: los ids ingleses de las estrategias y los sistemas se muestran en español', () => {
    expect(joinStrategyLabel('centralized')).toBe('Centralizado');
    expect(joinStrategyLabel('ship-small')).toBe('Mover la pequeña');
    expect(systemLabel('fed')).toBe('Motor federado');
    expect(systemLabel('crm')).toBe('CRM');
    expect(systemLabel('fed:particiones')).toBe('Motor federado (particiones)');
    expect(spanishStrategies('se aplica «centralized» y «semi-join»')).toBe('se aplica «Centralizado» y «Semi-join»');
    const note = joinsNote(joinFor('escenario', 'left', 'delegated', 4).outcome!);
    expect(note).not.toMatch(/«(centralized|delegated|ship-small|semi-join|broadcast|repartition)»/);
    expect(note).not.toMatch(/\bfed\b/);
  });

  it('R4-12: la comparación de versiones no depende del orden de las claves', () => {
    expect(sameJson({ a: 1, b: { x: 1, y: 2 } })).toBe(sameJson({ b: { y: 2, x: 1 }, a: 1 }));
    expect(sameJson({ a: 1 })).not.toBe(sameJson({ a: 2 }));
  });

  it('R2-09 y R1-05: la nota de seguridad no afirma de más y el laboratorio admite empates', () => {
    const rows = optimizationRows('analista', 'ventas');
    const res = securityFor('analista', 'ventas', 'federation', 'none');
    expect(securityNote('Analista comercial', res, rows)).toContain('ninguna optimización salta el permiso');
    const broken = rows.map((r, i) => (i === 0 && r.result.total ? { ...r, result: { ...r.result, total: { ...r.result.total, ventas: r.result.total.ventas + 1 } } } : r));
    expect(securityNote('Analista comercial', res, broken)).not.toContain('ninguna optimización salta el permiso');
    const exec = labExecute(DEFAULT_LAB_REQUEST, DEFAULT_LAB_SCENARIO);
    const tie = { ...exec, lab: { ...exec.lab, variants: exec.lab.variants.map((v) => ({ ...v, bytes: 100 })) } };
    const text = labNote(tie, 1000, 'none');
    expect(text).toContain('empatan');
    expect(text).toContain('Acertó la variante con menos bytes');
  });

  it('R1-02 y R1-03: la pregunta de estrategias nombra la que más mueve y T007 pertenece a la tienda en línea', () => {
    const q = QUESTIONS.find((x) => x.id === 'q-ivf-estrategia-crm')!;
    expect(q.answer).not.toContain(').)');
    expect(q.answer).toContain('de la que más mueve («');
    expect(q.answer).toMatch(/«Delegado» no es posible/);
    const c = QUESTIONS.find((x) => x.id === 'q-ivf-cache-obsoleta')!;
    expect(c.context).toContain('tienda en línea');
    expect(c.context).not.toContain('ERP recibe T007');
    expect(readFileSync('src/simulations/integration-vs-federation/components/CacheView.tsx', 'utf8')).not.toContain('el ERP recibe T007');
  });
});
