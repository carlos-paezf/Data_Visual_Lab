import { expect, test, type Page } from '@playwright/test';

/* eslint-disable @typescript-eslint/no-explicit-any */
const state = (page: Page, expr: string) => page.evaluate(`(() => { const s = window.__dvl.getState(); return ${expr}; })()`) as Promise<any>;
const act = (page: Page, code: string) => page.evaluate(`(() => { const s = window.__dvl.getState(); ${code}; })()`);

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/#/sim/batch-vs-streaming');
  // El almacén existe antes de que el módulo (carga diferida) termine de montarse: se espera también a la interfaz.
  await page.waitForFunction(() => Boolean((window as any).__dvl));
  await page.locator('.app[data-ready="true"]').waitFor();
  (page as any).__errors = errors;
});

test.afterEach(async ({ page }) => {
  expect((page as any).__errors, 'errores de consola').toEqual([]);
});

test('carga el capítulo 1 con ambas arquitecturas y sin peticiones externas', async ({ page }) => {
  const external: string[] = [];
  const origin = new URL(String(test.info().project.use.baseURL)).origin; // 5173 o DVL_E2E_PORT
  page.on('request', (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith('data:')) external.push(r.url()); });
  await page.reload();
  await expect(page).toHaveTitle(/Data Visual Lab/);
  await expect(page.getByText('Batch Processing', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Stream Processing', { exact: true }).first()).toBeVisible();
  await expect(page.getByTestId('status')).toContainText('EN PAUSA');
  expect(external).toEqual([]);
});

test('reproducir avanza el reloj y pausar lo congela', async ({ page }) => {
  await act(page, 's.setChapter(3)');
  await page.getByTestId('play').click();
  await expect(page.getByTestId('status')).toContainText('REPRODUCIENDO');
  await page.waitForTimeout(900);
  await page.getByTestId('play').click();
  const t1 = await state(page, 's.simTime');
  expect(t1).toBeGreaterThan(1600);
  await page.waitForTimeout(500);
  expect(await state(page, 's.simTime')).toBe(t1);
  expect(await state(page, 's.sim.now')).toBeLessThanOrEqual(t1);
});

test('la velocidad no altera el resultado: $400.000 en ambas arquitecturas', async ({ page }) => {
  const finish = async (speed: number) => {
    await act(page, `s.setChapter(5); s.set({ speed: ${speed}, guided: false })`);
    await act(page, 's.play()');
    await page.waitForFunction(() => !(window as any).__dvl.getState().playing, null, { timeout: 30_000 });
    return state(page, 'JSON.stringify([s.sim.pipes.batch.dash, s.sim.pipes.stream.dash, s.cursor])');
  };
  const fast = await finish(4);
  const slower = await finish(2);
  expect(fast).toBe(slower);
  expect(JSON.parse(fast)[0]).toMatchObject({ count: 6, total: 400000 });
  expect(JSON.parse(fast)[1]).toMatchObject({ count: 6, total: 400000 });
  const dash = page.locator('.kpi-value', { hasText: '$400.000' });
  await expect(dash).toHaveCount(2);
});

test('avanzar y retroceder una operación restaura exactamente el estado', async ({ page }) => {
  await act(page, 's.setChapter(4)');
  const before = await state(page, 'JSON.stringify(s.sim)');
  for (let i = 0; i < 6; i++) await page.getByTestId('step-fwd').click();
  expect(await state(page, 'JSON.stringify(s.sim)')).not.toBe(before);
  for (let i = 0; i < 6; i++) await page.getByTestId('step-back').click();
  expect(await state(page, 'JSON.stringify(s.sim)')).toBe(before);
});

test('los paquetes visibles coinciden con los registros lógicos', async ({ page }) => {
  await act(page, 's.setChapter(3); s.seekTime(4600)');
  // Batch: tres pendientes en staging; Streaming: tres publicados en el sink.
  await expect(page.locator('.lane-batch .pkt.pending:not(.ghost)')).toHaveCount(3);
  await expect(page.locator('.lane-stream .pkt.done')).toHaveCount(3);
  expect(await state(page, 's.sim.pipes.batch.n.BUFFERED')).toBe(3);
  expect(await state(page, 's.sim.pipes.stream.n.PUBLISHED')).toBe(3);
  await expect(page.locator('.lane-batch .kpi-value').first()).toHaveText('0');
});

test('el código resaltado sigue a la operación ejecutada', async ({ page }) => {
  await act(page, 's.setChapter(4); s.seekTime(5000)');
  await expect(page.locator('.editor').first().locator('.code-line.active')).toContainText('if now() >= next_run');
  await act(page, 's.seekTime(1400)');
  await expect(page.locator('.editor').nth(1).locator('.code-line.active')).toContainText('sink.write(row)');
  await expect(page.locator('.explain')).toContainText('¿Qué está ocurriendo?');
});

test('atajos de teclado', async ({ page }) => {
  await act(page, 's.setChapter(3); s.seekTime(3000)');
  await page.locator('body').click({ position: { x: 600, y: 500 } });
  const c0 = await state(page, 's.cursor');
  await page.keyboard.press('ArrowRight');
  expect(await state(page, 's.cursor')).toBe(c0 + 1);
  await page.keyboard.press('ArrowLeft');
  expect(await state(page, 's.cursor')).toBe(c0);
  await page.keyboard.press('Space');
  expect(await state(page, 's.playing')).toBe(true);
  await page.keyboard.press('Space');
  expect(await state(page, 's.playing')).toBe(false);
  await page.keyboard.press('c');
  await expect(page.locator('.code-panel')).toHaveCount(0);
  await page.keyboard.press('c');
  await expect(page.locator('.code-panel')).toHaveCount(1);
  await page.keyboard.press('m');
  await expect(page.locator('.metrics')).toHaveCount(0);
  await page.keyboard.press('r');
  expect(await state(page, 's.simTime')).toBe(1600);
  // Dentro de un campo de formulario los atajos no interfieren.
  await page.locator('#chapter-select').focus();
  await page.keyboard.press('m');
  await expect(page.locator('.metrics')).toHaveCount(0);
});

test('navegación entre capítulos y línea de tiempo', async ({ page }) => {
  await page.getByTestId('next-chapter').click();
  expect(await state(page, 's.chapterId')).toBe(2);
  await page.getByTestId('next-chapter').click();
  await page.getByTestId('prev-chapter').click();
  expect(await state(page, 's.chapterId')).toBe(2);
  await page.getByTestId('timeline').fill('7500');
  expect(await state(page, 's.simTime')).toBe(7500);
  expect(await state(page, 's.chapterId')).toBe(5);
  await page.locator('#chapter-select').selectOption('9');
  await expect(page.locator('.windows')).toBeVisible();
  await page.locator('#chapter-select').selectOption('12');
  await page.getByRole('button', { name: 'Revelar referencia' }).first().click();
  await expect(page.locator('.case.open')).toHaveCount(1);
});

test('modo guiado: pausa con pregunta y respuesta oculta hasta revelar', async ({ page }) => {
  await act(page, 's.set({ guided: true, speed: 4 }); s.setChapter(2); s.play()');
  await expect(page.getByTestId('question')).toBeVisible({ timeout: 15_000 });
  expect(await state(page, 's.playing')).toBe(false);
  await expect(page.getByTestId('answer')).toHaveCount(0);
  await page.getByTestId('reveal').click();
  await expect(page.getByTestId('answer')).toContainText('Respuesta de referencia');
});

test('inyección de incidentes: cambia la lógica y no altera el pasado', async ({ page }) => {
  await act(page, 's.setChapter(5); s.seekTime(6200)');
  const before = await state(page, 'JSON.stringify(s.trace.ops.filter((o) => o.t <= 6200))');
  const total = await state(page, 's.trace.ops.length');
  await act(page, 's.setMode("lab")');
  await page.getByTestId('toggle-teacher').click();
  await page.getByTestId('inject-duplicate').click();
  expect(await state(page, 's.trace.ops.length')).toBeGreaterThan(total);
  expect(await state(page, 'JSON.stringify(s.trace.ops.filter((o) => o.t <= 6200))')).toBe(before);
  await act(page, 's.seekTime(12000)');
  expect(await state(page, 's.sim.pipes.stream.counters.duplicates')).toBe(1);
  expect(await state(page, 's.sim.pipes.stream.dash.total')).toBe(400000);
  await expect(page.locator('.timeline .mark.incident')).toHaveCount(1);
  // Reiniciar retira el incidente.
  await page.getByTestId('restart').click();
  expect(await state(page, 's.trace.ops.length')).toBe(total);
  // Modo presentación oculta el panel del docente.
  await page.keyboard.press('p');
  await expect(page.locator('.drawer')).toHaveCount(0);
});

test('inspector de registros y detalle de componentes', async ({ page }) => {
  await act(page, 's.setChapter(5); s.seekTime(8000)');
  await page.locator('.lane-stream .pkt', { hasText: 'E02' }).click();
  await expect(page.locator('.inspector')).toContainText('PUBLISHED');
  await expect(page.locator('.inspector')).toContainText('amount_cop');
  await page.keyboard.press('Escape');
  await expect(page.locator('.inspector')).toHaveCount(0);
  await page.locator('.lane-batch .sched rect').first().click();
  await expect(page.locator('.node-detail')).toContainText('Próxima ejecución');
});

test('laboratorio: los parámetros recalculan y la configuración persiste', async ({ page }) => {
  await act(page, 's.setChapter(13); s.setMode("lab"); s.set({ teacher: true, teacherTab: "params" })');
  const events = await state(page, 's.trace.events.length');
  await page.locator('#param-rate').fill('10');
  await expect.poll(() => state(page, 's.trace.events.length')).toBeGreaterThan(events);
  await page.locator('.speeds button', { hasText: '2x' }).click();
  await page.reload();
  await page.waitForFunction(() => Boolean((window as any).__dvl));
  expect(await state(page, 's.speed')).toBe(2);
});
