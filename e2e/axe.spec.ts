import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * Auditoría automatizada con axe-core (reglas WCAG 2.0/2.1/2.2 A y AA).
 * Objetivo: WCAG 2.2 AA. Una auditoría automatizada detecta solo una parte de los criterios:
 * superarla no equivale a conformidad. Las verificaciones manuales pendientes están en docs/pruebas.md.
 * No se desactiva ninguna regla ni se excluye ningún elemento.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SIM = '/#/sim/batch-vs-streaming';

async function sim(page: Page, setup: string) {
  await page.goto(SIM);
  await page.locator('.app[data-ready="true"]').waitFor();
  await page.evaluate(`(() => { const s = window.__dvl.getState(); ${setup}; })()`);
  await page.waitForTimeout(300);
}

const VIEWS: { id: string; open: (page: Page) => Promise<void> }[] = [
  { id: 'biblioteca', open: async (p) => { await p.goto('/'); await p.getByRole('heading', { level: 1 }).waitFor(); } },
  { id: 'glosario', open: async (p) => { await p.goto('/'); await p.getByTestId('glossary-open').click(); await p.getByTestId('glossary').waitFor(); } },
  { id: 'presentación', open: (p) => sim(p, 's.setMode("presentation"); s.setChapter(5); s.seekTime(6200)') },
  { id: 'exploración', open: (p) => sim(p, 's.setMode("exploration"); s.setChapter(8); s.seekTime(9000); s.set({ depth: 4, showMetrics: true })') },
  { id: 'laboratorio', open: (p) => sim(p, 's.setMode("lab"); s.setChapter(13); s.seekTime(5000); s.set({ showMetrics: true })') },
  { id: 'evaluación', open: async (p) => { await sim(p, 's.setChapter(2)'); await p.getByTestId('mode-evaluation').click(); await p.getByTestId('eval-dialog').waitFor(); } },
  { id: 'evaluación activa', open: (p) => sim(p, 's.setChapter(2); s.setMode("evaluation", "clave-7"); s.showQuestion("q2")') },
  { id: 'inspector', open: async (p) => { await sim(p, 's.setMode("exploration"); s.setChapter(5); s.seekTime(6200); s.set({ showCode: false })'); await p.locator('.stage-svg .node').first().click(); await p.waitForTimeout(200); } },
  { id: 'panel de código', open: (p) => sim(p, 's.setMode("exploration"); s.setChapter(5); s.seekTime(6200); s.set({ showCode: true, sideTab: "code", depth: 4 })') },
  { id: 'registro de eventos', open: (p) => sim(p, 's.setMode("exploration"); s.setChapter(5); s.seekTime(6200); s.set({ showCode: true, sideTab: "log" })') },
  { id: 'menú de preguntas', open: (p) => sim(p, 's.setMode("exploration"); s.setChapter(7); s.set({ teacher: true, teacherTab: "questions" })') },
  { id: 'pregunta abierta', open: (p) => sim(p, 's.setChapter(2); s.showQuestion("q2")') },
  { id: 'configuración de escenarios', open: (p) => sim(p, 's.setMode("lab"); s.setChapter(13); s.set({ teacher: true, teacherTab: "params" })') },
  { id: 'incidentes', open: (p) => sim(p, 's.setMode("lab"); s.setChapter(11); s.seekTime(6000); s.set({ teacher: true, teacherTab: "incidents" })') },
  { id: 'ventanas', open: (p) => sim(p, 's.setChapter(10); s.seekTime(9000)') },
  { id: 'casos', open: (p) => sim(p, 's.setChapter(12)') },
];

for (const [width, height] of [[1920, 1080], [1280, 720]] as const) {
  for (const view of VIEWS) {
    test(`axe ${width}×${height} · ${view.id}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await view.open(page);
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      const summary = violations.map((v) => `${v.id} [${v.impact}] ×${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} — ${(n.failureSummary ?? '').split('\n')[1]?.trim() ?? ''}`).join(' | ')}`);
      expect(summary).toEqual([]);
    });
  }
}

test('diálogo de evaluación: retiene el foco y lo devuelve al control que lo abrió', async ({ page }) => {
  await sim(page, 's.setChapter(2)');
  const opener = page.getByTestId('mode-evaluation');
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByTestId('eval-dialog');
  await dialog.waitFor();
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="eval-dialog"]')), `Tab ${i + 1} sale del diálogo`).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});
