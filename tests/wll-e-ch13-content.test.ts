import { describe, expect, it } from 'vitest';
import { GLOSSARY } from '../src/shared/glossary/glossary';
import { WLL_E13_TERMS } from '../src/shared/glossary/wll-e/ch13';
import { ch13 } from '../src/simulations/warehouse-lake-lakehouse/content/chapters/ch13';
import { COMMON_ELEMENT_KEYS } from '../src/simulations/warehouse-lake-lakehouse/content/questions';
import { EXTENSION_BUILDERS } from '../src/simulations/warehouse-lake-lakehouse/integration';
import { profileFacts } from '../src/simulations/warehouse-lake-lakehouse/state/facts';
import { runFor } from '../src/simulations/warehouse-lake-lakehouse/state/runs';
import { STAGE_REGISTRY } from '../src/simulations/warehouse-lake-lakehouse/content/stages';

const c = ch13.chapter;
const factsOfVariant = (id: string) => {
  const v = c.variants.find((x) => x.id === id)!;
  return { variant: v, scenario: null, s2: null, run: profileFacts(runFor(v.scenario, { ...v.options, profile: v.focus })) };
};

describe('Incremento E · capítulo 13 · contenido', () => {
  it('tiene los campos de un capítulo completo y usa la vista registrada', () => {
    expect(c.id).toBe(13);
    expect(c.title).toBe('Escrituras y compactación');
    expect(c.experience).toBe('run');
    for (const k of ['objective', 'guide', 'intro', 'prerequisite'] as const) expect(c[k].length, k).toBeGreaterThan(40);
    expect(c.stages).toEqual(['compaction']);
    expect(Object.hasOwn(STAGE_REGISTRY, 'compaction')).toBe(true);
    expect(c.limitations.length).toBeGreaterThanOrEqual(5);
    expect(c.notes.length).toBeGreaterThanOrEqual(5);
  });

  it('las variantes son cuatro, justificadas y apuntan a un escenario registrado con el perfil que lo ejecuta', () => {
    expect(c.variants.map((v) => v.id)).toEqual(['estrategias', 'cow-vs-mor', 'archivos-pequenos', 'fallo-y-limpieza']);
    for (const v of c.variants) {
      expect(v.note.length, v.id).toBeGreaterThan(80);
      expect(v.scenario).toBe('E13-writes');
      expect(v.focus).toBe('lakehouse');
      expect(v.options?.variantId).toBe(v.id);
      expect(Object.hasOwn(EXTENSION_BUILDERS, v.scenario)).toBe(true);
    }
    expect(new Set(c.variants.map((v) => v.label)).size).toBe(4);
  });

  it('declara como máximo dos términos núcleo y todos existen en el glosario con definición', () => {
    expect(c.terms.core.length).toBeLessThanOrEqual(2);
    for (const id of [...c.terms.core, ...c.terms.support]) expect(GLOSSARY.some((t) => t.id === id), id).toBe(true);
    for (const t of WLL_E13_TERMS) {
      expect(t.definition.length).toBeGreaterThan(30);
      expect(t.modules).toEqual(['warehouse-lake-lakehouse']);
      expect(GLOSSARY.filter((g) => g.id === t.id || g.en === t.en || g.es === t.es).length, t.id).toBe(1);
    }
    expect(c.terms.core).toEqual(['merge-on-read', 'compaction']);
  });

  it('la guía docente no lleva cifras y está completa', () => {
    const g = ch13.guide!;
    expect(g.minutes).toBeGreaterThan(10);
    for (const k of ['prepare', 'steps', 'discuss', 'pitfalls', 'assess'] as const) {
      expect(g[k].length, k).toBeGreaterThan(0);
      for (const t of g[k]) expect(/\d/.test(t), `${k}: ${t}`).toBe(false);
    }
  });

  it('las conclusiones salen del motor: sin «no disponible» inesperado, sin NaN y con cifras', () => {
    for (const v of c.variants) {
      const text = c.conclusion(factsOfVariant(v.id));
      expect(text, v.id).not.toMatch(/no disponible|sin cifras|NaN|undefined|sin valor/i);
      expect(text, v.id).toMatch(/\d/);
    }
  });

  it('las preguntas están completas, sus claves existen y cada fuga es parte de la respuesta', () => {
    const keys = new Set([...Object.keys(ch13.elementKeys ?? {}), ...Object.keys(COMMON_ELEMENT_KEYS)]);
    expect(ch13.questions.length).toBeGreaterThanOrEqual(5);
    expect(ch13.questions.length).toBeLessThanOrEqual(7);
    expect(new Set(ch13.questions.map((q) => q.id)).size).toBe(ch13.questions.length);
    for (const q of ch13.questions) {
      expect(q.chapter).toBe(13);
      for (const k of ['prompt', 'objective', 'context', 'demo', 'answer', 'why'] as const) expect(q[k].length, `${q.id} ${k}`).toBeGreaterThan(20);
      expect(q.misconceptions.length, q.id).toBeGreaterThan(0);
      expect(q.evidence.length, q.id).toBeGreaterThan(0);
      for (const k of [...q.evidence, ...q.reveals]) expect(keys.has(k), `${q.id} clave ${k}`).toBe(true);
      expect(q.reveals).toEqual(expect.arrayContaining(['chapter:conclusion', 'chapter:limitations']));
      expect(q.leaks.length, q.id).toBeGreaterThan(0);
      for (const l of q.leaks) expect(q.answer.toLowerCase().includes(l.toLowerCase()), `${q.id} fuga «${l}» fuera de la respuesta`).toBe(true);
      expect(q.answer, q.id).not.toMatch(/NaN|undefined|no disponible/i);
      // ninguna fuga puede estar en la evidencia declarada de la propia pregunta
      for (const k of q.evidence) expect(q.reveals.includes(k), `${q.id}: ${k} es evidencia y a la vez se oculta`).toBe(false);
    }
  });
});
