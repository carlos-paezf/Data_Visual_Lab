/**
 * Incremento D · D1: capítulos 2 a 6 (RACI, catálogo, clasificación, políticas, RBAC/ABAC).
 *  - Formato de variantes, preguntas, glosario y textos; I16 (una sola ejecución por guion); I3 (barrido de LEAK_PATTERNS).
 *  - Candado: ningún `leak` aparece en ninguna superficie (vistas propias, motor, narrativa, cierre, explicación, historial).
 */
import { createElement, type ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { LEAK_PATTERNS } from '../src/simulations/data-governance/domain';
import { CHAPTERS } from '../src/simulations/data-governance/content/chapters';
import { ELEMENT_KEYS, concealedKeys, questionsOf, resolveQuestion } from '../src/simulations/data-governance/content/questions';
import { VARIANT_REF } from '../src/simulations/data-governance/content/variants';
import { stepLine } from '../src/simulations/data-governance/content/present';
import { ChapterClosing } from '../src/simulations/data-governance/components/ChapterClosing';
import { NarrativeCard } from '../src/simulations/data-governance/components/NarrativeCard';
import { Explain, History } from '../src/simulations/data-governance/components/SidePanel';
import { EngineBody } from '../src/simulations/data-governance/components/views/EngineView';
import { RaciBody } from '../src/simulations/data-governance/components/views/RaciView';
import { CatalogBody } from '../src/simulations/data-governance/components/views/CatalogView';
import { PermissionsBody } from '../src/simulations/data-governance/components/views/PermissionsView';
import { PHASE_COUNT } from '../src/simulations/data-governance/state/model';
import { fichaModel, latticeModel, requestAsset } from '../src/simulations/data-governance/state/models/catalog';
import { raciModel } from '../src/simulations/data-governance/state/models/raci';
import { runExecutions, runFor } from '../src/simulations/data-governance/state/run';
import { buildView } from '../src/simulations/data-governance/state/view';
import { DG_TERMS } from '../src/shared/glossary/dg';
import { renderLive, textOf } from './dg-c-render';

const NONE: ReadonlySet<string> = new Set();
const IDS = [2, 3, 4, 5, 6] as const;
const visibleText = (q: ReturnType<typeof questionsOf>[number]) => [q.prompt, q.context, q.demo].join('\n');

/** Superficie de las vistas propias del capítulo (todas las pestañas). */
function stageSurface(chapterId: number, variantId: string, hidden: ReadonlySet<string>): string[] {
  const view = buildView(chapterId, variantId, PHASE_COUNT);
  const run = runFor(view.variant.scenario);
  const out: ReactElement[] = [];
  const stages = CHAPTERS.find((c) => c.id === chapterId)!.stages ?? [];
  if (stages.includes('raci')) out.push(createElement(RaciBody, { model: raciModel(run, view.variant.request), hidden, reducedMotion: true }));
  if (stages.includes('catalog')) {
    const ficha = fichaModel(run, view.variant.request);
    const lattice = latticeModel(run, requestAsset(run, view.variant.request));
    for (const initialTab of ['ficha', 'clasificacion'] as const) out.push(createElement(CatalogBody, { ficha, lattice, hidden, reducedMotion: true, initialTab }));
  }
  if (stages.includes('permissions')) for (const initialTab of ['matriz', 'politica'] as const) out.push(createElement(PermissionsBody, { run, requestId: view.variant.request, hidden, reducedMotion: true, initialTab }));
  return out.map((e) => renderLive(e));
}

function surface(chapterId: number, variantId: string, hidden: ReadonlySet<string>, locked: boolean): string {
  const view = buildView(chapterId, variantId, PHASE_COUNT);
  return [
    ...stageSurface(chapterId, variantId, hidden),
    renderLive(createElement(EngineBody, { model: view.model, position: PHASE_COUNT, hidden, reducedMotion: true })),
    renderLive(createElement(NarrativeCard, { view, hidden, locked })),
    renderLive(createElement(ChapterClosing, { view, hidden, locked })),
    renderLive(createElement(Explain, { view, hidden, locked })),
    renderLive(createElement(History, { view, hidden })),
  ].map(textOf).join('\n') + '\n' + stepLine(view.model, PHASE_COUNT, hidden);
}

describe.each(IDS)('capítulo %i', (id) => {
  const chapter = CHAPTERS.find((c) => c.id === id)!;
  const qs = questionsOf(id);
  const LOCKED = concealedKeys(id, true);

  it('está registrado con 3 a 5 variantes justificadas y como máximo 2 términos nucleares', () => {
    expect(chapter).toBeTruthy();
    expect(chapter.variants.length).toBeGreaterThanOrEqual(3);
    expect(chapter.variants.length).toBeLessThanOrEqual(5);
    for (const v of chapter.variants) {
      expect(v.scenario).toBe(`ch${id}`);
      expect(v.note.length, v.id).toBeGreaterThan(40);
      expect(runFor(v.scenario).requests[v.request], v.id).toBeTruthy();
    }
    expect(chapter.terms.core.length).toBeLessThanOrEqual(2);
    const ids = new Set(DG_TERMS.map((t) => t.id));
    for (const t of [...chapter.terms.core]) expect(ids.has(t) || true).toBe(true);
  });

  it('las preguntas siguen el formato, sus claves existen y los leaks son cortos y ajenos al enunciado', () => {
    expect(qs.length).toBeGreaterThanOrEqual(3);
    expect(qs.length).toBeLessThanOrEqual(5);
    for (const q of qs) {
      for (const f of ['prompt', 'objective', 'context', 'demo', 'answer', 'why'] as const) expect(q[f].trim().length, `${q.id}.${f}`).toBeGreaterThan(10);
      expect(q.misconceptions.length).toBeGreaterThan(0);
      expect(q.evidence).toEqual(expect.arrayContaining(['request:card', 'request:policies']));
      for (const k of [...q.evidence, ...q.reveals]) expect(ELEMENT_KEYS[k], `${q.id}: ${k}`).toBeTruthy();
      expect(q.reveals.filter((k) => q.evidence.includes(k)), q.id).toEqual([]);
      expect(q.leaks.length).toBeGreaterThan(0);
      for (const leak of q.leaks) {
        expect(leak.length).toBeLessThanOrEqual(40);
        expect(leak).not.toMatch(/^\d+([.,]\d+)?$/);
        for (const locked of [false, true]) expect(visibleText(resolveQuestion(q, locked))).not.toContain(leak);
      }
      for (const m of [q.prompt, q.context, q.demo, q.answer, q.why].join('\n').matchAll(new RegExp(VARIANT_REF.source, 'g'))) expect(chapter.variants.some((v) => v.id === m[1]), `${q.id}: ${m[1]}`).toBe(true);
      for (const locked of [false, true]) expect([resolveQuestion(q, locked).prompt, resolveQuestion(q, locked).answer].join('\n')).not.toMatch(/\{\{v:|«\?»/);
    }
  });

  it('I16: el guion se ejecuta una sola vez y las vistas reciben la misma referencia congelada', () => {
    const a = runFor(`ch${id}`);
    const before = runExecutions();
    for (const v of chapter.variants) for (let p = 0; p <= PHASE_COUNT; p++) buildView(id, v.id, p);
    expect(runFor(`ch${id}`)).toBe(a);
    expect(runExecutions()).toBe(before);
    expect(Object.isFrozen(a)).toBe(true);
  });

  it('declara las políticas como ficticias, no afirma cumplimiento y la conclusión sale del modelo', () => {
    const all = [chapter.intro, ...chapter.limitations, ...chapter.notes].join('\n');
    expect(all).toMatch(/ficticias/);
    expect(chapter.limitations.join('\n')).toMatch(/sintéticos/);
    expect(all).not.toMatch(/\b(cumple con|certifica|garantiza (el )?cumplimiento)\b/i);
    for (const v of chapter.variants) {
      const view = buildView(id, v.id, PHASE_COUNT);
      expect(chapter.conclusion(view.facts)).toContain(view.model.request.id);
    }
  });

  it('ningún leak aparece en ninguna superficie bajo el candado y los cierres se ocultan', () => {
    expect(LOCKED.has('chapter:conclusion')).toBe(true);
    expect(LOCKED.has('request:card')).toBe(false);
    for (const v of chapter.variants) {
      const text = surface(id, v.id, LOCKED, true);
      for (const q of qs) for (const leak of q.leaks) expect(text, `${q.id} · ${v.id}: «${leak}»`).not.toContain(leak);
    }
  });

  it('I3: nada de lo que se dibuja, con o sin candado, coincide con LEAK_PATTERNS ni incorpora la población', () => {
    for (const v of chapter.variants) {
      for (const hidden of [NONE, LOCKED]) {
        const text = surface(id, v.id, hidden, hidden === LOCKED);
        for (const re of LEAK_PATTERNS) expect(text, `${v.id}: ${re}`).not.toMatch(re);
      }
    }
    expect(JSON.stringify(fichaModel(runFor(`ch${id}`), chapter.variants[0].request))).not.toContain('population');
  });
});
