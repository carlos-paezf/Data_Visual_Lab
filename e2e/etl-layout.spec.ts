import { expect, test, type Page } from '@playwright/test';
import { saveShot } from './helpers';

/** ETL vs. ELT en las cinco resoluciones obligatorias: sin desbordes, sin controles fuera de la ventana y con el diagrama legible. */
const SIZES: [number, number][] = [[1280, 720], [1366, 768], [1536, 864], [1600, 900], [1920, 1080], [2560, 1440], [3840, 2160]];

const STATES: { id: string; setup: string }[] = [
  { id: 'base', setup: 's.setChapter(2); s.set({ lens: "flow", showSide: false }); p.seek(8)' },
  { id: 'todos-los-paneles', setup: 'm.setMode("lab"); s.setChapter(8); s.setVariant("dup-naive"); p.seek(11); s.set({ showSide: true, showMetrics: true, teacher: true, teacherTab: "scenario" })' },
  { id: 'fuente-maxima', setup: 'm.setMode("lab"); s.setChapter(7); p.seek(14); s.set({ showSide: true, showMetrics: true, teacher: true, teacherTab: "incidents", fontScale: 1.4 })' },
  { id: 'linaje', setup: 's.setChapter(12); s.set({ showSide: false })' },
  { id: 'laboratorio-2000', setup: 'm.setMode("lab"); s.setChapter(16); s.setLab({ records: 2000 }); p.seek(p.getSnapshot().max); s.set({ lens: "tables", showSide: false })' },
  { id: 'presentacion', setup: 'm.setMode("presentation"); s.setChapter(10); s.setVariant("append"); p.seek(17)' },
];

async function open(page: Page, setup: string) {
  await page.goto('/#/sim/etl-vs-elt');
  await page.locator('.app[data-module="etl-vs-elt"][data-ready="true"]').waitFor();
  await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_etl; const s = store.getState(); ${setup}; })()`);
  await page.waitForTimeout(350);
}

const audit = (page: Page) => page.evaluate(() => {
  const issues: string[] = [];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (document.documentElement.scrollWidth > vw + 1) issues.push(`desborde horizontal del documento (${document.documentElement.scrollWidth} > ${vw})`);
  if (document.documentElement.scrollHeight > vh + 1) issues.push(`desborde vertical del documento (${document.documentElement.scrollHeight} > ${vh})`);
  for (const sel of ['.app-header', '.controls', '.stage', '.side-col', '.drawer', '.metrics', '.lanes', '.lens']) {
    const el = document.querySelector(sel);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) issues.push(`${sel} fuera de la ventana`);
    if (r.width < 40 || r.height < 24) issues.push(`${sel} colapsado (${Math.round(r.width)}×${Math.round(r.height)})`);
  }
  for (const el of document.querySelectorAll<HTMLElement>('.controls button, .controls input, .app-header button, .app-header select')) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.left < -1 || r.right > vw + 1 || r.bottom > vh + 1) issues.push(`control fuera de la ventana: ${el.getAttribute('aria-label') ?? el.title ?? el.textContent}`);
  }
  const groups = [...document.querySelectorAll<HTMLElement>('.controls > div')].map((g) => [g.className.split(' ')[0], g.getBoundingClientRect()] as const);
  for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
    const [a, ra] = groups[i]; const [b, rb] = groups[j];
    if (Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left) > 2 && Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top) > 2) issues.push(`solape entre ${a} y ${b}`);
  }
  // Los nodos de cada carril no se salen de su carril ni se solapan, y el texto del nodo no se corta en vertical.
  for (const lane of document.querySelectorAll<HTMLElement>('.lane')) {
    // En pantallas compactas, con una vista distinta de Operación, los carriles se resumen en su cabecera.
    if (lane.closest('.lanes.mini')) { if (lane.getBoundingClientRect().height > 60) issues.push('carril resumido demasiado alto'); continue; }
    const lr = lane.getBoundingClientRect();
    const nodes = [...lane.querySelectorAll<HTMLElement>('.node')].map((n) => n.getBoundingClientRect());
    nodes.forEach((r, i) => {
      if (r.left < lr.left - 1 || r.right > lr.right + 1 || r.bottom > lr.bottom + 1) issues.push(`nodo ${i} fuera de su carril`);
      if (r.width < 56) issues.push(`nodo ${i} demasiado estrecho (${Math.round(r.width)} px)`);
      if (i > 0 && r.left < nodes[i - 1].right - 1 && Math.abs(r.top - nodes[i - 1].top) < 4) issues.push(`nodos ${i - 1} y ${i} solapados`);
    });
  }
  // El área de vistas conserva una altura útil bajo el diagrama (si no hay panel superpuesto encima).
  const lens = document.querySelector('.lens-body')?.getBoundingClientRect();
  if (document.querySelector('.lanes.mini') && !window.matchMedia('(max-width: 1899px), (max-height: 999px)').matches) issues.push('carriles resumidos en una pantalla amplia');
  if (lens && lens.height < 110) issues.push(`área de vistas demasiado baja (${Math.round(lens.height)} px)`);
  // Tamaño mínimo de letra legible en el diagrama.
  for (const el of document.querySelectorAll<HTMLElement>('.chip, .node-head small, .lane-tally')) {
    const px = Number.parseFloat(getComputedStyle(el).fontSize);
    if (px < 9.5) { issues.push(`texto de ${el.className.split(' ')[0]} a ${px.toFixed(1)} px`); break; }
  }
  return issues;
});

for (const [width, height] of SIZES) {
  for (const state of STATES) {
    test(`ETL vs. ELT · maquetación ${width}×${height} · ${state.id}`, async ({ page, browserName }) => {
      await page.setViewportSize({ width, height });
      await open(page, state.setup);
      const issues = await audit(page);
      if (browserName === 'chromium') await saveShot(page, `docs/capturas/etl-vs-elt/resoluciones/${width}x${height}-${state.id}.png`);
      expect(issues).toEqual([]);
    });
  }
}
