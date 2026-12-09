import { describe, expect, it } from 'vitest';
import { termById } from '../src/shared/glossary/glossary';
import { CHAPTER_CORE_TERMS, CHAPTER_TERMS, splitChapterTerms } from '../src/simulations/change-data-capture/components/SidePanel';
import { unitLabel } from '../src/simulations/change-data-capture/content/format';

describe('CDC R3-05: términos núcleo y de apoyo', () => {
  it('cada capítulo marca como máximo 2 términos núcleo y todos existen en el glosario y en la lista del capítulo', () => {
    for (const id of Object.keys(CHAPTER_TERMS).map(Number)) {
      const { core, support } = splitChapterTerms(id);
      expect(core.length, `capítulo ${id}`).toBeGreaterThanOrEqual(1);
      expect(core.length, `capítulo ${id}`).toBeLessThanOrEqual(2);
      expect((CHAPTER_CORE_TERMS[id] ?? []).length, `capítulo ${id}: declarados`).toBeLessThanOrEqual(2);
      for (const t of [...core, ...support]) expect(termById(t), `${id}/${t}`).toBeDefined();
      expect([...core, ...support].sort(), `capítulo ${id}: núcleo + apoyo = todos`).toEqual([...CHAPTER_TERMS[id]].sort());
    }
  });
});

describe('CDC R3-10: pluralización de unidades de métrica', () => {
  it('concuerda la unidad con el valor', () => {
    expect(unitLabel('effects', 1)).toBe('efecto');
    expect(unitLabel('effects', 0)).toBe('efectos');
    expect(unitLabel('effects', 2)).toBe('efectos');
    expect(unitLabel('keys', 1)).toBe('clave');
    expect(unitLabel('keys', 4)).toBe('claves');
    expect(unitLabel('events', 1)).toBe('evento');
    expect(unitLabel('rows', 1)).toBe('fila');
    expect(unitLabel('positions', 1)).toBe('posición');
    expect(unitLabel('positions', 3)).toBe('posiciones');
  });
  it('las unidades invariables y los valores no disponibles no cambian', () => {
    expect(unitLabel('ms', 1)).toBe('ms');
    expect(unitLabel('COP', 1)).toBe('COP');
    expect(unitLabel('effects', null)).toBe('efectos');
    expect(unitLabel('desconocida', 1)).toBe('desconocida');
  });
});
