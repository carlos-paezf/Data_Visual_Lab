import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { chapterById, isAvailableChapter, variantsOf } from '../src/simulations/medallion/content/chapters';
import { concealedKeys, questionsOf } from '../src/simulations/medallion/content/questions';
import { CONTRACTS_V1, CONTRACTS_V2, diffContracts } from '../src/simulations/medallion/domain';
import { contrastOf, gateChecks, productStages } from '../src/simulations/medallion/components/views/GateModel';
import { compareVariants, ledgerAt, versionsOf } from '../src/simulations/medallion/components/views/QuarantineModel';
import { stageViewById } from '../src/simulations/medallion/components/views';
import { runVariant } from '../src/simulations/medallion/state/scenario';
import { viewAt } from '../src/simulations/medallion/state/view';

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const run = (chapter: number, variant: string) => runVariant(variantsOf(chapterById(chapter)).find((v) => v.id === variant)!);
const total = (chapter: number, variant: string) => run(chapter, variant).metrics.goldTotal.value;
const endOf = (chapter: number, variant: string) => viewAt(chapterById(chapter), variant, run(chapter, variant).run.operations.length);
const RULE_IDS = ['R-IMPORTE-NO-NEGATIVO', 'R-REFERENCIAL-CLIENTE', 'R-FECHA-ESTRICTA', 'R-DEDUP-TXN'];

describe('E1 · capítulos 6, 7 y 8: contenido', () => {
  it('están disponibles, con base primero y al menos 3 preguntas situacionales con evidencia y conclusiones', () => {
    for (const id of [6, 7, 8]) {
      const c = chapterById(id);
      expect(isAvailableChapter(id)).toBe(true);
      expect(variantsOf(c)[0].id).toBe('base');
      const qs = questionsOf(id);
      expect(qs.length).toBeGreaterThanOrEqual(3);
      for (const q of qs) { expect(q.evidence.length, q.id).toBeGreaterThan(0); expect(q.reveals.length, q.id).toBeGreaterThan(0); }
      expect(concealedKeys(id, true).size).toBeGreaterThan(0);
      expect(concealedKeys(id, false).size).toBe(0);
    }
  });
});

describe('E1 · capítulo 6: contratos', () => {
  it('la versión 2.0 cambia los contratos y las reglas pero el total de Gold se mantiene en 280.000', () => {
    expect(total(6, 'base')).toBe(280000);
    expect(total(6, 'v2')).toBe(280000);
    expect(run(6, 'v2').run.request.contractVersion).toBe('2.0');
    expect(diffContracts(CONTRACTS_V1, CONTRACTS_V2).length).toBeGreaterThan(0);
  });
});

describe('E1 · capítulo 7: Quality Gates', () => {
  const decision = (variant: string) => run(7, variant).run.gates.find((g) => g.gate === 'bronze→silver')!;
  it('la decisión agregada depende de la política', () => {
    expect(decision('base').decision).toBe('partial');
    expect(decision('base').promoted.slice().sort()).toEqual(['R01', 'R02', 'R04', 'R08']);
    expect(decision('strict').decision).toBe('blocked');
    expect(decision('review').decision).toBe('review-required');
    expect(total(7, 'base')).toBe(280000);
  });
  it('block-all no calcula Gold y no lo muestra como cero', () => {
    expect(total(7, 'strict')).toBeNull();
    const s = productStages(endOf(7, 'strict'));
    expect(s.calculated.state).not.toBe('done');
    expect(s.calculated.total).toBeNull();
    expect(s.published.total).toBeNull();
  });
  it('una condición bloqueante sin evidencia no equivale a una cumplida', () => {
    const d = decision('sin-evidencia');
    expect(d.checks.some((c) => c.status === 'insufficient-evidence')).toBe(true);
    expect(d.decision).toBe('blocked');
    const c = contrastOf(endOf(7, 'sin-evidencia'));
    expect(c).not.toBeNull();
    expect(c!.real).toBe('blocked');
    expect(c!.naive).not.toBe('blocked');
    expect(c!.naivePromoted).toContain('R07');
    expect(c!.realPromoted).toHaveLength(0);
  });
  it('la excepción publica 320.000 con calidad con excepciones', () => {
    expect(total(7, 'exception')).toBe(320000);
    expect(productStages(endOf(7, 'exception')).quality).toBe('with-exceptions');
  });
  it('el estado de cada validación sigue la reproducción: antes de validar todo está pendiente', () => {
    const v = viewAt(chapterById(7), 'base', 1);
    const g = gateChecks(v, 'bronze→silver');
    expect(g.decided).toBe(false);
    expect([...g.evaluated.values()].every((x) => !x)).toBe(true);
  });
});

describe('E1 · capítulo 8: cuarentena y remediación', () => {
  it('Bronze no cambia y las cifras salen del motor', () => {
    expect(total(8, 'base')).toBe(280000);
    expect(total(8, 'correccion')).toBe(320000);
    expect(total(8, 'catalogo')).toBe(360000);
    expect(total(8, 'v2')).toBe(400000);
    expect(total(8, 'excepcion')).toBe(320000);
    const rows = compareVariants(endOf(8, 'base'));
    expect(rows).toHaveLength(5);
    for (const r of rows) expect(r.bronzeIntact, r.id).toBe(true);
    const by = (id: string) => rows.find((r) => r.id === id)!;
    expect(by('correccion').recovered).toEqual(['R06']);
    expect(by('catalogo').recovered).toEqual(['R07']);
    expect(by('v2').recovered).toEqual(['R06', 'R07']);
    expect(by('excepcion').quality).toBe('with-exceptions');
    expect(by('correccion').quality).toBe('ok');
  });
  it('el libro separa rechazados y duplicado excedente, y se reconstruye según la posición', () => {
    expect(ledgerAt(viewAt(chapterById(8), 'base', 0))).toHaveLength(0);
    const l = ledgerAt(endOf(8, 'base'));
    expect(l.filter((e) => e.entry.category === 'rejected').map((e) => e.entry.recordId)).toEqual(['R05', 'R06', 'R07']);
    expect(l.filter((e) => e.entry.category === 'duplicate-excess').map((e) => e.entry.recordId)).toEqual(['R03']);
    expect(l.every((e) => e.status === 'open')).toBe(true);
  });
  it('la corrección cierra R06 con historial, sin borrar la entrada', () => {
    const l = ledgerAt(endOf(8, 'correccion'));
    const r06 = l.find((e) => e.entry.recordId === 'R06')!;
    expect(r06.status).toBe('resolved');
    expect(r06.history.map((h) => h.event)).toContain('resuelto');
    expect(l.find((e) => e.entry.recordId === 'R05')!.status).toBe('open');
    const before = ledgerAt(viewAt(chapterById(8), 'correccion', 0)).find((e) => e.entry.recordId === 'R06')!;
    expect(before.status).toBe('open');
  });
  it('cada reproceso deja versiones nuevas y superadas', () => {
    const v = versionsOf(endOf(8, 'v2'));
    expect(v.silver.length).toBeGreaterThanOrEqual(2);
    expect(v.silver.filter((s) => s.current)).toHaveLength(1);
    expect(v.gold.some((g) => g.published)).toBe(true);
  });
});

describe('E1 · interfaz y candado de evaluación', () => {
  const NONE = new Set<string>();
  const render = (id: string, chapter: number, variant: string, position: number, locked: boolean) => {
    const c = chapterById(chapter);
    const v = viewAt(c, variant, position);
    return html(createElement(stageViewById(id)!.Component, { view: v, hidden: locked ? concealedKeys(chapter, true) : NONE, locked, reducedMotion: true }));
  };
  const VIEWS: readonly [string, number][] = [['contract', 6], ['gate', 7], ['quarantine', 8]];

  it('las tres vistas están registradas y renderizan sin el candado', () => {
    for (const [id, chapter] of VIEWS) {
      const out = render(id, chapter, 'base', run(chapter, 'base').run.operations.length, false);
      expect(out.length, id).toBeGreaterThan(200);
    }
  });
  it('bajo el candado no aparecen ids de regla ni estados del motor en ningún instante', () => {
    for (const [id, chapter] of VIEWS) {
      for (const variant of variantsOf(chapterById(chapter))) {
        const n = run(chapter, variant.id).run.operations.length;
        for (const p of [0, Math.floor(n / 2), n]) {
          const out = render(id, chapter, variant.id, p, true);
          const where = `${id}/${variant.id}@${p}`;
          for (const r of RULE_IDS) expect(out, where).not.toContain(r);
          expect(out, where).not.toContain('data-status');
          expect(out, where).not.toContain('data-verdict');
        }
      }
    }
  });
  it('bajo el candado la cuarentena no agrupa por clase ni revela estados ni remediaciones', () => {
    const out = render('quarantine', 8, 'correccion', run(8, 'correccion').run.operations.length, true);
    for (const t of ['Duplicado excedente', 'qv-rejected', 'qv-duplicates', 'resuelta', 'resuelto', 'data-state']) expect(out, t).not.toContain(t);
    expect(out).toContain('qv-all');
  });
  it('desbloqueada la cuarentena muestra clase, estado e historial', () => {
    const out = render('quarantine', 8, 'correccion', run(8, 'correccion').run.operations.length, false);
    expect(out).toContain('qv-rejected');
    expect(out).toContain('qv-duplicates');
    expect(out).toContain('qv-history');
  });
});
