import { expect, test, type Page } from '@playwright/test';

/**
 * Política de movimiento del núcleo compartido (gate 2.4 de la Fase 5), en los tres simuladores:
 * - «auto» sigue a prefers-reduced-motion del sistema;
 * - el docente puede forzar «sin animación» o «con animación» en ambos sentidos;
 * - cambiar el movimiento no altera el estado lógico ni el texto visible de la simulación.
 */
const SIMS = [
  { id: 'batch-vs-streaming', url: '/#/sim/batch-vs-streaming', setup: 'const s = window.__dvl.getState(); s.setChapter(5); s.seekTime(6200);' },
  { id: 'etl-vs-elt', url: '/#/sim/etl-vs-elt', setup: 'const { store, playback } = window.__dvl_etl; store.getState().setChapter(2); playback.seek(14);' },
  { id: 'data-quality', url: '/#/sim/data-quality', setup: 'const { store, playback } = window.__dvl_dq; store.getState().setChapter(1); playback.seek(2);' },
  { id: 'integration-vs-federation', url: '/#/sim/integration-vs-federation', setup: 'const { store, playback } = window.__dvl_ivf; store.getState().setChapter(4); playback.seek(5);' },
];

/** Elementos con transición o animación de duración no nula dentro del simulador. */
const moving = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.app, .app *')].filter((el) => {
  const cs = getComputedStyle(el);
  return cs.transitionDuration.split(',').some((d) => parseFloat(d) > 0) || cs.animationDuration.split(',').some((d) => parseFloat(d) > 0);
}).length);

/** Texto visible de la simulación, sin el propio control de movimiento. */
const visibleText = (page: Page) => page.evaluate(() => {
  const clone = document.querySelector('.app')!.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('[data-testid="motion-pref"]').forEach((el) => el.remove());
  return clone.textContent;
});

for (const sim of SIMS) {
  test.describe(sim.id, () => {
    test.use({ viewport: { width: 1920, height: 1080 } });

    test('sistema con movimiento reducido: auto lo respeta y el docente puede forzar la animación', async ({ browser }) => {
      const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1920, height: 1080 } });
      const page = await context.newPage();
      await page.goto(sim.url);
      await page.locator(`.app[data-module="${sim.id}"][data-ready="true"]`).waitFor();
      await page.evaluate(sim.setup);
      await page.waitForTimeout(150);
      const control = page.getByTestId('motion-pref');
      await expect(control).toHaveAttribute('data-motion', 'auto');
      await expect(page.locator('.app')).toHaveClass(/\breduced\b/);
      expect(await moving(page)).toBe(0);
      const before = await visibleText(page);

      await control.click(); // → sin animación
      await expect(control).toHaveAttribute('data-motion', 'reduced');
      await control.click(); // → con animación (decisión explícita del docente)
      await expect(control).toHaveAttribute('data-motion', 'full');
      await expect(page.locator('.app')).toHaveClass(/\bmotion-full\b/);
      await expect(page.locator('.app')).not.toHaveClass(/\breduced\b/);
      expect(await moving(page)).toBeGreaterThan(0);
      expect(await visibleText(page)).toBe(before);

      await control.click(); // → vuelve a auto
      await expect(control).toHaveAttribute('data-motion', 'auto');
      await expect(page.locator('.app')).toHaveClass(/\breduced\b/);
      expect(await moving(page)).toBe(0);
      await context.close();
    });

    test('sistema normal: auto anima y el docente puede suprimir la animación sin cambiar el resultado', async ({ page }) => {
      await page.goto(sim.url);
      await page.locator(`.app[data-module="${sim.id}"][data-ready="true"]`).waitFor();
      await page.evaluate(sim.setup);
      await page.waitForTimeout(150);
      await expect(page.locator('.app')).not.toHaveClass(/\breduced\b/);
      expect(await moving(page)).toBeGreaterThan(0);
      const before = await visibleText(page);
      await page.getByTestId('motion-pref').click();
      await expect(page.locator('.app')).toHaveClass(/\breduced\b/);
      expect(await moving(page)).toBe(0);
      expect(await visibleText(page)).toBe(before);
    });
  });
}
