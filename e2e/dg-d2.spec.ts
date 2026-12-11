import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { saveDocShot, settleAnimations } from './helpers';

/**
 * Gobernanza de datos, Incremento D (agente D2): capítulos 7 a 11 y las vistas comparador, ciclo de vida, autorizaciones y contrato.
 * Se ejecuta en Chromium y WebKit. El acceso `window.__dvl_dg` existe solo en desarrollo o con VITE_DVL_BENCH=1.
 */
const ROUTE = '/#/sim/data-governance';
const READY = '.app[data-module="data-governance"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SHOTS = 'docs/data-governance/capturas';

async function open(page: Page, chapter: number, variant: string, stage?: string): Promise<void> {
  await page.goto(`${ROUTE}?chapter=${chapter}&variant=${variant}`);
  await page.locator(READY).waitFor();
  await page.locator('.dg-stage').first().waitFor();
  if (stage) await page.getByTestId(`view-${stage}`).click();
  await page.evaluate('window.__dvl_dg.playback.seek(6)');
  await page.waitForTimeout(300);
}
const lock = (page: Page) => page.evaluate(`window.__dvl_dg.modes.setMode('evaluation', 'clave-7')`);

test.describe('DG D2: enlace profundo a los capítulos 7 a 11', () => {
  for (const [chapter, variant] of [[7, 'm02'], [8, 'm24'], [9, 'm19a'], [10, 'inc8'], [11, 'sla-incumplido']] as const) {
    test(`el capítulo ${chapter} abre con la variante ${variant}`, async ({ page }) => {
      await open(page, chapter, variant);
      expect(await page.evaluate('window.__dvl_dg.store.getState().chapterId')).toBe(chapter);
      expect(await page.evaluate('window.__dvl_dg.store.getState().variantId')).toBe(variant);
    });
  }
});

test.describe('DG D2: vistas', () => {
  test('capítulo 9: el comparador rotula la vista del gobierno del dato y enseña la resta que aísla a un titular', async ({ page, browserName }) => {
    await open(page, 9, 'm19a');
    await expect(page.getByTestId('comparator-lens')).toContainText('gobierno del dato');
    await expect(page.getByTestId('comparator-warning')).toContainText('valores originales');
    await expect(page.getByTestId('comparator-limits')).toContainText('C07');
    await expect(page.getByTestId('comparator-limits')).toContainText('600');
    await expect(page.getByTestId('comparator-limits')).toContainText('no basta');
    await saveDocShot(page, browserName, `${SHOTS}/d2-cap09-m19-diferencia.png`);
  });

  test('capítulo 9: M05 muestra original y protegido por celda con símbolo y texto', async ({ page, browserName }) => {
    await open(page, 9, 'm05');
    const cells = page.getByTestId('comparator-cells');
    await expect(cells).toBeVisible();
    await expect(cells.locator('td[data-changed="true"]').first()).toContainText('≠');
    await expect(cells.locator('.dg-o').first()).toBeVisible();
    await expect(page.getByTestId('comparator-limits')).toContainText('no es anonimizar');
    await saveDocShot(page, browserName, `${SHOTS}/d2-cap09-m05-celdas.png`);
  });

  test('capítulo 10: el ciclo de vida muestra unidades diferidas, cuarentena y, en el incidente 8, la contradicción', async ({ page, browserName }) => {
    await open(page, 10, 'm14');
    await expect(page.getByTestId('lifecycle-units')).toContainText('Diferida');
    await expect(page.getByTestId('lifecycle-units')).toContainText('Ejecutada');
    await expect(page.getByTestId('lifecycle-quarantine')).toContainText('C05');
    await expect(page.getByTestId('lifecycle-i9')).toHaveAttribute('data-found', 'false');
    await saveDocShot(page, browserName, `${SHOTS}/d2-cap10-m14.png`);
    await page.evaluate(`window.__dvl_dg.store.getState().setVariant('inc8')`);
    await page.waitForTimeout(200);
    await expect(page.getByTestId('lifecycle-i9')).toHaveAttribute('data-found', 'true');
    await saveDocShot(page, browserName, `${SHOTS}/d2-cap10-inc8.png`);
    await page.evaluate(`window.__dvl_dg.store.getState().setVariant('inc7')`);
    await page.waitForTimeout(200);
    await expect(page.getByTestId('lifecycle-retention-detector')).toHaveAttribute('data-found', 'true');
  });

  test('capítulo 7: las autorizaciones muestran la excepción con su alcance, su finalidad y su estado por tick', async ({ page, browserName }) => {
    await open(page, 7, 'm13a', 'grants');
    await expect(page.getByTestId('grants-scope-EX-01')).toContainText('Finalidad');
    await expect(page.getByTestId('grants-states')).toContainText('Vigente');
    await expect(page.getByTestId('grants-states')).toContainText('Vencida');
    await expect(page.getByTestId('grants-evaluations')).toContainText('M13a');
    await saveDocShot(page, browserName, `${SHOTS}/d2-cap07-autorizaciones.png`);
  });

  test('capítulo 11: el contrato distingue las cuatro variantes', async ({ page, browserName }) => {
    await open(page, 11, 'cumplido');
    await expect(page.getByTestId('contract-summary')).toHaveAttribute('data-violations', '0');
    for (const [v, check] of [['finalidad-violada', 'purpose'], ['esquema-roto', 'schema'], ['sla-incumplido', 'sla']] as const) {
      await page.evaluate(`window.__dvl_dg.store.getState().setVariant('${v}')`);
      await page.waitForTimeout(150);
      await expect(page.locator(`[data-check="${check}"]`)).toHaveAttribute('data-violated', 'true');
      await expect(page.getByTestId('contract-summary')).not.toHaveAttribute('data-violations', '0');
    }
    await saveDocShot(page, browserName, `${SHOTS}/d2-cap11-sla.png`);
  });

  test('las matrices se recorren con las flechas, Inicio y Fin', async ({ page }) => {
    await open(page, 10, 'm14');
    const grid = page.getByTestId('lifecycle-units');
    const first = grid.locator('[data-r="0"][data-c="0"]');
    await first.focus();
    await page.keyboard.press('ArrowRight');
    await expect(grid.locator('[data-r="0"][data-c="1"]')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(grid.locator('[data-r="1"][data-c="1"]')).toBeFocused();
    await page.keyboard.press('End');
    const lastCol = await grid.locator('[data-r="1"][data-c]').count();
    await expect(grid.locator(`[data-r="1"][data-c="${lastCol - 1}"]`)).toBeFocused();
    await page.keyboard.press('Home');
    await expect(grid.locator('[data-r="1"][data-c="0"]')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(first).toBeFocused();
  });
});

test.describe('DG D2: evaluación', () => {
  test('el candado oculta el comparador y el resultado del ciclo de vida y del contrato', async ({ page }) => {
    await open(page, 9, 'm05');
    await expect(page.getByTestId('comparator-cells')).toBeVisible();
    await lock(page);
    await page.waitForTimeout(250);
    await expect(page.getByTestId('comparator-view')).toHaveAttribute('data-hidden', 'true');
    await expect(page.getByTestId('comparator-cells')).toHaveCount(0);
    expect(await page.locator('body').innerText()).not.toMatch(/\*{5}0001|\*\*\*@correo/);

    await page.evaluate(`window.__dvl_dg.modes.setMode('exploration')`).catch(() => undefined);
    await open(page, 10, 'inc8');
    await lock(page);
    await page.waitForTimeout(250);
    await expect(page.getByTestId('lifecycle-i9')).toHaveCount(0);
    await expect(page.getByTestId('lifecycle-units')).toHaveCount(0);
    await expect(page.getByTestId('lifecycle-view').locator('[data-masked="true"]').first()).toBeVisible();
  });
});

const SIZES = [[1920, 1080], [1280, 720]] as const;
const CASES = [
  { id: 'cap07 motor M02', chapter: 7, variant: 'm02', stage: undefined },
  { id: 'cap07 autorizaciones', chapter: 7, variant: 'm13a', stage: 'grants' },
  { id: 'cap08 comparador', chapter: 8, variant: 'm24', stage: 'comparator' },
  { id: 'cap09 comparador M19', chapter: 9, variant: 'm19a', stage: undefined },
  { id: 'cap10 ciclo de vida', chapter: 10, variant: 'm14', stage: undefined },
  { id: 'cap10 incidente 8', chapter: 10, variant: 'inc8', stage: undefined },
  { id: 'cap11 contrato', chapter: 11, variant: 'finalidad-violada', stage: undefined },
] as const;

for (const [width, height] of SIZES) {
  test.describe(`DG D2 ${height}p: sin desbordes y axe`, () => {
    test.use({ viewport: { width, height } });
    for (const c of CASES) {
      test(c.id, async ({ page, browserName }) => {
        await open(page, c.chapter, c.variant, c.stage);
        await settleAnimations(page);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
        expect(await page.locator('.dg-view-body').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        expect(results.violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
        await saveDocShot(page, browserName, `${SHOTS}/d2-${c.id.replace(/\s+/g, '-')}-${height}p.png`);
      });
    }
  });
}

test.describe('DG D2: movimiento reducido y foco', () => {
  test.use({ reducedMotion: 'reduce' });
  test('las vistas no se animan y la celda con foco es visible', async ({ page }) => {
    await open(page, 10, 'm14');
    const animated = await page.locator('.dg-lc *').evaluateAll((els) => els.filter((e) => getComputedStyle(e).animationName !== 'none').length);
    expect(animated).toBe(0);
    const cell = page.getByTestId('lifecycle-units').locator('[data-r="0"][data-c="0"]');
    await cell.focus();
    expect(await cell.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
  });
});
