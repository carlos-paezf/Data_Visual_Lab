/** Incremento E · capítulo 16: contenido, candado y glosario. */
import { describe, expect, it } from 'vitest';
import { termById } from '../src/shared/glossary/glossary';
import { WLL_E16_TERMS } from '../src/shared/glossary/wll-e/ch16';
import { chapterById } from '../src/simulations/warehouse-lake-lakehouse/content/chapters';
import { ch16 } from '../src/simulations/warehouse-lake-lakehouse/content/chapters/ch16';
import { ELEMENT_KEYS, concealedKeys, questionsOf } from '../src/simulations/warehouse-lake-lakehouse/content/questions';
import { buildView } from '../src/simulations/warehouse-lake-lakehouse/state/view';
import { E_BUILDERS_16 } from '../src/simulations/warehouse-lake-lakehouse/integration/scenarios-e16';

const SEL = { profile: 'lakehouse', format: 'parquet', optimization: 'all' } as const;

describe('capítulo 16', () => {
  const c = ch16.chapter;
  it('estructura: experiencia lab, 4 variantes justificadas, ≥5 notas, guía sin cifras y ≤2 conceptos núcleo', () => {
    expect(chapterById(16).experience).toBe('lab');
    expect(c.variants.map((v) => v.id)).toEqual(['laboratorio', 'hipotesis', 'limites', 'incidentes']);
    for (const v of c.variants) expect(v.note.length, v.id).toBeGreaterThan(60);
    expect(c.notes.length).toBeGreaterThanOrEqual(5);
    expect(c.terms.core.length).toBeLessThanOrEqual(2);
    expect(JSON.stringify(ch16.guide)).not.toMatch(/\d{2,}\.\d{3}/);
    expect(ch16.guide?.steps.length).toBeGreaterThan(0);
    expect(c.limitations.join(' ')).toMatch(/SIMULADOS/);
    expect(c.stages).toHaveLength(1);
  });
  it('preguntas completas, con evidencia y claves conocidas', () => {
    const qs = questionsOf(16);
    expect(qs.length).toBeGreaterThanOrEqual(5);
    expect(qs.length).toBeLessThanOrEqual(7);
    for (const q of qs) {
      for (const f of ['prompt', 'objective', 'context', 'demo', 'answer', 'why'] as const) expect(q[f].length, `${q.id}.${f}`).toBeGreaterThan(10);
      expect(q.evidence.length).toBeGreaterThan(0);
      expect(q.misconceptions.length).toBeGreaterThan(0);
      expect(q.reveals).toContain('chapter:conclusion');
      for (const k of [...q.evidence, ...q.reveals]) expect(ELEMENT_KEYS[k], `${q.id} → ${k}`).toBeDefined();
      expect(q.evidence.filter((k) => q.reveals.includes(k)), q.id).toEqual([]);
      expect(q.answer).not.toMatch(/undefined|NaN/);
    }
  });
  it('el candado oculta los resultados y no la evidencia; sin candado nada', () => {
    expect(concealedKeys(16, false).size).toBe(0);
    const hidden = concealedKeys(16, true);
    for (const q of questionsOf(16)) for (const k of q.evidence) expect(hidden.has(k)).toBe(false);
    for (const k of ['chapter:conclusion', 'lab:result', 'lab:flow', 'lab:hypothesis', 'lab:estimate', 'inc:recovery']) expect(hidden.has(k), k).toBe(true);
    expect(hidden.has('lab:form')).toBe(false);
  });
  it('las conclusiones salen de la ejecución de cada variante', () => {
    const texts = c.variants.map((v) => c.conclusion(buildView(16, v.id, 'lakehouse', SEL, 10_000).facts));
    expect(texts[0]).toMatch(/EFECTIVO/);
    expect(texts[1]).toMatch(/Hipótesis/);
    expect(texts[2]).toMatch(/NO se ejecutó/);
    expect(texts[3]).toMatch(/Incidente 11/);
    for (const t of texts) expect(t).not.toMatch(/undefined|NaN/);
    expect(c.conclusion({ variant: c.variants[0], scenario: null, s2: null, run: null })).toMatch(/Sin cifras/);
  });
  it('las respuestas de las preguntas salen de ejecuciones reales (capacidades y resultados de recuperación)', () => {
    const a4 = questionsOf(16).find((q) => q.id === 'q16-4')!.answer;
    expect(a4).toContain('5.000');
    expect(a4).toContain('10.000');
    const a5 = questionsOf(16).find((q) => q.id === 'q16-5')!.answer;
    expect(a5).toMatch(/recuperación externa/);
    expect(a5).toMatch(/no disponible/);
  });
  it('glosario: términos núcleo definidos con ids, es y en únicos; los de apoyo existen', () => {
    expect(WLL_E16_TERMS.map((t) => t.id)).toEqual(c.terms.core);
    for (const t of WLL_E16_TERMS) { expect(termById(t.id)).toBeDefined(); expect(t.definition.length).toBeGreaterThan(40); expect(t.note?.length ?? 0).toBeGreaterThan(20); }
    for (const id of [...c.terms.core, ...c.terms.support]) expect(termById(id), id).toBeDefined();
    expect(new Set(WLL_E16_TERMS.map((t) => t.es)).size).toBe(WLL_E16_TERMS.length);
  });
  it('los constructores están registrados solo con identificadores E16-…', () => {
    expect(Object.keys(E_BUILDERS_16).sort()).toEqual(['E16-incident', 'E16-lab']);
  });
});
