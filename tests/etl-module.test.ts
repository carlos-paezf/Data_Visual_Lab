import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { GLOSSARY } from '../src/shared/glossary/glossary';
import { cutNote, MAX_ROWS } from '../src/simulations/etl-vs-elt/components/format';
import { QuestionList, TeacherPanel, type TeacherSection } from '../src/shared/teacher/TeacherPanel';
import { TeacherDrawer as BvsTeacherDrawer } from '../src/simulations/batch-vs-streaming/components/teacher/TeacherDrawer';
import { questionsOf, TeacherDrawer as EtlTeacherDrawer } from '../src/simulations/etl-vs-elt/components/TeacherDrawer';
import { CHAPTERS, chapterById, LENSES } from '../src/simulations/etl-vs-elt/content/chapters';
import { listingOf } from '../src/simulations/etl-vs-elt/content/code';
import { captionOf, explainOp } from '../src/simulations/etl-vs-elt/content/explain';
import { INCIDENTS } from '../src/simulations/etl-vs-elt/content/incidents';
import { NOTES } from '../src/simulations/etl-vs-elt/content/notes';
import { QUESTIONS } from '../src/simulations/etl-vs-elt/content/questions';
import { clampStep, compare, opAt, planOf, stateAt } from '../src/simulations/etl-vs-elt/domain/engine';
import { EXTRACTION_STEPS } from '../src/simulations/etl-vs-elt/domain/extraction';
import { baseScenario, checkScenario, INCIDENT_IDS } from '../src/simulations/etl-vs-elt/domain/scenario';
import { modes, MODULE_ID, playback, scenarioOf, segmentOf, stepOfKind, stepsOf, useEtl } from '../src/simulations/etl-vs-elt/state/store';
import type { View } from '../src/simulations/etl-vs-elt/state/view';

const viewOf = (): View => {
  const { comparison, chapterId } = useEtl.getState();
  const step = clampStep(comparison, playback.getSnapshot().position);
  const lane = (s: 'etl' | 'elt') => ({ strategy: s, trace: comparison[s], state: stateAt(comparison, s, step), op: opAt(comparison, s, step), applied: comparison.positions[step][s] });
  return { chapter: chapterById(chapterId), comparison, scenario: comparison.scenario, step, scriptStep: 0, etl: lane('etl'), elt: lane('elt') };
};

beforeEach(() => { useEtl.getState().setChapter(2); playback.pause(); });

describe('ETL vs. ELT: reproducción sobre la secuencia global', () => {
  it('el número de pasos es el del plan y las dos tuberías avanzan a la par', () => {
    const { comparison } = useEtl.getState();
    expect(playback.getSnapshot().max).toBe(planOf(comparison.scenario.options).length);
    expect(comparison.etl.ops).toHaveLength(comparison.elt.ops.length);
    comparison.positions.forEach((p, k) => expect(p).toEqual({ etl: k, elt: k }));
  });

  it('avanzar, retroceder, saltar y reiniciar dejan la posición lógica esperada', () => {
    playback.seek(0);
    playback.step(1); playback.step(1); playback.step(1);
    expect(playback.getSnapshot().position).toBe(3);
    playback.step(-1);
    expect(playback.getSnapshot().position).toBe(2);
    playback.seek(9);
    expect(opAt(useEtl.getState().comparison, 'etl', playback.getSnapshot().position)?.kind).toBe('clean-catalog');
    playback.seek(999);
    expect(playback.getSnapshot().position).toBe(playback.getSnapshot().max);
    playback.seek(-5);
    expect(playback.getSnapshot().position).toBe(0);
    playback.seek(7); playback.restart();
    expect(playback.getSnapshot().position).toBe(0);
  });

  it('el estado de un paso no depende del camino por el que se llegó', () => {
    const c = useEtl.getState().comparison;
    playback.seek(6);
    const direct = stateAt(c, 'elt', playback.getSnapshot().position);
    playback.seek(13); playback.step(-1); playback.seek(2); for (let i = 0; i < 4; i++) playback.step(1);
    expect(stateAt(c, 'elt', playback.getSnapshot().position)).toBe(direct);
  });

  it('la velocidad no cambia el resultado: es la misma traza', () => {
    const before = useEtl.getState().comparison;
    playback.setSpeed(2); playback.seek(playback.getSnapshot().max);
    expect(useEtl.getState().comparison).toBe(before);
    expect(playback.getSnapshot().speed).toBe(2);
    playback.setSpeed(1);
  });

  it('cambiar el escenario reconstruye la traza y conserva la posición, acotada al nuevo final', () => {
    useEtl.getState().setChapter(10);
    playback.seek(playback.getSnapshot().max);
    expect(playback.getSnapshot().position).toBe(17);
    useEtl.getState().setOption({ runs: 1 });
    expect(playback.getSnapshot().max).toBe(14);
    expect(playback.getSnapshot().position).toBe(14);
    playback.seek(5);
    useEtl.getState().toggleIncident('null-value');
    expect(playback.getSnapshot().position).toBe(5);
    expect(useEtl.getState().scenario.incidents).toContain('null-value');
  });

  it('cada capítulo empieza en su operación y destaca su tramo', () => {
    for (const ch of CHAPTERS) {
      useEtl.getState().setChapter(ch.id);
      const { comparison } = useEtl.getState();
      const snap = playback.getSnapshot();
      expect(snap.max, `cap. ${ch.id}`).toBe(stepsOf(ch, comparison));
      if (ch.script) { expect(snap.max).toBe(EXTRACTION_STEPS); expect(snap.position).toBe(0); continue; }
      const expected = ch.start === 'end' ? snap.max : ch.start ? stepOfKind(comparison, ch.start) : 0;
      expect(snap.position, `cap. ${ch.id}`).toBe(expected);
      const seg = segmentOf(ch, comparison);
      if (seg) { expect(seg[0]).toBeLessThan(seg[1]); expect(seg[1]).toBeLessThanOrEqual(snap.max); }
    }
  });
});

describe('ETL vs. ELT: almacén del módulo', () => {
  it('el escenario efectivo es una función pura de la configuración', () => {
    const config = { chapterId: 8, variantId: 'dup-naive', lab: useEtl.getState().lab, overrides: {}, incidents: ['null-value'], corrections: [], decisions: [] };
    expect(scenarioOf(config)).toEqual(scenarioOf(config));
    expect(scenarioOf(config).options).toMatchObject({ joinMode: 'left', outputGate: false, loadStrategy: 'append' });
    expect(scenarioOf(config).incidents).toEqual(['null-value', 'catalog-duplicate']);
  });

  it('todas las variantes de todos los capítulos dan un escenario válido', () => {
    for (const ch of CHAPTERS) for (const v of ch.variants ?? [{ id: null as string | null }]) {
      const s = scenarioOf({ chapterId: ch.id, variantId: v.id, lab: useEtl.getState().lab, overrides: {}, incidents: [], corrections: [], decisions: [] });
      expect(checkScenario(s), `cap. ${ch.id} ${v.id}`).toEqual([]);
      const c = compare(s);
      const end = (t: 'etl' | 'elt') => c[t].states[c[t].states.length - 1];
      // Neutralidad: mismas reglas y misma entrada ⇒ mismo resultado publicado.
      expect(end('etl').target.map((r) => [r.transaction_id, r.amount, r.city]), `cap. ${ch.id} ${v.id}`).toEqual(end('elt').target.map((r) => [r.transaction_id, r.amount, r.city]));
    }
  });

  it('una corrección manual se guarda como texto acotado, se audita y revalida el registro', () => {
    const s = useEtl.getState();
    expect(s.correct('R05', 'amount', '  20.000  ', 'Importe confirmado por la tienda')).toBe(true);
    const after = useEtl.getState();
    expect(after.corrections).toEqual([{ rid: 'R05', field: 'amount', value: '20.000', note: 'Importe confirmado por la tienda' }]);
    expect(after.audit.at(-1)?.action).toBe('Corrección manual');
    const end = after.comparison.etl.states.at(-1)!;
    expect(end.records.find((r) => r.rid === 'R05')?.status).toBe('published');
    expect(end.aggregates?.total).toBe(300000);
    // El valor original no se pierde.
    expect(end.records.find((r) => r.rid === 'R05')?.native.valor).toBe('-5.000');
  });

  it('rechaza correcciones vacías, de campos desconocidos o con código, sin evaluarlas', () => {
    const s = useEtl.getState();
    expect(s.correct('R05', 'amount', '   ', '')).toBe(false);
    expect(s.correct('R05', '__proto__', '1', '')).toBe(false);
    expect(s.correct('R05', 'amount', '<img src=x onerror=alert(1)>'.repeat(4), '')).toBe(true);
    const value = useEtl.getState().corrections[0].value;
    expect(value.length).toBeLessThanOrEqual(40);
    // El texto es un dato: no cumple el formato de importe y el registro vuelve a cuarentena.
    expect(useEtl.getState().comparison.etl.states.at(-1)!.records.find((r) => r.rid === 'R05')?.status).toBe('quarantined');
  });

  it('las decisiones sobre la cuarentena quedan registradas y cambiar de capítulo las descarta', () => {
    useEtl.getState().decide('R07', 'exception', 'Cliente en alta');
    expect(useEtl.getState().decisions).toEqual([{ rid: 'R07', action: 'exception', note: 'Cliente en alta' }]);
    expect(useEtl.getState().audit).toHaveLength(1);
    useEtl.getState().setChapter(4);
    expect(useEtl.getState().decisions).toEqual([]);
    expect(useEtl.getState().audit).toEqual([]);
  });

  it('el identificador del módulo aísla la sesión de modos y la clave de evaluación', () => {
    expect(MODULE_ID).toBe('etl-vs-elt');
    expect(modes.moduleId).toBe('etl-vs-elt');
    expect(modes.modes.map((m) => m.id)).toEqual(['presentation', 'exploration', 'lab', 'evaluation']);
  });
});

describe('ETL vs. ELT: contenido', () => {
  it('hay dieciséis capítulos con objetivo, vista válida, notas y al menos una pregunta', () => {
    expect(CHAPTERS.map((c) => c.id)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    for (const ch of CHAPTERS) {
      expect(ch.objective.length, `cap. ${ch.id}`).toBeGreaterThan(20);
      expect(LENSES.some((l) => l.id === ch.lens)).toBe(true);
      expect(NOTES[ch.id]?.length, `notas ${ch.id}`).toBeGreaterThanOrEqual(3);
      expect(questionsOf(ch.id).length, `preguntas ${ch.id}`).toBeGreaterThanOrEqual(1);
      expect(new Set(ch.variants?.map((v) => v.id)).size).toBe(ch.variants?.length ?? 0);
    }
  });

  it('cada pregunta tiene objetivo, contexto, respuesta, justificación, errores y demostración', () => {
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
    for (const q of QUESTIONS) {
      for (const field of [q.objective, q.context, q.prompt, q.answer, q.why, q.demo]) expect(field.trim().length, q.id).toBeGreaterThan(15);
      expect(q.misconceptions.length, q.id).toBeGreaterThanOrEqual(2);
      expect(q.chapter).toBeGreaterThanOrEqual(1);
      expect(q.chapter).toBeLessThanOrEqual(16);
    }
  });

  it('hay una ficha por incidente, en el orden del dominio, y su pregunta existe', () => {
    expect(INCIDENTS.map((i) => i.id)).toEqual([...INCIDENT_IDS]);
    for (const i of INCIDENTS) if (i.question) expect(QUESTIONS.some((q) => q.id === i.question), i.id).toBe(true);
  });

  it('el código declara su dialecto y cada operación del plan tiene una línea', () => {
    const o = baseScenario().options;
    for (const s of ['etl', 'elt'] as const) {
      const l = listingOf(s, o);
      expect(l.kindTitle).toMatch(/ilustrativo/);
      expect(l.kindTitle).toMatch(/seudocódigo/);
      for (const { kind } of planOf({ ...o, runs: 2 })) if (kind !== 'retry') expect(l.lines[l.lineOf[kind]], `${s} ${kind}`).toBeDefined();
    }
    expect(listingOf('elt', o).kind).toMatch(/PostgreSQL/);
    expect(listingOf('etl', { ...o, loadStrategy: 'append' }).lines.some((x) => x.text.includes('destino.append'))).toBe(true);
    expect(listingOf('elt', { ...o, joinMode: 'left' }).lines.some((x) => x.text.includes('LEFT JOIN'))).toBe(true);
  });

  it('cada operación del escenario base se explica con entrada, operación, salida y motivo', () => {
    const c = compare(baseScenario({ runs: 2, failure: { stage: 'load', atomic: false, retry: true } }));
    for (const s of ['etl', 'elt'] as const) for (const op of c[s].ops) {
      const x = explainOp(op);
      for (const text of [x.input, x.operation, x.output, x.why]) expect(text.length, `${s} ${op.kind}`).toBeGreaterThan(10);
    }
    expect(captionOf(null, null)).toMatch(/mismos datos/);
    expect(captionOf(c.etl.ops[1], c.elt.ops[1])).toMatch(/ETL: dejar en staging · ELT: cargar en la zona raw/);
  });

  it('el glosario ofrece términos propios del módulo', () => {
    const own = GLOSSARY.filter((t) => t.modules.includes('etl-vs-elt'));
    expect(own.length).toBeGreaterThanOrEqual(25);
    for (const id of ['etl', 'elt', 'raw-zone', 'quarantine', 'idempotence', 'data-lineage']) expect(own.some((t) => t.id === id), id).toBe(true);
  });
});

describe('núcleo compartido: panel del docente, usado por los dos simuladores', () => {
  const SECTIONS: readonly TeacherSection<'a' | 'b' | 'c'>[] = [
    { id: 'a', label: 'Editar', icon: 'sliders', editing: true }, { id: 'b', label: 'Leer', icon: 'note' }, { id: 'c', label: 'Otra', icon: 'question' },
  ];
  const render = (value: 'a' | 'b' | 'c', canEdit: boolean) => renderToStaticMarkup(createElement(TeacherPanel<'a' | 'b' | 'c'>, {
    sections: SECTIONS, value, canEdit, onChange: () => undefined, onClose: () => undefined, editHint: 'Solo en laboratorio.', children: (current) => `sección:${current}`,
  }));

  it('desactiva las secciones que editan fuera del modo que lo permite y cae en la primera de solo lectura', () => {
    const html = render('a', false);
    expect(html).toContain('sección:b');
    expect(html).toContain('Solo en laboratorio.');
    expect(html).toMatch(/data-testid="tab-a"[^>]*|disabled=""[^>]*data-testid="tab-a"/);
    expect(html.match(/disabled=""/g)).toHaveLength(1);
    expect(render('a', true)).toContain('sección:a');
    expect(render('a', true)).not.toContain('Solo en laboratorio.');
    expect(render('c', false)).toContain('sección:c');
  });

  it('la lista de preguntas no muestra la respuesta abierta y ofrece proyectar cada una', () => {
    const html = renderToStaticMarkup(createElement(QuestionList, { questions: [{ id: 'q1', prompt: '¿Por qué?', answer: 'Porque sí.', meta: 'Objetivo' }], onAsk: () => undefined }));
    expect(html).toContain('data-testid="ask-q1"');
    expect(html).toContain('<details>');
    expect(html).not.toContain('<details open');
    expect(renderToStaticMarkup(createElement(QuestionList, { questions: [], onAsk: () => undefined }))).toContain('no tiene preguntas');
  });

  it('Batch vs. Streaming y ETL vs. ELT dibujan su panel con el mismo contenedor', () => {
    const bvs = renderToStaticMarkup(createElement(BvsTeacherDrawer));
    useEtl.getState().setChapter(7);
    const etl = renderToStaticMarkup(createElement(EtlTeacherDrawer, { view: viewOf(), lab: false }));
    for (const html of [bvs, etl]) {
      expect(html).toContain('aria-label="Panel del docente"');
      expect(html).toContain('id="drawer-panel"');
      expect(html).toContain('data-testid="tab-questions"');
      expect(html).toContain('Proyectar pregunta');
    }
    expect(bvs).toContain('data-testid="tab-params"');
    expect(etl).toContain('data-testid="tab-scenario"');
    // Fuera del modo Laboratorio, las secciones que editan quedan desactivadas en los dos.
    expect(bvs).toContain('se editan en modo Laboratorio');
    expect(etl).toContain('se editan en modo Laboratorio');
    expect(renderToStaticMarkup(createElement(EtlTeacherDrawer, { view: viewOf(), lab: true }))).not.toContain('se editan en modo Laboratorio');
  });
});

describe('ETL vs. ELT: capacidad oficial', () => {
  // Import estático (arriba): el import() dinámico se transformaba en frío dentro del límite de 5 s y fallaba por carga en el suite completo.
  it('las vistas de detalle recortan las listas largas y lo dicen', () => {
    expect(cutNote(MAX_ROWS)).toBeNull();
    expect(cutNote(MAX_ROWS + 1)).toContain(`Se muestran ${MAX_ROWS} de ${MAX_ROWS + 1}`);
  });

  it('el linaje de un indicador con el lote máximo conserva todos los contribuyentes y no duplica aristas', async () => {
    const { generateScenario, MAX_RECORDS } = await import('../src/simulations/etl-vs-elt/domain/scenario');
    const { lineageOf } = await import('../src/simulations/etl-vs-elt/domain/lineage');
    const scenario = generateScenario({ records: MAX_RECORDS, sources: 4, pNull: 0, pDuplicate: 0, pBadAmount: 0, pBadDate: 0, pOrphan: 0, seed: 42 });
    const c = compare(scenario);
    const end = stateAt(c, 'elt', c.positions.length - 1);
    const g = lineageOf(scenario, c.elt, c.elt.ops.length, { type: 'indicator', id: 'total' });
    expect(g.contributors.length).toBe(new Set(end.target.map((t) => t.rid)).size);
    expect(g.contributors.length).toBeGreaterThan(1000);
    expect(new Set(g.edges.map((e) => `${e.from}>${e.to}`)).size).toBe(g.edges.length);
  });
});

describe('ETL vs. ELT: correcciones de QA adversarial sobre el almacén', () => {
  // Capítulo 2: escenario base R01–R08.
  beforeEach(() => { useEtl.getState().setChapter(2); useEtl.getState().resetScenario(); });

  it('QA-02: corregir o decidir sobre un registro inexistente no cambia nada ni se audita', () => {
    const before = useEtl.getState().audit.length;
    expect(useEtl.getState().correct('R999', 'amount', '1', 'x')).toBe(false);
    useEtl.getState().decide('R999', 'exclude', '');
    expect(useEtl.getState().corrections).toEqual([]);
    expect(useEtl.getState().decisions).toEqual([]);
    expect(useEtl.getState().audit).toHaveLength(before);
  });

  it('QA-03: la excepción documentada solo se acepta para la integridad referencial; una acción desconocida se ignora', () => {
    const s = useEtl.getState();
    expect(useEtl.getState().scenario.batches.flatMap((b) => b.records.map((r) => r.rid))).toContain('R05');
    s.decide('R05', 'exception', 'vale');
    s.decide('R05', 'bogus' as never, '');
    expect(useEtl.getState().decisions).toEqual([]);
    const c = useEtl.getState().comparison;
    const orphan = c.etl.states[c.etl.states.length - 1].records.find((r) => r.issue?.ruleId === 'FK_CUSTOMER')?.rid as string;
    expect(orphan).toBeTruthy();
    s.decide(orphan, 'exception', 'cliente en alta');
    expect(useEtl.getState().decisions).toEqual([{ rid: orphan, action: 'exception', note: 'cliente en alta' }]);
  });

  it('QA-04 / QA-08: opciones e incidentes desconocidos no entran en el estado', () => {
    const s = useEtl.getState();
    s.setOption({ failure: {} as never });
    expect(useEtl.getState().scenario.options.failure).toBeNull();
    expect(useEtl.getState().overrides.failure ?? null).toBeNull();
    s.toggleIncident('nope');
    expect(useEtl.getState().incidents).toEqual([]);
  });
});

describe('ETL vs. ELT: el candado de Evaluación no deja veredictos en las vistas (FE-01)', () => {
  const build = async (chapterId: number, scenario: ReturnType<typeof baseScenario>, scriptStep = 0): Promise<View> => {
    const comparison = compare(scenario);
    const step = comparison.positions.length - 1;
    const lane = (s: 'etl' | 'elt') => ({ strategy: s, trace: comparison[s], state: stateAt(comparison, s, step), op: opAt(comparison, s, step), applied: comparison.positions[step][s] });
    return { chapter: chapterById(chapterId), comparison, scenario, step, scriptStep, etl: lane('etl'), elt: lane('elt') };
  };
  const html = (component: unknown, view: View, locked: boolean) => renderToStaticMarkup(createElement(component as never, { view, locked, lab: false } as never));

  it('Carga, Agregación, Zonas, Cuarentena, Operación y Extracción', async () => {
    const { withIncidents } = await import('../src/simulations/etl-vs-elt/domain/scenario');
    const { AggregateLens, LoadLens } = await import('../src/simulations/etl-vs-elt/components/lenses/IntegrationLenses');
    const { ExtractionLens, QuarantineLens, ZonesLens } = await import('../src/simulations/etl-vs-elt/components/lenses/GovernanceLenses');
    const { FlowLens } = await import('../src/simulations/etl-vs-elt/components/lenses/FlowLens');
    const view = await build(2, withIncidents(baseScenario({ loadStrategy: 'append', runs: 2, piiControl: 'none', staging: 'persistent' }), ['null-value']));
    const cases: [string, unknown, View, string[]][] = [
      ['load', LoadLens, view, ['Repetir la carga', 'Estrategia de carga']],
      ['aggregate', AggregateLens, view, ['publican los mismos indicadores', 'publican indicadores distintos']],
      ['zones', ZonesLens, view, ['no una propiedad de la sigla', 'Dato personal expuesto', 'se copia en claro']],
      ['quarantine', QuarantineLens, view, ['Posible corrección', 'Regla incumplida', 'Valor esperado', 'Inválido', 'Incompleto']],
      ['extraction', ExtractionLens, await build(4, baseScenario(), 4), ['title="', 'leídos:', 'class="orphan"', 'No capturado']],
    ];
    for (const [name, component, v, forbidden] of cases) {
      const open = html(component, v, false);
      const closed = html(component, v, true);
      expect(forbidden.some((text) => open.includes(text)), `${name}: la vista abierta debe mostrar alguno de los textos`).toBe(true);
      for (const text of forbidden) expect(closed, `${name}: «${text}» con candado`).not.toContain(text);
    }
    // Operación: en el paso de validación de obligatorios hay registros apartados con su regla.
    const comparison = view.comparison;
    const at = comparison.elt.ops.findIndex((o) => o.kind === 'check-required') + 1;
    const lane = (s: 'etl' | 'elt') => ({ strategy: s, trace: comparison[s], state: stateAt(comparison, s, at), op: opAt(comparison, s, at), applied: comparison.positions[at][s] });
    const mid: View = { ...view, step: at, etl: lane('etl'), elt: lane('elt') };
    const flow = html(FlowLens, mid, true);
    expect(html(FlowLens, mid, false)).toContain('Incompleto');
    for (const text of ['Incompleto', 'Explicación', 'title="']) expect(flow).not.toContain(text);
  });

  it('segunda comprobación: ninguna vista razona el resultado con candado, en ningún paso (N1–N3)', async () => {
    const { withIncidents } = await import('../src/simulations/etl-vs-elt/domain/scenario');
    const { JoinLens, LoadLens } = await import('../src/simulations/etl-vs-elt/components/lenses/IntegrationLenses');
    const { CostLens, LayersLens } = await import('../src/simulations/etl-vs-elt/components/lenses/GovernanceLenses');
    const { RecordLens } = await import('../src/simulations/etl-vs-elt/components/lenses/DataLenses');
    const { FlowLens } = await import('../src/simulations/etl-vs-elt/components/lenses/FlowLens');
    const at = async (scenario: ReturnType<typeof baseScenario>, step: number): Promise<View> => {
      const v = await build(2, scenario);
      const lane = (s: 'etl' | 'elt') => ({ strategy: s, trace: v.comparison[s], state: stateAt(v.comparison, s, step), op: opAt(v.comparison, s, step), applied: v.comparison.positions[step][s] });
      return { ...v, step, etl: lane('etl'), elt: lane('elt') };
    };
    // Vistas con veredicto o clasificación fija: abiertas lo muestran, con candado no.
    const last = await build(2, withIncidents(baseScenario({ joinMode: 'inner', outputGate: false }), ['catalog-duplicate']));
    // Linaje depende de la selección del almacén, que el render estático no lee: se comprueba en e2e/etl.spec.ts.
    const fixed: [string, unknown, string[]][] = [
      ['join', JoinLens, ['(inflada por clave repetida)', '(filas sin pareja fuera del resultado)', '(sin cambio)', 'title="']],
      ['layers', LayersLens, ['dentro</b> de la plataforma', 'Copia fiel de lo extraído', 'Solo registros válidos']],
      ['cost', CostLens, ['resulta menor el costo', 'cuestan lo mismo']],
      ['record', RecordLens, ['Conversión de tipo', 'Cambio de formato', 'Cambio de contenido', 'El valor original nunca se pierde']],
    ];
    for (const [name, component, forbidden] of fixed) {
      const open = html(component, last, false);
      expect(forbidden.some((text) => open.includes(text)), `${name}: la vista abierta debe mostrar alguno de los textos`).toBe(true);
      for (const text of forbidden) expect(html(component, last, true), `${name}: «${text}» con candado`).not.toContain(text);
    }
    // Carga y Operación, en todos los pasos de varios escenarios: la nota del motor nunca aparece con candado.
    const scenarios = [
      baseScenario(),
      baseScenario({ loadStrategy: 'append', runs: 2 }),
      baseScenario({ failure: { stage: 'load', atomic: false, retry: true }, loadStrategy: 'append' }),
      baseScenario({ failure: { stage: 'load', atomic: true, retry: true } }),
      baseScenario({ failure: { stage: 'load', atomic: false, retry: false } }),
      withIncidents(baseScenario({ joinMode: 'left', outputGate: false }), ['catalog-duplicate']),
    ];
    let seen = 0;
    for (const scenario of scenarios) {
      const steps = compare(scenario).positions.length;
      for (let step = 1; step < steps; step++) {
        const v = await at(scenario, step);
        const closed = html(LoadLens, v, true) + html(FlowLens, v, true);
        for (const lane of [v.etl, v.elt]) {
          for (const o of lane.trace.ops.slice(0, lane.applied)) {
            if (o.note.length < 25) continue;
            seen++;
            expect(closed, `paso ${step}: nota «${o.note.slice(0, 50)}…» con candado`).not.toContain(o.note.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;'));
          }
        }
        for (const text of ['Conversión de tipo', 'Cambio de formato', 'Cambio de contenido']) expect(closed).not.toContain(text);
      }
    }
    expect(seen).toBeGreaterThan(100);
  });

  it('gate Fase 3 (G1–G4): código, carriles y cuarentena no delatan estrategia, causa ni registro perdido', async () => {
    const { withIncidents } = await import('../src/simulations/etl-vs-elt/domain/scenario');
    const { listingOf } = await import('../src/simulations/etl-vs-elt/content/code');
    const { Lanes } = await import('../src/simulations/etl-vs-elt/components/Lanes');
    const { QuarantineLens } = await import('../src/simulations/etl-vs-elt/components/lenses/GovernanceLenses');
    // G1: la carga y el JOIN del listado son genéricos con candado.
    const giveaways = ['append', 'overwrite', 'insert(', 'sin clave', 'PRIMARY KEY', 'TRUNCATE', 'MERGE', 'how="', 'LEFT JOIN', 'validate='];
    for (const loadStrategy of ['merge', 'append', 'overwrite', 'insert'] as const) {
      for (const joinMode of ['inner', 'left', 'validated'] as const) {
        const options = baseScenario({ loadStrategy, joinMode }).options;
        for (const s of ['etl', 'elt'] as const) {
          const text = listingOf(s, options, true).lines.map((l) => l.text).join('\n');
          for (const g of giveaways) expect(text, `${s}/${loadStrategy}/${joinMode}: «${g}»`).not.toContain(g);
        }
      }
    }
    expect(listingOf('etl', baseScenario({ loadStrategy: 'append' }).options).lines.some((l) => l.text.includes('sin clave'))).toBe(true);
    const lanes = (v: View, locked: boolean) => renderToStaticMarkup(createElement(Lanes, { view: v, locked }));
    // G2: el motivo de la detención no aparece con candado.
    const halted = await build(10, baseScenario({ loadStrategy: 'insert', runs: 2 }));
    const reason = (halted.etl.state.halted ?? halted.elt.state.halted)?.reason;
    expect(reason).toBeTruthy();
    expect(lanes(halted, false)).toContain(reason!);
    expect(lanes(halted, true)).not.toContain(reason!);
    expect(lanes(halted, true)).toContain('Ejecución detenida');
    // G3/G4: ni «perdido» ni «duplicado» como etiqueta de ficha; la cuarentena dice «En cuarentena».
    const lost = await build(8, withIncidents(baseScenario({ joinMode: 'inner', outputGate: false, loadStrategy: 'append', runs: 2 }), ['catalog-duplicate', 'duplicate']));
    const open = lanes(lost, false);
    expect(open).toContain(', perdido');
    expect(open).toContain(', duplicado');
    const closed = lanes(lost, true);
    for (const t of [', perdido', ', duplicado', '· Perdido', '· Duplicado', 'perdidos <b', 'duplicados <b']) expect(closed, `carriles: «${t}»`).not.toContain(t);
    // Verificación focalizada (G3b/G4b): Cuarentena, Tablas y comparador tampoco distinguen duplicado ni perdido.
    const { RecordLens, TablesLens } = await import('../src/simulations/etl-vs-elt/components/lenses/DataLenses');
    const { apartOf } = await import('../src/simulations/etl-vs-elt/components/format');
    const lostRec = lost.etl.state.records.find((r) => r.status === 'dropped');
    expect(lostRec, 'el escenario debe perder un registro en el JOIN').toBeTruthy();
    const giveaway = ['Duplicado', 'Perdido', '2×', '✕', 'Duplicados apartados'];
    useEtl.setState({ focus: 'etl', filter: 'all', page: 0 });
    for (const table of ['work', 'duplicates', 'quarantine'] as const) {
      useEtl.setState({ table: table as never });
      const t = html(TablesLens, lost, true);
      for (const g of giveaway) expect(t, `Tablas/${table}: «${g}»`).not.toContain(g);
      expect(t).not.toContain(`>${lostRec!.rid}<`);
    }
    useEtl.setState({ table: 'work' as never });
    expect(html(TablesLens, lost, false)).toContain('Duplicados apartados');
    const q = html(QuarantineLens, lost, true);
    for (const g of giveaway) expect(q, `Cuarentena: «${g}»`).not.toContain(g);
    expect(q).not.toContain(`>${lostRec!.rid}<`);
    expect(q).toContain(`${apartOf(lost.etl.state.records, true).length} registros apartados`);
    expect(html(QuarantineLens, lost, false)).toContain(`>${lostRec!.rid}<`);
    for (const rid of [lostRec!.rid, lost.etl.state.records.find((r) => r.status === 'duplicate')!.rid]) {
      useEtl.setState({ selected: { rid, field: null } });
      const r = html(RecordLens, lost, true);
      for (const g of giveaway) expect(r, `Registro ${rid}: «${g}»`).not.toContain(g);
    }
    useEtl.setState({ selected: null });
  });
});
