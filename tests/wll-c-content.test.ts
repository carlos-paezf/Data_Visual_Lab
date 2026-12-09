import { describe, expect, it } from 'vitest';
import { termById } from '../src/shared/glossary/glossary';
import { CHAPTERS, CHAPTER_MODULES, PENDING_CHAPTERS, chapterById, isAvailableChapter } from '../src/simulations/warehouse-lake-lakehouse/content/chapters';
import { ELEMENT_KEYS, QUESTIONS, concealedKeys, questionsOf } from '../src/simulations/warehouse-lake-lakehouse/content/questions';
import { fmtInt } from '../src/simulations/warehouse-lake-lakehouse/content/format';
import { buildView } from '../src/simulations/warehouse-lake-lakehouse/state/view';
import { S2_DEFAULT, s2Facts } from '../src/simulations/warehouse-lake-lakehouse/state/facts';
import { warehouseLakeLakehouse } from '../src/simulations/warehouse-lake-lakehouse';
import { CATALOG } from '../src/platform/catalog';

const SEL = { profile: S2_DEFAULT.profile, format: S2_DEFAULT.format, optimization: S2_DEFAULT.optimization };

describe('Incremento C · contenido de los capítulos 1 y 9', () => {
  it('solo hay dos capítulos visibles (1 y 9) y los pendientes no se ofrecen', () => {
    // Genérico: los capítulos disponibles crecen con cada incremento; deben estar ordenados y conservar el 1 y el 9.
    const ids = CHAPTERS.map((c) => c.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(ids).toEqual(expect.arrayContaining([1, 9]));
    expect(PENDING_CHAPTERS.some((c) => isAvailableChapter(c.id))).toBe(false);
    expect(PENDING_CHAPTERS.map((c) => c.id)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1).filter((id) => !ids.includes(id)));
    for (const c of CHAPTERS) {
      expect(c.variants.length, `capítulo ${c.id}`).toBeGreaterThan(0);
      expect(c.stages.length).toBeGreaterThan(0);
      expect(c.notes.length).toBeGreaterThan(0);
      expect(c.limitations.length).toBeGreaterThan(0);
    }
    expect(chapterById(1).variants.map((v) => v.id)).toEqual(['s0', 's1', 'lake-governed', 'parquet-not-table']);
    expect(chapterById(9).variants.map((v) => v.id)).toEqual(['complete', 'absent', 'incomplete', 'stale-safe', 'stale-unsafe']);
  });

  it('el módulo está registrado como disponible en el catálogo', () => {
    const entry = CATALOG.find((e) => (e.status === 'available' ? e.module.meta.id : e.meta.id) === 'warehouse-lake-lakehouse');
    expect(entry?.status).toBe('available');
    expect(warehouseLakeLakehouse.meta.title).toBe('Data Warehouse, Data Lake y Lakehouse');
  });

  it('hay ataques a concepciones erróneas: Lake gobernado y Parquet no es una tabla transaccional', () => {
    const v = chapterById(1).variants;
    expect(v.find((x) => x.id === 'lake-governed')?.note).toMatch(/sin esquema/);
    expect(v.find((x) => x.id === 'parquet-not-table')?.note).toMatch(/nunca existió como versión/);
  });

  it('los términos del glosario de cada capítulo existen y el núcleo tiene como máximo dos', () => {
    for (const c of CHAPTERS) {
      expect(c.terms.core.length).toBeLessThanOrEqual(2);
      for (const id of [...c.terms.core, ...c.terms.support]) expect(termById(id), `${c.id}:${id}`).toBeDefined();
      for (const id of [...c.terms.core, ...c.terms.support]) expect(termById(id)?.modules).toContain('warehouse-lake-lakehouse');
    }
    // Formato de archivo, formato de tabla, catálogo y motor son términos distintos; también las cuatro podas.
    for (const id of ['file-format', 'table-format', 'technical-catalog', 'query-engine', 'partition-pruning', 'projection-pruning', 'data-skipping', 'predicate-pushdown']) expect(termById(id)).toBeDefined();
  });

  it('cada pregunta declara objetivo, contexto, evidencia, revelaciones, respuesta, porqué, concepciones y demostración', () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(8);
    const ids = new Set<string>();
    for (const q of QUESTIONS) {
      expect(ids.has(q.id), q.id).toBe(false);
      ids.add(q.id);
      for (const f of ['prompt', 'objective', 'context', 'demo', 'answer', 'why'] as const) expect(q[f].length, `${q.id}.${f}`).toBeGreaterThan(10);
      expect(q.misconceptions.length).toBeGreaterThan(0);
      expect(q.evidence.length).toBeGreaterThan(0);
      expect(q.reveals).toContain('chapter:conclusion');
      for (const k of [...q.evidence, ...q.reveals]) expect(ELEMENT_KEYS[k], `${q.id} → ${k}`).toBeDefined();
      expect(q.evidence.filter((k) => q.reveals.includes(k)), q.id).toEqual([]);
    }
    expect(questionsOf(1).length).toBeGreaterThanOrEqual(4);
    expect(questionsOf(9).length).toBeGreaterThanOrEqual(4);
  });

  it('las cifras de las respuestas salen del dominio (no se escriben a mano)', () => {
    const q11 = QUESTIONS.find((q) => q.id === 'q1-1')!;
    expect(q11.answer).toContain('280.000');
    expect(q11.answer).toContain('Bogotá 175.000');
    const q91 = QUESTIONS.find((q) => q.id === 'q9-1')!;
    const none = s2Facts({ ...S2_DEFAULT, optimization: 'none' });
    const part = s2Facts({ ...S2_DEFAULT, optimization: 'partition' });
    expect(q91.answer).toContain(`${fmtInt(none.totals.bytesSimulated)} bytes simulados`);
    expect(q91.answer).toContain(`${fmtInt(part.totals.bytesSimulated)} bytes simulados`);
    expect([none.totals.bytesSimulated, part.totals.bytesSimulated]).toEqual([816, 408]);
    const q94 = QUESTIONS.find((q) => q.id === 'q9-4')!;
    expect(q94.answer).toContain('DIVERGENTE');
    expect(q94.answer).toContain('falta ciudad=Bogotá');
  });

  it('el candado: lo que una pregunta necesita como evidencia nunca se oculta; sin candado no se oculta nada', () => {
    for (const c of CHAPTERS) {
      expect(concealedKeys(c.id, false).size).toBe(0);
      const hidden = concealedKeys(c.id, true);
      for (const q of questionsOf(c.id)) {
        for (const k of q.evidence) expect(hidden.has(k), `${q.id} evidencia ${k}`).toBe(false);
      }
      expect(hidden.has('chapter:conclusion')).toBe(true);
      expect(hidden.has('narrative:result')).toBe(true);
    }
  });

  it('las conclusiones se derivan de ejecuciones del dominio', () => {
    const c1 = buildView(1, 's0', 'lakehouse', SEL, 0).facts;
    expect(chapterById(1).conclusion(c1)).toContain('280.000');
    const c1b = buildView(1, 's1', 'lakehouse', SEL, 0).facts;
    expect(chapterById(1).conclusion(c1b)).toContain('290.000');
    const c9 = buildView(9, 'complete', 'lake', SEL, 0).facts;
    expect(chapterById(9).conclusion(c9)).toMatch(/Bogotá 120\.000, Cali 200\.000, Medellín 150\.000/);
    const unsafe = buildView(9, 'stale-unsafe', 'lake', { ...SEL, profile: 'lakehouse' }, 0).facts;
    expect(chapterById(9).conclusion(unsafe)).toContain('DIVERGENTE');
    expect(CHAPTER_MODULES.length).toBeGreaterThanOrEqual(2);
  });
});
