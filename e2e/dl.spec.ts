import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { saveDocShot } from './helpers';
import { CHAPTERS } from '../src/simulations/data-lineage/content/chapters';
import { traceFacts } from '../src/simulations/data-lineage/state/facts';

/**
 * Linaje de datos (Incrementos C y D: capítulos 1 a 9). Se ejecuta en Chromium y WebKit.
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
    await page.locator('.dl-node[data-node*="ventas"]').first().click();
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
    await expect(page.getByTestId('legend')).toContainText('no un estado del linaje');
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
  test('se abre desde la biblioteca, ofrece los capítulos 1 a 16 y no produce errores', async ({ page }) => {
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
    await page.evaluate(`window.__dvl_dl.playback.seek(window.__dvl_dl.playback.getSnapshot().max)`);
    await expect(page.locator('.dl-edge.s-confirmed')).toHaveCount(13);
    await expect(page.locator('.dl-edge.s-declared')).toHaveCount(0);
    await page.locator('#variant-select').selectOption('e6');
    await page.evaluate(`const { playback: p } = window.__dvl_dl; ${END}`);
    await expect(page.locator('.dl-edge.s-declared')).toHaveCount(2);
    await expect(page.locator('.dl-edge.s-confirmed')).toHaveCount(11);
    await expect(page.getByTestId('legend')).toContainText('Declarado (2)');
    await saveDocShot(page, browserName, `${SHOTS}/dl-c-cap03-e6.png`);
  });

  test('capítulo 2: inspector de nodo con las cuatro familias y rol que redacta `documento`', async ({ page }) => {
    await open(page, chapterSetup(2, END));
    await page.locator('.dl-node[data-node*="ventas"]').first().click();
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
  { id: 'cap 4 columnas', setup: chapterSetup(4, END), shot: 'cap04-columnas' },
  { id: 'cap 5 contribuciones', setup: chapterSetup(5, END), shot: 'cap05-contribuciones' },
  { id: 'cap 6 grafo y control', setup: chapterSetup(6, END), shot: 'cap06-control' },
  { id: 'cap 7 join duplicado', setup: chapterSetup(7, END), shot: 'cap07-join' },
  { id: 'cap 8 agregaciones', setup: chapterSetup(8, END), shot: 'cap08-agregaciones' },
  { id: 'cap 9 ejecuciones', setup: chapterSetup(9, END), shot: 'cap09-ejecuciones' },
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

test.describe('DL: capítulos 4 a 9', () => {
  const variant = (id: string) => `s.setVariant('${id}')`;
  const text = (page: Page, id: string) => page.getByTestId(id).innerText();

  test('capítulo 4: la tabla de columnas separa renombre, cálculo y copia, y la clave de integración no aporta valor', async ({ page, browserName }) => {
    await open(page, chapterSetup(4, END));
    const overview = page.getByTestId('columns-overview');
    await expect(overview).toBeVisible();
    const t = await overview.innerText();
    expect(t).toContain('renombre');
    expect(t).toContain('cálculo');
    expect(t).toContain('copia');
    expect(await text(page, 'columns-summary')).toContain('silver.ventas.cliente_id');
    expect(await page.locator('body').innerText()).toContain('no aporta valor');
    await open(page, `${chapterSetup(4, END)}; ${variant('gold')}`);
    await seekEnd(page);
    await expect(page.getByTestId('columns-up')).toContainText('total_cop');
    await saveDocShot(page, browserName, `${SHOTS}/dl-d-cap04-gold.png`);
  });

  test('capítulo 5: Bogotá separa contribuyentes y evidencia informativa', async ({ page }) => {
    await open(page, chapterSetup(5, END));
    await expect(page.getByTestId('contrib-reconstruction')).toContainText('Exacta');
    await expect(page.getByTestId('contrib-related')).toContainText('T004');
    await page.getByTestId('view-records').click();
    await expect(page.getByTestId('record-values')).toBeVisible();
  });

  test('capítulo 6: la regla llega a val.transacciones como control y la columna por copia y filtro', async ({ page }) => {
    await open(page, chapterSetup(6, END));
    await expect(page.locator('.dl-node[data-node*="importe"]').first()).toBeVisible();
    await page.getByTestId('view-columns').click();
    const t = await text(page, 'columns-overview');
    expect(t).toContain('copia');
    expect(t).toContain('filtro');
    expect(await text(page, 'columns-table-deps')).toContain('control');
    await open(page, `${chapterSetup(6, END)}; ${variant('e4')}`);
    await seekEnd(page);
    await expect(page.locator('.dl-node[data-node="rule:importe-positivo@2"]').first()).toBeVisible();
  });

  test('capítulo 7: Bogotá se infla con C01 repetido y se recupera con dimensionDedupe', async ({ page }) => {
    await open(page, chapterSetup(7, END));
    await page.getByTestId('view-contributions').click();
    await expect(page.getByTestId('contrib-summary')).toContainText('275.000');
    await open(page, `${chapterSetup(7, END)}; ${variant('recuperada')}; s.set({ stage: 'contributions' })`);
    await seekEnd(page);
    await expect(page.getByTestId('contrib-summary')).toContainText('175.000');
    await page.getByTestId('view-graph').click();
    await expect(page.locator('.dl-node[data-node*="dedup.clientes"]').first()).toBeVisible();
  });

  test('capítulo 8: el total se reconstruye con sus contribuyentes y n_ventas cuenta filas', async ({ page }) => {
    await open(page, chapterSetup(8, END));
    await expect(page.getByTestId('contrib-reconstruction')).toContainText('Exacta');
    await expect(page.getByTestId('contrib-summary')).toContainText('280.000');
    await page.getByTestId('view-columns').click();
    await expect(page.getByTestId('columns-summary')).toContainText('n_ventas');
    await open(page, `${chapterSetup(8, END)}; ${variant('e8')}`);
    await seekEnd(page);
    await expect(page.getByTestId('contrib-summary')).toContainText('775.000');
  });

  test('capítulo 9: línea de tiempo de ejecuciones, aristas de ejecución y E6 declarada', async ({ page, browserName }) => {
    await open(page, chapterSetup(9));
    await expect(page.getByTestId('runs-timeline')).toBeVisible();
    await expect(page.getByTestId('runs-timeline').locator('tbody tr')).toHaveCount(8);
    expect(await page.locator('body').innerText()).not.toMatch(/succeeded|failed|skipped/i);
    await seekEnd(page);
    await expect(page.getByTestId('run-edges').locator('li')).toHaveCount(3);
    await open(page, `${chapterSetup(9, END)}; ${variant('e7')}`);
    await seekEnd(page);
    await expect(page.getByTestId('runs-timeline').locator('tbody tr')).toHaveCount(16);
    expect(await text(page, 'runs-timeline')).toContain('la entrada no cambió');
    await open(page, `${chapterSetup(9, END)}; ${variant('e6')}`);
    await seekEnd(page);
    await expect(page.getByTestId('run-detail')).toContainText('perdió su evidencia');
    await expect(page.getByTestId('run-edges').locator('li')).toHaveCount(3);
    await saveDocShot(page, browserName, `${SHOTS}/dl-d-cap09-e6.png`);
  });

  test('el analista no recibe `documento` en ningún capítulo 4 a 9', async ({ page }) => {
    for (const n of [4, 5, 6, 7, 8, 9]) {
      await open(page, chapterSetup(n, END));
      expect(await page.locator('#root').innerHTML(), `capítulo ${n}`).not.toMatch(/(?<![\d.])9\d{8}(?!\d)/);
    }
  });

  test('evaluación: en los capítulos 4 a 9 la respuesta no queda visible y la evidencia de la pregunta sí', async ({ page }) => {
    for (const n of [4, 5, 7, 9]) {
      await open(page, chapterSetup(n, END));
      await page.evaluate(`window.__dvl_dl.modes.setMode('evaluation', 'clave-7')`);
      await page.waitForTimeout(200);
      await expect(page.getByTestId('chapter-conclusion'), `capítulo ${n}`).toHaveCount(0);
      if (n !== 5) await expect(page.locator('[data-masked="true"]').first()).toBeVisible();
    }
  });
});

test.describe('DL: G1 y G2, el grafo cabe y la leyenda no se corta a 720p', () => {
  test.use({ viewport: { width: 1280, height: 720 } });
  for (const side of [true, false]) {
    test(`G1: el grafo completo del capítulo 3 cabe sin desplazamiento y con texto legible (panel ${side ? 'abierto' : 'cerrado'})`, async ({ page, browserName }) => {
      await open(page, chapterSetup(3, `s.set({ showSide: ${side} }); ${END}`));
      const svg = page.locator('.dl-canvas-wrap .fit-svg');
      await expect(svg).toBeVisible();
      await expect(page.locator('.dl-canvas-wrap .fit-svg.scroll')).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      expect(await svg.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      const m = await page.evaluate(() => {
        const wrap = document.querySelector('.dl-canvas-wrap')!.getBoundingClientRect();
        const side = document.querySelector('.main > .side-col')?.getBoundingClientRect() ?? null;
        const nodes = [...document.querySelectorAll('.dl-node:not(.ghost)')].map((n) => n.getBoundingClientRect());
        const right = Math.max(...nodes.map((r) => r.right));
        const left = Math.min(...nodes.map((r) => r.left));
        const sizes = [...document.querySelectorAll('.dl-node-text .name')].map((t) => {
          const svg = (t as SVGTSpanElement).ownerSVGElement!;
          return parseFloat(getComputedStyle(t).fontSize) * svg.getScreenCTM()!.a;
        });
        return { wrapRight: wrap.right, wrapLeft: wrap.left, sideLeft: side?.left ?? null, right, left, minText: Math.min(...sizes) };
      });
      expect(m.right).toBeLessThanOrEqual(m.wrapRight + 1);
      expect(m.left).toBeGreaterThanOrEqual(m.wrapLeft - 1);
      if (m.sideLeft !== null) expect(m.right, 'el panel lateral no tapa nodos').toBeLessThanOrEqual(m.sideLeft + 1);
      expect(m.minText).toBeGreaterThanOrEqual(10.5);
      await saveDocShot(page, browserName, `${SHOTS}/dl-d-g1-grafo-${side ? 'panel-abierto' : 'panel-cerrado'}-720p.png`);
    });
  }

  test('G2: la leyenda fluye en varias líneas y queda completa dentro de la ventana', async ({ page, browserName }) => {
    await open(page, chapterSetup(3, END));
    const legend = page.getByTestId('legend');
    await legend.scrollIntoViewIfNeeded();
    const m = await legend.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const kids = [...el.querySelectorAll('*')].map((k) => k.getBoundingClientRect()).filter((k) => k.width > 0);
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, kidsRight: Math.max(...kids.map((k) => k.right)), over: el.scrollWidth - el.clientWidth, overY: el.scrollHeight - el.clientHeight, vh: window.innerHeight, vw: window.innerWidth };
    });
    expect(m.over).toBeLessThanOrEqual(1);
    expect(m.overY).toBeLessThanOrEqual(1);
    expect(m.kidsRight).toBeLessThanOrEqual(m.right + 1);
    expect(m.right).toBeLessThanOrEqual(m.vw);
    expect(m.bottom).toBeLessThanOrEqual(m.vh + 1);
    await expect(legend).toContainText('Pendiente');
    await saveDocShot(page, browserName, `${SHOTS}/dl-d-g2-leyenda-720p.png`);
  });
});

/** Lleva todos los contenedores con desplazamiento al inicio: la captura muestra la parte alta de la vista. */
const toTop = async (page: Page) => { await page.evaluate(() => { window.scrollTo(0, 0); document.querySelectorAll('*').forEach((e) => { if (e.scrollTop > 0) e.scrollTop = 0; }); }); await page.waitForTimeout(250); };

test.describe('DL: capítulos 10 a 13', () => {
  const variant = (id: string) => `s.setVariant('${id}')`;
  const text = (page: Page, id: string) => page.getByTestId(id).innerText();

  test('capítulo 10: el comparador muestra v1 280.000 frente a v2 295.000 y las versiones reutilizadas', async ({ page, browserName }) => {
    await open(page, chapterSetup(10, END));
    await expect(page.getByTestId('versions-view')).toBeVisible();
    expect(await text(page, 'versions-meta')).toContain('v1');
    expect(await text(page, 'versions-rows')).toContain('280.000');
    expect(await text(page, 'versions-rows')).toContain('295.000');
    expect(await text(page, 'versions-summary')).toContain('cambian 1 fila');
    await toTop(page);
    await saveDocShot(page, browserName, `${SHOTS}/dl-d-cap10-total.png`);
    await open(page, `${chapterSetup(10, END)}; ${variant('e7-silver')}`);
    expect(await text(page, 'versions-rows')).toContain('T002');
    expect(await text(page, 'versions-edges')).toContain('se reutiliza');
    expect(await text(page, 'versions-reused')).toContain('raw.clientes v1');
    expect(await text(page, 'versions-skipped')).toContain('R9');
    await toTop(page);
    await saveDocShot(page, browserName, `${SHOTS}/dl-d-cap10-silver.png`);
    await open(page, `${chapterSetup(10, END)}; ${variant('e5')}`);
    expect(await text(page, 'versions-columns')).toContain('monto_cop');
    expect(await page.locator('body').innerText()).not.toMatch(/succeeded|failed|skipped/i);
  });

  test('capítulo 11: potencial frente a efectivo, falsos positivos y falsos negativos', async ({ page, browserName }) => {
    await open(page, chapterSetup(11, END));
    await expect(page.getByTestId('impact-view')).toBeVisible();
    expect(await text(page, 'impact-summary')).toContain('12 nodos');
    await expect(page.getByTestId('impact-fp')).toHaveText('4');
    await expect(page.getByTestId('impact-fn')).toHaveText('0');
    await expect(page.getByTestId('impact-incomplete')).toHaveCount(0);
    expect(await text(page, 'impact-fp-box')).toContain('ind.total_ventas');
    await toTop(page);
    await saveDocShot(page, browserName, `${SHOTS}/dl-d-cap11-c02.png`);
    await open(page, `${chapterSetup(11, END)}; ${variant('doc-rg')}`);
    expect(await text(page, 'impact-change'), 'la vista no nombra el mecanismo').not.toContain('restrictedToGold');
    expect(await text(page, 'impact-change')).not.toContain('documento nuevo');
    expect(await page.locator('#root').innerHTML()).not.toMatch(/(?<![\d.])9\d{8}(?!\d)/);
    await open(page, `${chapterSetup(11, END)}; ${variant('inc11')}`);
    await expect(page.getByTestId('impact-fn')).toHaveText('2');
    await expect(page.getByTestId('impact-incomplete')).toBeVisible();
    await toTop(page);
    await saveDocShot(page, browserName, `${SHOTS}/dl-d-cap11-incidente11.png`);
  });

  test('capítulo 12: del indicador anómalo a la fila de origen y a los consumidores', async ({ page, browserName }) => {
    await open(page, chapterSetup(12, END));
    await expect(page.getByTestId('rootcause-view')).toBeVisible();
    expect(await text(page, 'rootcause-cell')).toContain('Cali');
    expect(await text(page, 'rootcause-observed')).toBe('550.000');
    expect(await text(page, 'rootcause-ascent')).toContain('(T007)');
    await expect(page.getByTestId('rootcause-candidates').locator('tr[data-explains="true"]')).toHaveCount(1);
    expect(await text(page, 'rootcause-consumers')).toContain('consumer.tablero');
    await toTop(page);
    await saveDocShot(page, browserName, `${SHOTS}/dl-d-cap12-inc5.png`);
    await open(page, `${chapterSetup(12, END)}; ${variant('inc4')}`);
    expect(await text(page, 'rootcause-ascent')).toContain('(C01)');
    await expect(page.getByTestId('rootcause-candidates').locator('tr[data-key="T001"]')).toHaveAttribute('data-explains', 'true');
    await toTop(page);
    await saveDocShot(page, browserName, `${SHOTS}/dl-d-cap12-inc4.png`);
  });

  test('capítulo 13: catálogo frente a observado con E6, discrepancias y linaje incompleto', async ({ page, browserName }) => {
    await open(page, chapterSetup(13, END));
    await expect(page.getByTestId('catalog-view')).toBeVisible();
    await expect(page.getByTestId('catalog-matrix').locator('tr[data-level="column"]')).toContainText('9');
    expect(await text(page, 'catalog-edges')).toContain('se perdió la evidencia');
    expect(await text(page, 'catalog-noevidence')).toContain('R5');
    expect(await text(page, 'catalog-record')).toContain('2 aristas desconocidas');
    await toTop(page);
    await saveDocShot(page, browserName, `${SHOTS}/dl-d-cap13-e6.png`);
    await open(page, `${chapterSetup(13, END)}; ${variant('inc2')}`);
    expect(await text(page, 'catalog-edges')).toContain('contradice');
    await open(page, `${chapterSetup(13, END)}; ${variant('inc11')}`);
    await expect(page.getByTestId('catalog-disc')).toHaveText('0');
    expect(await text(page, 'catalog-fn')).toContain('2');
    await toTop(page);
    await saveDocShot(page, browserName, `${SHOTS}/dl-d-cap13-incidente11.png`);
    await open(page, `${chapterSetup(13, END)}; ${variant('inc12')}`);
    expect(await text(page, 'catalog-edges')).toContain('Inferido');
  });

  test('evaluación: en los capítulos 10 a 13 la respuesta se oculta y la evidencia de la pregunta sigue visible', async ({ page }) => {
    for (const [n, evidence, answer] of [[10, 'versions-rows', 'versions-summary'], [11, 'impact-table', 'impact-summary'], [12, 'rootcause-ascent', 'rootcause-summary'], [13, 'catalog-matrix', 'catalog-summary']] as const) {
      await open(page, chapterSetup(n, END));
      await page.evaluate(`window.__dvl_dl.modes.setMode('evaluation', 'clave-7')`);
      await page.waitForTimeout(200);
      await expect(page.getByTestId('chapter-conclusion'), `capítulo ${n}`).toHaveCount(0);
      await expect(page.getByTestId(evidence), `capítulo ${n}`).toBeVisible();
      await expect(page.getByTestId(answer).locator('[data-masked="true"]'), `capítulo ${n}`).toHaveCount(1);
    }
  });

  test('el analista no recibe `documento` en los capítulos 10 a 13', async ({ page }) => {
    for (const n of [10, 11, 12, 13]) {
      await open(page, chapterSetup(n, END));
      expect(await page.locator('#root').innerHTML(), `capítulo ${n}`).not.toMatch(/(?<![\d.])9\d{8}(?!\d)/);
    }
  });
});

const NEW_VIEWS: { id: string; setup: string; shot: string }[] = [
  { id: 'cap 10 versiones', setup: chapterSetup(10, `${END}; s.setVariant('e7-silver')`), shot: 'cap10-versiones' },
  { id: 'cap 11 impacto', setup: chapterSetup(11, END), shot: 'cap11-impacto' },
  { id: 'cap 11 impacto con falsos negativos', setup: chapterSetup(11, `${END}; s.setVariant('inc11')`), shot: 'cap11-falsos-negativos' },
  { id: 'cap 12 causa raíz', setup: chapterSetup(12, END), shot: 'cap12-causa-raiz' },
  { id: 'cap 13 catálogo', setup: chapterSetup(13, END), shot: 'cap13-catalogo' },
];
for (const [width, height] of SIZES) {
  for (const side of [true, false]) {
    test.describe(`DL ${height}p, panel ${side ? 'abierto' : 'cerrado'}: capítulos 10 a 13 sin desbordes y con axe limpio`, () => {
      test.use({ viewport: { width, height } });
      for (const v of NEW_VIEWS) {
        test(`${v.id}`, async ({ page, browserName }) => {
          await open(page, `${v.setup}; s.set({ showSide: ${side} })`);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          expect(overflow).toBeLessThanOrEqual(1);
          const body = await page.locator('.dl-view-body').evaluate((el) => el.scrollWidth - el.clientWidth);
          expect(body).toBeLessThanOrEqual(1);
          const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
          expect(results.violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
          if (side) await toTop(page);
    await saveDocShot(page, browserName, `${SHOTS}/dl-d-${v.shot}-${height}p.png`);
        });
      }
    });
  }
}

test.describe('DL: capítulos 14 a 16', () => {
  const variant = (id: string) => `s.setVariant('${id}')`;
  const text = (page: Page, id: string) => page.getByTestId(id).innerText();
  const html = (page: Page) => page.locator('#root').innerHTML();

  test('texto del panel de paso: cada oración empieza con mayúscula', async ({ page }) => {
    await open(page, 's.setChapter(1); p.seek(1)');
    const t = await page.getByTestId('narrative').innerText();
    expect(t).toMatch(/Visibles hasta aquí: \d+ de \d+\./);
    expect(t).not.toMatch(/\. [a-záéíóúñ]/);
  });

  test('capítulo 14: la misma fila cambia con el rol y el analista no recibe «documento»', async ({ page, browserName }) => {
    await open(page, chapterSetup(14, END));
    await expect(page.getByTestId('governance-view')).toBeVisible();
    const doc = page.getByTestId('gov-record').locator('tr[data-column="documento"]');
    await expect(doc).toHaveAttribute('data-classification', 'restricted');
    await expect(doc.locator('[data-visibility="hidden"]')).toHaveCount(1);
    expect(await html(page)).not.toMatch(DOC);
    expect(await text(page, 'gov-echo')).toContain('[restringido]');
    await toTop(page);
    await saveDocShot(page, browserName, `${SHOTS}/dl-d-cap14-analista.png`);
    await page.getByTestId('role-auditor').click();
    await expect(doc.locator('[data-visibility="masked"]')).toHaveCount(1);
    expect(await html(page)).not.toMatch(DOC);
    await page.getByTestId('role-custodio').click();
    await expect(doc.locator('[data-visibility="visible"]')).toHaveCount(1);
    await expect(doc).toContainText('900100001');
    const attrs = await page.locator('#root [data-testid="governance-view"] *').evaluateAll((els) => els.flatMap((e) => [...e.attributes].map((a) => a.value)).join('\n'));
    expect(attrs).not.toMatch(DOC);
    await toTop(page);
    await saveDocShot(page, browserName, `${SHOTS}/dl-d-cap14-custodio.png`);
    await page.getByTestId('role-analista').click();
    await open(page, `${chapterSetup(14, END)}; ${variant('inc10')}`);
    await expect(page.getByTestId('gov-gold')).toHaveText('1');
    expect(await text(page, 'gov-propagation')).toContain('gold.');
    expect(await html(page)).not.toMatch(DOC);
    await toTop(page);
    await saveDocShot(page, browserName, `${SHOTS}/dl-d-cap14-incidente10.png`);
  });

  test('capítulo 15: el JSON de eventos sale del motor, dice «inspirado en» y respeta el rol', async ({ page, browserName }) => {
    await open(page, chapterSetup(15, END));
    await expect(page.getByTestId('export-view')).toBeVisible();
    expect(await text(page, 'export-notice')).toContain('inspirado en OpenLineage');
    const json = await text(page, 'export-json');
    const doc = JSON.parse(json) as { events: { eventType: string; run: { runId: string } }[] };
    expect(doc.events.map((e) => e.eventType)).toEqual(['START', 'COMPLETE']);
    expect(doc.events[0].run.runId).toBe('R5');
    expect(json).toContain('columnLineage');
    expect(json).not.toMatch(DOC);
    await expect(page.getByTestId('export-cols')).toHaveText('9');
    await toTop(page);
    await saveDocShot(page, browserName, `${SHOTS}/dl-d-cap15-s0.png`);
    await page.getByTestId('role-custodio').click();
    expect(await text(page, 'export-json')).toMatch(DOC);
    await page.getByTestId('role-auditor').click();
    expect(await text(page, 'export-json')).not.toMatch(DOC);
    await page.getByTestId('role-analista').click();
    await page.getByTestId('export-run').selectOption('R1');
    expect(JSON.parse(await text(page, 'export-json')).events[0].run.runId).toBe('R1');
    await open(page, `${chapterSetup(15, END)}; ${variant('e6')}`);
    expect(await text(page, 'export-json')).toContain('"present": false');
    await toTop(page);
    await saveDocShot(page, browserName, `${SHOTS}/dl-d-cap15-e6.png`);
  });

  test('capítulo 16: el caso no revela su respuesta, el formulario respeta los pares incompatibles y la corrección es determinista', async ({ page, browserName }) => {
    await open(page, chapterSetup(16, END));
    await expect(page.getByTestId('lab-view')).toBeVisible();
    await expect(page.getByTestId('lab-case')).toContainText('Caso A');
    await expect(page.getByTestId('lab-result')).toHaveCount(0);
    const before = await html(page);
    expect(before).not.toMatch(/data-correct|INC\d/);
    expect(await page.locator('[data-testid^="lab-choice-"]').count()).toBe(12);
    await expect(page.getByTestId('lab-submit')).toBeDisabled();
    await page.getByTestId('lab-choice-11').check();
    await expect(page.getByTestId('lab-choice-12')).toBeDisabled();
    await expect(page.getByTestId('lab-choice-2')).toBeDisabled();
    await expect(page.getByTestId('lab-why-12')).toContainText('no se combina con el incidente 11');
    await page.getByTestId('lab-choice-11').uncheck();
    await page.getByTestId('lab-choice-4').check();
    await page.getByTestId('lab-submit').click();
    await expect(page.getByTestId('lab-result')).toHaveAttribute('data-correct', 'false');
    expect(await text(page, 'lab-result')).toContain('Sobra');
    expect(await text(page, 'lab-result')).toContain('Falta');
    await toTop(page);
    await saveDocShot(page, browserName, `${SHOTS}/dl-d-cap16-incorrecto.png`);
    await page.getByTestId('lab-reset').click();
    await page.getByTestId('lab-choice-9').check();
    await page.getByTestId('lab-submit').click();
    await expect(page.getByTestId('lab-result')).toHaveAttribute('data-correct', 'true');
    await toTop(page);
    await saveDocShot(page, browserName, `${SHOTS}/dl-d-cap16-correcto.png`);
    // Dos incidentes: el caso D (1 + 4) se corrige solo con ambos.
    await open(page, `${chapterSetup(16, END)}; ${variant('caso-d')}`);
    await page.getByTestId('lab-choice-1').check();
    await page.getByTestId('lab-choice-4').check();
    await page.getByTestId('lab-submit').click();
    await expect(page.getByTestId('lab-result')).toHaveAttribute('data-correct', 'true');
  });

  test('capítulo 16: se investiga con las demás vistas y el experimento de predicción contrasta con el oráculo', async ({ page }) => {
    await open(page, chapterSetup(16, END));
    for (const id of ['graph', 'columns', 'records', 'impact', 'rootcause']) {
      await page.getByTestId(`lab-open-${id}`).click();
      await expect(page.locator('#dl-view')).toHaveAttribute('data-view', id);
      await page.getByTestId('view-lab').click();
    }
    await page.getByTestId('lab-check').click();
    await expect(page.getByTestId('lab-outcome')).toHaveAttribute('data-prediction', 'correct');
    expect(await text(page, 'lab-outcome')).toContain('coinciden');
    await page.getByTestId('lab-predict-unchanged').check();
    await expect(page.getByTestId('lab-outcome')).toHaveCount(0);
    await page.getByTestId('lab-check').click();
    await expect(page.getByTestId('lab-outcome')).toHaveAttribute('data-prediction', 'incorrect');
  });

  test('evaluación: en los capítulos 14 a 16 la respuesta se oculta y la evidencia de la pregunta sigue visible', async ({ page }) => {
    for (const [n, evidence, answer] of [[14, 'gov-roles', 'gov-summary'], [15, 'export-json', 'export-summary'], [16, 'lab-diagnosis', 'lab-diagnosis']] as const) {
      await open(page, chapterSetup(n, n === 16 ? `${END}; s.labToggle(9); s.labSubmit()` : END));
      await page.evaluate(`window.__dvl_dl.modes.setMode('evaluation', 'clave-7')`);
      await page.waitForTimeout(200);
      await expect(page.getByTestId('chapter-conclusion'), `capítulo ${n}`).toHaveCount(0);
      await expect(page.getByTestId(evidence), `capítulo ${n}`).toBeVisible();
      await expect(page.getByTestId(answer).locator('[data-masked="true"]'), `capítulo ${n}`).toHaveCount(1);
      if (n === 16) {
        await expect(page.getByTestId('lab-result'), 'la corrección enviada no se ve bajo el candado').toHaveCount(0);
      }
    }
  });

  test('capítulo 16: el contador de intentos es visible y la corrección sigue tras enviar', async ({ page }) => {
    await open(page, chapterSetup(16, END));
    await expect(page.getByTestId('lab-attempts')).toContainText('Intentos de este caso: 0.');
    await page.getByTestId('lab-choice-4').check();
    await page.getByTestId('lab-submit').click();
    await expect(page.getByTestId('lab-attempts')).toContainText('Intentos de este caso: 1.');
    await expect(page.getByTestId('lab-result')).toBeVisible();
    await page.getByTestId('lab-reset').click();
    await expect(page.getByTestId('lab-attempts')).toContainText('Intentos de este caso: 1.');
  });

  test('las aristas se seleccionan con el teclado y el selector de rol se mueve con las flechas', async ({ page }) => {
    await open(page, END);
    const edge = page.locator('.dl-edge .hit[role="button"]').first();
    await edge.focus();
    await expect(edge).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.dl-edge .hit[aria-pressed="true"]')).toHaveCount(1);
    // Espacio alterna una sola vez (el atajo del armazón dispara el clic; la arista no debe atenderlo además).
    await page.keyboard.press('Space');
    await expect(page.locator('.dl-edge .hit[aria-pressed="true"]')).toHaveCount(0);
    await page.keyboard.press('Space');
    await expect(page.locator('.dl-edge .hit[aria-pressed="true"]')).toHaveCount(1);
    await page.getByTestId('role-analista').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('role-analista')).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('role-analista')).toHaveAttribute('tabindex', '-1');
  });

  test('el analista no recibe `documento` en los capítulos 14 a 16', async ({ page }) => {
    for (const n of [14, 15, 16]) {
      await open(page, chapterSetup(n, END));
      expect(await html(page), `capítulo ${n}`).not.toMatch(DOC);
    }
  });
});

const VIEWS_D3: { id: string; setup: string; shot: string }[] = [
  { id: 'cap 14 gobierno', setup: chapterSetup(14, END), shot: 'cap14-gobierno' },
  { id: 'cap 14 gobierno con Gold', setup: chapterSetup(14, `${END}; s.setVariant('inc10'); s.setRole('custodio')`), shot: 'cap14-gobierno-gold' },
  { id: 'cap 15 exportación', setup: chapterSetup(15, END), shot: 'cap15-exportacion' },
  { id: 'cap 16 laboratorio', setup: chapterSetup(16, END), shot: 'cap16-laboratorio' },
  { id: 'cap 16 laboratorio corregido', setup: chapterSetup(16, `${END}; s.labToggle(9); s.labSubmit()`), shot: 'cap16-corregido' },
];
for (const [width, height] of SIZES) {
  for (const side of [true, false]) {
    test.describe(`DL ${height}p, panel ${side ? 'abierto' : 'cerrado'}: capítulos 14 a 16 sin desbordes y con axe limpio`, () => {
      test.use({ viewport: { width, height } });
      for (const v of VIEWS_D3) {
        test(`${v.id}`, async ({ page, browserName }) => {
          await open(page, `${v.setup}; s.set({ showSide: ${side} })`);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          expect(overflow).toBeLessThanOrEqual(1);
          const body = await page.locator('.dl-view-body').evaluate((el) => el.scrollWidth - el.clientWidth);
          expect(body).toBeLessThanOrEqual(1);
          const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
          expect(results.violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
          if (side) await toTop(page);
          await saveDocShot(page, browserName, `${SHOTS}/dl-d-${v.shot}-${height}p.png`);
        });
      }
    });
  }
}
