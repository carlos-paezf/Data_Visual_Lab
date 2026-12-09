import { expect, test, type Page } from '@playwright/test';

/**
 * Revisión R3 del simulador CDC: pruebas geométricas de maquetación (R3-01 marcas del diagrama, R3-03 narrativa y pestañas a 1280×720,
 * R3-04 rejilla de Checkpoint Explorer a 4K, R3-08 tamaños de texto de los controles).
 */
const ROUTE = '/#/sim/change-data-capture';
const READY = '.app[data-module="change-data-capture"][data-ready="true"]';

async function open(page: Page, w: number, h: number, setup: string, until = '.cdc-views, .cdc-stage'): Promise<void> {
  await page.setViewportSize({ width: w, height: h });
  await page.goto(ROUTE);
  await page.locator(READY).waitFor();
  await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_cdc; const s = store.getState(); ${setup}; })()`);
  await page.locator(until).first().waitFor();
  await page.waitForTimeout(400);
}

type Box = { x: number; y: number; w: number; h: number };
const intersects = (a: Box, b: Box): boolean => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;

test.describe('CDC R3-01: marcas del nodo Origen', () => {
  for (const [w, h] of [[1366, 768], [1920, 1080]] as const) {
    test(`la marca «sin confirmar» no se superpone al importe (${w}×${h})`, async ({ page }) => {
      await open(page, w, h, 's.setChapter(2); s.set({ stage: "diagram" })', '.cdc-node-title');
      const max = await page.evaluate<number>('window.__dvl_cdc.playback.getSnapshot().max');
      let checked = 0;
      for (let at = 1; at <= max; at += 1) {
        await page.evaluate(`window.__dvl_cdc.playback.seek(${at})`);
        const pairs = await page.evaluate<{ mark: Box; amount: Box; text: string }[]>(`(() => {
          const rect = (e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
          return [...document.querySelectorAll('[data-testid="diagram-source-rows"] .cdc-row')].flatMap((row) => {
            const mark = row.querySelector('[data-testid="row-mark"]');
            const cells = row.querySelectorAll('.cdc-cell');
            if (!mark || cells.length < 3) return [];
            return [{ mark: rect(mark), amount: rect(cells[cells.length - 1]), text: mark.textContent }];
          });
        })()`);
        for (const p of pairs) {
          checked += 1;
          expect(intersects(p.mark, p.amount), `posición ${at}: la marca ${p.text} tapa el importe`).toBe(false);
        }
      }
      expect(checked, 'el capítulo 2 debe mostrar al menos una marca de fila en el origen').toBeGreaterThan(0);
    });
  }
});

test.describe('CDC R3-03: 1280×720 con las métricas abiertas', () => {
  for (const ch of [1, 11, 13, 16]) {
    test(`capítulo ${ch}: pestañas de vista y narrativa a la vista, sin recorte horizontal`, async ({ page }) => {
      await open(page, 1280, 720, `s.setChapter(${ch}); s.set({ showMetrics: true }); p.seek(2)`, '[data-testid="metrics"]');
      const r = await page.evaluate(() => {
        const rect = (e: Element) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, r: b.right, b: b.bottom }; };
        const stage = document.querySelector('.stage')!;
        const tabs = document.querySelector('.cdc-view-tabs');
        const narr = document.querySelector('.cdc-narr');
        const cards = [...document.querySelectorAll('.cdc-narr, .cdc-col, .cdc-l5-card, .cdc-l5-block, .cdc-l5-group')].map(rect);
        const cdcStage = document.querySelector('.cdc-stage')!;
        return {
          vw: innerWidth, vh: innerHeight, stage: rect(stage), tabs: tabs ? rect(tabs) : null, narr: narr ? rect(narr) : null,
          metrics: !!document.querySelector('[data-testid="metrics"]'), docH: document.documentElement.scrollHeight,
          clipped: cards.filter((c) => c.x < -0.5 || c.r > innerWidth + 0.5).length, overflowX: cdcStage.scrollWidth - cdcStage.clientWidth,
        };
      });
      expect(r.metrics).toBe(true);
      expect(r.docH, 'sin desplazamiento de página').toBeLessThanOrEqual(r.vh);
      expect(r.narr, 'tarjeta de narrativa').not.toBeNull();
      expect(r.narr!.y).toBeGreaterThanOrEqual(r.stage.y - 0.5);
      expect(r.narr!.b).toBeLessThanOrEqual(Math.min(r.vh, r.stage.b) + 0.5);
      if (ch !== 16) {
        expect(r.tabs, 'pestañas de vista').not.toBeNull();
        expect(r.tabs!.y).toBeGreaterThanOrEqual(r.stage.y - 0.5);
        expect(r.tabs!.b).toBeLessThanOrEqual(r.vh);
      }
      expect(r.clipped, 'tarjetas recortadas horizontalmente').toBe(0);
      expect(r.overflowX).toBeLessThanOrEqual(1);
    });
  }
});

test.describe('CDC R3-04: Checkpoint Explorer a 4K', () => {
  test('los rótulos de la rejilla de hechos no se solapan', async ({ page }) => {
    await open(page, 3840, 2160, 's.setChapter(11); s.set({ stage: "checkpoint" }); p.seek(p.getSnapshot().max)', '.cdc-ckpt-facts');
    const grids = await page.evaluate<Box[][]>(`[...document.querySelectorAll('.cdc-ckpt-facts')].map((g) => [...g.children].map((c) => { const b = c.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }))`);
    expect(grids.length).toBeGreaterThan(0);
    for (const cells of grids) {
      for (let i = 0; i < cells.length; i += 1) for (let j = i + 1; j < cells.length; j += 1) expect(intersects(cells[i], cells[j]), `celdas ${i} y ${j}`).toBe(false);
    }
    const spill = await page.evaluate(`[...document.querySelectorAll('.cdc-ckpt-facts > div')].filter((c) => c.scrollWidth > c.clientWidth + 1).length`);
    expect(spill).toBe(0);
  });
});

test.describe('CDC R3-08: textos de los controles', () => {
  test('«Operación N de M» y la velocidad miden al menos 12 px y siguen visibles con fontScale 1,4 a 1280×720', async ({ page }) => {
    await open(page, 1280, 720, 's.set({ fontScale: 1.4 })');
    const r = await page.evaluate(() => {
      const info = document.querySelector('.timeline-info')!;
      const speed = document.querySelector('.speeds button')!;
      const box = (e: Element) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
      return {
        infoPx: parseFloat(getComputedStyle(info).fontSize), speedPx: parseFloat(getComputedStyle(speed).fontSize),
        info: box(info), speed: box(speed), vw: innerWidth, vh: innerHeight,
        tabPx: parseFloat(getComputedStyle(document.querySelector('.cdc-view-tabs button')!).fontSize),
      };
    });
    expect(r.infoPx).toBeGreaterThanOrEqual(12);
    expect(r.speedPx).toBeGreaterThanOrEqual(12);
    expect(r.tabPx).toBeGreaterThanOrEqual(14);
    for (const b of [r.info, r.speed]) {
      expect(b.w).toBeGreaterThan(0);
      expect(b.h).toBeGreaterThan(0);
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.r).toBeLessThanOrEqual(r.vw + 0.5);
      expect(b.b).toBeLessThanOrEqual(r.vh + 0.5);
    }
  });

  test('el texto del diagrama escala con fontScale', async ({ page }) => {
    await open(page, 1920, 1080, 's.setChapter(2); s.set({ stage: "diagram" }); p.seek(3)', '.cdc-node-title');
    const size = () => page.evaluate<number>(`parseFloat(getComputedStyle(document.querySelector('.cdc-node-title')).fontSize) * (document.querySelector('.cdc-svg').getBoundingClientRect().width / document.querySelector('.cdc-svg').viewBox.baseVal.width)`);
    const base = await size();
    await page.evaluate(`window.__dvl_cdc.store.getState().set({ fontScale: 1.4 })`);
    await page.waitForTimeout(300);
    expect(await size()).toBeGreaterThan(base * 1.2);
  });
});

/** Fracción del alto de la tarjeta de narrativa que es visible dentro del viewport y del área del escenario. */
const narrativeProbe = (page: Page) => page.evaluate(() => {
  const narr = document.querySelector('.cdc-narr')!;
  const b = narr.getBoundingClientRect();
  const stage = document.querySelector('.stage')!.getBoundingClientRect();
  const top = Math.max(b.top, 0, stage.top); const bottom = Math.min(b.bottom, innerHeight, stage.bottom);
  const inside = (sel: string) => { const e = narr.querySelector(sel); if (!e) return false; const r = e.getBoundingClientRect(); return r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5 && r.bottom > r.top; };
  const scroll = document.querySelector('.cdc-scroll')!.getBoundingClientRect();
  return {
    visible: b.height > 0 ? Math.max(0, bottom - top) / b.height : 0, narr: { x: b.x, y: b.y, w: b.width, h: b.height },
    scroll: { x: scroll.x, y: scroll.y, w: scroll.width, h: scroll.height }, scrollBottom: scroll.bottom, narrTop: b.top,
    whatInside: inside('[data-k="what"]'), whyInside: inside('[data-k="why"]'), overflowY: getComputedStyle(narr).overflowY,
  };
});

test.describe('CDC R3-03 (a), R3-13: la narrativa reserva su espacio', () => {
  for (const fs of [1, 1.4]) {
    test(`cap. 11 a 1280×720 con fontScale ${fs}: la narrativa no cubre la vista y se ve al menos al 60 %`, async ({ page }) => {
      await open(page, 1280, 720, `s.setChapter(11); s.set({ showMetrics: true, fontScale: ${fs} }); p.seek(3)`, '.cdc-narr');
      const r = await narrativeProbe(page);
      expect(r.narrTop, 'la narrativa empieza donde acaba el área de la vista').toBeGreaterThanOrEqual(r.scrollBottom - 0.5);
      expect(r.visible).toBeGreaterThanOrEqual(0.6);
      expect(r.whatInside && r.whyInside, 'qué y por qué dentro de la tarjeta').toBe(true);
    });
  }
  test('R3-13: presentación cap. 11 a 1280×720 con fontScale 1,4 limita la altura de la narrativa con desplazamiento propio', async ({ page }) => {
    await open(page, 1280, 720, 's.setChapter(11); m.setMode("presentation"); s.set({ fontScale: 1.4 }); p.seek(3)', '.cdc-narr');
    const r = await narrativeProbe(page);
    expect(r.visible).toBeGreaterThanOrEqual(0.6);
    expect(r.narr.h).toBeLessThanOrEqual(720 * 0.34);
    expect(r.overflowY).toBe('auto');
    expect(r.whatInside && r.whyInside).toBe(true);
  });
  test('R3-12: presentación cap. 2 a 1366×768, la narrativa no tapa la tira «Checkpoint» del diagrama', async ({ page }) => {
    await open(page, 1366, 768, 's.setChapter(2); s.set({ stage: "diagram" }); m.setMode("presentation"); p.seek(p.getSnapshot().max)', '[data-testid="checkpoint-strip"]');
    const r = await page.evaluate(() => {
      const box = (e: Element) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
      const strip = document.querySelector('[data-testid="checkpoint-strip"] rect')!;
      const wrap = document.querySelector('.cdc-scroll')!.getBoundingClientRect();
      const sb = box(strip);
      return { strip: sb, narr: box(document.querySelector('.cdc-narr')!), scrollBottom: wrap.bottom, scrollTop: wrap.top };
    });
    expect(intersects(r.strip, r.narr), 'narrativa sobre la tira').toBe(false);
  });
  test('R3-14: 1920×1080, A− (0,85), cap. 13 presentación, variante optional, vista schemas: la narrativa es visible', async ({ page }) => {
    await open(page, 1920, 1080, 's.setChapter(13); s.setVariant("optional"); s.set({ stage: "schemas", fontScale: 0.85 }); m.setMode("presentation"); p.seek(p.getSnapshot().max)', '.cdc-narr');
    const r = await narrativeProbe(page);
    expect(r.visible).toBeGreaterThanOrEqual(0.6);
  });
});

test.describe('CDC R3-03 (b): resumen compacto de métricas', () => {
  for (const [ch, min] of [[1, 3], [13, 2]] as const) {
    test(`cap. ${ch} a 1280×720: todas las estrategias son visibles en la franja de métricas`, async ({ page }) => {
      await open(page, 1280, 720, `s.setChapter(${ch}); s.set({ showMetrics: true }); p.seek(3)`, '[data-testid="metrics"]');
      const r = await page.evaluate(() => {
        const wrap = document.querySelector('.metric-wrap')!.getBoundingClientRect();
        const blocks = [...document.querySelectorAll('.metric-block')].map((e) => { const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right }; });
        const el = document.querySelector('.metric-wrap')!;
        return { wrap: { top: wrap.top, bottom: wrap.bottom, left: wrap.left, right: wrap.right }, blocks, scrolls: el.scrollHeight > el.clientHeight + 1, h: wrap.height };
      });
      expect(r.blocks.length).toBeGreaterThanOrEqual(min);
      for (const b of r.blocks) {
        expect(b.top).toBeGreaterThanOrEqual(r.wrap.top - 1);
        expect(b.bottom, 'bloque de estrategia recortado').toBeLessThanOrEqual(r.wrap.bottom + 1);
        expect(b.right).toBeLessThanOrEqual(r.wrap.right + 1);
      }
      expect(r.scrolls, 'la franja no necesita desplazarse').toBe(false);
      expect(r.h).toBeLessThanOrEqual(110);
    });
  }
});

test.describe('CDC R3-03 (c): panel lateral a 1280 px', () => {
  test('el lateral no tapa la vista ni las métricas', async ({ page }) => {
    await open(page, 1280, 720, 's.setChapter(11); s.set({ showSide: true, sideTab: "explain" }); p.seek(3)', '.side-col');
    const r = await page.evaluate(() => {
      const box = (s: string) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
      return { side: box('.side-col'), col: box('.stage-col'), views: box('.cdc-views'), narr: box('.cdc-narr') };
    });
    expect(r.side).not.toBeNull();
    for (const k of ['col', 'views', 'narr'] as const) expect(intersects(r.side!, r[k]!), k).toBe(false);
  });
  test('con el lateral y las métricas abiertos (sin estado compacto previo) las métricas tampoco se solapan con el lateral', async ({ page }) => {
    await open(page, 1280, 720, 's.setChapter(11); s.set({ showSide: true, sideTab: "explain" }); p.seek(3)', '.side-col');
    await page.evaluate('window.__dvl_cdc.store.getState().set({ showMetrics: true })');
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
      const box = (s: string) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
      return { side: box('.side-col'), metrics: box('.metrics'), narr: box('.cdc-narr') };
    });
    if (r.side && r.metrics) expect(intersects(r.side, r.metrics)).toBe(false);
    if (r.side && r.narr) expect(intersects(r.side, r.narr)).toBe(false);
  });
});

test.describe('CDC R3-11: visor de código compartido', () => {
  test('los textos del visor miden al menos 12 px', async ({ page }) => {
    await open(page, 1920, 1080, 's.setChapter(3); s.set({ showSide: true, sideTab: "code" }); p.seek(4)', '.editor-head');
    const sizes = await page.evaluate(() => ['.editor-head', '.file', '.kind', '.exec', '.vars', '.annot', '.editor-foot', '.external']
      .flatMap((sel) => [...document.querySelectorAll(sel)].map((e) => ({ sel, px: parseFloat(getComputedStyle(e).fontSize) }))));
    expect(sizes.some((x) => x.sel === '.editor-head')).toBe(true);
    expect(sizes.some((x) => x.sel === '.kind')).toBe(true);
    expect(sizes.some((x) => x.sel === '.editor-foot')).toBe(true);
    for (const x of sizes) expect(x.px, x.sel).toBeGreaterThanOrEqual(12);
  });
});
