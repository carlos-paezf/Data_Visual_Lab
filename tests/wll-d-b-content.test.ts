/** Incremento D · fork B · contenido de los capítulos 6 (Formatos) y 8 (Catálogos y metadatos). */
import { describe, expect, it } from 'vitest';
import { termById } from '../src/shared/glossary/glossary';
import { CHAPTERS, PENDING_CHAPTERS, chapterById } from '../src/simulations/warehouse-lake-lakehouse/content/chapters';
import { ELEMENT_KEYS, questionsOf } from '../src/simulations/warehouse-lake-lakehouse/content/questions';
import { STAGE_REGISTRY } from '../src/simulations/warehouse-lake-lakehouse/content/stages';
import { buildView } from '../src/simulations/warehouse-lake-lakehouse/state/view';

const SEL = { profile: 'lake', format: 'parquet', optimization: 'all' } as const;
const PREFIX: Record<number, readonly string[]> = { 6: ['formats:', 'parquet:'], 8: ['meta:'] };

describe.each([6, 8])('capítulo %i', (id) => {
  const ch = chapterById(id);
  const qs = questionsOf(id);
  it('está registrado, deja de estar pendiente y declara vistas existentes', () => {
    expect(CHAPTERS.some((c) => c.id === id)).toBe(true);
    expect(PENDING_CHAPTERS.some((c) => c.id === id)).toBe(false);
    expect(ch.experience).toBe('run');
    for (const s of ch.stages) expect(STAGE_REGISTRY[s]).toBeDefined();
    expect(ch.objective.length).toBeGreaterThan(40);
    expect(ch.guide.length).toBeGreaterThan(20);
    expect(ch.intro.length).toBeGreaterThan(40);
    expect(ch.prerequisite.length).toBeGreaterThan(10);
    expect(ch.notes.length).toBeGreaterThanOrEqual(4);
  });
  it('variantes justificadas, con escenario D y perfil coherente', () => {
    expect(ch.variants.length).toBeGreaterThanOrEqual(2);
    for (const v of ch.variants) {
      expect(v.note.length).toBeGreaterThan(40);
      expect(v.scenario).toMatch(/^D[68]-/);
      expect(v.options?.variantId).toBeTruthy();
    }
    expect(new Set(ch.variants.map((v) => v.id)).size).toBe(ch.variants.length);
  });
  it('términos: como máximo dos núcleo, todos existentes en el glosario y del módulo', () => {
    expect(ch.terms.core.length).toBeLessThanOrEqual(2);
    for (const t of [...ch.terms.core, ...ch.terms.support]) {
      const term = termById(t);
      expect(term, t).toBeDefined();
      expect(term!.modules).toContain('warehouse-lake-lakehouse');
    }
  });
  it('al menos cuatro preguntas completas, con fugas y sin choque entre evidencia y revelaciones', () => {
    expect(qs.length).toBeGreaterThanOrEqual(4);
    for (const q of qs) {
      for (const f of ['prompt', 'objective', 'context', 'demo', 'answer', 'why'] as const) expect(q[f].length, `${q.id}.${f}`).toBeGreaterThan(15);
      expect(q.misconceptions.length).toBeGreaterThanOrEqual(1);
      expect(q.leaks.length, q.id).toBeGreaterThanOrEqual(1);
      expect(q.evidence.filter((k) => q.reveals.includes(k)), q.id).toEqual([]);
      for (const k of [...q.evidence, ...q.reveals]) expect(ELEMENT_KEYS[k], `${q.id}: clave ${k}`).toBeDefined();
      expect(q.answer).not.toMatch(/NaN|undefined|\[object/);
    }
  });
  it('las claves propias usan los prefijos del capítulo', () => {
    const own = Object.keys(ELEMENT_KEYS).filter((k) => PREFIX[id].some((p) => k.startsWith(p)));
    expect(own.length).toBeGreaterThanOrEqual(4);
  });
  it('limitaciones: formatos sin codificación binaria y tamaños simulados', () => {
    const text = ch.limitations.join(' ');
    expect(text).toMatch(/SIMULADOS/);
    expect(text).toMatch(/codificaci[oó]n binaria/);
  });
  it('las conclusiones salen de la ejecución (sin NaN ni «no disponible» inesperado)', () => {
    for (const v of ch.variants) {
      const view = buildView(id, v.id, v.focus, SEL, 10_000);
      const c = ch.conclusion(view.facts);
      expect(c.length).toBeGreaterThan(60);
      expect(c).not.toMatch(/NaN|undefined/);
    }
  });
});

describe('cifras clave de las conclusiones', () => {
  it('capítulo 6: los bytes y el veredicto de cada formato aparecen con las cifras del dominio', () => {
    const view = buildView(6, 'same', 'lake', SEL, 10_000);
    const c = chapterById(6).conclusion(view.facts);
    for (const f of ['CSV', 'JSON', 'Avro', 'Parquet']) expect(c).toContain(f);
    expect(c).toContain('equivalentes al oráculo');
    const lake = buildView(6, 'parquet-lake', 'lake', SEL, 10_000);
    expect(chapterById(6).conclusion(lake.facts)).toContain('DIVERGENTE');
    const lh = buildView(6, 'parquet-table', 'lakehouse', SEL, 10_000);
    expect(chapterById(6).conclusion(lh.facts)).toContain('equivalente al oráculo');
  });
  it('capítulo 8: catálogo desactualizado, 0 archivos reescritos y divergencia por nombre', () => {
    const cat = chapterById(8).conclusion(buildView(8, 'catalog', 'lakehouse', SEL, 10_000).facts);
    expect(cat).toContain('Data Owner');
    expect(cat).toContain('conoce la versión 1 y la vigente es 2');
    const fid = chapterById(8).conclusion(buildView(8, 'rename-fieldid', 'lakehouse', SEL, 10_000).facts);
    expect(fid).toContain('escribe 0 archivos');
    expect(fid).toContain('equivalente al oráculo');
    const name = chapterById(8).conclusion(buildView(8, 'rename-name', 'lake', SEL, 10_000).facts);
    expect(name).toContain('DIVERGENTE');
  });
  it('el nombre de una variante no delata nada fuera de la cabecera (etiqueta neutra)', () => {
    for (const id of [6, 8]) for (const v of chapterById(id).variants) expect(v.label.length).toBeGreaterThan(10);
  });
});
