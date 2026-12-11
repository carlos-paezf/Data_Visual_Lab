/**
 * Incremento D · D4: capítulo 16 y vista `lab`. Formato de las preguntas, candado, barrido de fugas e I16.
 */
import { createElement, type ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { LEAK_PATTERNS } from '../src/simulations/data-governance/domain';
import { CHAPTERS } from '../src/simulations/data-governance/content/chapters';
import { CH16_SCRIPT } from '../src/simulations/data-governance/content/chapters/ch16';
import { ELEMENT_KEYS, QUESTIONS, concealedKeys, questionsOf, resolveQuestion } from '../src/simulations/data-governance/content/questions';
import { variantOptionLabel } from '../src/simulations/data-governance/content/variants';
import { stepLine } from '../src/simulations/data-governance/content/present';
import { ChapterClosing } from '../src/simulations/data-governance/components/ChapterClosing';
import { NarrativeCard } from '../src/simulations/data-governance/components/NarrativeCard';
import { Explain, History } from '../src/simulations/data-governance/components/SidePanel';
import { LabView } from '../src/simulations/data-governance/components/views/LabView';
import { PHASE_COUNT } from '../src/simulations/data-governance/state/model';
import { useLab, resetLab } from '../src/simulations/data-governance/state/labStore';
import { runExecutions, runFor } from '../src/simulations/data-governance/state/run';
import { buildView } from '../src/simulations/data-governance/state/view';
import { renderLive, textOf } from './dg-c-render';

const chapter = CHAPTERS.find((c) => c.id === 16)!;
const NONE: ReadonlySet<string> = new Set();
const LOCKED = concealedKeys(16, true);
const qs = questionsOf(16);

/** Renderiza con el estado vigente de `useLab` y el de `useDg` (renderToStaticMarkup lee el estado inicial). */
function renderWithLab(el: ReactElement): string {
  const initial = useLab.getInitialState() as unknown as Record<string, unknown>;
  const saved = { ...initial };
  Object.assign(initial, useLab.getState());
  try { return renderLive(el); } finally { for (const k of Object.keys(initial)) delete initial[k]; Object.assign(initial, saved); }
}

const lab = (variant: string, hidden: ReadonlySet<string>, position = PHASE_COUNT) => {
  const view = buildView(16, variant, position);
  return renderWithLab(createElement(LabView, { view, hidden, locked: hidden === LOCKED, reducedMotion: true }));
};

describe('capítulo 16', () => {
  it('está registrado, con doce casos neutros y la etiqueta «Caso»', () => {
    expect(chapter.title).toBe('Laboratorio experimental');
    expect(chapter.variants).toHaveLength(12);
    expect(chapter.variantNoun).toBe('Caso');
    expect(chapter.terms.core.length).toBeLessThanOrEqual(2);
    expect(chapter.stages).toContain('lab');
    expect(variantOptionLabel(chapter, 'c', true)).toBe('Caso C');
    for (const v of chapter.variants) expect(variantOptionLabel(chapter, v.id, true)).not.toMatch(/M\d\d/);
  });
  it('I16: el guion se ejecuta una sola vez y las vistas reciben la misma referencia', () => {
    const a = runFor('ch16');
    const before = runExecutions();
    for (const v of chapter.variants) for (let p = 0; p <= PHASE_COUNT; p++) buildView(16, v.id, p);
    expect(runFor('ch16')).toBe(a);
    expect(runExecutions()).toBe(before);
    expect(CH16_SCRIPT.cases).toHaveLength(12);
  });
  it('cada variante muestra la solicitud de su caso', () => {
    for (const v of chapter.variants) expect(buildView(16, v.id, PHASE_COUNT).model.requestId).toBe(v.request);
  });
});

describe('preguntas del capítulo 16', () => {
  it('son de 3 a 5, con campos completos y cifras que salen de la ejecución', () => {
    expect(qs.length).toBeGreaterThanOrEqual(3);
    expect(qs.length).toBeLessThanOrEqual(5);
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
    for (const q of qs) {
      for (const f of ['prompt', 'objective', 'context', 'demo', 'answer', 'why'] as const) expect(q[f].trim().length, `${q.id}.${f}`).toBeGreaterThan(10);
      expect(q.misconceptions.length).toBeGreaterThan(0);
      expect(q.leaks.length).toBeGreaterThan(0);
      for (const k of [...q.evidence, ...q.reveals]) expect(ELEMENT_KEYS[k], `${q.id}: ${k}`).toBeTruthy();
      expect(q.reveals.filter((k) => q.evidence.includes(k)), q.id).toEqual([]);
      expect(q.reveals).toEqual(expect.arrayContaining(['chapter:conclusion', 'chapter:limitations']));
      expect(q.answer).not.toMatch(/\{\{|undefined|NaN/);
    }
  });
  it('los leaks son cortos, no numéricos y no están en el enunciado', () => {
    for (const q of qs) for (const leak of q.leaks) {
      expect(leak.length).toBeLessThanOrEqual(40);
      expect(leak).not.toMatch(/^\d+([.,]\d+)?$/);
      for (const locked of [false, true]) expect([resolveQuestion(q, locked).prompt, q.context, q.demo].join('\n')).not.toContain(leak);
    }
  });
});

describe('candado de evaluación', () => {
  const surfaces = (variant: string, position: number): string => {
    const view = buildView(16, variant, position);
    return [
      lab(variant, LOCKED, position),
      renderLive(createElement(NarrativeCard, { view, hidden: LOCKED, locked: true })),
      renderLive(createElement(ChapterClosing, { view, hidden: LOCKED, locked: true })),
      renderLive(createElement(Explain, { view, hidden: LOCKED, locked: true })),
      renderLive(createElement(History, { view, hidden: LOCKED })),
    ].map(textOf).join('\n') + '\n' + stepLine(view.model, position, LOCKED);
  };
  const exercise = () => {
    resetLab();
    const s = useLab.getState();
    for (const v of chapter.variants) s.predict(v.request, { outcome: 'DENY', principal: 'default-deny', kinds: [] });
    s.patch({ contrasted: Object.fromEntries(chapter.variants.map((v) => [v.request, true as const])), queueRan: true, exceptionRan: true, attackRan: true, committeeRan: true, auditChecked: { 'expediente-1': true } });
  };

  it('oculta el veredicto, el motor y el oráculo, y los resultados de las cinco actividades y del lote', () => {
    exercise();
    for (const tab of ['casos', 'actividades', 'lote'] as const) {
      for (const act of ['cola', 'excepcion', 'atacante', 'comite', 'auditor'] as const) {
        useLab.getState().patch({ tab, activity: act, auditChoices: { 'expediente-1': 'none' } });
        const html = lab('a', LOCKED);
        expect(html).not.toMatch(/data-agree=|data-testid="queue-score"|data-testid="attack-v1"|data-testid="committee-score"|data-testid="audit-verdict"|data-testid="exception-state"/);
      }
    }
    useLab.getState().patch({ tab: 'casos' });
    const html = lab('a', LOCKED);
    expect(html).toContain('data-masked="true"');
    expect(html).not.toContain('data-testid="lab-score"');
    expect(html).not.toContain('data-testid="lab-agree"');
    expect(html).toContain('data-testid="request-card"');
    resetLab();
  });

  it('sin candado se ve el contraste con el oráculo', () => {
    exercise();
    useLab.getState().patch({ tab: 'casos' });
    const html = lab('a', NONE);
    expect(html).toContain('data-testid="lab-contrast"');
    expect(html).toContain('data-testid="lab-score"');
    resetLab();
  });

  it('ningún leak de las preguntas aparece bajo el candado, en ninguna pestaña, variante ni posición', () => {
    exercise();
    for (const tab of ['casos', 'actividades', 'lote'] as const) {
      useLab.getState().patch({ tab });
      for (const q of qs) for (const v of chapter.variants) for (const p of [0, 3, PHASE_COUNT]) {
        const text = surfaces(v.id, p);
        for (const leak of q.leaks) expect(text, `${q.id} · ${v.id} · ${tab} · fase ${p}: «${leak}»`).not.toContain(leak);
      }
    }
    resetLab();
  });

  it('la superficie bloqueada no nombra la solicitud de la matriz ni los códigos del motor', () => {
    exercise();
    for (const v of chapter.variants) {
      const text = surfaces(v.id, PHASE_COUNT);
      expect(text).not.toMatch(/\bPERMIT\+?O?\b|\bDENY\b|default-deny|rule-deny/);
    }
    resetLab();
  });
});

describe('barrido de fugas (I3)', () => {
  it('ninguna pestaña, con o sin candado, contiene identificadores ni valores originales', () => {
    resetLab();
    const s = useLab.getState();
    for (const v of chapter.variants) s.predict(v.request, { outcome: 'PERMIT+O', principal: 'rule-permit', kinds: ['suppress-small-groups'] });
    s.patch({ contrasted: Object.fromEntries(chapter.variants.map((v) => [v.request, true as const])), queueRan: true, exceptionRan: true, attackRan: true, committeeRan: true });
    for (const tab of ['casos', 'actividades', 'lote'] as const) {
      s.patch({ tab });
      for (const v of chapter.variants) for (const hidden of [NONE, LOCKED]) {
        const html = lab(v.id, hidden);
        for (const re of LEAK_PATTERNS) expect(html, `${v.id} · ${tab}: ${re}`).not.toMatch(re);
      }
    }
    resetLab();
  });
});

describe('textos', () => {
  it('declara las políticas como ficticias y los datos como sintéticos, sin afirmar cumplimiento', () => {
    const all = [chapter.intro, ...chapter.limitations, ...chapter.notes].join('\n');
    expect(all).toMatch(/ficticias/);
    expect(all).toMatch(/sintéticos/);
    expect(all).not.toMatch(/\b(cumple con|certifica|garantiza (el )?cumplimiento)\b/i);
    resetLab();
    expect(textOf(lab('a', NONE))).toMatch(/ficticias/);
  });
  it('la conclusión sale de la ejecución y menciona la coincidencia con el oráculo', () => {
    for (const v of chapter.variants) {
      const view = buildView(16, v.id, PHASE_COUNT);
      const c = chapter.conclusion(view.facts);
      expect(c).toContain(view.model.request.id);
      expect(c).toMatch(/coinciden|difieren/);
    }
  });
});
