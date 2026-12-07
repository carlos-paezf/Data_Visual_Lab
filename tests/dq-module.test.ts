import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { GLOSSARY } from '../src/shared/glossary/glossary';
import { Inspector } from '../src/simulations/data-quality/components/Inspector';
import { MetricsPanel } from '../src/simulations/data-quality/components/MetricsPanel';
import { OperationBand } from '../src/simulations/data-quality/components/OperationBand';
import { SidePanel } from '../src/simulations/data-quality/components/SidePanel';
import { questionsOf, TeacherDrawer } from '../src/simulations/data-quality/components/TeacherDrawer';
import { CauseView } from '../src/simulations/data-quality/components/views/CauseView';
import { GovernanceView } from '../src/simulations/data-quality/components/views/GovernanceView';
import { RemediationView } from '../src/simulations/data-quality/components/views/RemediationView';
import { IndexView } from '../src/simulations/data-quality/components/views/IndexView';
import { IndicatorsView } from '../src/simulations/data-quality/components/views/IndicatorsView';
import { IntegrityView } from '../src/simulations/data-quality/components/views/IntegrityView';
import { MatrixView } from '../src/simulations/data-quality/components/views/MatrixView';
import { ProfileView } from '../src/simulations/data-quality/components/views/ProfileView';
import { RulesView } from '../src/simulations/data-quality/components/views/RulesView';
import { TableView } from '../src/simulations/data-quality/components/views/TableView';
import { CHAPTERS, chapterById, ROADMAP, VIEWS, viewsOf } from '../src/simulations/data-quality/content/chapters';
import { activePandasLine, listingOf } from '../src/simulations/data-quality/content/code';
import { conditionText, stepFacts } from '../src/simulations/data-quality/content/explain';
import { NOTES } from '../src/simulations/data-quality/content/notes';
import { QUESTIONS } from '../src/simulations/data-quality/content/questions';
import { baseDataset, BASE_SALES } from '../src/simulations/data-quality/domain/dataset';
import { evaluate } from '../src/simulations/data-quality/domain/evaluate';
import { pct } from '../src/simulations/data-quality/domain/metrics';
import { BASE_RULE_IDS, rulesById } from '../src/simulations/data-quality/domain/rules';
import { evaluationOf, modes, MODULE_ID, PAGE_SIZE, playback, useDq } from '../src/simulations/data-quality/state/store';
import { filterRecords, matrixColumns, paginate, viewAt, type DqView } from '../src/simulations/data-quality/state/view';

const store = () => useDq.getState();
/** Vista del instante actual, calculada por la misma función pura que usa la interfaz. */
const viewNow = (): DqView => viewAt(store().evaluation, chapterById(store().chapterId), store().variantId, playback.getSnapshot().position);

beforeEach(() => {
  store().setChapter(1);
  playback.pause();
  playback.seek(0);
  store().select(null);
  store().set({ filter: 'all', group: false, multi: false, page: 0, sideTab: 'code', table: 'ventas' });
});

describe('Data Quality: capítulos y reproducción', () => {
  it('hay catorce capítulos implementados con objetivo, narrativa y vista válida, y el guion tiene dieciséis', () => {
    expect(CHAPTERS.map((c) => c.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15]);
    expect(ROADMAP.map((c) => c.id)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    for (const c of CHAPTERS) {
      expect(c.objective.length, `cap. ${c.id}`).toBeGreaterThan(20);
      expect(c.narrative.length, `cap. ${c.id}`).toBeGreaterThan(20);
      expect(VIEWS.some((v) => v.id === c.view)).toBe(true);
      expect(viewsOf(c)).toContain(c.view);
      expect(c.objective).toBe(ROADMAP.find((r) => r.id === c.id)?.objective);
      expect(new Set(c.variants?.map((v) => v.id)).size).toBe(c.variants?.length ?? 0);
    }
    expect(chapterById(10).variants?.map((v) => v.label)).toEqual(['Por regla', 'Por celda', 'Referencia caída']);
    expect(MODULE_ID).toBe('data-quality');
    expect(modes.moduleId).toBe('data-quality');
    expect(modes.modes.map((m) => m.id)).toEqual(['presentation', 'exploration', 'lab', 'evaluation']);
  });

  it('el número de pasos depende de la granularidad: 7 por regla y 70 por celda', () => {
    expect(playback.getSnapshot().max).toBe(7);
    store().setChapter(10);
    expect(store().variantId).toBe('by-rule');
    expect(playback.getSnapshot().max).toBe(7);
    store().setVariant('by-cell');
    expect(playback.getSnapshot().max).toBe(70);
    expect(playback.getSnapshot().position).toBe(0);
    store().setVariant('fallen-ref');
    expect(playback.getSnapshot().max).toBe(7);
    // «Referencia caída» abre justo después de ACC-01 (la quinta regla).
    expect(playback.getSnapshot().position).toBe(5);
  });

  it('seek es equivalente a avanzar o retroceder paso a paso (por regla y por celda)', () => {
    for (const [chapter, variant] of [[1, null], [10, 'by-cell']] as const) {
      store().setChapter(chapter);
      if (variant) store().setVariant(variant);
      const max = playback.getSnapshot().max;
      const targets = [0, 1, 3, 7, Math.floor(max / 2), max];
      const direct = targets.map((k) => { playback.seek(k); return viewNow(); });
      playback.seek(0);
      for (let k = 0; k <= max; k++) {
        if (targets.includes(k)) expect(viewNow(), `${chapter}/${variant} paso ${k}`).toEqual(direct[targets.indexOf(k)]);
        playback.step(1);
      }
      // Retroceder desde el final da el mismo estado que saltar.
      for (const k of [...targets].reverse()) {
        playback.seek(max);
        while (playback.getSnapshot().position > k) playback.step(-1);
        expect(viewNow()).toEqual(direct[targets.indexOf(k)]);
      }
    }
  });

  it('cifras finales vistas por la capa de vista: 10, 7, 6 (60 %), 4 y los siete indicadores', () => {
    playback.seek(playback.getSnapshot().max);
    const v = viewNow();
    expect(v.summary.records).toBe(10);
    expect(v.summary.incidents).toBe(7);
    expect(v.summary.affected).toBe(6);
    expect(pct(v.summary.affectedShare)).toBe('60 %');
    expect(v.summary.clean).toBe(4);
    expect(v.indicators.map((i) => `${i.ruleId} ${i.numerator}/${i.denominator} ${pct(i.value)} ${pct(i.coverage)}`)).toEqual([
      'CMP-01 9/10 90 % 100 %', 'VAL-01 9/10 90 % 100 %', 'UNQ-01 9/10 90 % 100 %', 'INT-01 9/10 90 % 100 %', 'ACC-01 4/5 80 % 50 %', 'TIM-01 9/10 90 % 100 %', 'CON-01 8/9 88,89 % 90 %',
    ]);
    expect(v.step?.rule.id).toBe('CON-01');
  });

  it('a mitad del recorrido solo cuenta lo evaluado: por regla (paso 3) y por celda (paso 3)', () => {
    playback.seek(3);
    const byRule = viewNow();
    expect(byRule.n).toBe(30);
    expect(byRule.summary.incidents).toBe(3); // R03 en CMP-01 y VAL-01 y R04 en UNQ-01; INT-01 aún no se evaluó
    expect(byRule.indicators[3].counts.NOT_EVALUATED).toBe(10);
    store().setChapter(10);
    store().setVariant('by-cell');
    playback.seek(3);
    const byCell = viewNow();
    expect(byCell.n).toBe(3);
    expect(byCell.previous[0].value).toBe(1);
    expect(pct(byCell.indicators[0].value)).toBe('66,67 %');
    expect(byCell.step?.cell?.recordId).toBe('R03');
    expect(byCell.step?.impact).toMatchObject({ before: '2/2 (100 %)', after: '2/3 (66,67 %)', incidentsBefore: 0, incidentsAfter: 1 });
  });

  it('en el capítulo 10 sin facturación, ACC-01 da ERROR en todas sus celdas, sin incidencias ni indicador calculable', () => {
    store().setChapter(10);
    store().setVariant('fallen-ref');
    playback.seek(7);
    const v = viewNow();
    const acc = v.evaluation.cells.filter((c) => c.ruleId === 'ACC-01');
    expect(acc).toHaveLength(10);
    expect(acc.every((c) => c.state === 'ERROR')).toBe(true);
    expect(v.evaluation.incidents.some((i) => i.ruleId === 'ACC-01')).toBe(false);
    expect(v.evaluation.ruleErrors['ACC-01']).toMatch(/facturacion/);
    expect(v.indicators[4].value).toBeNull();
    expect(v.indicators[4].counts.ERROR).toBe(10);
    expect(v.summary.incidents).toBe(6);
    expect(Object.keys(v.evaluation.dataset.tables)).toEqual(['ventas', 'clientes']);
  });

  it('el estado de la banda es función pura de la posición y nada se evalúa en la posición 0', () => {
    expect(viewNow().step).toBeNull();
    expect(viewNow().n).toBe(0);
    const ev = evaluationOf('base');
    expect(viewAt(ev, chapterById(1), null, 5)).toEqual(viewAt(ev, chapterById(1), null, 5));
    // Una posición fuera de rango se acota.
    expect(viewAt(ev, chapterById(1), null, 99).position).toBe(7);
    expect(viewAt(ev, chapterById(1), null, -4).position).toBe(0);
  });
});

describe('Data Quality: configuración inválida', () => {
  it('se rechazan capítulos, variantes, selecciones y valores fuera de dominio sin cambiar el estado', () => {
    store().setChapter(10);
    expect(store().setChapter(99)).toBe(false);
    expect(store().setChapter(Number.NaN)).toBe(false);
    expect(store().chapterId).toBe(10);
    expect(store().setVariant('no-existe')).toBe(false);
    expect(store().variantId).toBe('by-rule');
    store().setChapter(1);
    expect(store().setVariant('by-cell')).toBe(false);
    expect(store().select({ record: 'R99', rule: null })).toBe(false);
    expect(store().select({ record: null, rule: 'XXX-99' })).toBe(false);
    expect(store().selected).toBeNull();
    expect(store().select({ record: 'R03', rule: 'CMP-01' })).toBe(true);
    expect(store().selected).toEqual({ record: 'R03', rule: 'CMP-01' });
    store().set({ view: 'bogus' as never, filter: 'nada' as never, table: 'secreta', sideTab: 'x' as never, page: -5, tablePage: Number.NaN, fontScale: 9 });
    expect(store().view).toBe('matrix');
    expect(store().filter).toBe('all');
    expect(store().table).toBe('ventas');
    expect(store().sideTab).toBe('code');
    expect(store().page).toBe(0);
    expect(store().tablePage).toBe(0);
    expect(store().fontScale).toBe(1.4);
    store().set({ fontScale: 1 });
  });

  it('un capítulo nuevo limpia selección, pregunta y página', () => {
    store().select({ record: 'R03', rule: null });
    store().set({ question: { id: 'q-dq-denominador', revealed: true }, page: 3 });
    store().setChapter(10);
    expect(store().selected).toBeNull();
    expect(store().question).toBeNull();
    expect(store().page).toBe(0);
  });
});

describe('Data Quality: volumen lógico frente a renderizado (ARQ4-03)', () => {
  const big = (n: number) => {
    const base = baseDataset();
    const rows = Array.from({ length: n }, (_, i) => ({ ...BASE_SALES[i % BASE_SALES.length], record_id: `R${String(i + 1).padStart(3, '0')}`, order_id: `O-${2000 + i}`, ingest_seq: i + 1 }));
    return evaluate({ ...base, tables: { ...base.tables, ventas: { ...base.tables.ventas, rows } } }, rulesById(BASE_RULE_IDS));
  };

  it('paginate acota a 50 filas y calcula las páginas', () => {
    expect(paginate(10, 0)).toMatchObject({ page: 0, pages: 1, from: 0, to: 10, truncated: false });
    expect(paginate(120, 0)).toMatchObject({ pages: 3, from: 0, to: 50, truncated: true });
    expect(paginate(120, 2)).toMatchObject({ from: 100, to: 120 });
    expect(paginate(120, 99).page).toBe(2);
    expect(paginate(120, -3).page).toBe(0);
    expect(paginate(0, 0)).toMatchObject({ pages: 1, from: 0, to: 0 });
    expect(PAGE_SIZE).toBe(50);
  });

  it('la matriz evalúa todos los registros pero dibuja 50 y avisa «Se muestran 50 de N»', () => {
    const ev = big(120);
    const v = viewAt(ev, chapterById(1), null, 7);
    expect(v.summary.records).toBe(120);
    expect(v.n).toBe(120 * 7);
    const html = renderToStaticMarkup(createElement(MatrixView, { view: v, locked: false }));
    expect(html).toContain('Se muestran 50 de 120 registros');
    expect(html.match(/<tr[^>]* data-record=/g)).toHaveLength(50);
    expect(html).toContain('data-testid="matrix-counts"');
    expect(html).toContain('data-testid="matrix-pager"');
    // Con 10 registros no hay aviso ni recuentos.
    const small = renderToStaticMarkup(createElement(MatrixView, { view: viewAt(evaluationOf('base'), chapterById(1), null, 7), locked: false }));
    expect(small).not.toContain('Se muestran');
    expect(small).not.toContain('matrix-counts');
    expect(small.match(/<tr[^>]* data-record=/g)).toHaveLength(10);
  });

  it('filtros y columnas por dimensión', () => {
    const ev = evaluationOf('base');
    expect(filterRecords(ev, 70, 'incidents')).toEqual(['R03', 'R04', 'R05', 'R06', 'R07', 'R08']);
    expect(filterRecords(ev, 70, 'UNKNOWN')).toEqual(['R03', 'R04', 'R05', 'R07', 'R08']);
    expect(filterRecords(ev, 70, 'ERROR')).toEqual([]);
    // Los registros se filtran con lo evaluado hasta ese punto: tras CMP-01 solo R03 falla.
    expect(filterRecords(ev, 10, 'incidents')).toEqual(['R03']);
    expect(matrixColumns(ev, false).map((c) => c.id)).toEqual([...BASE_RULE_IDS]);
    expect(matrixColumns(ev, true).map((c) => c.dimension)).toEqual(['completeness', 'validity', 'uniqueness', 'integrity', 'accuracy', 'timeliness', 'consistency']);
  });
});

describe('Data Quality: vistas y candado de evaluación', () => {
  const at = (position: number): DqView => { playback.seek(position); return viewNow(); };
  const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

  it('la banda muestra los diez campos desde el dominio y con el candado omite las respuestas', () => {
    const v = at(3);
    const open = html(createElement(OperationBand, { view: v, locked: false, compact: false }));
    for (const field of ['entrada', 'regla', 'condicion', 'observado', 'resultado', 'evidencia', 'impacto', 'codigo', 'explicacion', 'tratamiento']) expect(open, field).toContain(`data-field="${field}"`);
    expect(open).toContain('UNQ-01');
    expect(open).toContain('Duplicado excedente de R02');
    const locked = html(createElement(OperationBand, { view: v, locked: true, compact: false }));
    for (const field of ['entrada', 'regla', 'condicion', 'observado', 'resultado', 'codigo']) expect(locked, field).toContain(`data-field="${field}"`);
    for (const field of ['evidencia', 'impacto', 'explicacion', 'tratamiento']) expect(locked, field).not.toContain(`data-field="${field}"`);
    expect(locked).not.toContain('Duplicado excedente');
    expect(locked).not.toContain('data-state=');
    // El resumen de la columna (recuento por estado) equivale al indicador: tampoco se muestra.
    expect(locked).toContain('Columna evaluada');
    expect(locked).not.toContain('✕');
    const compact = html(createElement(OperationBand, { view: v, locked: false, compact: true }));
    expect(compact).toContain('data-testid="band-compact"');
    expect(compact).not.toContain('data-field=');
    expect(html(createElement(OperationBand, { view: at(0), locked: false, compact: false }))).toContain('band-idle');
  });

  it('con el candado, los indicadores y el resumen ocultan sus resultados pero no las definiciones', () => {
    const v = at(7);
    const open = html(createElement(IndicatorsView, { view: v, locked: false }));
    expect(open).toContain('88,89 %');
    expect(open).toContain('data-testid="summary"');
    expect(open).toContain('data-testid="sum-incidents"');
    const locked = html(createElement(IndicatorsView, { view: v, locked: true }));
    for (const hidden of ['88,89 %', 'ind-value-', 'data-testid="summary"', 'sum-incidents', 'Cobertura', 'Cumplen', 'alcanza el umbral', 'no calculable']) expect(locked, hidden).not.toContain(hidden);
    expect(locked).toContain('data-testid="indicators-locked"');
    expect(locked).toContain('CMP-01');
    expect(locked).toContain('Registros con el campo obligatorio presente');
    expect(html(createElement(MetricsPanel, { view: v, locked: true }))).not.toContain('metric-incidents');
    expect(html(createElement(MetricsPanel, { view: v, locked: false }))).toContain('data-testid="metric-incidents"');
  });

  it('con el candado, el inspector conserva valores y estados y omite evidencia, incidencias e indicadores', () => {
    const v = at(7);
    const sel = { record: 'R04', rule: 'UNQ-01' };
    const open = html(createElement(Inspector, { view: v, locked: false, selection: sel }));
    expect(open).toContain('Duplicado excedente de R02');
    expect(open).toContain('data-testid="record-incidents"');
    const locked = html(createElement(Inspector, { view: v, locked: true, selection: sel }));
    expect(locked).toContain('data-testid="record-values"');
    expect(locked).toContain('luis.mejia@example.invalid');
    expect(locked).toContain('R04, UNQ-01: falla');
    expect(locked).not.toContain('Duplicado excedente');
    expect(locked).not.toContain('record-incidents');
    expect(locked).not.toContain('Evidencia');
    const byRule = { record: null, rule: 'ACC-01' };
    expect(html(createElement(Inspector, { view: v, locked: true, selection: byRule }))).not.toContain('Estados en este paso');
    expect(html(createElement(Inspector, { view: v, locked: false, selection: byRule }))).toContain('Estados en este paso');
    expect(html(createElement(Inspector, { view: v, locked: false, selection: null }))).toBe('');
  });

  it('el catálogo, la matriz y el panel lateral no adelantan respuestas con el candado', () => {
    const v = at(7);
    const rules = html(createElement(RulesView, { view: v, locked: true }));
    expect(rules).not.toContain('Política de tratamiento');
    expect(rules).toContain('Bloqueante');
    expect(html(createElement(RulesView, { view: v, locked: false }))).toContain('Política de tratamiento');
    const ui = { multi: true };
    const matrix = html(createElement(MatrixView, { view: v, locked: true, ui }));
    expect(matrix).not.toContain('matrix-multi');
    expect(matrix).not.toContain('multi-mark');
    expect(matrix).not.toContain('Duplicado excedente');
    expect(matrix).toContain('aria-label="R03, CMP-01: falla"');
    expect(html(createElement(MatrixView, { view: v, locked: false, ui }))).toContain('multi-mark');
    const side = html(createElement(SidePanel, { view: v, locked: true }));
    expect(side).not.toContain('Explicación');
    expect(side).not.toContain('<i>incidencias</i>');
    expect(html(createElement(SidePanel, { view: v, locked: false }))).toContain('<i>incidencias</i>');
    expect(html(createElement(SidePanel, { view: v, locked: false }))).toContain('Explicación');
    // Aunque la pestaña de explicación estuviera elegida, con el candado no se dibuja.
    expect(html(createElement(SidePanel, { view: v, locked: true, tabOverride: 'explain' }))).not.toContain('data-testid="explain"');
    expect(html(createElement(SidePanel, { view: v, locked: false, tabOverride: 'explain' }))).toContain('data-testid="explain"');
  });

  it('la tabla muestra las tres tablas y avisa cuando falta la referencia', () => {
    const v = at(7);
    expect(html(createElement(TableView, { view: v, locked: false }))).toContain('Id. técnico');
    expect(html(createElement(TableView, { view: v, locked: false, tableOverride: 'facturacion' }))).toContain('F-501');
    store().setChapter(10);
    store().setVariant('fallen-ref');
    const out = html(createElement(TableView, { view: viewNow(), locked: false }));
    expect(out).toContain('data-testid="table-missing"');
    expect(out).toMatch(/disabled=""[^>]*data-testid="table-facturacion"|data-testid="table-facturacion"[^>]*disabled/);
  });

  it('el panel del docente ofrece las preguntas del capítulo y sus notas', () => {
    const v = at(0);
    const out = html(createElement(TeacherDrawer, { view: v }));
    expect(out).toContain('aria-label="Panel del docente"');
    expect(out).toContain('Proyectar pregunta');
    expect(out).toContain('data-testid="tab-questions"');
    expect(out).not.toContain('<details open');
    for (const q of questionsOf(1)) expect(out).toContain(`data-testid="ask-${q.id}"`);
  });
});

describe('Data Quality: contenido', () => {
  it('cada capítulo tiene de 1 a 4 preguntas completas y notas', () => {
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
    for (const c of CHAPTERS) {
      expect(questionsOf(c.id).length, `preguntas ${c.id}`).toBeGreaterThanOrEqual(1);
      expect(questionsOf(c.id).length, `preguntas ${c.id}`).toBeLessThanOrEqual(4);
      expect(NOTES[c.id]?.length, `notas ${c.id}`).toBeGreaterThanOrEqual(3);
    }
    for (const q of QUESTIONS) {
      for (const field of [q.objective, q.context, q.prompt, q.answer, q.why, q.demo]) expect(field.trim().length, q.id).toBeGreaterThan(15);
      expect(q.misconceptions.length, q.id).toBeGreaterThanOrEqual(2);
      expect(CHAPTERS.some((c) => c.id === q.chapter), q.id).toBe(true);
    }
  });

  it('las preguntas citan las cifras del motor', () => {
    const text = QUESTIONS.map((q) => `${q.answer} ${q.why}`).join(' ');
    for (const figure of ['7 incidencias', '6 registros afectados', '88,89 %', '66,67 %', '2/2 (100 %)', '9/10 (90 %)']) expect(text, figure).toContain(figure);
  });

  it('cada regla del escenario tiene condición legible, línea activa en Pandas y en SQL, y los listados se declaran ilustrativos', () => {
    const ev = evaluationOf('base');
    const pandas = listingOf('pandas');
    const sql = listingOf('sql');
    for (const rule of ev.rules) {
      expect(conditionText(rule).length, rule.id).toBeGreaterThan(8);
      expect(pandas.lines[pandas.lineOf[rule.id]]?.text, `pandas ${rule.id}`).toMatch(/falla =/);
      expect(sql.lines[sql.lineOf[rule.id]]?.text, `sql ${rule.id}`).toMatch(/WHEN|CASE/);
      expect(activePandasLine(rule.id)?.text).toContain('falla');
    }
    expect(conditionText(ev.rules[0])).toContain('cadena vacía');
    expect(pandas.kindTitle).toMatch(/ilustrativo/);
    expect(pandas.kindTitle).toMatch(/seudocódigo/);
    expect(sql.kind).toMatch(/PostgreSQL/);
    expect(pandas.comment).toBe('#');
    expect(sql.comment).toBe('--');
    // Semántica fiel al motor: referencia ausente → UNKNOWN; nulo en una regla de referencia → no aplica.
    expect(sql.lines.some((l) => /f\.amount_billed IS NULL.*'UNKNOWN'/.test(l.text))).toBe(true);
    expect(sql.lines.some((l) => /customer_id IS NULL THEN 'NOT_APPLICABLE'/.test(l.text))).toBe(true);
    expect(pandas.footer).toMatch(/Ilustrativo/);
  });

  it('cada paso del escenario base se explica con entrada, condición, observado, resultado, evidencia, impacto, explicación y tratamiento', () => {
    for (const [chapter, variant] of [[1, null], [10, 'by-cell']] as const) {
      store().setChapter(chapter);
      if (variant) store().setVariant(variant);
      const max = playback.getSnapshot().max;
      for (let k = 1; k <= max; k++) {
        playback.seek(k);
        const v = viewNow();
        const f = v.step;
        expect(f, `paso ${k}`).not.toBeNull();
        for (const text of [f!.input.table, f!.input.columns, f!.input.scope, f!.condition, f!.observed, f!.resultText, f!.evidence, f!.impact.before, f!.impact.after, f!.explanation, f!.treatment]) expect(text.length, `paso ${k}`).toBeGreaterThan(2);
        expect(f!.rule.id).toBe(BASE_RULE_IDS[Math.floor((v.n - 1) / 10)]);
      }
    }
    const ev = evaluationOf('base');
    expect(stepFacts({ ev, granularity: 'rule', position: 0, steps: 7, n: 0, prev: 0, before: [], after: [], incidentsBefore: 0, incidentsAfter: 0 })).toBeNull();
  });

  it('el glosario ofrece términos propios del módulo', () => {
    const own = GLOSSARY.filter((t) => t.modules.includes('data-quality'));
    expect(own.length).toBeGreaterThanOrEqual(20);
    for (const id of ['data-quality', 'completeness', 'accuracy', 'quality-incident', 'excess-duplicate', 'blocking-rule', 'validation-coverage', 'rule-error']) expect(own.some((t) => t.id === id), id).toBe(true);
  });
});

describe('Data Quality: perfilamiento, integridad e índice (capítulos 2, 8, 9 y 11)', () => {
  const html = (c: unknown, props: Record<string, unknown>) => renderToStaticMarkup(createElement(c as never, props as never));
  const goto = (chapter: number, variant: string | null, position: number): DqView => {
    store().setChapter(chapter);
    if (variant) store().setVariant(variant);
    playback.seek(position);
    return viewNow();
  };

  it('perfilamiento: una columna por paso, cuartiles correctos y atípico distinto de incumplimiento', () => {
    store().setChapter(2);
    expect(playback.getSnapshot().max).toBe(11);
    expect(viewNow().band).toBeNull();
    const v = goto(2, 'sales', 6);
    const amount = v.profile?.profile.columns[5];
    expect(amount?.name).toBe('amount');
    expect(amount?.profile.numeric?.q1).toBe(62500);
    expect(amount?.profile.numeric?.q3).toBe(117500);
    expect(amount?.profile.numeric?.potentialOutliers.map((o) => o.value)).toEqual([-45000]);
    // 150.000 (R06) no es atípico aunque incumple ACC-01.
    expect(amount?.profile.numeric?.fenceHigh).toBeGreaterThan(150000);
    expect(v.band?.fields.map((f) => f.id)).toEqual(['entrada', 'regla', 'condicion', 'observado', 'resultado', 'evidencia', 'impacto', 'codigo', 'explicacion', 'tratamiento']);
    expect(v.band?.fields.find((f) => f.id === 'impacto')?.text).toContain('ninguna');
    expect(goto(2, 'customers', 1).profile?.table.id).toBe('clientes');
    // Una vista de reglas no es válida en un capítulo de perfil: se descarta.
    store().setChapter(2);
    store().set({ view: 'matrix' });
    expect(store().view).toBe('profile');
  });

  it('perfilamiento con candado: no marca atípicos ni cruza con las reglas', () => {
    const v = goto(2, 'sales', 6);
    const open = html(ProfileView, { view: v, locked: false });
    const shut = html(ProfileView, { view: v, locked: true });
    expect(open).toContain('Potencialmente atípicos');
    expect(open).toContain('profile-rules');
    expect(shut).not.toMatch(/atípic|Fuera de las cercas|profile-rules|incidencia/);
    expect(shut).toContain('62.500');
    const band = html(OperationBand, { view: v, locked: true, compact: false });
    for (const hidden of ['evidencia', 'impacto', 'resultado', 'explicacion', 'tratamiento']) expect(band).not.toContain(`data-field="${hidden}"`);
    expect(band).toContain('data-field="observado"');
  });

  it('integridad: con restricciones se rechaza y con detección se acepta y luego se detecta', () => {
    const c = goto(9, 'constraint', 1);
    expect(playback.getSnapshot().max).toBe(6);
    expect(c.integrity?.state.outcomes[0].accepted).toBe(false);
    expect(c.integrity?.state.sales).toHaveLength(4);
    const d = goto(9, 'detection', 1);
    expect(d.integrity?.state.outcomes[0].accepted).toBe(true);
    expect(d.integrity?.state.sales).toHaveLength(5);
    expect(d.integrity?.state.violations.length).toBeGreaterThan(0);
    expect(goto(9, 'cascade', 6).integrity?.state.sales.map((r) => r.record_id)).toEqual(['R01', 'R09', 'R10']);
    expect(goto(9, 'set-null', 6).integrity?.state.sales.find((r) => r.record_id === 'R02')?.customer_id).toBeNull();
    expect(goto(9, 'constraint', 6).integrity?.state.customers).toHaveLength(8);
    // La posición se acota a las seis operaciones.
    expect(viewAt(store().evaluation, chapterById(9), 'constraint', 99).position).toBe(6);
  });

  it('integridad con candado: ni resultado, ni diagnóstico, ni historial de aceptación', () => {
    const v = goto(9, 'detection', 3);
    const open = html(IntegrityView, { view: v, locked: false });
    const shut = html(IntegrityView, { view: v, locked: true });
    expect(open).toContain('Control posterior');
    expect(open).toContain('aceptada');
    expect(shut).not.toMatch(/aceptada|rechazada|Control posterior|violación|violaciones|sin violación/);
    const band = html(OperationBand, { view: v, locked: true, compact: false });
    expect(band).not.toMatch(/ACEPTADA|RECHAZADA|data-field="(resultado|evidencia|impacto|explicacion|tratamiento)"/);
    // En el modo de detección la condición dice que no hay restricción: es una respuesta y se oculta.
    expect(band).not.toContain('data-field="condicion"');
    const guarded = html(OperationBand, { view: goto(9, 'constraint', 3), locked: true, compact: false });
    expect(guarded).toContain('data-field="condicion"');
    expect(html(OperationBand, { view: v, locked: true, compact: true })).not.toMatch(/aceptada|rechazada/);
  });

  it('oportunidad: otro umbral o otro instante cambian TIM-01 sin tocar los datos', () => {
    const tim = (v: DqView) => v.indicators.find((i) => i.ruleId === 'TIM-01');
    expect(tim(goto(8, 'base', 7))?.numerator).toBe(9);
    expect(tim(goto(8, 'days-30', 7))?.numerator).toBe(10);
    expect(tim(goto(8, 'later', 7))?.numerator).toBe(0);
    expect(goto(8, 'days-30', 7).evaluation.rules.find((r) => r.id === 'TIM-01')?.name).toContain('30 días');
  });

  it('índice: parcial por cobertura, vetado por bloqueantes y configurable con saneamiento', () => {
    const v = goto(11, 'default', playback.getSnapshot().max);
    const view = html(IndexView, { view: v, locked: false });
    expect(view).toContain('89,81 %');
    expect(view).toContain('Parcial');
    expect(html(IndexView, { view: v, locked: true })).not.toMatch(/89,81|apto|Parcial|VAL-01/);
    expect(html(IndexView, { view: v, locked: false })).toContain('purpose-finance');
    expect(store().indexConfig.missing).toBe('renormalize');
    goto(11, 'zero', 7);
    expect(store().indexConfig.missing).toBe('zero');
    goto(11, 'block', 7);
    expect(store().indexConfig.missing).toBe('block');
    goto(11, 'no-blocking', 7);
    expect(store().indexConfig.useBlocking).toBe(false);
    // Saneamiento: peso excesivo se acota, no finito vuelve al valor por defecto, proporciones y política se acotan.
    store().setIndex({ weights: { validity: 500, accuracy: Number.NaN }, minCoverage: 7, globalThreshold: -1, missing: 'otra' as never });
    const cfg = store().indexConfig;
    expect(cfg.weights.validity).toBe(100);
    expect(cfg.weights.accuracy).toBe(1);
    expect(cfg.minCoverage).toBe(1);
    expect(cfg.globalThreshold).toBe(0);
    expect(['block', 'renormalize', 'zero']).toContain(cfg.missing);
    // Cambiar de capítulo restablece la configuración inicial.
    store().setChapter(11);
    expect(store().indexConfig.weights.validity).toBe(1);
  });

  it('las preguntas nuevas no revelan su respuesta en el enunciado', () => {
    for (const q of QUESTIONS.filter((x) => x.chapter !== 1 && x.chapter !== 10)) {
      const shown = `${q.context} ${q.prompt}`.toLowerCase();
      expect(shown, q.id).not.toContain(q.answer.slice(0, 30).toLowerCase());
    }
  });
});

describe('Data Quality: causa raíz, remediación, gobernanza y Completitud con FMT-02 (capítulos 3, 12, 13 y 15)', () => {
  const html = (c: unknown, props: Record<string, unknown>) => renderToStaticMarkup(createElement(c as never, props as never));
  const goto = (chapter: number, variant: string | null, position: number): DqView => {
    store().setChapter(chapter);
    if (variant) store().setVariant(variant);
    playback.seek(position);
    return viewNow();
  };

  it('completitud: FMT-02 se añade al programa y R09 da NOT_APPLICABLE', () => {
    const v = goto(3, null, 99);
    expect(v.evaluation.rules.map((r) => r.id)).toContain('FMT-02');
    expect(v.steps).toBe(8);
    expect(v.position).toBe(8);
    expect(v.evaluation.cells.find((c) => c.recordId === 'R09' && c.ruleId === 'FMT-02')?.state).toBe('NOT_APPLICABLE');
    expect(v.evaluation.cells.find((c) => c.recordId === 'R03' && c.ruleId === 'CMP-01')?.state).toBe('FAIL');
    // El resto de capítulos de reglas conserva las siete reglas base.
    expect(goto(4, null, 7).evaluation.rules).toHaveLength(7);
    expect(goto(1, null, 7).summary.incidents).toBe(7);
  });

  it('causa raíz: cifras del dominio, orden de investigación y rastreo de incidencias', () => {
    const v = goto(12, 'chain', 7);
    const p = v.cause?.propagation;
    expect(v.steps).toBe(7);
    expect([p?.city.reported, p?.city.expected, p?.total.reported, p?.total.expected]).toEqual([280000, 160000, 745000, 685000]);
    expect(v.cause?.revealed.map((n) => n.id)).toEqual(['kpi', 'decision', 'table', 'join', 'inner', 'crm', 'migration']);
    expect(v.cause?.revealed.find((n) => n.id === 'crm')?.role).toBe('causa raíz');
    expect(v.cause?.revealed.find((n) => n.id === 'migration')?.evidence).toBe('hipótesis');
    expect(goto(12, 'chain', 3).cause?.revealed.map((n) => n.id)).toEqual(['kpi', 'decision', 'table']);
    expect(goto(12, 'chain', 0).band).toBeNull();
    const t = goto(12, 'incidents', 7);
    expect(t.steps).toBe(7);
    expect(t.cause?.traces).toHaveLength(7);
    expect(t.cause?.traces[0].incident.recordId).toBe('R03');
  });

  it('causa raíz con candado: sin clasificación, evidencia ni enlaces', () => {
    const v = goto(12, 'chain', 7);
    const open = html(CauseView, { view: v, locked: false });
    const shut = html(CauseView, { view: v, locked: true });
    expect(open).toMatch(/causa raíz/);
    expect(open).toContain('cause-edges');
    expect(shut).not.toMatch(/causa raíz|causa inmediata|hipótesis|síntoma|confirmada|cause-edges/);
    expect(shut).toContain('280.000');
    const t = goto(12, 'incidents', 4);
    expect(html(CauseView, { view: t, locked: true })).not.toMatch(/Fuente|Indicadores afectados|Responsable/);
    const band = html(OperationBand, { view: v, locked: true, compact: false });
    expect(band).not.toMatch(/data-field="(resultado|evidencia|explicacion|tratamiento)"/);
  });

  it('remediación: plan responsable con rechazos, excepción que mantiene FAIL y dimensiones que empeoran', () => {
    const v = goto(13, 'responsible', 7);
    const log = v.remediation?.state.log ?? [];
    expect(v.steps).toBe(7);
    expect(log.map((e) => e.strategy)).toEqual(['evidence-correction', 'deduplicate', 'quarantine', 'request-source', 'exception', 'request-source', 'quarantine']);
    const exception = log[4];
    expect(exception.before).toBe('FAIL');
    expect(exception.after).toBe('FAIL');
    expect(exception.treatment).toBe('ACCEPTED_EXCEPTION');
    expect(v.remediation?.state.published).toEqual({ records: 7, amount: 625000 });
    expect(log[0].provenance).toBe('confirmado');
    expect(goto(13, 'impute', 3).remediation?.state.log.map((e) => e.provenance)).toEqual(['supuesto', 'estimado', 'confirmado']);
    expect(goto(13, 'exclude-all', 6).remediation?.state.published.records).toBe(4);
    // El original no cambia nunca.
    expect(v.remediation?.states[0].dataset.tables.ventas.rows).toHaveLength(10);
    const rows = renderToStaticMarkup(createElement(RemediationView as never, { view: goto(13, 'responsible', 7), locked: false } as never));
    expect(rows).toContain('ACCEPTED_EXCEPTION');
    expect(rows).toContain('85,71 %');
  });

  it('remediación con candado: acciones sin resultados ni procedencia', () => {
    const v = goto(13, 'impute', 3);
    const open = html(RemediationView, { view: v, locked: false });
    const shut = html(RemediationView, { view: v, locked: true });
    expect(open).toMatch(/supuesto/);
    expect(shut).not.toMatch(/supuesto|estimado|confirmado|REMEDIATED|Procedencia|Tratamiento|rem-dimensions|rem-published/);
    expect(shut).toContain('Imputación');
    const band = html(OperationBand, { view: v, locked: true, compact: false });
    expect(band).not.toMatch(/APLICADA|RECHAZADA|REMEDIATED|data-field="(resultado|evidencia|impacto|explicacion|tratamiento)"/);
  });

  it('gobernanza: diez etapas derivadas de la bitácora y rol que actúa', () => {
    const v = goto(15, 'R06|ACC-01', 10);
    expect(v.steps).toBe(10);
    const life = v.governance?.lifecycle;
    expect(life?.treatment).toBe('REMEDIATED');
    expect(life?.stages.map((s) => s.actor)).toEqual(['analyst', 'engineer', 'engineer', 'steward', 'steward', 'owner', 'steward', 'analyst', 'engineer', 'auditor']);
    expect(goto(15, 'R07|TIM-01', 10).governance?.lifecycle?.stages[5].actor).toBe('business');
    const open = goto(15, 'R08|CON-01', 10).governance?.lifecycle;
    expect(open?.stages[9].done).toBe(false);
    expect(open?.treatment).toBe('UNDER_REVIEW');
    const shut = html(GovernanceView, { view: v, locked: true });
    expect(shut).not.toMatch(/Propietario de datos ·|Auditoría ·|gov-stage-1[^"]*"[^>]*>[^<]*<small/);
    expect(shut).not.toContain('tratamiento REMEDIATED');
    expect(html(GovernanceView, { view: v, locked: false })).toContain('tratamiento REMEDIATED');
    const band = html(OperationBand, { view: v, locked: true, compact: false });
    expect(band).not.toMatch(/data-field="(resultado|evidencia|impacto|explicacion|tratamiento)"/);
  });
});
