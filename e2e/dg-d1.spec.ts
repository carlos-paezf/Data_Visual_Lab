import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { saveDocShot, settleAnimations } from './helpers';

/**
 * Gobernanza de datos · Incremento D1: capítulos 2 a 6 (RACI, catálogo y clasificación, políticas, RBAC/ABAC).
 * Se ejecuta en Chromium y WebKit. `window.__dvl_dg` existe solo en desarrollo o con VITE_DVL_BENCH=1.
 */
const READY = '.app[data-module="data-governance"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SHOTS = 'docs/data-governance/capturas';
const LEAKS = [/9001000/, /\b900100\d{3}\b/, /c0\d@correo/, /Cliente 0\d/];
const SIZES = [[1280, 720], [1920, 1080]];

const route = (chapter: number, variant: string, mode?: string) => `/#/sim/data-governance?chapter=${chapter}&variant=${variant}${mode ? `&mode=${mode}` : ''}`;
async function open(page: Page, url: string, stage?: string): Promise<void> {
  await page.goto(url);
  await page.locator(READY).waitFor();
  await page.locator('.dg-stage').first().waitFor();
  if (stage) await page.getByTestId(`view-${stage}`).click();
  await page.waitForTimeout(300);
}
const lock = async (page: Page) => { await page.evaluate(`window.__dvl_dg.modes.setMode('evaluation', 'clave-7')`); await page.waitForTimeout(200); };

const SCREENS: { id: string; url: string; view: string; shot: string; stage?: string }[] = [
  { id: 'cap02 RACI · M08', url: route(2, 'm08'), view: 'raci-view', shot: 'd1-cap02-raci-m08' },
  { id: 'cap03 ficha · M23', url: route(3, 'm23'), view: 'catalog-view', shot: 'd1-cap03-ficha-m23' },
  { id: 'cap04 retícula · M03', url: route(4, 'm03-reclasificado'), view: 'lattice-matrix', shot: 'd1-cap04-reticula' },
  { id: 'cap05 política · v2', url: route(5, 'm01-v2'), view: 'perm-policy', shot: 'd1-cap05-politica-v2', stage: 'permissions' },
  { id: 'cap06 matriz · M21', url: route(6, 'm21'), view: 'perm-matrix', shot: 'd1-cap06-matriz-m21',  },
];

for (const [width, height] of SIZES) {
  test.describe(`D1 ${height}p: sin desbordes y axe`, () => {
    test.use({ viewport: { width, height } });
    for (const s of SCREENS) {
      test(s.id, async ({ page, browserName }) => {
        await open(page, s.url, s.stage);
        await expect(page.getByTestId(s.view)).toBeVisible();
        await settleAnimations(page);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
        expect(await page.locator('.dg-view-body').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        expect(results.violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
        await saveDocShot(page, browserName, `${SHOTS}/${s.shot}-${height}p.png`);
      });
    }
  });
}

test.describe('D1: matrices navegables con flechas', () => {
  test('la matriz RACI mueve el foco con las flechas sin avanzar la reproducción', async ({ page }) => {
    await open(page, route(2, 'm08'));
    const before = await page.evaluate<number>('window.__dvl_dg.playback.getSnapshot().position');
    await page.getByTestId('raci-cell-pedir-owner').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('raci-cell-pedir-steward')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('raci-cell-aprobar-steward')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(page.getByTestId('raci-cell-aprobar-owner')).toBeFocused();
    expect(await page.evaluate<number>('window.__dvl_dg.playback.getSnapshot().position')).toBe(before);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('raci-detail')).toContainText('Aprobador');
  });

  test('la matriz de permisos alterna RBAC y ABAC y muestra el detalle de una celda', async ({ page }) => {
    await open(page, route(6, 'm21'));
    await expect(page.getByTestId('perm-shared')).toContainText('U-ANA');
    await page.getByTestId('lens-abac').click();
    await expect(page.getByTestId('perm-matrix')).toHaveAttribute('data-lens', 'abac');
    await expect(page.getByTestId('perm-matrix').locator('[data-outcome]').first()).toBeVisible();
    await page.getByTestId('perm-U-ANA-0').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('perm-U-ANA-1')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('perm-U-ANX-1')).toBeFocused();
  });

  test('la retícula predice el efecto de un nivel y muestra la deriva', async ({ page }) => {
    await open(page, route(4, 'm03-reclasificado'));
    await page.getByTestId('lat-correo-confidencial').click();
    await expect(page.getByTestId('lattice-predict')).toContainText('vigilaría');
    await page.getByTestId('lat-correo-interno').click();
    await expect(page.getByTestId('lattice-predict')).toContainText('no vigilaría');
    await expect(page.getByTestId('lattice-drift')).toContainText('Deriva detectada');
    await page.getByTestId('lat-correo-interno').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('lat-correo-confidencial')).toBeFocused();
  });

  test('la política alterna versiones y marca lo que cambia', async ({ page }) => {
    await open(page, route(5, 'm01-v2'), 'permissions');
    await expect(page.getByTestId('policy-changes')).toContainText('P-ANA-AGG');
    await page.getByTestId('policy-v1').click();
    await expect(page.getByTestId('policy-meta')).toContainText('t = 0');
    await expect(page.getByTestId('perm-policy').locator('[data-changed="true"]').first()).toBeVisible();
  });
});

test.describe('D1: candado de evaluación', () => {
  test('oculta veredictos y decisiones pero deja ver solicitud, actores y política', async ({ page }) => {
    await open(page, route(2, 'm08'));
    await expect(page.getByTestId('raci-verdict')).toContainText('Separación de funciones');
    await lock(page);
    await expect(page.getByTestId('raci-verdict').locator('[data-masked="true"]').first()).toBeVisible();
    await expect(page.getByTestId('raci-actors')).toContainText('U-');
    await expect(page.getByTestId('raci-approvals').locator('[data-outcome]')).toHaveCount(0);
  });

  test('en la matriz de permisos la lente ABAC no muestra decisiones bajo el candado', async ({ page }) => {
    await open(page, route(6, 'm21'));
    await lock(page);
    await page.getByTestId('lens-abac').click();
    await expect(page.getByTestId('perm-matrix').locator('[data-outcome]')).toHaveCount(0);
    await expect(page.getByTestId('perm-matrix').locator('[data-masked="true"]').first()).toBeVisible();
    const body = await page.locator('.dg-view-body').innerText();
    for (const re of LEAKS) expect(body).not.toMatch(re);
  });

  test('el catálogo oculta las estadísticas y lo que revelan', async ({ page }) => {
    await open(page, route(3, 'm23'));
    await expect(page.getByTestId('catalog-reveals')).toContainText('umbral');
    await lock(page);
    await expect(page.getByTestId('catalog-reveals').locator('[data-masked="true"]')).toBeVisible();
    await expect(page.getByTestId('catalog-columns').locator('[data-stats="visible"]')).toHaveCount(0);
  });
});

test.describe('D1: movimiento reducido', () => {
  test.use({ reducedMotion: 'reduce' });
  test('las vistas no se animan', async ({ page }) => {
    for (const s of SCREENS) {
      await open(page, s.url, s.stage);
      const names = await page.locator('.dg-view-body *').evaluateAll((els) => [...new Set(els.map((e) => getComputedStyle(e).animationName))]);
      expect(names.filter((n) => n !== 'none'), s.id).toEqual([]);
    }
  });
});


