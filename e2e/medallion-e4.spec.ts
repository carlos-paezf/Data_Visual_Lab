import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/** Capítulo 16 · Laboratorio experimental: flujo de la persona que experimenta, candado y accesibilidad. */
const ROUTE = '/#/sim/medallion';
const READY = '.app[data-module="medallion"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function open(page: Page, setup = ''): Promise<void> {
  await page.goto(ROUTE);
  await page.locator(READY).waitFor();
  await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_med; const s = store.getState(); s.setChapter(16); ${setup}; })()`);
  await page.getByTestId('lab-view').waitFor();
}
async function hypothesize(page: Page, accepted: string, total: string | null, gate: string): Promise<void> {
  await page.getByTestId('lab-hyp-accepted').fill(accepted);
  if (total === null) await page.getByTestId('lab-hyp-none').check(); else await page.getByTestId('lab-hyp-total').fill(total);
  await page.getByTestId('lab-hyp-gate').selectOption({ label: gate });
  await page.getByTestId('lab-hyp-register').click();
}

test.describe('Laboratorio (capítulo 16)', () => {
  test('hipótesis previa, ejecución del escenario base y comparación con el motor', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await open(page);
    await expect(page.getByTestId('lab-run')).toBeDisabled();
    await page.getByTestId('lab-preset-base').click();
    await hypothesize(page, '4', '280000', 'parcial');
    await expect(page.getByTestId('lab-hypothesis-summary')).toContainText('$280.000');
    await expect(page.getByTestId('lab-param-records')).toBeDisabled();
    await expect(page.getByTestId('lab-hyp-register')).toHaveCount(0);
    await page.getByTestId('lab-run').click();
    await expect(page.getByTestId('lab-status')).toHaveText('Experimento ejecutado');
    await expect(page.getByTestId('lab-published-total')).toHaveText('$280.000');
    await expect(page.getByTestId('lab-silver-accepted')).toHaveText('4');
    await expect(page.getByTestId('lab-comparison')).toContainText('acierto');
    await expect(page.getByTestId('lab-reference')).toContainText('coinciden');
    await expect(page.getByTestId('lab-table')).toContainText('Solicitado');
    await page.getByTestId('lab-compare').click();
    await expect(page.getByTestId('lab-strategy-a-total')).toHaveText('$280.000');
    await expect(page.getByTestId('lab-strategy-b-total')).toContainText('no disponible');
    await page.getByTestId('lab-reset').click();
    await expect(page.getByTestId('lab-hyp-register')).toBeVisible();
    await expect(page.getByTestId('lab-table')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('un valor inválido se ajusta con su motivo y lo efectivo difiere de lo solicitado', async ({ page }) => {
    await open(page);
    await page.getByTestId('lab-param-seed').fill('-5');
    await expect(page.getByTestId('lab-params')).toContainText('Se aceptará 0');
    await page.getByTestId('lab-param-seed').fill('2026');
    await page.getByTestId('lab-param-records').fill('50000');
    await expect(page.getByTestId('lab-params')).toContainText('Se aceptará 10.000');
    await page.getByTestId('lab-param-records').fill('8');
    await page.getByTestId('lab-param-nullRate').fill('0');
    await page.getByTestId('lab-param-invalidRate').fill('0.1');
    await page.getByTestId('lab-param-businessDupRate').fill('0');
    await page.getByTestId('lab-param-referentialErrorRate').fill('0');
    await page.getByTestId('lab-param-deliveryDupRate').fill('0');
    await hypothesize(page, '7', null, 'parcial');
    await page.getByTestId('lab-run').click();
    await expect(page.getByTestId('lab-table')).toContainText('12,5 %');
    await expect(page.getByTestId('lab-table')).toContainText('1 de 8');
  });

  test('con el candado no aparecen resultados, decisiones ni reglas, pero sí parámetros y datos entregados', async ({ page }) => {
    await open(page);
    await page.getByTestId('lab-preset-base').click();
    await hypothesize(page, '5', '123456', 'autorizada');
    await page.getByTestId('lab-run').click();
    await expect(page.getByTestId('lab-published-total')).toBeVisible();
    await page.evaluate('window.__dvl_med.modes.setMode("evaluation", "clave")');
    await expect(page.getByTestId('lab-profile')).toBeVisible();
    await expect(page.getByTestId('lab-params')).toBeVisible();
    for (const id of ['lab-published-total', 'lab-comparison', 'lab-gates', 'lab-layers', 'lab-strategies']) await expect(page.getByTestId(id)).toHaveCount(0);
    const text = await page.getByTestId('lab-view').innerText();
    expect(text).not.toContain('280.000');
    expect(text).not.toMatch(/R-[A-Z]+(-[A-Z]+)+/);
  });

  test('accesibilidad (axe) con el experimento ejecutado y sin desbordes a 1280×720', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await open(page);
    await page.getByTestId('lab-preset-dirty').click();
    await hypothesize(page, '100', '1000000', 'parcial');
    await page.getByTestId('lab-run').click();
    await expect(page.getByTestId('lab-status')).toHaveText('Experimento ejecutado');
    await page.getByTestId('lab-compare').click();
    const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
