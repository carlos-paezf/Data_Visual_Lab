import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { saveDocShot } from './helpers';
import { chapterById } from '../src/simulations/warehouse-lake-lakehouse/content/chapters';
import { questionsOf } from '../src/simulations/warehouse-lake-lakehouse/content/questions';
import { fmtInt } from '../src/simulations/warehouse-lake-lakehouse/content/format';
import { buildView } from '../src/simulations/warehouse-lake-lakehouse/state/view';
import { storageObjects } from '../src/simulations/warehouse-lake-lakehouse/state/models-d';
import { queriesOf, totalsOf } from '../src/simulations/warehouse-lake-lakehouse/state/runs';

/**
 * Incremento D: capítulos 2 a 8 del simulador Warehouse / Lake / Lakehouse. Se ejecuta en Chromium y WebKit.
 * `window.__dvl_wll` existe solo en desarrollo o con VITE_DVL_BENCH=1.
 */
const ROUTE = '/#/sim/warehouse-lake-lakehouse';
const READY = '.app[data-module="warehouse-lake-lakehouse"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const END = 'p.seek(p.getSnapshot().max)';
const SEL = { profile: 'lake', format: 'parquet', optimization: 'all' } as const;
const CHAPTERS_D = [2, 3, 4, 5, 6, 7, 8] as const;
/** Elemento principal de la vista de cada capítulo (la primera que ofrece). */
const STAGE_TESTID: Readonly<Record<number, string>> = { 2: 'storage-explorer', 3: 'storage-explorer', 4: 'storage-explorer', 5: 'metadata-explorer', 6: 'format-explorer', 7: 'storage-explorer', 8: 'metadata-explorer' };
const SHORT: Readonly<Record<number, string>> = { 2: 'almacenamiento', 3: 'warehouse', 4: 'lake', 5: 'lakehouse', 6: 'formatos', 7: 'particionamiento', 8: 'metadatos' };

async function open(page: Page, setup = '', until = '.wll-stage'): Promise<void> {
  await page.goto(ROUTE);
  await page.locator(READY).waitFor();
  await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_wll; const s = store.getState(); ${setup}; })()`);
  await page.locator(until).first().waitFor();
  await page.waitForTimeout(250);
}
const pos = (page: Page) => page.evaluate<number>('window.__dvl_wll.playback.getSnapshot().position');
const inChapter = (ch: number, extra = '') => `s.setChapter(${ch}); ${extra}`;

test.describe('WLL D: carga de los capítulos 2 a 8', () => {
  for (const ch of CHAPTERS_D) {
    test(`capítulo ${ch}: carga sin errores, su vista principal aparece y el selector lo ofrece`, async ({ page }) => {
      const errors: string[] = [];
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('pageerror', (e) => errors.push(String(e)));
      await open(page, inChapter(ch, END), `[data-testid="${STAGE_TESTID[ch]}"]`);
      await expect(page.getByTestId(STAGE_TESTID[ch])).toBeVisible();
      const c = chapterById(ch);
      expect(await page.locator('#chapter-select option').allTextContents()).toContain(`${c.id}. ${c.title}`);
      expect(errors).toEqual([]);
    });

    test(`capítulo ${ch}: recorre todas las variantes hasta el final sin errores y con las cifras del dominio`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      await open(page, inChapter(ch));
      for (const v of chapterById(ch).variants) {
        await page.evaluate(`window.__dvl_wll.store.getState().setVariant(${JSON.stringify(v.id)})`);
        const max = await page.evaluate<number>('window.__dvl_wll.playback.getSnapshot().max');
        for (let i = 0; i <= max; i += 4) await page.evaluate(`window.__dvl_wll.playback.seek(${i})`);
        await page.evaluate('window.__dvl_wll.playback.seek(window.__dvl_wll.playback.getSnapshot().max)');
        await page.waitForTimeout(80);
        const conclusion = page.getByTestId('chapter-conclusion');
        if (await conclusion.count()) {
          const view = buildView(ch, v.id, v.focus, SEL, 10_000);
          const text = (await conclusion.innerText()).replace(/\s+/g, ' ');
          expect(text).toContain(chapterById(ch).conclusion(view.facts).replace(/\s+/g, ' ').slice(0, 80));
        }
      }
      expect(errors).toEqual([]);
    });
  }

  test('capítulo 7: el árbol por carpetas y los archivos abiertos de la última consulta son los del dominio', async ({ page }) => {
    await open(page, inChapter(7, `s.setVariant("mes"); ${END}`), '[data-testid="storage-explorer"]');
    const view = buildView(7, 'mes', 'lake', SEL, 10_000);
    const objs = storageObjects(view.focus.state);
    await expect(page.getByTestId('storage-objects').locator('tbody tr')).toHaveCount(objs.length);
    const last = queriesOf(view.focus.run).at(-1)!;
    expect(totalsOf(last.operators).filesOpened).toBe(6);
    await expect(page.getByTestId('storage-explorer')).toContainText('SIMULADOS');
    await expect(page.getByTestId('storage-explorer')).toContainText(fmtInt(objs[0].bytes));
  });

  test('capítulo 6: formatos y pestaña del inspector de Parquet con bytes SIMULADOS rotulados', async ({ page }) => {
    await open(page, inChapter(6, END), '[data-testid="format-explorer"]');
    for (const f of ['csv', 'json', 'avro', 'parquet']) await expect(page.getByTestId(`format-row-${f}`)).toBeVisible();
    await page.getByTestId('view-parquet').click();
    await expect(page.getByTestId('parquet-inspector')).toBeVisible();
    await expect(page.getByTestId('parquet-simulated-label')).toContainText('SIMULADOS');
    await page.getByTestId('parquet-group-select').selectOption({ index: 1 });
    await expect(page.getByTestId('parquet-stats')).toBeVisible();
  });

  test('capítulo 8: el esquema por fieldId y el contraejemplo por nombre', async ({ page }) => {
    await open(page, inChapter(8, `s.setVariant("rename-fieldid"); ${END}`), '[data-testid="metadata-explorer"]');
    await expect(page.getByTestId('meta-schema')).toBeVisible();
    await expect(page.getByTestId('meta-files-rewritten')).toHaveAttribute('data-value', '0');
    await page.evaluate('window.__dvl_wll.store.getState().setVariant("rename-name")');
    await page.evaluate('window.__dvl_wll.playback.seek(window.__dvl_wll.playback.getSnapshot().max)');
    await expect(page.getByTestId('meta-no-table')).toBeVisible();
  });
});

test.describe('WLL D: candado de evaluación', () => {
  for (const ch of CHAPTERS_D) {
    test(`capítulo ${ch}: bajo el candado ninguna superficie delata la respuesta ni el rótulo de la variante`, async ({ page }) => {
      await open(page, inChapter(ch, `m.setMode("evaluation", "clave"); ${END}`), '.wll-stage');
      await expect(page.locator('.app')).toHaveAttribute('data-mode', 'evaluation');
      const body = (await page.locator('.app').innerText()).toLowerCase();
      for (const q of questionsOf(ch)) for (const l of q.leaks) expect(body.includes(l.toLowerCase()), `${q.id} «${l}»`).toBe(false);
      await expect(page.getByTestId('chapter-conclusion')).toHaveCount(0);
    });
  }
});

test.describe('WLL D: accesibilidad (axe) en los cuatro modos', () => {
  const MODES: Record<string, string> = {
    presentación: 'm.setMode("presentation")',
    exploración: 'm.setMode("exploration"); s.set({ showSide: true })',
    laboratorio: 'm.setMode("lab"); s.set({ showSide: true })',
    evaluación: 'm.setMode("evaluation", "clave")',
  };
  const CASES: [number, string][] = [
    ...Object.keys(MODES).flatMap((m): [number, string][] => [[2, m], [6, m], [8, m]]),
    [3, 'exploración'], [4, 'laboratorio'], [5, 'presentación'], [7, 'evaluación'],
  ];
  for (const [ch, mode] of CASES) {
    for (const [w, h] of [[1920, 1080], [1280, 720]] as const) {
      test(`axe ${w}×${h} · capítulo ${ch} · ${mode}`, async ({ page }) => {
        await page.setViewportSize({ width: w, height: h });
        await open(page, inChapter(ch, `${MODES[mode]}; ${END}`));
        const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        const summary = violations.map((v) => `${v.id} [${v.impact}] ×${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
        expect(summary).toEqual([]);
      });
    }
  }
  test('axe · inspector de Parquet y evaluación con pregunta abierta', async ({ page }) => {
    await open(page, inChapter(6, `s.set({ stage: "parquet" }); ${END}`), '[data-testid="parquet-inspector"]');
    expect((await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations.map((v) => v.id)).toEqual([]);
    await open(page, inChapter(8, 'm.setMode("evaluation", "clave"); s.set({ question: { id: "q8-1", revealed: false } })'));
    expect((await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations.map((v) => v.id)).toEqual([]);
  });
});

test.describe('WLL D: geometría de las vistas nuevas', () => {
  const SIZES = [[1280, 720], [1366, 768], [1920, 1080], [2560, 1440], [3840, 2160]] as const;
  type Box = { x: number; y: number; w: number; h: number; r: number; b: number };
  /** Cada vista nueva con el capítulo y la pestaña que la muestran. */
  const VIEWS: [string, number, string][] = [['storage', 2, 'storage-explorer'], ['storage-7', 7, 'storage-explorer'], ['formats', 6, 'format-explorer'], ['parquet', 6, 'parquet-inspector'], ['metadata', 8, 'metadata-explorer']];
  for (const [name, ch, testId] of VIEWS) {
    for (const [w, h] of SIZES) {
      test(`${name} (capítulo ${ch}) a ${w}×${h}: conserva su mínimo, nada se superpone y la tipografía es legible`, async ({ page }) => {
        await page.setViewportSize({ width: w, height: h });
        const stage = name === 'parquet' ? 's.set({ stage: "parquet" }); ' : '';
        await open(page, inChapter(ch, `${stage}s.set({ showMetrics: true }); ${END}`), `[data-testid="${testId}"]`);
        const g = await page.evaluate(() => {
          const rect = (e: Element | null): Box | null => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
          const q = (s: string) => rect(document.querySelector(s));
          const text = [...document.querySelectorAll('.wll button, .wll td, .wll th, .wll dd, .wll dt, .wll li, .wll p, .wll h2, .wll h3, .wll h4, .wll label, .wll select')]
            .filter((e) => (e as HTMLElement).offsetParent !== null && !e.closest('.sr-only') && [...e.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0))
            .map((e) => ({ tag: e.tagName, fs: parseFloat(getComputedStyle(e).fontSize), cls: e.className, txt: (e.textContent ?? '').trim().slice(0, 30) }));
          return { scroll: q('.wll-scroll'), narr: q('.wll-narr'), metrics: q('.metrics'), vw: innerWidth, docW: document.documentElement.scrollWidth, text };
        });
        const min = Math.min(440, Math.max(220, 0.34 * h));
        expect(g.scroll, '.wll-scroll').not.toBeNull();
        expect(g.scroll!.h, 'altura garantizada de la vista').toBeGreaterThanOrEqual(min - 1);
        const boxes = [g.scroll, g.narr, g.metrics].filter((b): b is Box => b !== null);
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i], b = boxes[j];
          expect(a.x < b.r - 0.5 && b.x < a.r - 0.5 && a.y < b.b - 0.5 && b.y < a.b - 0.5, `superposición entre regiones ${i} y ${j}`).toBe(false);
        }
        expect(g.docW).toBeLessThanOrEqual(g.vw + 1);
        expect(g.text.filter((t) => t.fs < 11.99).map((t) => `${t.tag}.${t.cls}:${t.fs}:${t.txt}`)).toEqual([]);
      });
    }
  }
});

test.describe('WLL D: teclado', () => {
  test('capítulo 6: las pestañas Formatos e Inspector de Parquet se recorren con flechas', async ({ page }) => {
    await open(page, inChapter(6), '[data-testid="format-explorer"]');
    await page.getByTestId('view-formats').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('parquet-inspector')).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByTestId('format-explorer')).toBeVisible();
  });

  test('capítulo 7: las tablas con desplazamiento se alcanzan con Tab y las flechas avanzan la reproducción', async ({ page }) => {
    await open(page, inChapter(7, END), '[data-testid="storage-explorer"]');
    const region = page.locator('.wll-table-wrap[role="region"]').first();
    await expect(region).toHaveAttribute('tabindex', '0');
    await region.focus();
    await expect(region).toBeFocused();
    await page.evaluate('window.__dvl_wll.playback.seek(3)');
    await page.locator('body').click({ position: { x: 2, y: 2 } });
    await page.keyboard.press('ArrowRight');
    expect(await pos(page)).toBe(4);
  });
});

test.describe('WLL D: capturas de documentación', () => {
  for (const ch of CHAPTERS_D) {
    for (const [w, h] of [[1280, 720], [1920, 1080]] as const) {
      test(`captura del capítulo ${ch} a ${w}×${h}`, async ({ page, browserName }) => {
        await page.setViewportSize({ width: w, height: h });
        await open(page, inChapter(ch, `s.set({ showMetrics: true }); ${END}`), `[data-testid="${STAGE_TESTID[ch]}"]`);
        await page.evaluate(() => { document.querySelector('.wll-scroll')?.scrollTo(0, 0); });
        await page.waitForTimeout(150);
        await saveDocShot(page, browserName, `docs/capturas/wll-d-cap0${ch}-${SHORT[ch]}-${w}x${h}.png`);
      });
    }
  }
});
