/** Incremento D · fork A · contenido de los capítulos 2 a 5 y figuras de la vista de almacenamiento frente al dominio. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StorageExplorer } from '../src/simulations/warehouse-lake-lakehouse/components/views/StorageExplorer';
import { chapterById } from '../src/simulations/warehouse-lake-lakehouse/content/chapters';
import { ELEMENT_KEYS, questionsOf } from '../src/simulations/warehouse-lake-lakehouse/content/questions';
import { termById } from '../src/shared/glossary/glossary';
import { storageObjects } from '../src/simulations/warehouse-lake-lakehouse/state/models-d';
import { fmtInt } from '../src/simulations/warehouse-lake-lakehouse/content/format';
import { runFor, stateOf } from '../src/simulations/warehouse-lake-lakehouse/state/runs';
import { buildView } from '../src/simulations/warehouse-lake-lakehouse/state/view';

const SEL = { profile: 'lake', format: 'parquet', optimization: 'all' } as const;
const IDS = [2, 3, 4, 5] as const;

describe('D-A · capítulos 2 a 5', () => {
  it.each(IDS)('capítulo %i: experiencia run, variantes justificadas, términos del glosario y al menos 4 preguntas completas', (id) => {
    const chapter = chapterById(id);
    const questions = questionsOf(id);
    expect(chapter.experience).toBe('run');
    expect(chapter.variants.length).toBeGreaterThanOrEqual(2);
    for (const v of chapter.variants) expect(v.note.length).toBeGreaterThan(40);
    expect(chapter.terms.core.length).toBeLessThanOrEqual(2);
    for (const t of [...chapter.terms.core, ...chapter.terms.support]) {
      const e = termById(t);
      expect(e, t).toBeDefined();
      expect(e!.modules, t).toContain('warehouse-lake-lakehouse');
    }
    expect(questions.length).toBeGreaterThanOrEqual(4);
    for (const x of questions) {
      expect(x.evidence.length, x.id).toBeGreaterThan(0);
      expect(x.reveals).toContain('chapter:conclusion');
      expect(x.answer.length, x.id).toBeGreaterThan(10);
      expect(x.misconceptions.length, x.id).toBeGreaterThan(0);
      for (const k of [...x.evidence, ...x.reveals]) expect(Object.keys(ELEMENT_KEYS), `${x.id} ${k}`).toContain(k);
    }
  });
});

const html = (ch: number, v: string, f: 'lake' | 'warehouse' | 'lakehouse', pos: number, hidden: string[] = []) =>
  renderToStaticMarkup(createElement(StorageExplorer, { view: buildView(ch, v, f, SEL, pos), hidden: new Set(hidden), locked: hidden.length > 0, reducedMotion: true }));
const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('D-A · StorageExplorer: cifras iguales al dominio', () => {
  it('Lake: los bytes de los objetos opacos y el rótulo SIMULADOS aparecen', () => {
    const run = runFor('D2-storage', { profile: 'lake', variantId: 'objetos' });
    const t = text(html(2, 'objetos', 'lake', run.steps.length));
    for (const o of storageObjects(stateOf(run, run.steps.length), { includeRaw: true })) expect(t).toContain(fmtInt(o.bytes));
    expect(t).toContain('SIMULADOS');
    expect(t).toContain('2.097.152');
  });
  it('Warehouse: avisa que los segmentos no se exponen y no lista rutas de segmento', () => {
    const run = runFor('D2-storage', { profile: 'warehouse', variantId: 'tabla-gestionada' });
    const h = html(2, 'tabla-gestionada', 'warehouse', run.steps.length);
    expect(h).toContain('segments-notice');
    expect(text(h)).toContain('NO se exponen');
    expect(h).not.toContain('.seg');
    expect(h).toContain('role="region"');
    expect(h).toMatch(/tabindex="0"/i);
  });
  it('Lakehouse CAS: marca los huérfanos y el árbol suma los objetos del dominio', () => {
    const run = runFor('D5-lakehouse', { profile: 'lakehouse', variantId: 'cas' });
    const t = text(html(5, 'cas', 'lakehouse', run.steps.length));
    expect(t).toContain('2 huérfano');
    const n = storageObjects(stateOf(run, run.steps.length), { includeRaw: true }).length;
    expect(t).toContain(`${n} objetos`);
  });
  it('bajo el candado, las decisiones por archivo se enmascaran', () => {
    const run = runFor('D4-lake', { profile: 'lake', variantId: 'catalogo-carpeta' });
    const open = text(html(4, 'catalogo-carpeta', 'lake', run.steps.length));
    const lock = text(html(4, 'catalogo-carpeta', 'lake', run.steps.length, ['storage:decisions']));
    expect(open).toContain('abierto y leído');
    expect(lock).not.toContain('abierto y leído');
  });
});
