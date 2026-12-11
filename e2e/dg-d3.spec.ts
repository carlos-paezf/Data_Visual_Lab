import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { saveDocShot, settleAnimations } from './helpers';

/**
 * Gobernanza de datos, Incremento D (agente D3): vistas `audit`, `impact` e `indicators` y capítulos 12 a 15.
 * Se ejecuta en Chromium y WebKit. El acceso `window.__dvl_dg` existe solo en desarrollo o con VITE_DVL_BENCH=1.
 */
const ROUTE = '/#/sim/data-governance';
const READY = '.app[data-module="data-governance"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SHOTS = 'docs/data-governance/capturas';

async function open(page: Page, chapter: number, variant: string, stage: string, extra = ''): Promise<void> {
  await page.goto(ROUTE);
  await page.locator(READY).waitFor();
  await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_dg; const s = store.getState(); s.setChapter(${chapter}); store.getState().setVariant('${variant}'); store.getState().set({ stage: '${stage}' }); ${extra}; p.seek(6); })()`);
  await page.locator('.dg-stage').first().waitFor();
  await page.waitForTimeout(300);
}
const lock = (page: Page) => page.evaluate(`window.__dvl_dg.modes.setMode('evaluation', 'clave-7')`);

const CASES = [
  { name: 'ch12 calidad M28 rechazada', chapter: 12, variant: 'm28r', stage: 'indicators', shot: 'ch12-calidad', testid: 'quality-panel' },
  { name: 'ch13 auditoría M03', chapter: 13, variant: 'm03', stage: 'audit', shot: 'ch13-auditoria', testid: 'audit-view' },
  { name: 'ch13 impacto', chapter: 13, variant: 'm01', stage: 'impact', shot: 'ch13-impacto', testid: 'impact-view' },
  { name: 'ch14 incidentes M13b', chapter: 14, variant: 'm13b', stage: 'audit', shot: 'ch14-incidentes', testid: 'audit-kinds' },
  { name: 'ch15 indicadores M26', chapter: 15, variant: 'm26con', stage: 'indicators', shot: 'ch15-indicadores', testid: 'indicators-privilege' },
] as const;

test.describe('D3: contenido de las vistas', () => {
  test('auditoría: la cadena se verifica y el estado al detectar muestra huecos y conciliación', async ({ page }) => {
    await open(page, 13, 'm03', 'audit');
    await expect(page.getByTestId('audit-chain')).toBeVisible();
    await expect(page.getByTestId('audit-integrity-final')).toContainText(/íntegra|verifica/i);
    await expect(page.getByTestId('audit-gaps-detected')).toBeVisible();
    await expect(page.getByTestId('audit-recon-detected')).toContainText('Acceso sin registro de decisión');
    await expect(page.getByTestId('audit-reprocessed')).toBeVisible();
  });

  test('auditoría: reevaluar con lo guardado reproduce la decisión (I7)', async ({ page }) => {
    await open(page, 13, 'm16', 'audit');
    await page.getByTestId('audit-reeval-run').click();
    await expect(page.getByTestId('audit-reeval-result')).toHaveAttribute('data-reproduces', 'true');
  });

  test('auditoría: la cadena se recorre con las flechas', async ({ page }) => {
    await open(page, 13, 'm01', 'audit');
    const cells = page.getByTestId('audit-chain').locator('td[tabindex="0"]');
    await cells.first().focus();
    const first = await page.evaluate(() => document.activeElement?.textContent ?? '');
    await page.keyboard.press('ArrowRight');
    const second = await page.evaluate(() => document.activeElement?.textContent ?? '');
    expect(second).not.toBe(first);
    await page.keyboard.press('ArrowDown');
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('TD');
  });

  test('impacto: la campaña cambia de resultado y las decisiones pasadas no cambian', async ({ page }) => {
    await open(page, 13, 'm01', 'impact');
    await expect(page.getByTestId('impact-matrix')).toContainText('Campaña de marketing');
    await expect(page.getByTestId('impact-summary')).toBeVisible();
    await expect(page.getByTestId('impact-past')).toContainText('Ninguna decisión pasada cambió');
  });

  test('indicadores: cada métrica trae definición y límites, y el índice de mínimo privilegio se compara con y sin el incidente', async ({ page }) => {
    await open(page, 15, 'm26con', 'indicators');
    await expect(page.getByTestId('privilege-delta')).not.toHaveAttribute('data-direction', 'none');
    const metrics = page.locator('.dg-metric');
    expect(await metrics.count()).toBeGreaterThan(10);
    await expect(metrics.first()).toContainText('Definición');
    await expect(metrics.first()).toContainText('Límites');
    await expect(page.getByTestId('indicators-maturity')).toContainText('alineación');
  });

  test('calidad: la puerta falla con la calidad rechazada y la matriz de adecuación se recorre con flechas', async ({ page }) => {
    await open(page, 12, 'm28r', 'indicators');
    await expect(page.getByTestId('quality-gate')).toHaveAttribute('data-holds', 'false');
    await open(page, 12, 'm28a', 'indicators');
    await expect(page.getByTestId('quality-gate')).toHaveAttribute('data-holds', 'true');
    const fit = page.getByTestId('quality-fitness').locator('td[tabindex="0"]');
    await fit.first().focus();
    await page.keyboard.press('ArrowRight');
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('TD');
  });
});

test.describe('D3: candado', () => {
  for (const c of CASES.filter((x) => x.stage !== 'indicators' || x.chapter === 15)) {
    test(`oculta los resultados: ${c.name}`, async ({ page }) => {
      await open(page, c.chapter, c.variant, c.stage);
      await lock(page);
      await page.waitForTimeout(250);
      await expect(page.locator('[data-masked="true"]').first()).toBeVisible();
      await expect(page.getByTestId('chapter-conclusion')).toHaveCount(0);
      const body = await page.locator('body').innerText();
      for (const leak of ['no-decision', 'delivered-after-deny', 'recomputed-deny', 'default-deny', 'rule-deny']) expect(body, leak).not.toContain(leak);
    });
  }
});

const SIZES = [[1920, 1080], [1280, 720]] as const;
for (const [width, height] of SIZES) {
  test.describe(`D3 ${height}p: sin desbordes y axe`, () => {
    test.use({ viewport: { width, height } });
    for (const c of CASES) {
      test(c.name, async ({ page, browserName }) => {
        await open(page, c.chapter, c.variant, c.stage);
        await settleAnimations(page);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(1);
        expect(await page.locator('.dg-view-body').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        expect(results.violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
        await saveDocShot(page, browserName, `${SHOTS}/d3-${c.shot}-${height}p.png`);
      });
    }
  });
}

test.describe('D3: movimiento reducido y foco visible', () => {
  test.use({ reducedMotion: 'reduce' });
  test('las vistas no se animan y la celda enfocada tiene contorno', async ({ page }) => {
    await open(page, 13, 'm03', 'audit');
    const names = await page.locator('.dg-phase').evaluateAll((els) => els.map((e) => getComputedStyle(e).animationName));
    expect(names.every((n) => n === 'none')).toBe(true);
    await page.getByTestId('audit-chain').locator('td[tabindex="0"]').first().focus();
    const outline = await page.evaluate(() => getComputedStyle(document.activeElement as Element).outlineStyle);
    expect(outline).not.toBe('none');
  });
});
