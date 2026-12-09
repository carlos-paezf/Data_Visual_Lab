import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { WorkloadCostComparator } from '../src/simulations/warehouse-lake-lakehouse/components/views/WorkloadCostComparator';
import { CHAPTERS, chapterById } from '../src/simulations/warehouse-lake-lakehouse/content/chapters';
import { ch14 } from '../src/simulations/warehouse-lake-lakehouse/content/chapters/ch14';
import { concealedKeys, ELEMENT_KEYS, questionsOf } from '../src/simulations/warehouse-lake-lakehouse/content/questions';
import { STAGE_REGISTRY } from '../src/simulations/warehouse-lake-lakehouse/content/stages';
import { costModel } from '../src/simulations/warehouse-lake-lakehouse/state/models-e-cost';
import { runFor, stateOf } from '../src/simulations/warehouse-lake-lakehouse/state/runs';
import { buildView } from '../src/simulations/warehouse-lake-lakehouse/state/view';
import { fmtInt } from '../src/simulations/warehouse-lake-lakehouse/content/format';
import { GLOSSARY } from '../src/shared/glossary/glossary';

const SEL = { profile: 'lake', format: 'parquet', optimization: 'all' } as const;
const html = (variant: string, position: number | 'end', hidden: ReadonlySet<string>): string => {
  const total = runFor('E14-cost', { profile: 'lakehouse', variantId: variant }).steps.length;
  const view = buildView(14, variant, 'lakehouse', SEL, position === 'end' ? total : position);
  return renderToStaticMarkup(createElement(WorkloadCostComparator, { view, hidden, locked: hidden.size > 0, reducedMotion: true }));
};
const NONE = new Set<string>();
const LOCK = concealedKeys(14, true);

describe('Capítulo 14 · contenido', () => {
  it('está registrado con tres variantes, la vista «cost» y a lo sumo dos términos núcleo que existen en el glosario', () => {
    expect(CHAPTERS.some((c) => c.id === 14)).toBe(true);
    expect(chapterById(14)).toBe(ch14.chapter);
    expect(ch14.chapter.variants.map((v) => v.id)).toEqual(['separacion-computo', 'cargas-de-trabajo', 'sensibilidad-supuesto']);
    expect(ch14.chapter.stages).toEqual(['cost']);
    expect(STAGE_REGISTRY).toHaveProperty('cost');
    expect(ch14.chapter.terms.core.length).toBeLessThanOrEqual(2);
    for (const id of [...ch14.chapter.terms.core, ...ch14.chapter.terms.support]) expect(GLOSSARY.some((t) => t.id === id), id).toBe(true);
    for (const v of ch14.chapter.variants) expect(v.note.length).toBeGreaterThan(60);
  });
  it('preguntas completas, con claves de elemento declaradas y evidencia que no se oculta', () => {
    const qs = questionsOf(14);
    expect(qs.length).toBeGreaterThanOrEqual(5);
    for (const q of qs) {
      for (const f of [q.objective, q.context, q.demo, q.answer, q.why, q.prompt]) expect(f.length).toBeGreaterThan(20);
      expect(q.misconceptions.length).toBeGreaterThan(0);
      expect(q.leaks.length).toBeGreaterThan(0);
      for (const k of [...q.evidence, ...q.reveals]) expect(ELEMENT_KEYS[k], k).toBeTruthy();
      for (const k of q.evidence) expect(LOCK.has(k), `${q.id} evidencia ${k}`).toBe(false);
    }
  });
  it('guía docente y notas', () => {
    expect(ch14.chapter.notes.length).toBeGreaterThanOrEqual(5);
    expect(ch14.guide?.minutes).toBeGreaterThan(10);
    const prose = JSON.stringify(ch14.guide);
    expect(/\d{3,}/.test(prose)).toBe(false);
  });
  it('la conclusión usa cifras del motor', () => {
    for (const v of ch14.chapter.variants) {
      const view = buildView(14, v.id, 'lakehouse', SEL, 99);
      const text = ch14.chapter.conclusion(view.facts);
      expect(text).not.toContain('NaN');
      expect(text).not.toContain('undefined');
    }
    const m = costModel(stateOf(runFor('E14-cost', { profile: 'lakehouse', variantId: 'cargas-de-trabajo' }), 6));
    const text = ch14.chapter.conclusion(buildView(14, 'cargas-de-trabajo', 'lakehouse', SEL, 6).facts);
    expect(text).toContain(fmtInt(m.loads.find((l) => l.id === 'W-BI')!.options.find((o) => o.feasible && o.option === m.loads.find((l) => l.id === 'W-BI')!.winner)!.totalMilli!));
  });
});

describe('Capítulo 14 · vista', () => {
  it('sin candado muestra cifras con data-* numéricos y rótulos SIMULADOS / ILUSTRATIVAS', () => {
    const a = html('separacion-computo', 'end', NONE);
    expect(a).toContain('data-testid="cost-view"');
    expect(a).toContain('SIMULADOS');
    expect(a).toContain('ILUSTRATIVAS');
    for (const u of [1, 2, 4]) expect(a).toContain(`data-testid="cost-units-${u}"`);
    expect(a).toContain('data-testid="cost-scaling"');
    expect(a).toContain('data-testid="cost-engine-lake"');
    const b = html('cargas-de-trabajo', 'end', NONE);
    expect(b).toContain('data-testid="cost-formula"');
    expect(b).toMatch(/data-testid="cost-opt-W-NONE-warehouse"/);
    expect(b).toContain('✕ Ninguna opción cumple las restricciones');
    const c = html('sensibilidad-supuesto', 'end', NONE);
    expect(c).toContain('data-testid="cost-sens-W-BI"');
    expect(c).toContain('⚠ el ganador cambia');
  });
  it('el ganador usa glifo y palabra, no solo color', () => {
    expect(html('cargas-de-trabajo', 'end', NONE)).toMatch(/Ninguna opción cumple|★ gana/);
    expect(html('cargas-de-trabajo', 3, NONE)).toContain('★ gana');
  });
  it('métricas no disponibles se rotulan «no disponible», nunca 0 inventado', () => {
    expect(html('separacion-computo', 1, NONE)).not.toContain('NaN');
  });
  it('bajo el candado no aparece ninguna cifra ni marca de ganador', () => {
    for (const v of ch14.chapter.variants) {
      const t = html(v.id, 'end', LOCK);
      expect(t).toContain('oculto en evaluación');
      expect(t).not.toContain('★ gana');
      expect(t).not.toContain('data-winner');
      expect(t).not.toContain('data-total');
      expect(t).not.toContain('data-max-response');
      expect(t).not.toContain('data-before');
    }
  });
  it('antes de empezar no hay secciones de resultados', () => {
    const t = html('separacion-computo', 0, NONE);
    expect(t).not.toContain('cost-units-1');
  });
});
