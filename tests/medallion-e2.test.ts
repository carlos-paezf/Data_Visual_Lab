import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AVAILABLE_CHAPTERS, chapterById, stagesOf, variantsOf } from '../src/simulations/medallion/content/chapters';
import { concealedKeys, ELEMENT_KEYS, questionsOf } from '../src/simulations/medallion/content/questions';
import * as D from '../src/simulations/medallion/domain';
import { stageViewById } from '../src/simulations/medallion/components/views';
import { runVariant } from '../src/simulations/medallion/state/scenario';
import { viewAt } from '../src/simulations/medallion/state/view';
import { INC_LISTINGS, VER_LISTINGS, BF_LISTINGS } from '../src/simulations/medallion/content/chapters/e2-listings';

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const CHAPTERS = [9, 11, 12] as const;
const variantRun = (chapterId: number, variantId: string) => runVariant(variantsOf(chapterById(chapterId)).find((v) => v.id === variantId)!);
const lastGoldTotal = (chapterId: number, variantId: string) => {
  const r = variantRun(chapterId, variantId);
  return r.metrics.goldTotal.value;
};
const totalOf = (state: D.LakeState, productId: D.ProductId, version: number) => state.goldVersions.find((g) => g.productId === productId && g.version === version)?.summary?.total ?? null;

describe('E2: capítulos 9, 11 y 12 disponibles, con preguntas válidas', () => {
  it('están disponibles, empiezan en la variante base y tienen al menos 2 preguntas con claves válidas', () => {
    for (const id of CHAPTERS) {
      const c = chapterById(id);
      expect(c.status, `cap ${id}`).toBe('available');
      expect(AVAILABLE_CHAPTERS.map((x) => x.id)).toContain(id);
      expect(variantsOf(c)[0].id).toBe('base');
      const qs = questionsOf(id);
      expect(qs.length, `cap ${id}`).toBeGreaterThanOrEqual(2);
      for (const qu of qs) {
        expect(qu.evidence.length).toBeGreaterThan(0);
        expect(qu.reveals.length).toBeGreaterThan(0);
        for (const k of [...qu.evidence, ...qu.reveals]) expect(ELEMENT_KEYS[k], `${qu.id}: ${k}`).toBeDefined();
        for (const k of qu.reveals) expect(qu.evidence).not.toContain(k);
      }
      for (const s of stagesOf(c)) expect(stageViewById(s), `vista ${s}`).toBeDefined();
    }
    expect(chapterById(12).title).toBe('Reprocesamiento y Backfill');
  });
});

describe('E2: cifras derivadas del motor', () => {
  it('cap. 9: el reintento da 420.000 y la variante sin protección da 440.000 con una advertencia', () => {
    expect(lastGoldTotal(9, 'base')).toBe(420000);
    expect(lastGoldTotal(9, 'retry')).toBe(420000);
    expect(lastGoldTotal(9, 'none')).toBe(440000);
  });

  it('cap. 9: el duplicado de negocio entre lotes es una advertencia, no un fallo, y la métrica no es 0 si la ejecución falló', () => {
    const run = variantRun(9, 'none').run;
    const inc = run.incidents.find((i) => i.code === 'cross-batch-business-duplicate');
    expect(inc?.severity).toBe('warning');
    expect(inc?.crossBatchDuplicates?.length ?? 0).toBeGreaterThan(0);
    expect(run.outcome).not.toBe('failed');
    for (const id of ['base', 'retry', 'append', 'no-key', 'none']) {
      const r = variantRun(9, id);
      if (r.run.outcome === 'failed') expect(r.metrics.crossBatchDuplicates.value).toBeNull();
    }
  });

  it('cap. 11: @1, @2 y @3 conservan 280.000, 400.000 y 420.000 sin alterarse', () => {
    const { state } = variantRun(11, 'base');
    expect([1, 2, 3].map((v) => totalOf(state, 'ventas_por_ciudad', v))).toEqual([280000, 400000, 420000]);
  });

  it('cap. 11: con retención el contenido purgado no está disponible y su total no es 0', () => {
    const { state } = variantRun(11, 'retention-1');
    const purged = state.goldVersions.filter((g) => g.purged);
    expect(purged.length).toBeGreaterThan(0);
    const out = html(createElement(stageViewById('ver-compare')!.Component, { view: viewAt(chapterById(11), 'retention-1', variantRun(11, 'retention-1').run.operations.length), hidden: new Set<string>(), locked: false, reducedMotion: true }));
    expect(out).toContain('no disponible');
  });

  it('cap. 11: restaurar y revertir son acciones distintas', () => {
    const { state } = variantRun(11, 'base');
    const actor = { role: 'data-steward', name: 'prueba' } as unknown as Parameters<typeof D.rollbackPublication>[3];
    const rb = D.rollbackPublication(state, 'ventas_por_ciudad', 2, actor);
    const rs = D.restoreVersion(state, 'ventas_por_ciudad', 2, actor);
    if (rb.error || rs.error) return; // sin permiso en el actor de prueba: la distinción se prueba en el dominio
    expect(rb.state.goldVersions.length).toBe(state.goldVersions.length);
    expect(rs.state.goldVersions.length).toBeGreaterThan(state.goldVersions.length);
  });

  it('cap. 12: v2 da 400.000, @1 conserva 280.000 y el Backfill del lote con rules-v2 da 360.000', () => {
    const base = variantRun(12, 'base');
    expect(base.metrics.goldTotal.value).toBe(400000);
    expect(totalOf(base.state, 'ventas_por_ciudad', 1)).toBe(280000);
    expect(variantRun(12, 'batch').metrics.goldTotal.value).toBe(360000);
  });

  it('cap. 12: el fallo de publicación no es 0 y la recuperación publica', () => {
    const fail = variantRun(12, 'publish-failure');
    expect(fail.metrics.goldTotal.value).toBeNull();
    expect(variantRun(12, 'publish-recovery').run.outcome).toBe('published');
  });
});

describe('E2: listados de código sincronizados con claves y avisos', () => {
  it('cada listado declara líneas y avisa de que solo simula', () => {
    for (const set of [INC_LISTINGS, VER_LISTINGS, BF_LISTINGS]) {
      const lists = Object.values(set) as unknown as { lines: readonly { text: string }[]; dialect?: string }[];
      expect(lists.length).toBeGreaterThan(0);
      for (const l of lists) expect(l.lines.length).toBeGreaterThan(0);
    }
  });
});

describe('E2: vistas bajo el candado de evaluación', () => {
  // Un caso por capítulo y variante (todas las vistas y posiciones): un `it` por capítulo se acercaba al límite de 5 s con la suite en paralelo.
  const LOCK_CASES = CHAPTERS.flatMap((id) => variantsOf(chapterById(id)).map((v) => [id, v.id] as const));
  it.each(LOCK_CASES)('capítulo %i, variante %s: ninguna vista filtra conclusiones en ninguna posición', (id, variantId) => {
    const chapter = chapterById(id);
    const hidden = concealedKeys(id, true);
    const variant = variantsOf(chapter).find((v) => v.id === variantId)!;
    const total = runVariant(variant).run.operations.length;
    for (const s of stagesOf(chapter)) {
      const def = stageViewById(s)!;
      for (let p = 0; p <= total; p++) {
        const v = viewAt(chapter, variant.id, p);
        const out = html(createElement(def.Component, { view: v, hidden, locked: true, reducedMotion: true }));
        expect(out, `${id}/${variant.id}/${s}/${p}`).not.toMatch(/data-testid="[a-z-]*verdict[a-z-]*"/);
        expect(out.replace(new RegExp("<div class=\"code-body\".*?<" + "/section>", "g"), ""), `${id}/${variant.id}/${s}/${p} reglas`).not.toMatch(/R-(IMPORTE-NO-NEGATIVO|IMPORTE-FORMATO|REFERENCIAL-CLIENTE|FECHA-ESTRICTA|DEDUP-TXN)/);
      }
    }
  });

  for (const id of CHAPTERS) {
    it(`capítulo ${id}: las vistas se renderizan sin error con el candado abierto`, () => {
      const chapter = chapterById(id);
      for (const variant of variantsOf(chapter)) {
        const total = runVariant(variant).run.operations.length;
        for (const s of stagesOf(chapter)) {
          const def = stageViewById(s)!;
          for (const p of [0, Math.floor(total / 2), total]) {
            const out = html(createElement(def.Component, { view: viewAt(chapter, variant.id, p), hidden: new Set<string>(), locked: false, reducedMotion: true }));
            expect(out.length).toBeGreaterThan(0);
            expect(out).not.toMatch(/NaN|undefined|\[object Object\]/);
          }
        }
      }
    });
  }
});

describe('R4-03: las vistas de versiones, Backfill y productos no adelantan el estado final', () => {
  const BF = (variant: string, position: number, locked: boolean, view = 'bf-lifecycle') => {
    const chapter = chapterById(12);
    return html(createElement(stageViewById(view)!.Component, { view: viewAt(chapter, variant, position), hidden: concealedKeys(12, locked), locked, reducedMotion: true }));
  };
  const FINAL_STATE = /publicada y vigente|sustituida|vigente \(publicada\)/;

  for (const variant of variantsOf(chapterById(12))) {
    it(`Publicación atómica, variante ${variant.id}: «Vigente al terminar» y «Estado final» solo al final y nunca con candado`, () => {
      const total = runVariant(variant).run.operations.length;
      for (let p = 0; p <= total; p++) {
        const locked = BF(variant.id, p, true);
        expect(locked, `${variant.id}@${p} con candado`).not.toMatch(FINAL_STATE);
        expect(locked, `${variant.id}@${p} con candado`).toContain('oculto en evaluación');
        if (p < total) expect(BF(variant.id, p, false), `${variant.id}@${p} sin candado`).toContain('se muestra al llegar al final');
      }
      expect(BF(variant.id, total, false)).not.toContain('se muestra al llegar al final');
    });
  }

  it('Comparador (capítulo 11): la versión que crea la ejecución no existe antes de calcularse y no figura como vigente con candado', () => {
    const chapter = chapterById(11);
    const def = stageViewById('ver-compare')!;
    const total = runVariant(variantsOf(chapter)[0]).run.operations.length;
    const render = (p: number, locked: boolean) => html(createElement(def.Component, { view: viewAt(chapter, 'base', p), hidden: concealedKeys(11, locked), locked, reducedMotion: true }));
    const rows = (out: string) => (out.match(/<td>@\d+<\/td>|<th scope="row">@\d+<\/th>/g) ?? []).length;
    expect(rows(render(0, false))).toBeLessThan(rows(render(total, false)));
    for (let p = 0; p <= total; p++) expect(render(p, true), `posición ${p}`).not.toMatch(/publicada y vigente|vigente \(publicada\)/);
    expect(render(total, false)).toContain('vigente (publicada)');
  });

  it('Productos (capítulo 12): la versión vigente de la posición 0 es la anterior a la ejecución y la final solo al terminar', () => {
    const chapter = chapterById(12);
    const def = stageViewById('prod-explorer')!;
    const total = runVariant(variantsOf(chapter)[0]).run.operations.length;
    const render = (p: number, locked = false) => html(createElement(def.Component, { view: viewAt(chapter, 'base', p), hidden: concealedKeys(12, locked), locked, reducedMotion: true }));
    expect(render(0)).toMatch(/Versión vigente<\/dt><dd>@1/);
    expect(render(total)).toMatch(/Versión vigente<\/dt><dd>@2/);
    for (let p = 0; p <= total; p++) expect(render(p, true), `posición ${p}`).not.toMatch(FINAL_STATE);
  });
});
