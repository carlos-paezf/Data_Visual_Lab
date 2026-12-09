/** Incremento E · capítulo 15: contenido, candado y glosario. */
import { describe, expect, it } from 'vitest';
import { termById } from '../src/shared/glossary/glossary';
import { chapterById } from '../src/simulations/warehouse-lake-lakehouse/content/chapters';
import { ELEMENT_KEYS, concealedKeys, questionsOf } from '../src/simulations/warehouse-lake-lakehouse/content/questions';
import { ch15 } from '../src/simulations/warehouse-lake-lakehouse/content/chapters/ch15';
import { WLL_E15_TERMS } from '../src/shared/glossary/wll-e/ch15';

describe('capítulo 15', () => {
  const c = ch15.chapter;
  it('estructura: 4 variantes, ≥5 notas, guía sin cifras y ≤2 conceptos núcleo', () => {
    expect(c.variants.map((v) => v.id)).toEqual(['roles', 'classification', 'audit', 'decision']);
    expect(c.notes.length).toBeGreaterThanOrEqual(5);
    expect(c.terms.core.length).toBeLessThanOrEqual(2);
    expect(JSON.stringify(ch15.guide)).not.toMatch(/\d{2,}\.\d{3}/);
    expect(c.limitations.join(' ')).toMatch(/SIMULADOS/);
  });
  it('preguntas completas, con evidencia y claves conocidas', () => {
    const qs = questionsOf(15);
    expect(qs.length).toBeGreaterThanOrEqual(5);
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
  it('el candado oculta la conclusión y no la evidencia; sin candado nada', () => {
    expect(concealedKeys(15, false).size).toBe(0);
    const hidden = concealedKeys(15, true);
    for (const q of questionsOf(15)) for (const k of q.evidence) expect(hidden.has(k)).toBe(false);
    expect(hidden.has('chapter:conclusion')).toBe(true);
    expect(hidden.has('gov:decision')).toBe(true);
  });
  it('las conclusiones salen del motor (cifras presentes) y no afirman que un perfil gana siempre', () => {
    const all = c.variants.map((v) => c.conclusion({ variant: v } as never));
    expect(all[0]).toContain('175.000');
    expect(all[3]).toMatch(/ninguna opción cumple/);
    expect(all[3]).toMatch(/no gana siempre/);
  });
  it('glosario: términos nuevos válidos y existentes ampliados al módulo', () => {
    for (const t of WLL_E15_TERMS) { expect(t.definition.length).toBeGreaterThan(30); expect(t.modules).toContain('warehouse-lake-lakehouse'); }
    for (const id of [...c.terms.core, ...c.terms.support]) expect(termById(id), id).toBeDefined();
    expect(chapterById(15).id).toBe(15);
  });
});
