/**
 * Pruebas del Incremento D, agente D2: capítulos 7 a 11 (contenido, candado, I3, I16) y glosario.
 * Las vistas con modelo propio (comparador, ciclo de vida, autorizaciones, contrato) se prueban en `dg-d2-views.test.ts`.
 */
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { LEAK_PATTERNS } from '../src/simulations/data-governance/domain';
import { CHAPTERS } from '../src/simulations/data-governance/content/chapters';
import { QUESTIONS, ELEMENT_KEYS, concealedKeys, questionsOf } from '../src/simulations/data-governance/content/questions';
import { stepLine } from '../src/simulations/data-governance/content/present';
import { FICTITIOUS_LIMIT, SYNTHETIC_LIMIT } from '../src/simulations/data-governance/content/chapters/common';
import { ChapterClosing } from '../src/simulations/data-governance/components/ChapterClosing';
import { NarrativeCard } from '../src/simulations/data-governance/components/NarrativeCard';
import { Explain, History } from '../src/simulations/data-governance/components/SidePanel';
import { EngineBody } from '../src/simulations/data-governance/components/views/EngineView';
import { LifecycleView } from '../src/simulations/data-governance/components/views/LifecycleView';
import { GrantsView } from '../src/simulations/data-governance/components/views/GrantsView';
import { ContractView } from '../src/simulations/data-governance/components/views/ContractView';
import { ComparatorView } from '../src/simulations/data-governance/components/views/ComparatorView';
import { PHASE_COUNT } from '../src/simulations/data-governance/state/model';
import { buildView, type DgView } from '../src/simulations/data-governance/state/view';
import { termById } from '../src/shared/glossary/glossary';
import { DG_C7_TERMS } from '../src/shared/glossary/dg/ch07';
import { DG_C8_TERMS } from '../src/shared/glossary/dg/ch08';
import { DG_C9_TERMS } from '../src/shared/glossary/dg/ch09';
import { DG_C10_TERMS } from '../src/shared/glossary/dg/ch10';
import { DG_C11_TERMS } from '../src/shared/glossary/dg/ch11';
import { renderLive, textOf } from './dg-c-render';

const IDS = [7, 8, 9, 10, 11] as const;
const NONE: ReadonlySet<string> = new Set();
const GLOSSARIES = [DG_C7_TERMS, DG_C8_TERMS, DG_C9_TERMS, DG_C10_TERMS, DG_C11_TERMS];
const mod = (id: number) => CHAPTERS.find((c) => c.id === id)!;

type ViewComponent = typeof LifecycleView;
const SIDE: Readonly<Record<string, ViewComponent>> = { lifecycle: LifecycleView, grants: GrantsView, contract: ContractView };

/** Superficies de cada vista del capítulo, bajo el candado o sin él. Excluye el comparador, que es la superficie con originales. */
function surfaces(chapterId: number, variantId: string, position: number, hidden: ReadonlySet<string>, locked: boolean): string {
  const view: DgView = buildView(chapterId, variantId, position);
  const props = { view, hidden, locked, reducedMotion: true };
  const parts = [
    renderLive(createElement(EngineBody, { model: view.model, position, hidden, reducedMotion: true })),
    renderLive(createElement(NarrativeCard, { view, hidden, locked })),
    renderLive(createElement(ChapterClosing, { view, hidden, locked })),
    renderLive(createElement(Explain, { view, hidden, locked })),
    renderLive(createElement(History, { view, hidden })),
  ];
  for (const stage of mod(chapterId).stages) if (SIDE[stage]) parts.push(renderLive(createElement(SIDE[stage], props)));
  return parts.map(textOf).join('\n') + '\n' + stepLine(view.model, position, hidden);
}

describe.each(IDS)('capítulo %i: contenido', (id) => {
  const m = mod(id);
  const ch = m;
  const qs = questionsOf(id);

  it('está registrado, con guion propio y variantes que ejecutan su guion', () => {
    expect(m).toBeDefined();
    expect(ch.variants.length).toBeGreaterThanOrEqual(3);
    expect(ch.variants.length).toBeLessThanOrEqual(5);
    for (const v of ch.variants) {
      expect(v.scenario).toBe(`ch${id}`);
      expect(v.note.length, v.id).toBeGreaterThan(40);
      expect(() => buildView(id, v.id, PHASE_COUNT), v.id).not.toThrow();
    }
  });

  it('tiene de 3 a 5 preguntas con evidencia, revelaciones y fugas cortas, no numéricas y fuera del enunciado', () => {
    expect(qs.length).toBeGreaterThanOrEqual(3);
    expect(qs.length).toBeLessThanOrEqual(5);
    for (const q of qs) {
      expect(q.evidence.length, q.id).toBeGreaterThan(0);
      expect(q.reveals.length, q.id).toBeGreaterThan(0);
      expect(q.leaks.length, q.id).toBeGreaterThan(0);
      const visible = [q.prompt, q.context, q.demo].join('\n');
      for (const k of [...q.evidence, ...q.reveals]) expect(ELEMENT_KEYS[k], `${q.id}: clave ${k}`).toBeDefined();
      for (const leak of q.leaks) {
        expect(leak.length, `${q.id}: «${leak}»`).toBeLessThanOrEqual(40);
        expect(/^[\d\s.,%-]+$/.test(leak), `${q.id}: «${leak}» es numérica`).toBe(false);
        expect(visible, `${q.id}: «${leak}» aparece en el enunciado`).not.toContain(leak);
      }
    }
  });

  it('declara las políticas como ficticias, los datos como sintéticos y no afirma cumplimiento legal', () => {
    expect(ch.limitations).toContain(FICTITIOUS_LIMIT);
    expect(ch.limitations).toContain(SYNTHETIC_LIMIT);
    const all = [ch.intro, ...ch.limitations, ...ch.notes].join('\n');
    expect(all).toMatch(/ficticias/);
    expect(all).not.toMatch(/\b(cumple con|certifica|garantiza (el )?cumplimiento|cumplimiento (legal|normativo) (garantizado|asegurado))\b/i);
  });

  it('destaca como máximo dos conceptos núcleo y todos existen en el glosario', () => {
    expect(ch.terms.core.length).toBeLessThanOrEqual(2);
    for (const t of [...ch.terms.core, ...ch.terms.support]) expect(termById(t), t).toBeDefined();
  });

  it('la conclusión sale del modelo y es distinta en cada variante', () => {
    const texts = ch.variants.map((v) => ch.conclusion(buildView(id, v.id, PHASE_COUNT).facts));
    for (const t of texts) expect(t.length).toBeGreaterThan(40);
    expect(new Set(texts).size).toBe(texts.length);
  });
});

describe('capítulo 9: no presenta el enmascaramiento como anonimización ni el umbral k como suficiente', () => {
  it('lo dice en la introducción, en las conclusiones y en el glosario', () => {
    const ch = mod(9);
    expect(ch.intro).toMatch(/no es anonimiz|ni el enmascaramiento ni el seudónimo|no enseña una técnica salvadora/i);
    const texts = ch.variants.map((v) => ch.conclusion(buildView(9, v.id, PHASE_COUNT).facts)).join('\n');
    expect(texts).toMatch(/no (es|vuelve)[^.]*anónim|no es anonimizar|no basta/);
    expect(texts).not.toMatch(/anonimiza(do|da) (el|la|los|las)|es anónim[oa]\b(?! de verdad)/);
    expect(DG_C9_TERMS.find((t) => t.id === 'k-anonymity')!.note).toMatch(/no basta/i);
  });
});

describe('glosario D2', () => {
  it('los términos son de este simulador, con ids y títulos en inglés únicos', () => {
    const all = GLOSSARIES.flat();
    expect(all.length).toBeGreaterThanOrEqual(10);
    for (const t of all) {
      expect(t.modules).toEqual(['data-governance']);
      expect(t.definition.length, t.id).toBeGreaterThan(30);
      expect(termById(t.id), t.id).toBeDefined();
    }
    expect(new Set(all.map((t) => t.id)).size).toBe(all.length);
    expect(new Set(all.map((t) => t.en)).size).toBe(all.length);
  });
});

describe('candado de evaluación (capítulos 7 a 11)', () => {
  it('el candado oculta los resultados de cada capítulo y deja la evidencia', () => {
    for (const id of IDS) {
      const locked = concealedKeys(id, true);
      expect(locked.has('card:decision'), `ch${id}`).toBe(true);
      expect(locked.has('request:card'), `ch${id}`).toBe(false);
      expect(concealedKeys(id, false).size).toBe(0);
    }
    expect(concealedKeys(10, true).has('lifecycle:detector')).toBe(true);
    expect(concealedKeys(10, true).has('lifecycle:hold')).toBe(false);
    expect(concealedKeys(11, true).has('contract:verdict')).toBe(true);
    expect(concealedKeys(11, true).has('contract:terms')).toBe(false);
    expect(concealedKeys(7, true).has('grants:evaluations')).toBe(true);
  });

  it('ningún leak de las preguntas aparece en superficie alguna, de ninguna variante, en ninguna fase', () => {
    for (const id of IDS) {
      const hidden = concealedKeys(id, true);
      const qs = questionsOf(id);
      for (const v of mod(id).variants) {
        for (let p = 0; p <= PHASE_COUNT; p++) {
          const text = surfaces(id, v.id, p, hidden, true);
          for (const q of qs) for (const leak of q.leaks) expect(text, `${q.id} · ${v.id} · fase ${p}: «${leak}»`).not.toContain(leak);
        }
      }
    }
  });

  it('el comparador se oculta por completo bajo el candado y no deja valores originales', () => {
    for (const id of [7, 8, 9]) {
      for (const v of mod(id).variants) {
        const view = buildView(id, v.id, PHASE_COUNT);
        const html = renderLive(createElement(ComparatorView, { view, hidden: concealedKeys(id, true), locked: true, reducedMotion: true }));
        expect(html, `${id}/${v.id}`).toContain('data-hidden="true"');
        expect(html).not.toContain('data-testid="comparator-cells"');
        expect(html).not.toContain('data-testid="comparator-groups"');
        expect(html).not.toContain('class="dg-o"');
        expect(html).toContain('data-masked="true"');
      }
    }
  });
});

describe('I3: lo que ve quien solicita no revela la población, y el comparador es la única superficie con originales', () => {
  it('el barrido de LEAK_PATTERNS no encuentra coincidencias en ninguna vista del solicitante, con o sin candado', () => {
    let swept = 0;
    for (const id of IDS) {
      for (const v of mod(id).variants) {
        for (const [hidden, locked] of [[NONE, false], [concealedKeys(id, true), true]] as const) {
          const text = surfaces(id, v.id, PHASE_COUNT, hidden, locked);
          for (const re of LEAK_PATTERNS) expect(text, `ch${id}/${v.id}${locked ? ' (candado)' : ''}: ${re}`).not.toMatch(re);
          swept += 1;
        }
      }
    }
    expect(swept).toBeGreaterThan(40);
  });

  it('el comparador sin candado se rotula como vista del gobierno del dato y es el que muestra los originales', () => {
    const view = buildView(9, 'm05', PHASE_COUNT);
    const html = renderLive(createElement(ComparatorView, { view, hidden: NONE, locked: false, reducedMotion: true }));
    expect(textOf(html)).toContain('Vista del gobierno del dato');
    expect(html).toContain('data-testid="comparator-cells"');
    expect(html).toContain('class="dg-o"');
    const requester = surfaces(9, 'm05', PHASE_COUNT, NONE, false);
    expect(requester).not.toContain('Vista del gobierno del dato');
  });

  it('las vistas de ciclo de vida, autorizaciones y contrato no usan la población', () => {
    for (const [id, vid] of [[10, 'm14'], [7, 'm13a'], [11, 'finalidad-violada']] as const) {
      const text = surfaces(id, vid, PHASE_COUNT, NONE, false);
      expect(text).not.toContain('population');
    }
  });
});

describe('todas las preguntas del simulador mantienen una forma coherente', () => {
  it('hay preguntas de los capítulos 7 a 11 en el banco', () => {
    for (const id of IDS) expect(QUESTIONS.some((q) => q.chapter === id), `ch${id}`).toBe(true);
  });
});
