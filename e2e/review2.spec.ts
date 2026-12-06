import { expect, test, type Page } from '@playwright/test';
import { simReady } from './helpers';

/** Regresión de la segunda revisión independiente (Fase 2.1). Cada prueba reproduce el hallazgo con uso de la interfaz. */

const SIM = '/#/sim/batch-vs-streaming';
const state = (page: Page, expr: string) => page.evaluate(`(() => { const s = window.__dvl.getState(); return ${expr}; })()`) as Promise<any>;
const act = async (page: Page, code: string) => { await page.evaluate(`(() => { const s = window.__dvl.getState(); ${code}; })()`); await page.waitForTimeout(250); };
const open = async (page: Page, width: number, height: number) => {
  await page.setViewportSize({ width, height });
  await page.goto(SIM);
  await simReady(page);
};
/** Fracción del diagrama tapada por paneles superpuestos. */
const covered = (page: Page) => page.evaluate(() => {
  const d = document.querySelector('.stage')!.getBoundingClientRect();
  let area = 0;
  for (const sel of ['.side-col', '.metrics', '.drawer']) {
    const el = document.querySelector(sel);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    area += Math.max(0, Math.min(d.right, r.right) - Math.max(d.left, r.left)) * Math.max(0, Math.min(d.bottom, r.bottom) - Math.max(d.top, r.top));
  }
  return area / (d.width * d.height);
});

for (const [w, h] of [[1280, 720], [1366, 768], [1600, 900]] as const) {
  test(`QA2-01 · ${w}×${h}: perfil limpio, avanzar capítulos no tapa el diagrama con paneles`, async ({ page }) => {
    await open(page, w, h);
    await page.getByTestId('next-chapter').click();
    await page.getByTestId('next-chapter').click();
    await page.waitForTimeout(300);
    expect(await covered(page)).toBe(0);
    await expect(page.getByTestId('caption')).toBeVisible();
  });
}

test('QA2-14 / FE2-06 · compacto: los paneles se abren de uno en uno y el detalle de un componente no queda tapado', async ({ page }) => {
  await open(page, 1280, 720);
  await act(page, 's.setMode("lab"); s.setChapter(8); s.seekTime(9000)');
  for (const t of ['toggle-code', 'toggle-metrics', 'toggle-teacher', 'toggle-metrics']) {
    await page.getByTestId(t).click();
    await page.waitForTimeout(200);
    expect(await page.locator('.side-col, .metrics, .drawer').count()).toBe(1);
  }
  // Con métricas abiertas, abrir el detalle de un componente las cierra: el detalle queda a la vista (QA2-07).
  await page.locator('.stage-svg .node').first().click();
  await expect(page.locator('.node-detail')).toBeVisible();
  await expect(page.locator('.metrics')).toHaveCount(0);
});

test('FE2-05 · compacto: el foco entra en el panel al abrirlo y vuelve a su conmutador al cerrarlo con Esc', async ({ page }) => {
  await open(page, 1280, 720);
  await act(page, 's.setMode("exploration"); s.setChapter(5); s.seekTime(6200)');
  for (const [toggle, panel] of [['toggle-code', '.side-col'], ['toggle-metrics', '.metrics'], ['toggle-teacher', '.drawer']] as const) {
    await page.getByTestId(toggle).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator(panel)).toBeVisible();
    await expect.poll(() => page.evaluate((sel) => !!document.activeElement?.closest(sel), panel)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.locator(panel)).toHaveCount(0);
    await expect(page.getByTestId(toggle)).toBeFocused();
  }
});

test('FE2-02 · fuera del modo compacto el texto del diagrama tampoco baja de 12 px (código + docente, tres carriles + métricas)', async ({ page }) => {
  const minText = () => page.evaluate(() => Math.min(...[...document.querySelectorAll<SVGTextElement>('.stage-svg text')]
    .filter((t) => t.getBoundingClientRect().width > 0)
    .map((t) => parseFloat(getComputedStyle(t).fontSize) * (t.getScreenCTM()?.a ?? 1))));
  for (const [w, h] of [[1920, 1080], [2560, 1440]] as const) {
    await open(page, w, h);
    await act(page, 's.setMode("lab"); s.setChapter(5); s.seekTime(6200); s.set({ showCode: true, teacher: true, showMetrics: false, depth: 4 })');
    expect(await minText(), `${w}×${h} código + docente`).toBeGreaterThanOrEqual(12);
    await act(page, 's.setChapter(7); s.seekTime(9000); s.set({ showCode: true, showMetrics: true, teacher: false })');
    expect(await minText(), `${w}×${h} tres carriles + métricas`).toBeGreaterThanOrEqual(12);
    await act(page, 's.setChapter(13); s.seekTime(5000); s.set({ showCode: true, teacher: true })');
    expect(await minText(), `${w}×${h} laboratorio`).toBeGreaterThanOrEqual(12);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  }
});

test('QA2-04 · 1600×860 y 1920×1080 con el panel docente: ningún componente del diagrama queda recortado sin poder desplazarse', async ({ page }) => {
  for (const [w, h] of [[1600, 860], [1920, 1080]] as const) {
    await open(page, w, h);
    await act(page, 's.setMode("exploration"); s.setChapter(8); s.seekTime(9000); s.set({ teacher: true })');
    const r = await page.evaluate(() => {
      const host = document.querySelector<HTMLElement>('.fit-svg')!;
      const svg = host.querySelector('svg')!.getBoundingClientRect();
      const box = host.getBoundingClientRect();
      const fits = svg.right <= box.right + 1 && svg.bottom <= box.bottom + 1;
      const scrollable = getComputedStyle(host).overflowX !== 'hidden' && host.scrollWidth > host.clientWidth;
      return { fits, scrollable };
    });
    expect(r.fits || r.scrollable, `${w}×${h}`).toBe(true);
  }
});

test('FE2-01 · ventana pequeña (zoom 200 %): el lienzo no oscila de tamaño', async ({ page }) => {
  await open(page, 640, 360);
  await page.waitForTimeout(400);
  const changes = await page.evaluate(() => new Promise<number>((resolve) => {
    const svg = document.querySelector('.stage-svg')!;
    const seen: number[] = [];
    const tick = () => { seen.push(Math.round(svg.getBoundingClientRect().height)); if (seen.length < 60) requestAnimationFrame(tick); else resolve(seen.filter((v, i) => i > 0 && v !== seen[i - 1]).length); };
    requestAnimationFrame(tick);
  }));
  expect(changes).toBe(0);
});

test('QA2-02 · la gráfica «Buffer interno» coincide con la tabla para Batch', async ({ page }) => {
  await open(page, 1920, 1080);
  await act(page, 's.setChapter(8); s.seekTime(13500)');
  const r = await state(page, '({ table: s.sim.pipes.batch.n.BUFFERED + s.sim.pipes.batch.n.QUEUED, serie: [...s.trace.series.batch].reverse().find((p) => p.t <= s.simTime).buffer })');
  expect(r.table).toBeGreaterThan(0);
  expect(r.serie).toBe(r.table);
});

test('QA2-03 · «lag» tiene un único valor en diagrama, tabla, detalle del broker y código', async ({ page }) => {
  await open(page, 1920, 1080);
  await act(page, 's.setMode("exploration"); s.setChapter(8, { variant: "bounded" }); s.seekTime(21000); s.set({ showCode: true, showMetrics: true, sideTab: "code" })');
  const expected = await state(page, 's.sim.pipes.stream.parts.reduce((a, x) => a + x.log.length - x.committed, 0)');
  await expect(page.locator('.lane-stream .node-sub', { hasText: 'lag' })).toHaveText(new RegExp(`lag ${expected}$`));
  await expect(page.locator('.metric-table tr', { hasText: 'Consumer lag' }).locator('td').last()).toHaveText(String(expected));
  await expect(page.locator('.editor', { hasText: 'streaming.py' }).locator('.vars span', { hasText: 'lag' }).locator('b')).toHaveText(String(expected));
  await page.locator('.lane-stream .node', { hasText: 'Event Broker' }).click();
  await expect(page.locator('.node-detail')).toContainText(new RegExp(`Consumer lag[^0-9]*${expected}`));
});

test('FE2-03 / UX-11 · un evento del diagrama se alcanza con Tab, se recorre con flechas y abre el inspector con Intro', async ({ page }) => {
  await open(page, 1920, 1080);
  await act(page, 's.setMode("exploration"); s.setChapter(5); s.seekTime(8000); s.set({ showCode: false })');
  const before = await state(page, 's.cursor');
  const first = page.locator('.stage-svg .pkt[role="button"][tabindex="0"]').first();
  await first.focus();
  const firstLabel = await first.getAttribute('aria-label');
  await page.keyboard.press('ArrowRight');
  const second = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  expect(second).toBeTruthy();
  expect(second).not.toBe(firstLabel);
  // Las flechas recorren fichas: no mueven la simulación.
  expect(await state(page, 's.cursor')).toBe(before);
  await page.keyboard.press('Enter');
  expect(await state(page, 's.selected')).toBe((second as string).split(/[ ,]/)[0]);
  await expect(page.locator('.side-col')).toBeVisible();
});

test('FE2-04 · una región desplazable enfocada se desplaza con las flechas sin mover la simulación', async ({ page }) => {
  await open(page, 1280, 720);
  await act(page, 's.setMode("presentation"); s.setChapter(5); s.seekTime(6200); s.set({ fontScale: 1.3 })');
  const host = page.locator('.fit-svg.scroll');
  await host.focus();
  const before = await state(page, '[s.cursor, s.playing]');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press(' ');
  expect(await state(page, '[s.cursor, s.playing]')).toEqual(before);
  await expect.poll(() => host.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
});

test('QA2-06 · con el diálogo de evaluación abierto los atajos no actúan aunque el foco salga del diálogo', async ({ page }) => {
  await open(page, 1920, 1080);
  await page.getByTestId('mode-evaluation').click();
  await page.getByTestId('eval-dialog').waitFor();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const before = await state(page, '[s.cursor, s.playing, s.teacher, s.showMetrics]');
  for (const key of [' ', 'ArrowRight', 'd', 'm']) await page.keyboard.press(key);
  expect(await state(page, '[s.cursor, s.playing, s.teacher, s.showMetrics]')).toEqual(before);
});

test('FE2-07 · glosario: la lista de términos se alcanza con Tab', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('glossary-open').click();
  await page.getByTestId('glossary').waitFor();
  let reached = false;
  for (let i = 0; i < 6 && !reached; i++) {
    await page.keyboard.press('Tab');
    reached = await page.evaluate(() => !!document.activeElement?.matches('.glossary-list, .glossary-list *'));
  }
  expect(reached).toBe(true);
});

test('QA2-08 · el procesador declara con «+N más» las fichas que no caben', async ({ page }) => {
  await open(page, 1920, 1080);
  await act(page, 's.setChapter(8); s.seekTime(16000); s.set({ showCode: false, showMetrics: false })');
  const r = await page.evaluate(() => {
    const s = (window as any).__dvl.getState();
    const P = s.sim.pipes.batch;
    const inProc = P.n.PROCESSING + P.n.VALIDATED + P.n.TRANSFORMED + P.n.PROCESSED + P.n.RETRYING;
    const lane = document.querySelector('.lane-batch')!;
    const more = [...lane.querySelectorAll('.more')].map((t) => t.textContent ?? '');
    return { inProc, more };
  });
  expect(r.inProc).toBeGreaterThan(5);
  expect(r.more.some((t) => /^\+\d+ más$/.test(t))).toBe(true);
});
