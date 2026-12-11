/**
 * Incremento C de Gobernanza de datos: la vista `engine` y el capítulo 1.
 *  - I16: la vista es una proyección de la ejecución congelada; no recalcula.
 *  - Las preguntas siguen el formato (como `dl-c-closure.test.ts`) y los `leaks` son independientes de la puntuación.
 *  - I3: ninguna superficie para quien solicita muestra `evidence.population` ni valores originales de columnas protegidas.
 */
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { LEAK_PATTERNS, SCENARIO_EVENTS, runScenario } from '../src/simulations/data-governance/domain';
import { CHAPTERS, PENDING_CHAPTERS } from '../src/simulations/data-governance/content/chapters';
import { QUESTIONS, ELEMENT_KEYS, concealedKeys, questionsOf, resolveQuestion } from '../src/simulations/data-governance/content/questions';
import { VARIANT_REF, variantOptionLabel } from '../src/simulations/data-governance/content/variants';
import { stepLine } from '../src/simulations/data-governance/content/present';
import { ChapterClosing } from '../src/simulations/data-governance/components/ChapterClosing';
import { NarrativeCard } from '../src/simulations/data-governance/components/NarrativeCard';
import { Explain, History } from '../src/simulations/data-governance/components/SidePanel';
import { EngineBody } from '../src/simulations/data-governance/components/views/EngineView';
import { PHASE_COUNT, engineModel } from '../src/simulations/data-governance/state/model';
import { runExecutions, runFor, scenarioEvents } from '../src/simulations/data-governance/state/run';
import { buildView } from '../src/simulations/data-governance/state/view';
import { DG_MODES } from '../src/simulations/data-governance/links';
import { renderLive, textOf } from './dg-c-render';

const chapter = CHAPTERS.find((c) => c.id === 1)!;
const NONE: ReadonlySet<string> = new Set();
const LOCKED = concealedKeys(chapter.id, true);

/** Todo el texto que un estudiante puede leer en una pregunta (las respuestas y las explicaciones salen aparte). */
const visibleText = (q: (typeof QUESTIONS)[number]) => [q.prompt, q.context, q.demo].join('\n');

describe('módulo', () => {
  it('ofrece tres modos y el capítulo 1; los capítulos con contenido y los pendientes reparten los 16 de la especificación', () => {
    expect(DG_MODES).toEqual(['presentation', 'exploration', 'evaluation']);
    expect(CHAPTERS.map((c) => c.id)).toContain(1);
    // Sin depender de cuántos capítulos hay ya escritos: cada número del 1 al 16 está en un grupo y solo en uno.
    expect([...CHAPTERS.map((c) => c.id), ...PENDING_CHAPTERS.map((c) => c.id)].sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    expect(chapter.variants.length).toBeGreaterThanOrEqual(3);
    expect(chapter.variants.length).toBeLessThanOrEqual(5);
    expect(chapter.terms.core.length).toBeLessThanOrEqual(2);
  });
});

describe('I16: la vista es la ejecución congelada', () => {
  it('runScenario se ejecuta una sola vez por guion y las vistas reciben la misma referencia', () => {
    const a = runFor('ch1');
    const before = runExecutions();
    for (const v of chapter.variants) for (let p = 0; p <= PHASE_COUNT; p++) buildView(chapter.id, v.id, p);
    expect(runFor('ch1')).toBe(a);
    expect(runExecutions()).toBe(before);
    expect(Object.isFrozen(a)).toBe(true);
  });

  it('el modelo de cada variante coincide con la decisión, las obligaciones, lo entregado y la auditoría de la ejecución', () => {
    const run = runFor('ch1');
    for (const v of chapter.variants) {
      const m = buildView(chapter.id, v.id, PHASE_COUNT).model;
      const out = run.requests[v.request];
      expect(m.decision.outcome).toBe(out.decision.outcome);
      expect(m.decision.reasons.map((r) => r.code.split('(')[0])).toEqual(out.decision.reasons.map((r) => r.code));
      expect(m.obligations.map((o) => o.kind)).toEqual(out.decision.obligations.map((o) => o.kind));
      expect(m.policies.map((p) => [p.id, p.status])).toEqual(out.decision.considered.map((c) => [c.ruleId, c.status]));
      expect(m.delivery.delivered).toBe(out.delivered !== null);
      expect(m.delivery.rowCount).toBe(out.delivered?.rows.length ?? 0);
      expect(m.delivery.suppressedGroups).toBe(out.delivered?.suppressedGroups ?? 0);
      const rec = run.audit.records.find((r) => r.requestId === v.request)!;
      expect(m.evidence.hash).toBe(rec.hash);
      expect(m.evidence.seq).toBe(rec.seq);
      expect(m.evidence.id).toBe(`AUD-${String(rec.seq).padStart(3, '0')}`);
    }
  });

  it('la ejecución del guion coincide con ejecutar sus eventos desde cero (determinista)', () => {
    expect(runScenario({ events: scenarioEvents('ch1') }).hash).toBe(runFor('ch1').hash);
  });

  it('M01 es «permitir con obligaciones», M02 y M03 se deniegan, M21 queda indeterminada', () => {
    const by = (id: string) => buildView(1, id, PHASE_COUNT).model;
    expect(by('m01').decision.outcome).toBe('PERMIT+O');
    expect(by('m01').obligations.length).toBeGreaterThan(0);
    expect(by('m02').decision.outcome).toBe('DENY');
    expect(by('m02').targeted).toHaveLength(0);
    expect(by('m03').decision.outcome).toBe('DENY');
    expect(by('m03').targeted.some((p) => p.effect === 'deny')).toBe(true);
    expect(by('m21').targeted.some((p) => p.truth === 'indeterminada')).toBe(true);
  });

  it('las fases reveladas siguen la posición y la conclusión solo aparece al final', () => {
    const v = chapter.variants[0];
    const html = (p: number) => renderLive(createElement(EngineBody, { model: buildView(1, v.id, p).model, position: p, hidden: NONE, reducedMotion: false }));
    expect(html(0)).not.toContain('data-testid="card-decision"');
    expect(html(PHASE_COUNT)).toContain('data-testid="card-decision"');
    expect((html(2).match(/data-state="pending"/g) ?? []).length).toBe(PHASE_COUNT - 2);
    expect(html(PHASE_COUNT)).toContain('data-testid="card-audit-id"');
    const closing = (p: number) => renderLive(createElement(ChapterClosing, { view: buildView(1, v.id, p), hidden: NONE, locked: false }));
    expect(closing(PHASE_COUNT)).toContain('chapter-conclusion');
    expect(closing(PHASE_COUNT - 1)).not.toContain('chapter-conclusion');
  });

  it('cada estado de tres valores se dibuja con glifo y texto, no solo con color', () => {
    const html = renderLive(createElement(EngineBody, { model: buildView(1, 'm21', PHASE_COUNT).model, position: PHASE_COUNT, hidden: NONE, reducedMotion: false }));
    for (const chip of html.match(/<span class="dg-chip[^"]*"[^>]*>.*?<\/span>/g) ?? []) {
      const t = textOf(chip).trim();
      expect(t, chip).toMatch(/^\S+ \S+/);
    }
    expect(textOf(html)).toContain('Indeterminada');
  });
});

describe('las preguntas siguen el formato', () => {
  const qs = questionsOf(1);
  it('tiene de 3 a 5 preguntas con campos completos e identificadores únicos', () => {
    expect(qs.length).toBeGreaterThanOrEqual(3);
    expect(qs.length).toBeLessThanOrEqual(5);
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
    for (const q of qs) {
      for (const f of ['prompt', 'objective', 'context', 'demo', 'answer', 'why'] as const) expect(q[f].trim().length, `${q.id}.${f}`).toBeGreaterThan(10);
      expect(q.misconceptions.length).toBeGreaterThan(0);
      expect(q.evidence.length).toBeGreaterThan(0);
      expect(q.reveals.length).toBeGreaterThan(0);
      expect(q.leaks.length).toBeGreaterThan(0);
    }
  });

  it('evidence y reveals existen en el catálogo de elementos y no se solapan; los cierres siempre se ocultan', () => {
    for (const q of qs) {
      for (const k of [...q.evidence, ...q.reveals]) expect(ELEMENT_KEYS[k], `${q.id}: ${k}`).toBeTruthy();
      expect(q.reveals.filter((k) => q.evidence.includes(k)), q.id).toEqual([]);
      expect(q.reveals).toEqual(expect.arrayContaining(['chapter:conclusion', 'chapter:limitations']));
    }
    expect(LOCKED.has('card:decision')).toBe(true);
    expect(LOCKED.has('request:card')).toBe(false);
    expect(LOCKED.has('request:policies')).toBe(false);
    expect(concealedKeys(1, false).size).toBe(0);
  });

  it('las referencias a variantes se resuelven con el rótulo del selector en cada modo', () => {
    for (const q of qs) {
      for (const m of [q.prompt, q.context, q.demo, q.answer, q.why].join('\n').matchAll(new RegExp(VARIANT_REF.source, 'g'))) expect(chapter.variants.some((v) => v.id === m[1])).toBe(true);
      for (const locked of [false, true]) {
        const r = resolveQuestion(q, locked);
        expect([r.prompt, r.context, r.demo, r.answer, r.why].join('\n')).not.toMatch(/\{\{v:|«\?»/);
      }
    }
    const tags = new Set(chapter.variants.map((v) => variantOptionLabel(chapter, v.id, true)));
    for (const q of qs) for (const m of resolveQuestion(q, true).prompt.matchAll(/«((?:Variante|Caso) [A-Z])»/g)) expect(tags.has(m[1])).toBe(true);
  });

  it('los leaks son fragmentos cortos, independientes de la puntuación, y no aparecen en el texto de su propia pregunta', () => {
    for (const q of qs) {
      for (const leak of q.leaks) {
        expect(leak.length, `${q.id}: ${leak}`).toBeLessThanOrEqual(40);
        expect(leak).not.toMatch(/^\d+([.,]\d+)?$/);
        for (const locked of [false, true]) expect(visibleText(resolveQuestion(q, locked)), `${q.id}: «${leak}» está en el enunciado`).not.toContain(leak);
      }
    }
  });
});

/** Todo lo que un estudiante lee bajo el candado en la variante: tarjeta, fases, narrativa, cierre, explicación, historial y barra de progreso. */
function lockedSurface(variantId: string, position = PHASE_COUNT): string {
  const view = buildView(1, variantId, position);
  return [
    renderLive(createElement(EngineBody, { model: view.model, position, hidden: LOCKED, reducedMotion: true })),
    renderLive(createElement(NarrativeCard, { view, hidden: LOCKED, locked: true })),
    renderLive(createElement(ChapterClosing, { view, hidden: LOCKED, locked: true })),
    renderLive(createElement(Explain, { view, hidden: LOCKED, locked: true })),
    renderLive(createElement(History, { view, hidden: LOCKED })),
  ].map(textOf).join('\n') + '\n' + stepLine(view.model, position, LOCKED);
}

describe('candado de evaluación', () => {
  it('oculta resultado, obligaciones y razones de la solicitud preguntada; la solicitud y la política siguen visibles', () => {
    for (const v of chapter.variants) {
      const html = renderLive(createElement(EngineBody, { model: buildView(1, v.id, PHASE_COUNT).model, position: PHASE_COUNT, hidden: LOCKED, reducedMotion: true }));
      expect(html).not.toContain('data-outcome=');
      expect(html).not.toContain('card-decision');
      expect(html).not.toContain('card-reasons');
      expect(html).not.toContain('card-obligations');
      expect(html).not.toMatch(/Suprimir grupos|Permitir|Denegar/);
      expect(html).not.toContain('data-testid="delivery');
      expect(html).toContain('data-masked="true"');
      expect(html).toContain('data-testid="request-card"');
      expect(html).toContain('data-testid="policies"');
      expect(html).toContain('data-k="subject"');
    }
  });

  it('ningún leak de las preguntas aparece en superficie alguna de ninguna variante, en ninguna posición', () => {
    for (const q of questionsOf(1)) {
      for (const v of chapter.variants) {
        for (let p = 0; p <= PHASE_COUNT; p++) {
          const text = lockedSurface(v.id, p);
          for (const leak of q.leaks) expect(text, `${q.id} · ${v.id} · fase ${p}: «${leak}»`).not.toContain(leak);
        }
      }
    }
  });

  it('la superficie bloqueada no contiene las cifras ni los resultados de la ejecución', () => {
    const m = buildView(1, 'm01', PHASE_COUNT).model;
    const text = lockedSurface('m01');
    for (const row of m.delivery.rows) for (const c of row) if (c.length > 3) expect(text).not.toContain(c);
    expect(text).not.toMatch(/Permitir con obligaciones|Denegar/);
  });
});

describe('I3: nada de lo que recibe quien solicita revela la población ni valores originales', () => {
  const full = runScenario({ events: SCENARIO_EVENTS });
  const ids = full.order.filter((id) => full.requests[id] && full.evidence[id] && full.audit.records.some((r) => r.requestId === id));

  it('el barrido de LEAK_PATTERNS sobre cada solicitud de la ejecución completa no encuentra coincidencias', () => {
    expect(ids.length).toBeGreaterThan(20);
    let swept = 0;
    for (const id of ids) {
      let model;
      try { model = engineModel(full, id); } catch { continue; }
      const view = { ...buildView(1, 'm01', PHASE_COUNT), model };
      for (const hidden of [NONE, LOCKED]) {
        const html = [
          renderLive(createElement(EngineBody, { model, position: PHASE_COUNT, hidden, reducedMotion: true })),
          renderLive(createElement(NarrativeCard, { view, hidden, locked: hidden === LOCKED })),
          renderLive(createElement(History, { view, hidden })),
        ].join('\n') + '\n' + stepLine(model, PHASE_COUNT, hidden) + '\n' + JSON.stringify(model);
        for (const re of LEAK_PATTERNS) expect(html, `${id}: ${re}`).not.toMatch(re);
        swept += 1;
      }
    }
    expect(swept).toBeGreaterThan(40);
  });

  it('el modelo no incorpora la población ni el rastro de la ejecución', () => {
    const json = JSON.stringify(engineModel(full, ids[0]));
    expect(json).not.toContain('population');
    expect(json).not.toContain('"trace"');
  });
});

describe('textos', () => {
  it('declara las políticas como ficticias y no afirma cumplimiento legal ni seguridad real', () => {
    const all = [chapter.intro, ...chapter.limitations, ...chapter.notes].join('\n');
    expect(all).toMatch(/ficticias/);
    expect(all).not.toMatch(/\b(cumple con|certifica|garantiza (el )?cumplimiento|cumplimiento (legal|normativo) (garantizado|asegurado))\b/i);
    const view = buildView(1, 'm01', PHASE_COUNT);
    expect(renderLive(createElement(EngineBody, { model: view.model, position: PHASE_COUNT, hidden: NONE, reducedMotion: false }))).toContain('Políticas ficticias');
    expect(chapter.conclusion(view.facts)).toContain(view.model.evidence.id);
  });
});
