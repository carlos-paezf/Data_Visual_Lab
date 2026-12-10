import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { saveDocShot } from './helpers';
import { CHAPTERS } from '../src/simulations/data-lineage/content/chapters';
import { traceFacts } from '../src/simulations/data-lineage/state/facts';

/**
 * Linaje de datos (Incremento C: capítulos 1 a 3). Se ejecuta en Chromium y WebKit.
 * El acceso `window.__dvl_dl` existe solo en desarrollo o con VITE_DVL_BENCH=1.
 */
const ROUTE = '/#/sim/data-lineage';
const READY = '.app[data-module="data-lineage"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SHOTS = 'docs/data-lineage/capturas';
const DOC = /9\d{8}/;

async function open(page: Page, setup = ''): Promise<void> {
  await page.goto(ROUTE);
  await page.locator(READY).waitFor();
  await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_dl; const s = store.getState(); ${setup}; })()`);
  await page.locator('.dl-stage').first().waitFor();
  await page.waitForTimeout(300);
}
const END = 'p.seek(p.getSnapshot().max)';
const seekEnd = (page: Page) => page.evaluate('window.__dvl_dl.playback.seek(window.__dvl_dl.playback.getSnapshot().max)');
const pos = (page: Page) => page.evaluate<number>('window.__dvl_dl.playback.getSnapshot().position');
const nodes = (page: Page) => page.locator('.dl-node:not(.ghost)');
const chapterSetup = (n: number, extra = '') => `s.setChapter(${n}); ${extra}`;

test.describe('DL: correcciones de la validación en navegador', () => {
  test('F1: ningún estado de ejecución aparece en inglés en la tarjeta, la barra, el historial ni el inspector', async ({ page }) => {
    await open(page, END);
    const text = async () => (await page.locator('body').innerText()) + (await page.getByTestId('progress-detail').innerText());
    expect(await text()).not.toMatch(/succeeded|failed|skipped/i);
    await expect(page.getByTestId('narrative')).toContainText('exitosa');
    await page.getByTestId('side-history').click();
    expect(await page.locator('body').innerText()).not.toMatch(/succeeded|failed|skipped/i);
    await page.evaluate(`window.__dvl_dl.store.getState().setChapter(2)`);
    await seekEnd(page);
    await page.locator('.dl-node', { hasText: 'ventas' }).first().click();
    await expect(page.getByTestId('node-inspector')).toContainText('exitosa');
    expect(await page.getByTestId('node-inspector').innerText()).not.toMatch(/succeeded|failed|skipped/i);
  });

  test('F2: en el paso 0 del capítulo 1 se ve la estructura como pendiente y la leyenda lo distingue del estado', async ({ page, browserName }) => {
    await open(page);
    expect(await pos(page)).toBe(0);
    const ghosts = await page.locator('[data-ghost-edge]').count();
    expect(ghosts).toBe(traceFacts('S0').up.edges);
    expect(await page.locator('[data-ghost-node]').count()).toBeGreaterThan(0);
    await expect(page.locator('.dl-edge[data-status]')).toHaveCount(0);
    await expect(page.getByTestId('legend-pending')).toContainText(`Pendiente en este paso (${ghosts})`);
    await expect(page.getByTestId('legend')).toContainText('no es un estado del linaje');
    const dash = await page.locator('[data-ghost-edge] path').first().getAttribute('stroke-dasharray');
    expect(dash).toBe('7 3 1 3');
    await seekEnd(page);
    await expect(page.locator('[data-ghost-edge]')).toHaveCount(0);
    await expect(page.locator('.dl-edge[data-status="confirmed"]')).toHaveCount(ghosts);
    await saveDocShot(page, browserName, `${SHOTS}/dl-c-cap01-pendiente-paso0.png`);
  });

  test('F3: las etiquetas de las aristas están calificadas y no hay dos iguales', async ({ page }) => {
    await open(page, chapterSetup(3, END));
    const labels = await page.locator('[data-edge-button]').allInnerTexts();
    const names = labels.map((l) => l.split('\n')[0].replace(/\s+[●◐◌?].*$/, '').trim());
    expect(names.length).toBe(13);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('raw.transacciones → val.transacciones');
    for (const n of names) expect(n).toMatch(/\./);
  });

  test('F4: Bogotá lista T004 y T001#2 con relación y motivo', async ({ page }) => {
    await open(page, END);
    await page.getByTestId('view-contributions').click();
    const rel = page.getByTestId('contrib-related');
    await expect(rel).toContainText('T004');
    await expect(rel).toContainText('importe-positivo@1');
    await expect(rel).toContainText('T001#2');
    await expect(rel).toContainText('T001#1');
    await expect(rel).not.toContainText('T006');
    expect(await rel.locator('li').count()).toBe(2);
    expect(await rel.innerText()).not.toMatch(/ v1 #\d/);
  });

  test('F5: a 720p con el panel cerrado el grafo completo cabe sin desplazamiento horizontal y los nombres no se truncan', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await open(page, chapterSetup(3, `s.set({ showSide: false }); ${END}`));
    const box = page.locator('.dl-canvas-wrap .fit-svg');
    await expect(box).toBeVisible();
    expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await expect(page.locator('.dl-canvas-wrap .fit-svg.scroll')).toHaveCount(0);
    const text = await page.locator('.dl-node:not(.ghost)').allInnerTexts();
    expect(text.join(' ')).not.toContain('…');
    const names = await page.locator('.dl-node:not(.ghost) title').allTextContents();
    expect(names).toContain('ind.ventas_por_ciudad');
    expect(names).toContain('importe-positivo@1');
    const label = await page.locator('[data-node="tbl:ind.ventas_por_ciudad"]').getAttribute('aria-label');
    expect(label).toContain('ind.ventas_por_ciudad');
  });
});
test.describe('DL: carga y capítulos', () => {
  test('se abre desde la biblioteca, ofrece los capítulos 1 a 3 y no produce errores', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('/');
    await page.getByTestId('open-data-lineage').click();
    await expect(page).toHaveURL(/#\/sim\/data-lineage$/);
    await page.locator(READY).waitFor();
    expect(await page.locator('#chapter-select option').allTextContents()).toEqual(CHAPTERS.map((c) => `${c.id}. ${c.title}`));
    expect(await page.evaluate(() => typeof (window as unknown as { __dvl_dl?: unknown }).__dvl_dl)).toBe('object');
    await expect(page.getByTestId('graph-view')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('capítulo 1: el grafo ascendente muestra las aristas, la leyenda y lo oculto contado', async ({ page, browserName }) => {
    await open(page, END);
    await expect(nodes(page)).toHaveCount(10);
    await expect(page.getByTestId('legend')).toBeVisible();
    await expect(page.getByTestId('hidden-depth')).toContainText('0 ocultos');
    await page.getByTestId('depth-1').click();
    await expect(page.getByTestId('hidden-depth')).toContainText(`${traceFacts('S0').up.hiddenAtDepth1} ocultos`);
    await expect(nodes(page)).toHaveCount(2);
    await page.getByTestId('depth-all').click();
    await page.getByTestId('dir-downstream').click();
    await expect(page.getByTestId('graph-summary')).toContainText('Alcanza');
    await page.getByTestId('view-contributions').click();
    await expect(page.getByTestId('contrib-summary')).toContainText('contribuyentes distintos');
    await expect(page.getByTestId('contrib-reconstruction')).toContainText('Exacta');
    await saveDocShot(page, browserName, `${SHOTS}/dl-c-cap01-contribuciones.png`);
  });

  test('teclado en el grafo: Tab entra, las flechas se mueven entre nodos e Intro selecciona', async ({ page }) => {
    await open(page, END);
    const start = await page.getByTestId('graph-start').innerText();
    await page.locator('.dl-node[tabindex="0"]').focus();
    await expect(page.locator('.dl-node:focus')).toHaveCount(1);
    const before = await page.evaluate(() => document.activeElement?.getAttribute('data-node'));
    await page.keyboard.press('ArrowLeft');
    const after = await page.evaluate(() => document.activeElement?.getAttribute('data-node'));
    expect(after).not.toBe(before);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('graph-start')).not.toHaveText(start);
    await expect(page.locator('.dl-node.selected')).toHaveCount(1);
  });

  test('capítulo 3 abre al inicio con el grafo vacío y cada arista aparece con su operación; E6 degrada dos', async ({ page, browserName }) => {
    await open(page, chapterSetup(3));
    expect(await pos(page)).toBe(0);
    await expect(page.getByTestId('graph-summary')).toContainText('aún no emitidas');
    await page.getByTestId('toggle-side').click().catch(() => undefined);
    await page.evaluate(`window.__dvl_dl.playback.seek(window.__dvl_dl.playback.getSnapshot().max)`);
    await expect(page.locator('.dl-edge.s-confirmed')).toHaveCount(13);
    await expect(page.locator('.dl-edge.s-declared')).toHaveCount(0);
    await page.locator('#variant-select').selectOption('e6').catch(async () => { await page.evaluate(`window.__dvl_dl.store.getState().setVariant('e6')`); });
    await page.evaluate(`const { playback: p } = window.__dvl_dl; ${END}`);
    await expect(page.locator('.dl-edge.s-declared')).toHaveCount(2);
    await expect(page.locator('.dl-edge.s-confirmed')).toHaveCount(11);
    await expect(page.getByTestId('legend')).toContainText('Declarado (2)');
    await saveDocShot(page, browserName, `${SHOTS}/dl-c-cap03-e6.png`);
  });

  test('capítulo 2: inspector de nodo con las cuatro familias y rol que redacta `documento`', async ({ page }) => {
    await open(page, chapterSetup(2, END));
    await page.locator('.dl-node', { hasText: 'ventas' }).first().click();
    await expect(page.getByTestId('node-inspector')).toBeVisible();
    for (const f of ['technical', 'business', 'operational', 'provenance']) await expect(page.locator(`[data-family="${f}"]`)).toBeVisible();
    await page.getByTestId('view-records').click();
    await page.getByTestId('record-dataset').selectOption('silver.ventas');
    await expect(page.getByTestId('role-analista')).toHaveAttribute('aria-checked', 'true');
    const analista = await page.getByTestId('record-values').innerText();
    expect(analista).toContain('restringido');
    expect(analista).not.toMatch(DOC);
    await page.getByTestId('role-auditor').click();
    const auditor = await page.getByTestId('record-values').innerText();
    expect(auditor).not.toMatch(DOC);
    expect(auditor).toContain('•');
    await page.getByTestId('role-custodio').click();
    expect(await page.getByTestId('record-values').innerText()).toMatch(DOC);
    await page.getByTestId('role-analista').click();
    expect(await page.locator('#root').innerHTML()).not.toMatch(DOC);
  });

  test('evaluación: la respuesta de la pregunta no queda visible y la evidencia sí', async ({ page }) => {
    await open(page, chapterSetup(1, END));
    await page.evaluate(`window.__dvl_dl.modes.setMode('evaluation', 'clave-7')`);
    await page.waitForTimeout(200);
    await expect(page.getByTestId('graph-canvas')).toBeVisible();
    await expect(page.getByTestId('graph-summary')).toHaveCount(0);
    await expect(page.getByTestId('chapter-conclusion')).toHaveCount(0);
    await expect(page.locator('[data-masked="true"]').first()).toBeVisible();
  });
});

const SIZES = [[1920, 1080], [1280, 720]] as const;
const VIEWS: { id: string; setup: string; shot: string }[] = [
  { id: 'cap 1 paso 0 (pendientes)', setup: chapterSetup(1), shot: 'cap01-paso0' },
  { id: 'cap 1 ascendente', setup: chapterSetup(1, END), shot: 'cap01-ascendente' },
  { id: 'cap 2 inspector', setup: `${chapterSetup(2, END)}; s.selectNode('tbl:silver.ventas')`, shot: 'cap02-inspector' },
  { id: 'cap 2 registros', setup: `${chapterSetup(2, END)}; s.set({ stage: 'records' }); s.setRecord({ dataset: 'silver.ventas', ordinal: 1 })`, shot: 'cap02-registros' },
  { id: 'cap 3 paso intermedio', setup: chapterSetup(3, 'p.seek(14)'), shot: 'cap03-construccion' },
];

for (const [width, height] of SIZES) {
  test.describe(`DL ${height}p: sin desbordes, axe y capturas`, () => {
    test.use({ viewport: { width, height } });
    for (const v of VIEWS) {
      test(`${v.id}`, async ({ page, browserName }) => {
        await open(page, v.setup);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(1);
        const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        expect(results.violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
        await saveDocShot(page, browserName, `${SHOTS}/dl-c-${v.shot}-${height}p.png`);
      });
    }
  });
}
