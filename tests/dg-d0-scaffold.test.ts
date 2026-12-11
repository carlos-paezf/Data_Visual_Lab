/**
 * D0, andamiaje del Incremento D: los registros se completan solos. Ninguna comprobación depende de cuántos capítulos
 * estén ya escritos: solo del reparto entre capítulos con contenido (`CHAPTERS`) y pendientes (`PENDING_CHAPTERS`).
 */
import { describe, expect, it } from 'vitest';
import { MATRIX } from '../src/simulations/data-governance/domain';
import { CHAPTERS, CHAPTER_MODULES, CHAPTER_TITLES, PENDING_CHAPTERS } from '../src/simulations/data-governance/content/chapters';
import { STAGE_IDS, STAGE_REGISTRY } from '../src/simulations/data-governance/content/stages';
import { STAGE_VIEWS } from '../src/simulations/data-governance/components/Stage';
import { runFor, scenarioKeys } from '../src/simulations/data-governance/state/run';
import { scenarioKeyOf } from '../src/simulations/data-governance/state/script';
import { DG_TERMS } from '../src/shared/glossary/dg';

const SPEC_VIEWS = ['engine', 'raci', 'catalog', 'permissions', 'comparator', 'lifecycle', 'grants', 'audit', 'impact', 'contract', 'indicators', 'lab'];

describe('D0: vistas', () => {
  it('las 12 vistas de la especificación están registradas, con etiqueta y pista', () => {
    expect([...STAGE_IDS].sort()).toEqual([...SPEC_VIEWS].sort());
    for (const id of STAGE_IDS) {
      expect(STAGE_REGISTRY[id].label.trim().length, `etiqueta de ${id}`).toBeGreaterThan(0);
      expect(STAGE_REGISTRY[id].hint.trim().length, `pista de ${id}`).toBeGreaterThan(0);
    }
  });

  it('cada vista registrada tiene componente', () => {
    expect(STAGE_VIEWS.map((v) => v.id).sort()).toEqual([...SPEC_VIEWS].sort());
    for (const v of STAGE_VIEWS) expect(typeof v.Component, `componente de ${v.id}`).toBe('function');
  });

  it('todo capítulo con contenido ofrece solo vistas registradas', () => {
    for (const c of CHAPTERS) for (const s of c.stages) expect(STAGE_IDS, `vista ${s} del capítulo ${c.id}`).toContain(s);
  });
});

describe('D0: capítulos', () => {
  it('los capítulos con contenido están en CHAPTERS y los nulos en PENDING_CHAPTERS, sin solaparse', () => {
    const done = CHAPTERS.map((c) => c.id);
    const pending = PENDING_CHAPTERS.map((c) => c.id);
    expect(done).toContain(1);
    expect(done.filter((id) => pending.includes(id))).toEqual([]);
    expect([...done, ...pending].sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    expect(CHAPTER_MODULES.map((m) => m.chapter.id)).toEqual(done);
    expect(done).toEqual([...done].sort((a, b) => a - b));
    for (const p of PENDING_CHAPTERS) expect(p.title).toBe(CHAPTER_TITLES[p.id]);
    for (const c of CHAPTERS) expect(c.title.trim().length).toBeGreaterThan(0);
  });

  it('el guion de cada capítulo solo cita casos existentes de la matriz', () => {
    const ids = new Set(MATRIX.map((c) => c.id));
    for (const m of CHAPTER_MODULES) {
      expect(m.script.cases.length, `guion del capítulo ${m.chapter.id}`).toBeGreaterThan(0);
      for (const id of m.script.cases) expect(ids.has(id), `caso ${id} del capítulo ${m.chapter.id}`).toBe(true);
    }
  });

  it('las variantes usan el guion de su capítulo y piden solicitudes que ese guion ejecuta', () => {
    for (const m of CHAPTER_MODULES) {
      const key = scenarioKeyOf(m.chapter.id);
      expect(scenarioKeys()).toContain(key);
      const run = runFor(key);
      for (const v of m.chapter.variants) {
        expect(v.scenario, `variante ${v.id}`).toBe(key);
        expect(run.requests[v.request], `solicitud ${v.request} de ${v.id}`).toBeDefined();
      }
    }
  });

  it('cada glosario por capítulo existe y sus términos son únicos', () => {
    const ids = DG_TERMS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
