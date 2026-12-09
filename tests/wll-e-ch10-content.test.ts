import { describe, expect, it } from 'vitest';
import { termById } from '../src/shared/glossary/glossary';
import { ch10 } from '../src/simulations/warehouse-lake-lakehouse/content/chapters/ch10';
import { ch11 } from '../src/simulations/warehouse-lake-lakehouse/content/chapters/ch11';
import { QUESTIONS, questionsOf } from '../src/simulations/warehouse-lake-lakehouse/content/questions';
import { factsOf } from '../src/simulations/warehouse-lake-lakehouse/content/chapters/da-shared';

describe('Incremento E · capítulos 10 y 11 · contenido', () => {
  for (const [mod, n, count] of [[ch10, 10, 5], [ch11, 11, 6]] as const) {
    it(`capítulo ${n}: preguntas completas, glosario, guía y notas`, () => {
      expect(questionsOf(n).length).toBe(count);
      for (const q of questionsOf(n)) {
        expect(q.evidence.length, q.id).toBeGreaterThan(0);
        expect(q.reveals.length, q.id).toBeGreaterThan(0);
        expect(q.leaks.length, q.id).toBeGreaterThan(0);
        expect(QUESTIONS.filter((x) => x.id === q.id)).toHaveLength(1);
      }
      expect(mod.chapter.terms.core.length).toBeLessThanOrEqual(2);
      for (const id of [...mod.chapter.terms.core, ...mod.chapter.terms.support]) expect(termById(id), id).toBeDefined();
      expect(mod.guide?.steps.length).toBeGreaterThan(0);
      expect(mod.chapter.notes.length).toBeGreaterThanOrEqual(5);
      expect(JSON.stringify(mod.guide)).not.toMatch(/\d{3}\.?\d{3}/);
    });
    it(`capítulo ${n}: la conclusión sale de las cifras del motor en cada variante`, () => {
      for (const v of mod.chapter.variants) {
        const facts = factsOf(v.scenario, String(v.options?.variantId), 'lakehouse');
        const text = mod.chapter.conclusion({ variant: v, scenario: null, s2: null, run: facts });
        expect(text, v.id).not.toMatch(/undefined|NaN|no disponible/);
        expect(text.length).toBeGreaterThan(40);
      }
    });
  }
});
