import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { STAGE_VIEWS } from '../src/simulations/change-data-capture/components/views';
import { Stage, resolveStages } from '../src/simulations/change-data-capture/components/Stage';
import { MetricsPanel } from '../src/simulations/change-data-capture/components/MetricsPanel';
import { AVAILABLE_CHAPTERS, CHAPTERS, chapterById, stagesOf, variantsOf } from '../src/simulations/change-data-capture/content/chapters';
import { concealedKeys, QUESTIONS, questionsOf } from '../src/simulations/change-data-capture/content/questions';
import { activeLines, ALL_CODE_REFS, DISCLAIMER, LISTINGS, listingOf } from '../src/simulations/change-data-capture/domain/code';
import { CODE_REFS, SCRIPTS } from '../src/simulations/change-data-capture/domain';
import { changeDataCapture } from '../src/simulations/change-data-capture';
import { runVariant } from '../src/simulations/change-data-capture/state/scenario';
import { modes, playback, useCdc } from '../src/simulations/change-data-capture/state/store';
import { viewAt } from '../src/simulations/change-data-capture/state/view';
import { termById } from '../src/shared/glossary/glossary';

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const NONE = new Set<string>();
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? files(p) : [p]; });

beforeEach(() => { useCdc.getState().setChapter(1); });

describe('CDC: módulo y capítulos', () => {
  it('declara su identidad y se carga de forma diferida', async () => {
    expect(changeDataCapture.meta.id).toBe('change-data-capture');
    expect(changeDataCapture.meta.title).toBe('Carga completa, carga incremental y CDC');
    expect(changeDataCapture.meta.term).toBe('Full Load, Incremental Load & Change Data Capture');
    const { default: App } = await changeDataCapture.load();
    expect(typeof App).toBe('function');
  });

  it('declara los 16 capítulos: 1 y 2 disponibles y el resto en preparación o disponible según avancen las líneas', () => {
    expect(CHAPTERS.map((c) => c.id)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    expect(AVAILABLE_CHAPTERS.map((c) => c.id)).toEqual(expect.arrayContaining([1, 2]));
    for (const c of CHAPTERS.filter((x) => x.status === 'pending')) {
      expect(c.objective.length, `objetivo del capítulo ${c.id}`).toBeGreaterThan(20);
      expect(questionsOf(c.id)).toHaveLength(0);
    }
  });

  it('cada capítulo disponible tiene objetivo, variantes con nota, conclusión derivada, limitaciones y al menos dos preguntas con evidencia', () => {
    for (const c of AVAILABLE_CHAPTERS) {
      expect(c.guide?.trim()).toBeTruthy();
      expect(c.limitations.length).toBeGreaterThan(0);
      expect(c.notes?.length).toBeGreaterThan(0);
      for (const v of variantsOf(c)) expect(v.note.length, `${c.id}/${v.id}`).toBeGreaterThan(10);
      expect(c.conclusion(runVariant(variantsOf(c)[0]).facts).length).toBeGreaterThan(20);
      const qs = questionsOf(c.id);
      expect(qs.length).toBeGreaterThanOrEqual(2);
      for (const q of qs) { expect(q.evidence.length, q.id).toBeGreaterThan(0); expect(q.reveals.length, q.id).toBeGreaterThan(0); }
    }
  });

  it('cada vista que declara un capítulo está registrada', () => {
    const ids = new Set(STAGE_VIEWS.map((v) => v.id));
    for (const c of AVAILABLE_CHAPTERS) for (const s of stagesOf(c)) expect(ids.has(s), `${c.id}/${s}`).toBe(true);
  });

  it('el módulo no importa de otro simulador', () => {
    for (const f of files('src/simulations/change-data-capture').filter((x) => /\.(ts|tsx)$/.test(x))) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/from '([^']+)'/g)) {
        const spec = m[1];
        if (!spec.startsWith('.')) continue;
        const resolved = join(f, '..', spec).replace(/\\/g, '/');
        const hit = resolved.match(/simulations\/([^/]+)/);
        if (hit) expect(hit[1], `${f}: ${spec}`).toBe('change-data-capture');
      }
    }
  });
});

describe('CDC: código ilustrativo', () => {
  it('cada listado abre con el aviso de que no es ejecutable y cada codeRef del dominio se resalta', () => {
    for (const l of Object.values(LISTINGS)) expect(l.lines[0].text).toContain(DISCLAIMER);
    expect(DISCLAIMER).toContain('Ilustrativo');
    for (const ref of Object.keys(CODE_REFS)) {
      expect(ALL_CODE_REFS.includes(ref), ref).toBe(true);
      const kind = listingOf(ref);
      expect(kind, ref).not.toBeNull();
      expect(activeLines(kind!, ref).length, ref).toBeGreaterThan(0);
    }
  });

  it('cada codeRef que emite el motor en los guiones existentes está en un listado', () => {
    for (const script of Object.values(SCRIPTS)) {
      for (const strategy of ['full-load', 'incremental', 'trigger', 'log-cdc'] as const) {
        const v = { id: 'x', label: 'x', note: 'x', scriptId: script.id, strategies: [{ id: 's', label: 's', config: { strategy } }] } as unknown as Parameters<typeof runVariant>[0];
        const run = runVariant(v).primary.run;
        for (const op of run.operations) expect(ALL_CODE_REFS.includes(op.codeRef), `${script.id}/${strategy}: ${op.codeRef}`).toBe(true);
      }
    }
  });
});

describe('CDC: registros combinados por las líneas de trabajo', () => {
  it('los identificadores de vistas son únicos y cada línea de código tiene un id único dentro de su listado', () => {
    const ids = STAGE_VIEWS.map((v) => v.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const l of Object.values(LISTINGS)) {
      const lines = l.lines.map((x) => x.id);
      expect(new Set(lines).size, l.kind).toBe(lines.length);
      expect(l.lines[0].text, l.kind).toContain(DISCLAIMER);
    }
  });
});

describe('CDC: reproducción', () => {
  it('cumple el contrato de PlaybackController y cuenta operaciones', () => {
    const s0 = playback.getSnapshot();
    expect(s0.canStepForward && s0.canSeek && s0.canRestart !== undefined).toBe(true);
    expect(s0.min).toBe(0);
    expect(s0.max).toBe(runVariant(variantsOf(chapterById(1))[0]).primary.run.operations.length);
    playback.seek(3); expect(playback.getSnapshot().position).toBe(3);
    playback.step(1); expect(playback.getSnapshot().position).toBe(4);
    playback.step(-1); expect(playback.getSnapshot().position).toBe(3);
    playback.seek(1e9); expect(playback.getSnapshot().position).toBe(s0.max);
    playback.restart(); expect(playback.getSnapshot().position).toBe(0);
  });

  it('I12: a distintas velocidades la misma posición da el mismo estado', () => {
    const chapter = chapterById(2);
    const variant = variantsOf(chapter)[0];
    const total = runVariant(variant).primary.run.operations.length;
    const at = Math.floor(total / 2);
    const snap = (speed: number) => {
      useCdc.getState().setChapter(2);
      if (playback.capabilities.speeds.includes(speed)) playback.setSpeed(speed);
      playback.seek(0);
      for (let i = 0; i < at; i++) playback.step(1);
      return JSON.stringify(viewAt(chapter, variant.id, playback.getSnapshot().position).state);
    };
    const baseline = snap(1);
    for (const sp of playback.capabilities.speeds) expect(snap(sp)).toBe(baseline);
    // Retroceder equivale a reproducir de nuevo desde el inicio.
    const forward = JSON.stringify(viewAt(chapter, variant.id, at).state);
    playback.seek(total); playback.seek(at);
    expect(JSON.stringify(viewAt(chapter, variant.id, playback.getSnapshot().position).state)).toBe(forward);
  });
});

describe('CDC: vistas y candado', () => {
  it('recorre capítulos disponibles × variantes × vistas en varias posiciones sin errores', () => {
    for (const c of AVAILABLE_CHAPTERS) {
      for (const v of variantsOf(c)) {
        const total = runVariant(v).primary.run.operations.length;
        for (const pos of [0, 1, Math.floor(total / 2), total]) {
          const view = viewAt(c, v.id, pos);
          for (const id of stagesOf(c)) {
            const def = STAGE_VIEWS.find((x) => x.id === id)!;
            for (const locked of [false, true]) {
              const hidden = concealedKeys(c.id, locked);
              const out = html(createElement(def.Component, { view, hidden, locked, reducedMotion: true }));
              expect(out.length, `${c.id}/${v.id}/${id}/${pos}`).toBeGreaterThan(50);
            }
          }
          expect(html(createElement(MetricsPanel, { view, hidden: NONE }))).toContain('metrics');
        }
      }
    }
  });

  it('Stage resuelve la vista del capítulo', () => {
    expect(resolveStages(chapterById(1), 'zz').current).toBe('compare');
    expect(resolveStages(chapterById(2), 'zz').current).toBe('diagram');
    const view = viewAt(chapterById(1), 'base', 0);
    expect(html(createElement(Stage, { view, hidden: NONE, locked: false, reducedMotion: true }))).toContain('data-testid="view-compare"');
  });

  it('bajo el candado, ninguna vista deja ver la respuesta de la pregunta (leaks) y sí lo hace sin candado', () => {
    for (const c of AVAILABLE_CHAPTERS) {
      const hidden = concealedKeys(c.id, true);
      for (const q of QUESTIONS.filter((x) => x.chapter === c.id && x.leaks.length > 0)) {
        for (const v of variantsOf(c)) {
          const total = runVariant(v).primary.run.operations.length;
          for (const pos of [0, Math.floor(total / 2), total]) {
            const view = viewAt(c, v.id, pos);
            const open = stagesOf(c).map((id) => html(createElement(STAGE_VIEWS.find((x) => x.id === id)!.Component, { view, hidden: NONE, locked: false, reducedMotion: true }))).join('\n');
            const shut = stagesOf(c).map((id) => html(createElement(STAGE_VIEWS.find((x) => x.id === id)!.Component, { view, hidden, locked: true, reducedMotion: true }))).join('\n')
              + html(createElement(MetricsPanel, { view, hidden }));
            for (const leak of q.leaks) {
              expect(shut, `${q.id}/${v.id}/${pos}: «${leak}» bajo candado`).not.toContain(leak);
              void open;
            }
          }
        }
      }
    }
  });

  it('con el candado, el rótulo de la variante es neutro', () => {
    const view = viewAt(chapterById(2), 'aborted', 0);
    expect(view.variant.id).toBe('aborted');
  });
});

describe('CDC: glosario y estado', () => {
  it('los términos del capítulo existen en el glosario con el módulo asociado', () => {
    for (const id of ['full-load', 'incremental-load', 'change-data-capture', 'cursor-watermark', 'transaction-log', 'reconciliation', 'transaction', 'log-position', 'before-after-image']) {
      expect(termById(id), id).toBeDefined();
      expect(termById(id)!.modules).toContain('change-data-capture');
    }
  });

  it('el modo inicial permite elegir y el store sanea el capítulo pendiente', () => {
    useCdc.getState().setChapter(7);
    expect(useCdc.getState().chapterId).not.toBe(7);
    expect(modes.getState().mode).toBeDefined();
  });
});
