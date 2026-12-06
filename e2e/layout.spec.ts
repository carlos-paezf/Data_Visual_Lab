import { expect, test, type Page } from '@playwright/test';
import { saveShot } from './helpers';

/** Resoluciones obligatorias de la Fase 2. */
const SIZES: [number, number][] = [[1280, 720], [1366, 768], [1920, 1080], [2560, 1440], [3840, 2160]];

const STATES: { id: string; setup: string }[] = [
  { id: 'base', setup: 's.setChapter(5); s.seekTime(6200)' },
  { id: 'todos-los-paneles', setup: 's.setMode("lab"); s.setChapter(8); s.seekTime(9000); s.set({ showCode: true, showMetrics: true, teacher: true, teacherTab: "params", depth: 4 })' },
  { id: 'fuente-maxima', setup: 's.setMode("lab"); s.setChapter(8); s.seekTime(9000); s.set({ showCode: true, showMetrics: true, teacher: true, depth: 4, fontScale: 1.4 })' },
  { id: 'ventanas', setup: 's.setChapter(10); s.seekTime(9000); s.set({ showCode: true })' },
];

async function open(page: Page, setup: string) {
  await page.goto('/#/sim/batch-vs-streaming');
  await page.locator('.app[data-ready="true"]').waitFor();
  await page.evaluate(`(() => { const s = window.__dvl.getState(); ${setup}; })()`);
  await page.waitForTimeout(350);
}

/** Problemas de maquetación medidos en la página: desbordes y controles fuera de la ventana. */
const audit = (page: Page) => page.evaluate(() => {
  const issues: string[] = [];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (document.documentElement.scrollWidth > vw + 1) issues.push(`desborde horizontal del documento (${document.documentElement.scrollWidth} > ${vw})`);
  if (document.documentElement.scrollHeight > vh + 1) issues.push(`desborde vertical del documento (${document.documentElement.scrollHeight} > ${vh})`);
  for (const sel of ['.app-header', '.controls', '.stage', '.side-col', '.drawer', '.metrics']) {
    const el = document.querySelector(sel);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) issues.push(`${sel} fuera de la ventana`);
    if (r.width < 40 || r.height < 24) issues.push(`${sel} colapsado (${Math.round(r.width)}×${Math.round(r.height)})`);
  }
  // Todo control de la cabecera y de la barra inferior debe quedar dentro de su contenedor y de la ventana.
  for (const el of document.querySelectorAll<HTMLElement>('.controls button, .controls input, .app-header button, .app-header select')) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.left < -1 || r.right > vw + 1 || r.bottom > vh + 1) issues.push(`control fuera de la ventana: ${el.getAttribute('aria-label') ?? el.title ?? el.textContent}`);
  }
  // Los grupos de la barra inferior no deben solaparse entre sí.
  const groups = [...document.querySelectorAll<HTMLElement>('.controls > div')].map((g) => [g.className.split(' ')[0], g.getBoundingClientRect()] as const);
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) {
      const [a, ra] = groups[i]; const [b, rb] = groups[j];
      const overlap = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left) > 2 && Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top) > 2;
      if (overlap) issues.push(`solape entre ${a} y ${b}`);
    }
  }
  const stage = document.querySelector('.stage-svg')?.getBoundingClientRect();
  if (stage && (stage.width < 420 || stage.height < 180)) issues.push(`diagrama demasiado pequeño (${Math.round(stage.width)}×${Math.round(stage.height)})`);
  return issues;
});

for (const [width, height] of SIZES) {
  for (const state of STATES) {
    test(`maquetación ${width}×${height} · ${state.id}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page, state.setup);
      const issues = await audit(page);
      await saveShot(page, `docs/capturas/resoluciones/${width}x${height}-${state.id}.png`);
      expect(issues).toEqual([]);
    });
  }
}
