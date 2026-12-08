import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * Capítulos 6 (contratos), 7 (Quality Gates) y 8 (cuarentena y remediación) del simulador Medallion. Las cifras (280.000, 320.000,
 * 360.000 y 400.000) se fijan a propósito: salen del motor, y un cambio del dominio no debe moverlas en silencio.
 */
const ROUTE = '/#/sim/medallion';
const READY = '.app[data-module="medallion"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const RULES = ['R-IMPORTE-NO-NEGATIVO', 'R-REFERENCIAL-CLIENTE', 'R-FECHA-ESTRICTA', 'R-DEDUP-TXN'];

async function open(page: Page, setup = ''): Promise<void> {
  await page.goto(ROUTE);
  await page.locator(READY).waitFor();
  if (setup) await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_med; const s = store.getState(); ${setup}; })()`);
  await page.waitForTimeout(150);
}
const watchErrors = (page: Page): string[] => {
  const errors: string[] = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
};
const END = 'p.seek(p.getSnapshot().max)';
const axe = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return violations.map((v) => `${v.id} [${v.impact}] ×${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
};

test.describe('Medallion E1: capítulo 6, contratos', () => {
  test('inspector de los cuatro tramos y comparación v1 frente a v2', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, `s.setChapter(6); ${END}`);
    await expect(page.getByTestId('contract-view')).toBeVisible();
    await page.getByTestId('contract-view').getByRole('tab').nth(2).click();
    await expect(page.getByTestId('contract-view').getByRole('tabpanel')).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe('Medallion E1: capítulo 7, Quality Gates', () => {
  test('la política estricta bloquea y el total de Gold no se muestra como cero', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, `s.setChapter(7); s.setVariant("strict"); ${END}`);
    await page.getByTestId('gv-panel-decision').click();
    await expect(page.getByTestId('gv-verdict')).toContainText('bloqueada');
    await page.getByTestId('gv-panel-producto').click();
    await expect(page.getByTestId('gv-product')).toContainText('no disponible');
    await expect(page.getByTestId('gv-product')).not.toContainText('$0');
    expect(errors).toEqual([]);
  });

  test('sin evidencia no equivale a cumplido: el contrafactual promueve a R07 y la regla real no', async ({ page }) => {
    await open(page, `s.setChapter(7); s.setVariant("sin-evidencia"); ${END}`);
    await page.getByTestId('gv-panel-evidencia').click();
    await expect(page.getByTestId('gv-contrast-naive')).toContainText('R07');
    await expect(page.getByTestId('gv-contrast-real')).toContainText('bloqueada');
    await expect(page.getByTestId('gv-contrast-real')).toContainText('ninguno');
  });

  test('la excepción publica 320.000 con calidad con excepciones', async ({ page }) => {
    await open(page, `s.setChapter(7); s.setVariant("exception"); ${END}`);
    await page.getByTestId('gv-panel-producto').click();
    await expect(page.getByTestId('gv-product')).toContainText('320.000');
    await expect(page.getByTestId('gv-product')).toContainText('con excepciones');
  });
});

test.describe('Medallion E1: capítulo 8, cuarentena y remediación', () => {
  test('rechazados separados del duplicado excedente y registro original inspeccionable', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, `s.setChapter(8); ${END}`);
    await expect(page.getByTestId('qv-rejected')).toContainText('R05');
    await expect(page.getByTestId('qv-rejected')).not.toContainText('R03');
    await expect(page.getByTestId('qv-duplicates')).toContainText('R03');
    await page.getByTestId('qv-row-R05').getByRole('button').click();
    await expect(page.getByTestId('qv-inspector')).toContainText('sin modificar');
    await expect(page.getByTestId('qv-history')).toContainText('abierto');
    expect(errors).toEqual([]);
  });

  test('la comparación de remediaciones sale del motor y cambia de variante', async ({ page }) => {
    await open(page, `s.setChapter(8); ${END}`);
    await page.getByTestId('qv-panel-remediacion').click();
    await expect(page.getByTestId('qv-var-correccion')).toContainText('320.000');
    await expect(page.getByTestId('qv-var-catalogo')).toContainText('360.000');
    await expect(page.getByTestId('qv-var-v2')).toContainText('400.000');
    await expect(page.getByTestId('qv-var-excepcion')).toContainText('con excepciones');
    for (const id of ['base', 'correccion', 'catalogo', 'v2', 'excepcion']) await expect(page.getByTestId(`qv-var-${id}`)).toContainText('sin modificar');
    await page.getByTestId('qv-var-correccion').getByRole('button').click();
    await expect(page.getByTestId('qv-var-correccion').getByRole('button')).toBeDisabled();
  });

  test('solicitar a la fuente es un registro de flujo de trabajo y no cambia cifras', async ({ page }) => {
    await open(page, `s.setChapter(8); ${END}`);
    await page.getByTestId('qv-panel-remediacion').click();
    await page.getByRole('button', { name: 'Solicitud de corrección a la fuente' }).first().click();
    await expect(page.getByTestId('qv-log')).toContainText('no cambia ninguna cifra');
    await expect(page.getByTestId('qv-var-base')).toContainText('280.000');
  });
});

test.describe('Medallion E1: candado de evaluación y accesibilidad', () => {
  for (const [chapter, view, variants] of [[6, 'contract', ['base', 'v2']], [7, 'gate', ['base', 'strict', 'sin-evidencia', 'exception']], [8, 'quarantine', ['base', 'correccion', 'excepcion']]] as const) {
    for (const variant of variants) {
      test(`capítulo ${chapter}, variante ${variant}: bajo el candado no hay ids de regla ni estados en el DOM`, async ({ page }) => {
        await open(page, `s.setChapter(${chapter}); s.setVariant("${variant}"); m.setMode("evaluation", "clave"); ${END}`);
        await expect(page.getByTestId(`${view}-view`)).toBeVisible();
        for (const rule of RULES) {
          const outside = await page.evaluate((r) => [...document.querySelectorAll('body *')].filter((el) => !el.closest('.code-body') && el.children.length === 0 && (el.textContent ?? '').includes(r)).length, rule);
          expect(outside, `${view}: ${rule}`).toBe(0);
        }
        expect(await page.locator('[data-status], [data-verdict], [data-state="resolved"]').count()).toBe(0);
      });
    }
  }

  const PANELS: readonly (readonly [string, number, string, readonly string[]])[] = [
    ['gv-panel-', 7, 'base', ['validaciones', 'decision', 'producto', 'evidencia', 'codigo']],
    ['qv-panel-', 8, 'excepcion', ['libro', 'remediacion', 'versiones', 'codigo']],
  ];
  for (const [prefix, chapter, variant, panels] of PANELS) for (const panel of panels) {
    test(`axe 1280×720 · capítulo ${chapter}, panel ${panel}`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 720 });
      await open(page, `s.setChapter(${chapter}); s.setVariant("${variant}"); ${END}`);
      await page.getByTestId(`${prefix}${panel}`).click();
      expect(await axe(page)).toEqual([]);
    });
  }

  test('axe 1920×1080 · capítulo 6 con v2', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await open(page, `s.setChapter(6); s.setVariant("v2"); ${END}`);
    expect(await axe(page)).toEqual([]);
  });

  test('movimiento reducido no cambia el estado lógico de la cuarentena', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, `s.setChapter(8); s.setVariant("correccion"); ${END}`);
    await expect(page.getByTestId('qv-row-R06')).toContainText('resuelta');
  });
});
