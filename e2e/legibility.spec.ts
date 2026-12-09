import { expect, test, type Page } from '@playwright/test';
import { saveShot } from './helpers';

/**
 * Legibilidad del diagrama (hallazgo UX-01). Se mide el texto tal como queda en pantalla:
 * tamaño declarado × transformación efectiva del SVG (getScreenCTM), no el font-size de la hoja de estilos.
 *
 * Criterios en la maquetación compacta (1280 × 720 y 1366 × 768):
 *  - rótulos principales ≥ 14 px; texto secundario ≥ 12 px;
 *  - ningún texto se sale de la caja de su componente ni se solapa con otro texto;
 *  - sin desplazamiento horizontal del documento ni del escenario con la tipografía por defecto.
 */

const MAIN = '.lane-title, .node-title, .axis-name, .kpi-value, .win-total';
const CHAPTERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
/** Instante representativo de cada capítulo (ms dentro de su escenario): con paquetes en varios componentes. */
const AT: Record<number, number> = { 1: 600, 2: 1400, 3: 4600, 4: 5450, 5: 8000, 6: 9000, 7: 9000, 8: 9000, 9: 9000, 10: 9000, 11: 6000, 13: 5000 };

async function open(page: Page, setup: string) {
  await page.goto('/#/sim/batch-vs-streaming');
  await page.locator('.app[data-ready="true"]').waitFor();
  await page.evaluate(`(() => { const s = window.__dvl.getState(); ${setup}; })()`);
  await page.waitForTimeout(450);
  // F8-G01: con la CPU cargada, 450 ms fijos no bastaban para que el escenario terminara de ajustarse y la medición
  // veía un desbordamiento transitorio (7 fallos de WebKit que pasan en serie). Se espera además a que la geometría
  // del documento sea estable en dos lecturas consecutivas; un desbordamiento permanente sigue fallando abajo.
  let prev = '';
  await expect.poll(async () => {
    const sig = await page.evaluate(() => {
      const host = document.querySelector('.stage-svg')?.parentElement;
      const svg = document.querySelector('.stage-svg');
      if (!host || !svg) return 'sin-escenario';
      const r = svg.getBoundingClientRect();
      return `${host.scrollWidth}x${host.scrollHeight}/${host.clientWidth}x${host.clientHeight}/${Math.round(r.width)}x${Math.round(r.height)}`;
    });
    const stable = sig === prev;
    prev = sig;
    return stable;
  }, { intervals: [100, 150, 250], timeout: 10_000 }).toBe(true);
}

const measure = (page: Page, main: string) => page.evaluate((mainSel) => {
  const svg = document.querySelector<SVGSVGElement>('.stage-svg');
  const issues: string[] = [];
  if (!svg) return { issues, minMain: null as number | null, minOther: null as number | null, k: null as number | null, scroll: false };
  const vw = window.innerWidth;
  if (document.documentElement.scrollWidth > vw + 1) issues.push('desplazamiento horizontal del documento');
  const host = svg.parentElement as HTMLElement;
  const scroll = host.scrollWidth > host.clientWidth + 1 || host.scrollHeight > host.clientHeight + 1;
  let minMain = Infinity;
  let minOther = Infinity;
  const texts = [...svg.querySelectorAll<SVGTextElement>('text')].filter((t) => {
    const r = t.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && (t.textContent ?? '').trim() !== '' && !t.closest('.ghost') && getComputedStyle(t).opacity !== '0';
  });
  for (const t of texts) {
    const px = parseFloat(getComputedStyle(t).fontSize) * (t.getScreenCTM()?.a ?? 1);
    if (t.matches(mainSel)) minMain = Math.min(minMain, px); else minOther = Math.min(minOther, px);
  }
  // Texto dentro de la caja de su componente (nodo, scheduler, paquete, ventana).
  for (const g of svg.querySelectorAll<SVGGElement>('.node, .sched, .pkt:not(.ghost), .win, .source')) {
    const rect = g.querySelector('rect');
    if (!rect) continue;
    const box = rect.getBoundingClientRect();
    for (const t of g.querySelectorAll<SVGTextElement>(':scope > text')) {
      const r = t.getBoundingClientRect();
      if (r.width === 0) continue;
      if (r.right > box.right + 1.5 || r.left < box.left - 1.5) issues.push(`texto fuera de su caja: «${t.textContent}» (${Math.round(r.right - box.right)} px)`);
    }
  }
  // Solapes entre textos de elementos distintos.
  const boxes = texts.map((t) => ({ t, r: t.getBoundingClientRect(), owner: t.closest('.pkt, .win, .evt') }));
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]; const b = boxes[j];
      if (a.owner && a.owner === b.owner) continue;
      const ox = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const oy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (ox > 3 && oy > 4) issues.push(`solape: «${a.t.textContent}» y «${b.t.textContent}»`);
    }
  }
  // Ningún texto queda fuera del lienzo.
  const sb = svg.getBoundingClientRect();
  for (const { t, r } of boxes) if (r.right > sb.right + 1 || r.left < sb.left - 1 || r.bottom > sb.bottom + 1) issues.push(`texto fuera del lienzo: «${t.textContent}»`);
  return {
    issues: [...new Set(issues)].slice(0, 12), scroll,
    minMain: Number.isFinite(minMain) ? Math.round(minMain * 10) / 10 : null,
    minOther: Number.isFinite(minOther) ? Math.round(minOther * 10) / 10 : null,
    k: svg.getScreenCTM()?.a ?? null,
  };
}, main);

for (const [width, height] of [[1280, 720], [1366, 768]] as const) {
  for (const ch of CHAPTERS) {
    test(`legibilidad ${width}×${height} · presentación · capítulo ${ch}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height });
      await open(page, `s.setMode("presentation"); s.setChapter(${ch}); ${AT[ch] ? `s.seekTime(${AT[ch]});` : ''} s.set({ showCode: false, showMetrics: false, fontScale: 1 })`);
      if (info.project.name === 'chromium' && width === 1280) await saveShot(page, `docs/capturas/720p/presentacion-cap-${String(ch).padStart(2, '0')}.png`);
      if (ch === 12) {
        // Capítulo de casos: HTML, sin diagrama. Se comprueba el tamaño del texto de las tarjetas.
        const px = await page.evaluate(() => Math.min(...[...document.querySelectorAll('.case p, .case h3')].map((e) => parseFloat(getComputedStyle(e).fontSize))));
        expect(px).toBeGreaterThanOrEqual(12);
        return;
      }
      const m = await measure(page, MAIN);
      expect(m.issues).toEqual([]);
      expect(m.scroll, 'el escenario no debe necesitar desplazamiento con la tipografía por defecto').toBe(false);
      expect(m.minMain ?? 99, 'rótulos principales').toBeGreaterThanOrEqual(14);
      expect(m.minOther ?? 99, 'texto secundario').toBeGreaterThanOrEqual(12);
    });
  }
}

// Matriz de revisión visual: 13 capítulos × 3 modos en 720p y 1080p (presentación en 720p ya está arriba).
// Cada estado se mide y, en Chromium, se guarda en docs/capturas/modos/ para la revisión visual.
const MODES: { id: string; mode: string; extra: string }[] = [
  { id: 'presentacion', mode: 'presentation', extra: '' },
  { id: 'exploracion', mode: 'exploration', extra: 'depth: 3, teacher: false,' },
  { id: 'laboratorio', mode: 'lab', extra: 'depth: 3, teacher: false,' },
];
for (const [width, height] of [[1280, 720], [1920, 1080]] as const) {
  for (const m of MODES) {
    if (width === 1280 && m.id === 'presentacion') continue;
    for (const ch of CHAPTERS) {
      test(`legibilidad ${width}×${height} · ${m.id} · capítulo ${ch}`, async ({ page }, info) => {
        await page.setViewportSize({ width, height });
        // En 1080p se conserva la experiencia por defecto: panel de código acoplado.
        await open(page, `s.setMode("${m.mode}"); s.setChapter(${ch}); ${AT[ch] ? `s.seekTime(${AT[ch]});` : ''} s.set({ ${m.extra} showCode: ${width >= 1920 && m.id !== 'presentacion'}, showMetrics: false, fontScale: 1 })`);
        if (info.project.name === 'chromium') await saveShot(page, `docs/capturas/modos/${height}p/${m.id}-cap-${String(ch).padStart(2, '0')}.jpg`, { type: 'jpeg', quality: 80 });
        expect(await page.evaluate(() => (window as any).__dvl.getState().chapterId), 'la captura corresponde al capítulo').toBe(ch);
        if (ch === 12) return;
        const r = await measure(page, MAIN);
        expect(r.issues).toEqual([]);
        expect(r.minMain ?? 99, 'rótulos principales').toBeGreaterThanOrEqual(14);
        expect(r.minOther ?? 99, 'texto secundario').toBeGreaterThanOrEqual(12);
        if (width === 1280) expect(r.scroll, 'sin desplazamiento del escenario').toBe(false);
      });
    }
  }
}

// Niveles de profundidad y modos en 720p: el detalle adicional no reduce el tamaño del texto ni provoca solapes.
const STATES: { id: string; setup: string }[] = [
  { id: 'exploracion-nivel-1', setup: 's.setMode("exploration"); s.setChapter(2); s.seekTime(4200); s.set({ depth: 1, showCode: false, showMetrics: false })' },
  { id: 'exploracion-nivel-3', setup: 's.setMode("exploration"); s.setChapter(5); s.seekTime(6200); s.set({ depth: 3, showCode: false, showMetrics: false })' },
  { id: 'exploracion-nivel-4-rebalanceo', setup: 's.setMode("exploration"); s.setChapter(8); s.seekTime(9000); s.set({ depth: 4, showCode: false, showMetrics: false })' },
  { id: 'laboratorio-carga', setup: 's.setMode("lab"); s.setChapter(13); s.seekTime(5000); s.set({ depth: 3, showCode: false, showMetrics: false, teacher: false })' },
  { id: 'incidentes', setup: 's.setMode("exploration"); s.setChapter(11); s.seekTime(9000); s.set({ depth: 3, showCode: false, showMetrics: false })' },
];
for (const st of STATES) {
  test(`legibilidad 1280×720 · ${st.id}`, async ({ page }, info) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await open(page, st.setup);
    if (info.project.name === 'chromium') await saveShot(page, `docs/capturas/720p/${st.id}.png`);
    const m = await measure(page, MAIN);
    expect(m.issues).toEqual([]);
    expect(m.minMain ?? 99).toBeGreaterThanOrEqual(14);
    expect(m.minOther ?? 99).toBeGreaterThanOrEqual(12);
  });
}

test('720p: los paneles se abren bajo demanda sobre el diagrama y no cambian su tamaño ni el estado del motor', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await open(page, 's.setMode("exploration"); s.setChapter(5); s.seekTime(6200); s.set({ showCode: false, showMetrics: false, teacher: false })');
  const snapshot = () => page.evaluate(() => {
    const s = (window as any).__dvl.getState();
    const r = document.querySelector('.stage-svg')!.getBoundingClientRect();
    return { cursor: s.cursor, simTime: s.simTime, published: Object.values(s.sim.pipes).map((p: any) => p.n.PUBLISHED), w: Math.round(r.width), h: Math.round(r.height) };
  });
  const before = await snapshot();
  await expect(page.getByTestId('caption')).toBeVisible();
  for (const [toggle, panel] of [['toggle-code', '.side-col'], ['toggle-metrics', '.metrics'], ['toggle-teacher', '.drawer']] as const) {
    await page.getByTestId(toggle).click();
    await expect(page.locator(panel)).toBeVisible();
    expect(await snapshot()).toEqual(before);
    if (info.project.name === 'chromium') await saveShot(page, `docs/capturas/720p/panel-${toggle.replace('toggle-', '')}.png`);
    // Esc cierra el panel superpuesto y el foco no queda atrapado.
    await page.locator('body').click({ position: { x: 640, y: 20 } });
    await page.keyboard.press('Escape');
    await expect(page.locator(panel)).toHaveCount(0);
  }
  expect(await snapshot()).toEqual(before);
});

test('cambiar la resolución no reinicia la simulación ni altera el estado del motor', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await open(page, 's.setChapter(5); s.seekTime(6200); s.set({ showCode: true, showMetrics: true })');
  const state = () => page.evaluate(() => {
    const s = (window as any).__dvl.getState();
    return { chapter: s.chapterId, cursor: s.cursor, simTime: s.simTime, total: Object.values(s.sim.pipes).map((p: any) => p.dash.total) };
  });
  const before = await state();
  for (const [w, h] of [[1280, 720], [3840, 2160], [1366, 768], [2560, 1440], [1920, 1080]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(150);
    expect(await state()).toEqual(before);
    await expect(page.locator('.stage-svg')).toBeVisible();
  }
  // De vuelta en 1920 × 1080 los paneles que estaban abiertos se restablecen.
  expect(await page.evaluate(() => { const s = (window as any).__dvl.getState(); return [s.showCode, s.showMetrics]; })).toEqual([true, true]);
});

test('la tipografía ampliada también agranda el texto del diagrama (UX-06)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await open(page, 's.setMode("presentation"); s.setChapter(5); s.seekTime(6200); s.set({ showCode: false, showMetrics: false, fontScale: 1 })');
  const base = (await measure(page, MAIN)).minOther as number;
  await page.evaluate(() => (window as any).__dvl.getState().set({ fontScale: 1.3 }));
  await page.waitForTimeout(250);
  const big = await measure(page, MAIN);
  expect(big.minOther as number).toBeGreaterThanOrEqual(base * 1.25);
  // No cabe: el escenario se desplaza dentro de su región, el documento no.
  expect(big.scroll).toBe(true);
  expect(big.issues.filter((i) => i.includes('documento'))).toEqual([]);
});

test('1920×1080: el texto del diagrama no baja de 12 px con el panel de código acoplado', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await open(page, 's.setMode("exploration"); s.setChapter(5); s.seekTime(6200); s.set({ depth: 3, showCode: true, showMetrics: false, teacher: false })');
  const m = await measure(page, MAIN);
  expect(m.issues).toEqual([]);
  expect(m.minOther ?? 99).toBeGreaterThanOrEqual(12);
});
