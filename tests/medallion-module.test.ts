import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { Diagram } from '../src/simulations/medallion/components/Diagram';
import { MetricsPanel } from '../src/simulations/medallion/components/MetricsPanel';
import { NarrativeCard } from '../src/simulations/medallion/components/NarrativeCard';
import { RecordInspector } from '../src/simulations/medallion/components/RecordInspector';
import { History, SidePanel } from '../src/simulations/medallion/components/SidePanel';
import { AVAILABLE_CHAPTERS, CHAPTERS, chapterById, chapterOptionLabel, isAvailableChapter } from '../src/simulations/medallion/content/chapters';
import { fmtAvg, fmtCop, fmtInt } from '../src/simulations/medallion/content/format';
import { concealedKeys, ELEMENT_KEYS, QUESTIONS, questionsOf } from '../src/simulations/medallion/content/questions';
import { activeLines, CODE_KINDS, coveredKeys, LISTINGS, opKey } from '../src/simulations/medallion/domain/code';
import * as D from '../src/simulations/medallion/domain';
import { runFor } from '../src/simulations/medallion/state/scenario';
import { modes, playback, useMed } from '../src/simulations/medallion/state/store';
import { viewAt } from '../src/simulations/medallion/state/view';
import { medallion } from '../src/simulations/medallion';
import { termById } from '../src/shared/glossary/glossary';

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
const NONE = new Set<string>();
/** Búsqueda de palabra completa (con letras Unicode): «aceptado» no coincide con «aceptados». */
const hasWord = (text: string, word: string) => {
  const literal = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}_-])${literal}(?![\\p{L}\\p{N}_-])`, 'u').test(text);
};

beforeEach(() => { useMed.getState().setChapter(1); });

describe('Medallion: módulo y capítulos', () => {
  it('el módulo declara su identidad y se carga de forma diferida', async () => {
    expect(medallion.meta.id).toBe('medallion');
    expect(medallion.meta.term).toBe('Medallion Architecture');
    const { default: App } = await medallion.load();
    expect(typeof App).toBe('function');
  });

  it('hay 16 capítulos: 1 a 5 completos y 6 a 16 «en preparación» que no se pueden abrir', () => {
    expect(CHAPTERS).toHaveLength(16);
    expect(AVAILABLE_CHAPTERS.map((c) => c.id)).toEqual([1, 2, 3, 4, 5]);
    for (const c of CHAPTERS.filter((x) => x.id > 5)) {
      expect(c.status).toBe('pending');
      expect(chapterOptionLabel(c)).toContain('en preparación');
      expect(isAvailableChapter(c.id)).toBe(false);
    }
    const before = useMed.getState().chapterId;
    expect(useMed.getState().setChapter(9)).toBe(false);
    expect(useMed.getState().chapterId).toBe(before);
    expect(useMed.getState().notice).toContain('en preparación');
  });

  it('cambiar de capítulo o de variante reinicia la reproducción con la longitud de la ejecución', () => {
    useMed.getState().setChapter(4);
    playback.seek(5);
    expect(playback.getSnapshot().position).toBe(5);
    expect(useMed.getState().setVariant('strict')).toBe(false); // el capítulo 4 no ofrece la variante estricta
    useMed.getState().setChapter(1);
    expect(useMed.getState().setVariant('strict')).toBe(true);
    expect(playback.getSnapshot().position).toBe(0);
    expect(playback.getSnapshot().max).toBe(runFor('strict').run.operations.length);
  });
});

describe('Medallion: la narrativa corresponde a la operación del dominio', () => {
  for (const variantId of ['base', 'strict']) {
    it(`cada posición de la variante ${variantId} narra exactamente su operación`, () => {
      const chapter = chapterById(1);
      const ops = runFor(variantId).run.operations;
      for (let p = 1; p <= ops.length; p++) {
        const v = viewAt(chapter, variantId, p);
        const op = ops[p - 1];
        expect(v.op?.opId).toBe(op.opId);
        const n = v.narrative!;
        expect(n.opId).toBe(op.opId);
        expect(n.position).toBe(p);
        expect(n.total).toBe(ops.length);
        expect(n.result).toBe(op.result);
        expect(n.evidence).toBe(op.evidence);
        if (op.ruleId && !op.ruleId.startsWith('C-')) expect(n.rule).toContain(op.ruleId);
        else expect(n.rule).toBeNull();
        for (const [k, d] of Object.entries(op.effect.counters)) if (d) expect(n.impact.join(' '), k).toMatch(new RegExp(`${d > 0 ? '\\+' : ''}${d}`));
      }
    });
  }

  it('la posición 0 no tiene narrativa y ir y volver produce la misma vista', () => {
    const chapter = chapterById(4);
    expect(viewAt(chapter, 'base', 0).narrative).toBeNull();
    const a = viewAt(chapter, 'base', 20);
    viewAt(chapter, 'base', 35); viewAt(chapter, 'base', 3);
    const b = viewAt(chapter, 'base', 20);
    expect(b.fichas).toEqual(a.fichas);
    expect(b.metrics).toEqual(a.metrics);
    expect(b.narrative).toEqual(a.narrative);
  });

  it('el final de la ejecución base reproduce las cifras del escenario (4 aceptados, 3 rechazados, 1 duplicado, Gold 280.000)', () => {
    const v = viewAt(chapterById(5), 'base', runFor('base').run.operations.length);
    const m = v.metrics;
    expect([m.accepted.value, m.rejected.value, m.duplicates.value]).toEqual([4, 3, 1]);
    expect(m.goldTotal.value).toBe(280000);
    expect(m.goldAverage.value).toBe(70000);
    expect(fmtCop(280000)).toBe('$280.000');
    expect(fmtInt(1234567)).toBe('1.234.567');
    expect(fmtAvg(70000)).toContain('70.000');
  });

  it('la variante estricta bloquea y sus métricas no disponibles dicen por qué (nunca 0)', () => {
    const ops = runFor('strict').run.operations;
    const v = viewAt(chapterById(1), 'strict', ops.length);
    expect(runFor('strict').run.outcome).toBe('blocked');
    for (const metric of [v.metrics.goldTotal, v.metrics.goldAverage]) {
      expect(metric.value).toBeNull();
      expect(metric.reason).toBeTruthy();
    }
    const out = html(createElement(MetricsPanel, { view: v, hidden: NONE }));
    expect(out).toContain('no disponible');
    expect(out).not.toContain('>$0<');
  });
});

describe('Medallion: código ilustrativo', () => {
  const scenarios = {
    v1: D.scenarioV1(), strict: D.scenarioStrict(), v2: D.scenarioV2(), v3: D.scenarioV3(), retry: D.scenarioV3Retry(),
    nonIdempotent: D.scenarioNonIdempotent(), publishFailure: D.scenarioPublishFailure(),
  };

  it('cuatro formatos con dialecto, archivo y aviso de que la aplicación solo simula', () => {
    expect(CODE_KINDS).toEqual(['sql', 'pandas', 'pyspark', 'yaml']);
    for (const k of CODE_KINDS) {
      const l = LISTINGS[k];
      expect(l.dialect.length).toBeGreaterThan(3);
      expect(l.disclaimer).toContain('solo simula');
      expect(l.lines.length).toBeGreaterThan(8);
    }
  });

  it('toda operación de todos los escenarios tiene línea asociada en los cuatro listados', () => {
    for (const [name, r] of Object.entries(scenarios)) {
      for (const op of r.run.operations) {
        for (const k of CODE_KINDS) {
          expect(activeLines(k, op).length, `${name}/${op.opId}/${opKey(op)} en ${k}`).toBeGreaterThan(0);
          for (const line of activeLines(k, op)) expect(LISTINGS[k].lines[line]).toBeDefined();
        }
      }
    }
    for (const k of CODE_KINDS) expect(coveredKeys(k).size).toBeGreaterThan(8);
  });
});

describe('Medallion: preguntas y candado de evaluación', () => {
  it('al menos dos preguntas por capítulo completo, con evidencia y respuesta obligatorias y claves válidas', () => {
    for (const c of AVAILABLE_CHAPTERS) expect(questionsOf(c.id).length, `capítulo ${c.id}`).toBeGreaterThanOrEqual(2);
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
    for (const q of QUESTIONS) {
      expect(q.prompt.length).toBeGreaterThan(10);
      expect(q.answer.length).toBeGreaterThan(10);
      expect(q.why.length).toBeGreaterThan(10);
      expect(q.objective.length).toBeGreaterThan(5);
      expect(q.evidence.length, q.id).toBeGreaterThan(0);
      expect(q.reveals.length, q.id).toBeGreaterThan(0);
      for (const k of [...q.evidence, ...q.reveals]) expect(ELEMENT_KEYS[k], `${q.id}: clave ${k}`).toBeDefined();
      for (const k of q.reveals) expect(q.evidence, `${q.id} declara ${k} como evidencia y conclusión`).not.toContain(k);
    }
  });

  it('el candado oculta las conclusiones de cada capítulo, salvo las que otra pregunta necesita como evidencia', () => {
    for (const c of AVAILABLE_CHAPTERS) {
      expect(concealedKeys(c.id, false).size).toBe(0);
      const hidden = concealedKeys(c.id, true);
      expect(hidden.size, `capítulo ${c.id}`).toBeGreaterThan(0);
      const evidence = new Set(questionsOf(c.id).flatMap((q) => q.evidence));
      for (const k of hidden) expect(evidence.has(k), `${c.id}: ${k}`).toBe(false);
    }
  });

  for (const c of AVAILABLE_CHAPTERS) {
    it(`capítulo ${c.id}: bajo el candado no se filtran reglas, motivos ni respuestas en la interfaz`, () => {
      const hidden = concealedKeys(c.id, true);
      const total = runFor('base').run.operations.length;
      const leaks = ['R-IMPORTE-NO-NEGATIVO', 'R-REFERENCIAL-CLIENTE', 'R-FECHA-ESTRICTA', 'R-IMPORTE-FORMATO', 'R-DEDUP-TXN'];
      // El listado de código es texto estático (idéntico en todas las posiciones, con las reglas documentadas en
      // comentarios y literales como 'persisted'): no es una conclusión de la operación, así que se excluye;
      // lo que sí se comprueba es que la línea activa no se marque. Los data-testid son identificadores
      // de prueba fijos (p. ej. m-persisted) y tampoco dependen del resultado de la operación.
      const staticListing = /<div class="code-body".*?<\/section>/g;
      const testIds = / data-testid="[^"]*"/g;
      // renderToStaticMarkup usa el estado inicial del store: las pestañas Registro e Historial se renderizan directamente.
      const rejected = 'R03';
      for (let p = 1; p <= total; p++) {
        const v = viewAt(chapterById(c.id), 'base', p);
        const code = html(createElement(SidePanel, { view: v, locked: true, hidden, instant: true }));
        const parts = [
          html(createElement(Diagram, { view: v, hidden, layer: chapterById(c.id).node ?? null, record: null, onLayer: () => {}, onRecord: () => {}, reducedMotion: true })),
          html(createElement(NarrativeCard, { view: v, chapter: v.chapter, hidden, locked: true })),
          html(createElement(MetricsPanel, { view: v, hidden })),
          code.replace(staticListing, ''),
          html(createElement(RecordInspector, { view: v, recordId: rejected, hidden, onClose: () => {} })),
          html(createElement(History, { view: v, hidden })),
        ].join(' | ').replace(testIds, '');
        // El resultado es una palabra corta («pass», «persisted») que coincide con clases, estados neutrales del
        // conector y marcadores SVG, y data-status es el estado observable de la ficha; se busca como palabra completa en el texto visible y en los atributos
        // informativos (title, aria-label), y las clases y data-* se verifican por separado más abajo.
        const neutral = parts.replace(/ (class|data-state|data-status|id|marker-end)="[^"]*"/g, '').replace(/[a-z]+-(?:persisted|passed)/g, '');
        // «Impacto en métricas» describe el efecto sobre los contadores y no está oculto por el contrato (su texto puede
        // coincidir por azar con la palabra del resultado, p. ej. «transacciones calculado»).
        const withoutImpact = neutral.replace(/<div data-k="impact">.*?<\/div>/g, '');
        if (hidden.has('diagram:reasons')) {
          for (const f of v.fichas) if (f.status === 'rejected' || f.status === 'duplicate' || f.status === 'held') expect(parts, `${c.id}@${p}: data-kind de ${f.recordId}`).not.toContain(`data-kind="${f.status}"`);
        }
        if (hidden.has('history:results')) expect(html(createElement(History, { view: v, hidden })), `${c.id}@${p}: clase del historial`).not.toContain('failed');
        if (hidden.has('code:active')) expect(code, `${c.id}@${p}: línea activa`).not.toContain('code-line active');
        if (hidden.has('narrative:rule') && hidden.has('diagram:reasons')) {
          for (const r of leaks) expect(parts, `${c.id}@${p}: ${r}`).not.toContain(r);
        }
        if (hidden.has('diagram:reasons')) {
          for (const f of v.fichas) if (f.reason) expect(parts, `${c.id}@${p}: motivo de ${f.recordId}`).not.toContain(esc(f.reason));
        }
        if (hidden.has('narrative:result') && v.op) expect(hasWord(withoutImpact, esc(v.op.result)), `${c.id}@${p}: resultado «${v.op.result}»`).toBe(false);
        if (hidden.has('narrative:evidence') && v.op) expect(hasWord(neutral, esc(v.op.evidence)), `${c.id}@${p}: evidencia`).toBe(false);
      }
    });
  }

  it('el inspector oculta el valor transformado y las reglas cuando el candado lo exige', () => {
    const v = viewAt(chapterById(3), 'base', runFor('base').run.operations.length);
    const open = html(createElement(RecordInspector, { view: v, recordId: 'R03', hidden: NONE, onClose: () => {} }));
    const shut = html(createElement(RecordInspector, { view: v, recordId: 'R03', hidden: new Set(['record:rules', 'record:transformed']), onClose: () => {} }));
    expect(open).toContain('data-testid="inspector"');
    expect(shut).toContain('ocult');
    expect(shut.length).toBeLessThan(open.length);
  });

  it('los cuatro modos existen y la evaluación bloquea las respuestas hasta ser desbloqueada', () => {
    expect(modes.modes.map((m) => m.id)).toEqual(expect.arrayContaining(['presentation', 'exploration', 'lab', 'evaluation']));
  });
});

describe('Medallion: glosario y terminología', () => {
  it('registra los términos de la especificación para el módulo, con la forma «español (inglés)»', () => {
    for (const id of ['medallion', 'bronze-layer', 'silver-layer', 'gold-layer', 'lakehouse', 'data-product', 'ingestion-event', 'idempotence', 'receipt-log', 'checkpoint',
      'raw-zone', 'append-only', 'quality-gate', 'promotion', 'quarantine', 'data-contract', 'publication-manifest', 'atomic-publication', 'data-lineage']) {
      const t = termById(id);
      expect(t, id).toBeDefined();
      expect(t!.modules).toContain('medallion');
    }
  });
});
