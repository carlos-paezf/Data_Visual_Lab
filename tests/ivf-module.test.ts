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
import { equivalenceFor, joinDifference, runFor } from '../src/simulations/integration-vs-federation/state/scenario';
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
  it('declara los 16 capítulos; solo 1, 3 y 4 tienen interfaz y el resto figura como pendiente', () => {
    expect(CHAPTERS.map((c) => c.id)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    expect(AVAILABLE_CHAPTERS.map((c) => c.id)).toEqual([1, 3, 4]);
    for (const c of CHAPTERS) expect(c.status === 'available').toBe([1, 3, 4].includes(c.id));
    for (const id of [2, 5, 16]) expect(isAvailableChapter(id)).toBe(false);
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
    for (const bad of [2, 99, 0, -1, NaN, '3', null, undefined, {}, [3]]) {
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
