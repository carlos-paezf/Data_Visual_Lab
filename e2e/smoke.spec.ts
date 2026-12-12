import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

/**
 * N1 smoke (docs/metodologia-agentes.md, «Regresión por niveles»). Un test por simulador DISPONIBLE del catálogo:
 * abre `#/sim/<id>`, espera el estado de listo, avanza 2–3 pasos, cambia de modo docente y vuelve, y comprueba que
 * no hubo `pageerror` ni `console.error` y que el escenario tiene contenido visible. Sin capturas ni axe (eso es N3).
 *
 * Los ids se leen de `src/platform/catalog.ts` como texto: importar el catálogo arrastraría los componentes de cada
 * simulador (y sus `.css`), que el cargador de Playwright no resuelve. Así el smoke se adapta solo a un simulador
 * nuevo en cuanto se añade al catálogo como `available`. El id de cada módulo coincide con la carpeta de
 * `src/simulations/`; si no coincidiera, la espera de `data-module` falla con un mensaje explícito.
 */
const catalogSource = readFileSync(new URL('../src/platform/catalog.ts', import.meta.url), 'utf8');
const folderOf = new Map<string, string>(
  [...catalogSource.matchAll(/import\s*\{\s*(\w+)\s*\}\s*from\s*'\.\.\/simulations\/([\w-]+)'/g)].map((m) => [m[1], m[2]]),
);
const AVAILABLE_IDS = [...catalogSource.matchAll(/\{\s*status:\s*'available',\s*module:\s*(\w+)\s*\}/g)].map((m) => {
  const folder = folderOf.get(m[1]);
  if (!folder) throw new Error(`smoke: el módulo «${m[1]}» del catálogo no tiene una importación reconocible`);
  return folder;
});

test.describe('N1 smoke por simulador', () => {
  test('el catálogo declara al menos un simulador disponible', () => {
    expect(AVAILABLE_IDS.length).toBeGreaterThan(0);
  });

  for (const id of AVAILABLE_IDS) {
    test(`smoke: ${id}`, async ({ page }) => {
      test.setTimeout(30_000);
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(`pageerror: ${String(e)}`));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });

      const app = page.locator('.app');
      await page.goto(`/#/sim/${id}`);
      await page.locator(`.app[data-module="${id}"][data-ready="true"]`).waitFor({ timeout: 15_000 });

      // Contenido visible en el área principal (escenario).
      const stage = page.locator('.app .stage');
      await expect(stage).toBeVisible();
      const box = await stage.boundingBox();
      expect(box && box.width > 50 && box.height > 50, 'el escenario tiene dimensiones').toBe(true);
      expect(await stage.evaluate((el) => el.childElementCount > 0 || (el.textContent ?? '').trim().length > 0), 'el escenario no está vacío').toBe(true);

      // Mover 2–3 pasos con el control de reproducción (botón; si el módulo no lo ofrece, atajo de teclado). Un capítulo
      // puede abrirse ya al final (`opens: 'end'`, p. ej. Data Governance): entonces se retrocede en lugar de avanzar.
      const stepFwd = page.getByTestId('step-fwd');
      const stepBack = page.getByTestId('step-back');
      const time = page.getByTestId('sim-time');
      await expect(time).toBeVisible();
      const before = await time.innerText();
      const atEnd = (await stepFwd.count()) > 0 && !(await stepFwd.isEnabled()) && (await stepBack.count()) > 0 && (await stepBack.isEnabled());
      const step = atEnd ? stepBack : stepFwd;
      for (let i = 0; i < 3; i++) {
        if (await step.count() && await step.isEnabled()) await step.click();
        else await page.keyboard.press(atEnd ? 'ArrowLeft' : 'ArrowRight');
      }
      await expect(time, 'la posición cambió').not.toHaveText(before);

      // Cambiar a otro modo docente (nunca evaluación: pide confirmación) y volver al original.
      const radios = page.locator('.mode-select [role="radio"]');
      if (await radios.count() >= 2) {
        const original = await app.getAttribute('data-mode');
        const target = await radios.evaluateAll((els, orig) => {
          const ids = els.map((e) => (e.getAttribute('data-testid') ?? '').replace(/^mode-/, ''));
          return ids.find((x) => x && x !== orig && x !== 'evaluation') ?? null;
        }, original);
        if (target) {
          await page.getByTestId(`mode-${target}`).click();
          await expect(app).toHaveAttribute('data-mode', target);
          await expect(stage).toBeVisible();
          await page.getByTestId(`mode-${original}`).click();
          await expect(app).toHaveAttribute('data-mode', original!);
        }
      }

      await expect(stage).toBeVisible();
      expect(errors, 'errores de consola o de página').toEqual([]);
    });
  }
});
