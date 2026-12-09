import { expect, test, type Page } from '@playwright/test';

/**
 * VF-10 (F7-G03): geometría del panel docente frente al panel de métricas. Con el panel docente abierto
 * (cajón sobre el escenario por debajo de 2300 px, acoplado por encima) el bloque «Observado» no puede quedar
 * tapado por él. Se mide con getBoundingClientRect; no depende de capturas.
 */
const ROUTE = '/#/sim/integration-vs-federation';
const READY = '.app[data-module="integration-vs-federation"][data-ready="true"]';
const SIZES = [[1280, 720], [1366, 768], [1920, 1080], [2560, 1440], [3840, 2160]] as const;
const CHAPTERS = [8, 15];

async function setup(page: Page, chapter: number, teacher: boolean, fontScale = 1): Promise<void> {
  await page.goto(ROUTE);
  await page.locator(READY).waitFor();
  const act = async (code: string) => { await page.evaluate(`(() => { const { store, modes } = window.__dvl_ivf; const s = store.getState(); ${code}; })()`); await page.waitForTimeout(150); };
  await act(`modes.setMode("exploration"); s.setChapter(${chapter}); s.set({ showMetrics: true, teacher: false, teacherTab: "notes", fontScale: ${fontScale} })`);
  await expect(page.locator('.app')).toHaveAttribute('data-mode', 'exploration');
  // Un panel a la vez, como lo haría una persona: en compacto la política de paneles cierra el anterior al abrir otro.
  if (teacher) { await act('s.set({ teacher: true })'); await expect(page.locator('.drawer')).toBeVisible(); }
}

interface Geo { drawer: DOMRect | null; metrics: DOMRect; observed: DOMRect; wrap: DOMRect; compact: boolean }
const measure = (page: Page) => page.evaluate<Geo>(() => {
  const r = (sel: string) => { const el = document.querySelector(sel); return el ? el.getBoundingClientRect().toJSON() : null; };
  return { drawer: r('.drawer'), metrics: r('.metrics'), observed: r('.metric-block[data-kind="observed"]'), wrap: r('.metric-wrap'), compact: !!document.querySelector('.app.compact') } as never;
});
const overlap = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;

const CASES: ReadonlyArray<readonly [number, number, number]> = [...SIZES.map(([w, h]) => [w, h, 1] as const), [1920, 1080, 1.4], [1920, 1080, 0.85], [2299, 1100, 1]];
for (const [width, height, fontScale] of CASES) {
  test.describe(`${width}×${height} fontScale ${fontScale}`, () => {
    test.use({ viewport: { width, height } });
    for (const chapter of CHAPTERS) {
      for (const teacher of [true, false]) {
        test(`capítulo ${chapter}, panel docente ${teacher ? 'abierto' : 'cerrado'}: «Observado» no queda tapado`, async ({ page }) => {
          await setup(page, chapter, teacher, fontScale);
          // En compacto abrir el panel docente cierra las métricas (política de paneles): no hay nada que solapar.
          if (teacher && await page.locator('.app.compact').count() && !await page.locator('.metrics').isVisible()) return;
          await expect(page.locator('.metrics')).toBeVisible();
          const g = await measure(page);
          expect(g.observed.width).toBeGreaterThan(0);
          if (g.drawer) {
            expect(overlap(g.drawer, g.metrics), 'el panel docente no se superpone al panel de métricas').toBe(false);
            expect(g.observed.left, 'el bloque Observado empieza a la derecha del panel docente').toBeGreaterThanOrEqual(g.drawer.right - 0.5);
          }
          // Ni el bloque ni su encabezado salen de la región de métricas por la izquierda o la derecha.
          expect(g.observed.left).toBeGreaterThanOrEqual(g.metrics.left - 0.5);
          expect(g.observed.right).toBeLessThanOrEqual(g.metrics.right + 0.5);
          // Verticalmente el encabezado de «Observado» queda dentro del área visible del panel (el resto se desplaza).
          expect(g.observed.top).toBeGreaterThanOrEqual(g.wrap.top - 0.5);
          expect(g.observed.top).toBeLessThan(g.wrap.bottom);
          // Lo que se ve en el centro del bloque pertenece al bloque, no al panel docente.
          const hit = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.metric-block[data-kind="observed"]'), { x: g.observed.left + 6, y: g.observed.top + 6 });
          expect(hit, 'la esquina superior izquierda de «Observado» es el propio bloque').toBe(true);
        });
      }
    }
  });
}
