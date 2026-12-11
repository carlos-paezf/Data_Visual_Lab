import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { saveDocShot, settleAnimations } from './helpers';

/**
 * Gobernanza de datos (Incremento C: capítulo 1). Se ejecuta en Chromium y WebKit.
 * El acceso `window.__dvl_dg` existe solo en desarrollo o con VITE_DVL_BENCH=1.
 */
const ROUTE = '/#/sim/data-governance';
const READY = '.app[data-module="data-governance"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SHOTS = 'docs/data-governance/capturas';
const LEAKS = [/9001000/, /\b900100\d{3}\b/, /c0\d@correo/, /Cliente 0\d/];

async function open(page: Page, route = ROUTE, setup = ''): Promise<void> {
  await page.goto(route);
  await page.locator(READY).waitFor();
  await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_dg; const s = store.getState(); ${setup}; })()`);
  await page.locator('.dg-stage').first().waitFor();
  await page.waitForTimeout(300);
}
const pos = (page: Page) => page.evaluate<number>('window.__dvl_dg.playback.getSnapshot().position');
const lock = (page: Page) => page.evaluate(`window.__dvl_dg.modes.setMode('evaluation', 'clave-7')`);

test.describe('DG: carga y capítulo 1', () => {
  test('se abre desde la biblioteca y muestra la cadena completa de M01 al cargar', async ({ page, browserName }) => {
    await page.goto('/');
    await page.getByTestId('open-data-governance').click();
    await page.locator(READY).waitFor();
    await expect(page.locator('.app.dg, .dg').first()).toBeVisible();
    expect(await pos(page)).toBe(6);
    const card = page.getByTestId('request-card');
    await expect(card).toContainText('M01');
    await expect(card).toContainText('U-ANA');
    await expect(card).toContainText('gold.ventas_ciudad');
    await expect(card).toContainText('analisis-comercial');
    await expect(page.getByTestId('policies')).toContainText('P-ANA-AGG');
    await expect(page.getByTestId('policies')).toContainText('Aplica');
    await expect(page.getByTestId('card-decision')).toHaveAttribute('data-outcome', 'PERMIT+O');
    await expect(page.getByTestId('card-decision')).toContainText('Permitir con obligaciones');
    await expect(page.getByTestId('card-obligations')).toContainText('Suprimir grupos');
    await expect(page.getByTestId('delivery-table')).toBeVisible();
    await expect(page.getByTestId('card-audit-id')).toHaveText(/AUD-\d{3}/);
    await expect(page.getByTestId('phases').locator('> li')).toHaveCount(6);
    await expect(page.getByTestId('request-card')).toContainText('ficticias');
    await saveDocShot(page, browserName, `${SHOTS}/dg-c-cap01-m01-cadena.png`);
  });

  test('las cuatro variantes cuentan cuatro decisiones distintas y cada estado lleva símbolo y texto', async ({ page }) => {
    await open(page);
    const decide = async (v: string) => { await page.evaluate(`window.__dvl_dg.store.getState().setVariant('${v}')`); await page.evaluate('window.__dvl_dg.playback.seek(6)'); await page.waitForTimeout(150); };
    await decide('m02');
    await expect(page.getByTestId('card-decision')).toHaveAttribute('data-outcome', 'DENY');
    await expect(page.getByTestId('card-reasons')).toContainText('default-deny');
    await expect(page.getByTestId('delivery-none')).toBeVisible();
    await decide('m03');
    await expect(page.getByTestId('card-reasons')).toContainText('rule-deny');
    await decide('m21');
    await expect(page.getByTestId('policies')).toContainText('Indeterminada');
    await expect(page.getByTestId('card-reasons')).toContainText('indeterminate');
    for (const chip of await page.locator('.dg-chip').all()) {
      const t = (await chip.innerText()).trim();
      expect(t).toMatch(/^\S+\s+\S+/);
    }
  });

  test('la solicitud se arma fase a fase y vuelve al inicio', async ({ page }) => {
    await open(page);
    await page.evaluate('window.__dvl_dg.playback.seek(0)');
    await expect(page.getByTestId('phase-combine')).toHaveAttribute('data-state', 'pending');
    await expect(page.getByTestId('card-decision')).toHaveCount(0);
    await page.evaluate('window.__dvl_dg.playback.seek(3)');
    await expect(page.getByTestId('phase-combine')).toHaveAttribute('data-state', 'active');
    await expect(page.getByTestId('card-decision')).toBeVisible();
    await expect(page.getByTestId('phase-delivery')).toHaveAttribute('data-state', 'pending');
  });

  test('navegación con teclado: flechas, Espacio, R y atajos de paneles', async ({ page }) => {
    await open(page, ROUTE, 'p.seek(0)');
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('ArrowRight');
    expect(await pos(page)).toBe(1);
    await page.keyboard.press('ArrowRight');
    expect(await pos(page)).toBe(2);
    await page.keyboard.press('ArrowLeft');
    expect(await pos(page)).toBe(1);
    await page.keyboard.press('r');
    expect(await pos(page)).toBe(0);
    await page.keyboard.press('Space');
    await page.waitForTimeout(2600);
    expect(await pos(page)).toBeGreaterThan(0);
    await page.keyboard.press('Space');
    const side = page.getByTestId('toggle-side');
    await expect(side).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('c');
    await expect(side).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('d');
    await expect(page.getByTestId('toggle-teacher')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('toggle-teacher')).toHaveAttribute('aria-pressed', 'false');
  });
});

test.describe('DG: evaluación', () => {
  test('el candado oculta resultado, obligaciones y razones; la solicitud, la política y los datos siguen visibles', async ({ page }) => {
    await open(page);
    await lock(page);
    await page.waitForTimeout(250);
    await expect(page.getByTestId('request-card')).toBeVisible();
    await expect(page.getByTestId('policies')).toContainText('P-ANA-AGG');
    await expect(page.getByTestId('card-decision')).toHaveCount(0);
    await expect(page.getByTestId('card-reasons')).toHaveCount(0);
    await expect(page.getByTestId('card-obligations')).toHaveCount(0);
    await expect(page.getByTestId('delivery-table')).toHaveCount(0);
    await expect(page.getByTestId('chapter-conclusion')).toHaveCount(0);
    await expect(page.locator('[data-masked="true"]').first()).toBeVisible();
    const body = await page.locator('body').innerText();
    for (const leak of ['PERMIT+O', 'suppress-small-groups', 'default-deny', 'rule-deny', 'indeterminate(', 'DENY', 'Suprimir grupos']) expect(body, leak).not.toContain(leak);
    await page.evaluate('window.__dvl_dg.playback.seek(0)');
    await page.evaluate('window.__dvl_dg.playback.seek(6)');
    const selector = await page.locator('select').allInnerTexts();
    expect(selector.join(' ')).not.toMatch(/M0[123]|M21/);
  });

  test('con el candado puesto el enlace no cambia el modo', async ({ page }) => {
    await open(page);
    await lock(page);
    await page.evaluate(`location.hash = '#/sim/data-governance?mode=exploration'`);
    await page.waitForTimeout(300);
    expect(await page.evaluate('window.__dvl_dg.modes.getState().mode')).toBe('evaluation');
  });
});

test.describe('DG: enlace profundo', () => {
  test('capítulo, variante y modo del enlace se aplican', async ({ page }) => {
    await open(page, `${ROUTE}?chapter=1&variant=m21&mode=presentation`);
    expect(await page.evaluate('window.__dvl_dg.store.getState().variantId')).toBe('m21');
    expect(await page.evaluate('window.__dvl_dg.modes.getState().mode')).toBe('presentation');
    await expect(page.getByTestId('request-card')).toContainText('M21');
  });

  test('un capítulo inexistente o una variante inexistente se rechazan sin romper la vista', async ({ page }) => {
    await open(page, `${ROUTE}?chapter=99&variant=zz`);
    expect(await page.evaluate('window.__dvl_dg.store.getState().chapterId')).toBe(1);
    expect(await page.evaluate('window.__dvl_dg.store.getState().variantId')).toBe('m01');
    await expect(page.getByTestId('request-card')).toContainText('M01');
  });
});

test.describe('DG: I3 en el navegador', () => {
  test('ninguna variante deja en la página la población ni valores de columnas protegidas', async ({ page }) => {
    await open(page);
    for (const v of ['m01', 'm02', 'm03', 'm21']) {
      await page.evaluate(`window.__dvl_dg.store.getState().setVariant('${v}')`);
      await page.evaluate('window.__dvl_dg.playback.seek(6)');
      await page.waitForTimeout(120);
      const html = await page.locator('#root').innerHTML();
      for (const re of LEAKS) expect(html, `${v}: ${re}`).not.toMatch(re);
    }
  });
});

const SIZES = [[1920, 1080], [1280, 720]] as const;
const VIEWS = [
  { id: 'M01 cadena completa', setup: '', shot: 'cap01-m01' },
  { id: 'M02 denegada', setup: `s.setVariant('m02'); p.seek(6)`, shot: 'cap01-m02' },
  { id: 'M21 indeterminada', setup: `s.setVariant('m21'); p.seek(6)`, shot: 'cap01-m21' },
  { id: 'M01 inicio', setup: 'p.seek(0)', shot: 'cap01-inicio' },
  { id: 'evaluación', setup: `m.setMode('evaluation', 'clave-7')`, shot: 'cap01-evaluacion' },
] as const;

for (const [width, height] of SIZES) {
  test.describe(`DG ${height}p: sin desbordes y axe`, () => {
    test.use({ viewport: { width, height } });
    for (const v of VIEWS) {
      test(v.id, async ({ page, browserName }) => {
        await open(page, ROUTE, v.setup);
        await settleAnimations(page);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(1);
        expect(await page.locator('.dg-view-body').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        expect(results.violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
        await saveDocShot(page, browserName, `${SHOTS}/dg-c-${v.shot}-${height}p.png`);
      });
    }
  });
}

test.describe('DG: movimiento reducido', () => {
  test.use({ reducedMotion: 'reduce' });
  test('las fases no se animan', async ({ page }) => {
    await open(page);
    const names = await page.locator('.dg-phase').evaluateAll((els) => els.map((e) => getComputedStyle(e).animationName));
    expect(names.every((n) => n === 'none')).toBe(true);
  });
});
