import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { saveDocShot, settleAnimations } from './helpers';

/**
 * Gobernanza de datos · D4: capítulo 16 (laboratorio). Se ejecuta en Chromium y WebKit.
 * El acceso `window.__dvl_dg` existe solo en desarrollo o con VITE_DVL_BENCH=1.
 */
const ROUTE = '/#/sim/data-governance';
const READY = '.app[data-module="data-governance"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SHOTS = 'docs/data-governance/capturas';
const LEAKS = [/9001000/, /\b900100\d{3}\b/, /c0\d@correo/, /Cliente 0\d/];

async function open(page: Page, variant = 'a'): Promise<void> {
  await page.goto(ROUTE);
  await page.locator(READY).waitFor();
  await page.evaluate(`(() => { const { store, modes } = window.__dvl_dg; modes.setMode('exploration'); const s = store.getState(); s.setChapter(16); s.setVariant('${variant}'); })()`);
  await page.getByTestId('lab-view').waitFor();
  await page.waitForTimeout(200);
}
const lock = (page: Page) => page.evaluate(`window.__dvl_dg.modes.setMode('evaluation', 'clave-7')`);
const tab = async (page: Page, id: 'casos' | 'actividades' | 'lote') => { await page.getByTestId(`lab-tab-${id}`).first().click(); };

const overflow = (page: Page) => page.evaluate(() => {
  const el = document.querySelector('[data-testid="lab-view"]') as HTMLElement;
  const vw = document.documentElement.clientWidth;
  return { page: document.documentElement.scrollWidth - vw, lab: el.scrollWidth - el.clientWidth, right: Math.round(el.getBoundingClientRect().right - vw) };
});

test.describe('DG D4: capítulo 16', () => {
  test('predecir un caso, contrastar con el oráculo y ver la coincidencia', async ({ page, browserName }) => {
    await open(page, 'a');
    await expect(page.getByTestId('request-card')).toContainText('M01');
    await expect(page.getByTestId('lab-run')).toBeDisabled();
    await page.getByTestId('lab-outcome-PERMIT+O').check();
    await page.getByTestId('lab-principal').selectOption('rule-permit');
    await page.getByTestId('lab-kind-suppress-small-groups').check();
    await expect(page.getByTestId('lab-run')).toBeEnabled();
    await page.getByTestId('lab-run').click();
    await expect(page.getByTestId('lab-contrast')).toHaveAttribute('data-agree', 'true');
    await expect(page.getByTestId('lab-score')).toHaveAttribute('data-all', 'true');
    await expect(page.getByTestId('lab-agree')).toContainText('coinciden');
    await expect(page.getByTestId('lab-engine')).toContainText('Permitir con obligaciones');
    await expect(page.getByTestId('lab-oracle')).toContainText('Permitir con obligaciones');
    await saveDocShot(page, browserName, `${SHOTS}/d4-caso-contraste.png`);
    // Una predicción equivocada se corrige.
    await page.getByTestId('lab-outcome-DENY').check();
    await expect(page.getByTestId('lab-contrast')).toHaveCount(0);
    await page.getByTestId('lab-run').click();
    await expect(page.getByTestId('lab-score')).toHaveAttribute('data-all', 'false');
  });

  test('cinco actividades con resultado verificable', async ({ page, browserName }) => {
    await open(page);
    await tab(page, 'actividades');
    // 1 · cola
    await page.getByTestId('queue-approver').selectOption('U-ENG');
    await page.getByTestId('queue-borrador-1-deny').check();
    await page.getByTestId('queue-run').click();
    await expect(page.getByTestId('queue-score')).toContainText('Aciertos');
    // 2 · excepción
    await page.getByTestId('lab-tab-excepcion').click();
    await page.getByTestId('exception-run').click();
    await expect(page.getByTestId('exception-state')).toContainText('acotada');
    await page.getByTestId('lab-tab-excepcion').click();
    await saveDocShot(page, browserName, `${SHOTS}/d4-actividad-excepcion.png`);
    // 3 · atacante
    await page.getByTestId('lab-tab-atacante').click();
    await page.getByTestId('attack-run').click();
    await expect(page.getByTestId('attack-v1')).toHaveAttribute('data-reconstructed', 'true');
    await expect(page.getByTestId('attack-v2')).toHaveAttribute('data-reconstructed', 'false');
    await expect(page.getByTestId('attack-v2')).toContainText('bloqueado');
    // 4 · comité
    await page.getByTestId('lab-tab-comite').click();
    await page.getByTestId('committee-run').click();
    await expect(page.getByTestId('committee-score')).toBeVisible();
    // 5 · auditor
    await page.getByTestId('lab-tab-auditor').click();
    await page.getByTestId('audit-file').selectOption('expediente-1');
    await page.getByTestId('audit-choice-revocation-not-applied').check();
    await page.getByTestId('audit-run').click();
    await expect(page.getByTestId('audit-verdict')).toHaveAttribute('data-correct', 'true');
  });

  test('lote sintético: aviso de costo, rechazo y ejecución con contraste', async ({ page }) => {
    await open(page);
    await tab(page, 'lote');
    await page.getByTestId('lab-dataSubjects').fill('30');
    await page.getByTestId('lab-requests').fill('60');
    await expect(page.getByTestId('lab-cost')).toHaveAttribute('data-level', 'ok');
    await page.getByTestId('lab-batch-run').click();
    await expect(page.getByTestId('lab-batch-contrast')).toHaveAttribute('data-diff', '0', { timeout: 30000 });
    await expect(page.getByTestId('lab-timing')).toContainText('motor');
    await page.getByTestId('lab-dataSubjects').fill('500');
    await page.getByTestId('lab-requests').fill('2000');
    // 500 titulares exceden la capacidad medida (400): el campo se marca y no hay estimación (A.18, R4-B1).
    await expect(page.getByTestId('lab-cost')).toHaveAttribute('data-level', 'invalid');
    await expect(page.getByTestId('lab-dataSubjects')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('lab-batch-run')).toBeDisabled();
  });

  test('el formulario solo ofrece la capacidad medida por bench-dg-ui: 400 titulares, 500 solicitudes y 50 reglas (§18)', async ({ page }) => {
    await open(page);
    await tab(page, 'lote');
    const run = page.getByTestId('lab-batch-run');
    const cost = page.getByTestId('lab-cost');
    await page.getByTestId('lab-dataSubjects').fill('400');
    await page.getByTestId('lab-requests').fill('100');
    await expect(run).toBeEnabled();
    await expect(cost).not.toContainText('capacidad medida');
    // Con un campo fuera de la capacidad no hay estimación: el campo concreto se marca y explica el motivo (A.18, R4-B1).
    await page.getByTestId('lab-dataSubjects').fill('401');
    await expect(page.getByTestId('lab-dataSubjects')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('lab-err-dataSubjects')).toContainText('capacidad medida');
    await expect(run).toBeDisabled();
    await page.getByTestId('lab-dataSubjects').fill('100');
    await page.getByTestId('lab-requests').fill('501');
    await expect(page.getByTestId('lab-requests')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('lab-err-requests')).toContainText('capacidad medida');
    await expect(run).toBeDisabled();
    await page.getByTestId('lab-requests').fill('100');
    await expect(run).toBeEnabled();
  });

  test('bajo el candado se ocultan el veredicto, los resultados de las actividades y del lote', async ({ page }) => {
    await open(page);
    await page.getByTestId('lab-outcome-DENY').check();
    await page.getByTestId('lab-principal').selectOption('default-deny');
    await page.getByTestId('lab-run').click();
    await lock(page);
    await page.waitForTimeout(250);
    await expect(page.getByTestId('lab-score')).toHaveCount(0);
    await expect(page.getByTestId('lab-agree')).toHaveCount(0);
    await expect(page.getByTestId('lab-contrast')).not.toHaveAttribute('data-agree', /.*/);
    await expect(page.getByTestId('lab-engine')).toContainText('Oculto durante la evaluación');
    await tab(page, 'actividades');
    await page.getByTestId('lab-tab-atacante').click();
    await page.getByTestId('attack-run').click();
    await expect(page.getByTestId('attack-v1')).toHaveCount(0);
    const body = await page.locator('body').innerText();
    for (const re of LEAKS) expect(body).not.toMatch(re);
    expect(body).not.toMatch(/\bM01\b.*Permitir con obligaciones/);
  });
});

test.describe('DG D4: accesibilidad y diseño', () => {
  for (const [w, h] of [[1920, 1080], [1280, 720]]) {
    test(`sin desbordamiento y sin violaciones axe a ${w}x${h}`, async ({ page, browserName }) => {
      await page.setViewportSize({ width: w, height: h });
      await open(page);
      for (const t of ['casos', 'actividades', 'lote'] as const) {
        await tab(page, t);
        await settleAnimations(page);
        const o = await overflow(page);
        expect(o.page, `${t} página`).toBeLessThanOrEqual(1);
        expect(o.lab, `${t} lab`).toBeLessThanOrEqual(1);
        expect(o.right, `${t} borde derecho`).toBeLessThanOrEqual(1);
        const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`), `${t}`).toEqual([]);
        await saveDocShot(page, browserName, `${SHOTS}/d4-${t}-${w}x${h}.png`);
      }
    });
  }

  test('con movimiento reducido ningún elemento animable declara una animación y el foco es visible', async ({ page }) => {
    // Sin esperar a que terminen las animaciones: esperar y luego contar «0 en curso» pasa también cuando la animación solo ha acabado.
    // Se comprueba el estilo calculado (`animationName === 'none'`) de los elementos que SÍ se animan con movimiento normal.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page);
    // La vista del laboratorio no se anima: la comprobación se hace sobre la del motor (`.dg-phase`) del mismo capítulo, que sí lo hace.
    await page.getByTestId('view-engine').click();
    await page.locator('.dg-phase[data-state="done"], .dg-phase[data-state="active"]').first().waitFor();
    const normal = await page.locator('.dg-phase').evaluateAll((els) => els.filter((e) => e.getAttribute('data-state') !== 'pending').map((e) => getComputedStyle(e).animationName));
    expect(normal.length, 'hay fases animables').toBeGreaterThan(0);
    expect(normal.every((n) => n !== 'none'), 'con movimiento normal las fases sí se animan (la prueba no es vacía)').toBe(true);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page);
    await page.getByTestId('view-engine').click();
    await page.locator('.dg-phase').first().waitFor();
    const reduced = await page.locator('.dg-phase').evaluateAll((els) => els.map((e) => getComputedStyle(e).animationName));
    expect(reduced.length).toBeGreaterThan(0);
    expect(reduced.every((n) => n === 'none')).toBe(true);
    // Y todo el laboratorio: ningún elemento de la vista declara una animación.
    await page.getByTestId('view-lab').click();
    const lab = await page.locator('[data-testid="lab-view"], [data-testid="lab-view"] *').evaluateAll((els) => els.map((e) => getComputedStyle(e).animationName));
    expect(lab.every((n) => n === 'none')).toBe(true);
    // Tras un clic, `focus()` por script no activa :focus-visible; se llega con el teclado, como lo haría quien lo usa.
    await page.getByTestId('lab-outcome-DENY').focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    const outline = await page.getByTestId('lab-outcome-DENY').evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(outline).not.toBe('none');
  });
});
