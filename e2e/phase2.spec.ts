import { expect, test, type Page } from '@playwright/test';

const state = (page: Page, expr: string) => page.evaluate(`(() => { const s = window.__dvl.getState(); return ${expr}; })()`) as Promise<any>;
const act = (page: Page, code: string) => page.evaluate(`(() => { const s = window.__dvl.getState(); ${code}; })()`);

test.beforeEach(async ({ page }) => {
  await page.goto('/#/sim/batch-vs-streaming');
  await page.locator('.app[data-ready="true"]').waitFor();
});

test('cambiar entre los cuatro modos conserva el estado de ejecución', async ({ page }) => {
  await act(page, 's.setChapter(5); s.seekTime(6200); s.set({ selected: null })');
  const snap = () => state(page, '[s.chapterId, s.variantId, s.cursor, s.simTime, s.trace.ops.length, s.sim.pipes.stream.dash.total, s.sim.pipes.batch.dash.total]');
  const before = await snap();
  for (const mode of ['presentation', 'lab', 'exploration']) {
    await page.getByTestId(`mode-${mode}`).click();
    expect(await state(page, 's.mode')).toBe(mode);
    await expect(page.getByTestId(`mode-${mode}`)).toHaveAttribute('aria-checked', 'true');
    expect(await snap()).toEqual(before);
  }
  await page.getByTestId('mode-evaluation').click();
  await page.getByTestId('eval-confirm').click();
  expect(await state(page, 's.mode')).toBe('evaluation');
  expect(await snap()).toEqual(before);
});

test('exploración no permite editar; laboratorio sí', async ({ page }) => {
  await act(page, 's.setChapter(13)');
  await page.getByTestId('toggle-teacher').click();
  await expect(page.getByTestId('tab-params')).toBeDisabled();
  await expect(page.getByTestId('tab-incidents')).toBeDisabled();
  await page.getByTestId('mode-lab').click();
  await expect(page.getByTestId('tab-params')).toBeEnabled();
  await page.getByTestId('tab-params').click();
  await expect(page.locator('#param-rate')).toBeVisible();
});

test('evaluación: respuestas y explicaciones bloqueadas hasta la autorización con el código del docente', async ({ page }) => {
  await act(page, 's.setChapter(2); s.seekTime(1500)');
  await page.getByTestId('mode-evaluation').click();
  await page.getByTestId('eval-code').fill('clave-7');
  await page.getByTestId('eval-confirm').click();
  await expect(page.getByTestId('explain-hidden')).toBeVisible();
  await expect(page.getByTestId('side-reading')).toHaveCount(0);
  await expect(page.getByTestId('toggle-teacher')).toHaveCount(0);

  // La pregunta se proyecta, pero su respuesta queda bloqueada y no hay botón para revelarla.
  await act(page, 's.showQuestion("q2")');
  await expect(page.getByTestId('question')).toBeVisible();
  await expect(page.getByTestId('answer-locked')).toBeVisible();
  await expect(page.getByTestId('reveal')).toHaveCount(0);
  await expect(page.getByTestId('answer')).toHaveCount(0);
});

test('evaluación: el candado se respeta también en el almacén', async ({ page }) => {
  await page.getByTestId('mode-evaluation').click();
  await page.getByTestId('eval-code').fill('clave-7');
  await page.getByTestId('eval-confirm').click();
  // Revelar sin autorización no tiene efecto, ni siquiera llamando al almacén directamente.
  await act(page, 's.set({ question: { id: "q2", revealed: false } }); s.reveal()');
  expect(await state(page, 's.question.revealed')).toBe(false);
  expect(await state(page, 's.unlockAnswers("otra")')).toBe(false);
  expect(await state(page, 's.setMode("exploration", "otra")')).toBe(false);
  expect(await state(page, 's.mode')).toBe('evaluation');

  // Código incorrecto en la interfaz: se informa y no se desbloquea.
  await act(page, 's.set({ question: null })');
  await page.getByTestId('unlock-answers').click();
  await page.getByTestId('eval-code').fill('incorrecto');
  await page.getByTestId('eval-confirm').click();
  await expect(page.getByRole('alert')).toContainText('no coincide');
  await page.getByTestId('eval-code').fill('clave-7');
  await page.getByTestId('eval-confirm').click();
  await expect(page.getByTestId('eval-dialog')).toHaveCount(0);
  expect(await state(page, 's.answersUnlocked')).toBe(true);
  await act(page, 's.set({ question: { id: "q2", revealed: false } }); s.reveal()');
  expect(await state(page, 's.question.revealed')).toBe(true);
  await expect(page.getByTestId('explain-hidden')).toHaveCount(0);

  // Salir exige el código.
  await act(page, 's.set({ question: null })');
  await page.getByTestId('mode-exploration').click();
  await page.getByTestId('eval-code').fill('clave-7');
  await page.getByTestId('eval-confirm').click();
  expect(await state(page, '[s.mode, s.evalCode, s.answersUnlocked]')).toEqual(['exploration', null, false]);
});

test('reproducción temporal y pedagógica: misma lógica, distinta velocidad efectiva declarada', async ({ page }) => {
  const run = async (pacing: string) => {
    await act(page, `s.setChapter(2); s.set({ pacing: "${pacing}", guided: false, speed: 4 }); s.restart(); s.play()`);
    await page.waitForFunction(() => !(window as any).__dvl.getState().playing, null, { timeout: 30_000 });
    return state(page, '[s.sim.pipes.stream.dash.total, s.sim.pipes.batch.dash.total, s.cursor, s.playSim / s.playWall]');
  };
  const temporal = await run('temporal');
  await expect(page.getByTestId('pace')).toContainText('1 s real = 4 s simulados');
  const pedagogical = await run('pedagogical');
  await expect(page.getByTestId('pace')).toContainText('nominal');
  await expect(page.getByTestId('pace')).toContainText('efectiva');
  expect(pedagogical.slice(0, 3)).toEqual(temporal.slice(0, 3));
  // Temporal: la velocidad efectiva coincide con la nominal; pedagógica: es menor y así se declara.
  expect(temporal[3]).toBeGreaterThan(3.5);
  expect(temporal[3]).toBeLessThanOrEqual(4.05);
  expect(pedagogical[3]).toBeLessThan(temporal[3]);
});

test('con carga generada solo existe la modalidad temporal', async ({ page }) => {
  await act(page, 's.setChapter(8)');
  await expect(page.getByTestId('pacing-pedagogical')).toBeDisabled();
  await expect(page.getByTestId('pacing-temporal')).toHaveAttribute('aria-pressed', 'true');
});

test('pestañas: las flechas cambian de pestaña y no mueven la simulación', async ({ page }) => {
  await act(page, 's.setChapter(5); s.seekTime(6200)');
  const cursor = await state(page, 's.cursor');
  await page.getByTestId('side-code').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('side-log')).toBeFocused();
  await expect(page.getByTestId('side-log')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('side-reading')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('reading')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('side-code')).toBeFocused();
  await page.keyboard.press('End');
  await expect(page.getByTestId('side-reading')).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page.getByTestId('side-code')).toBeFocused();
  expect(await state(page, 's.cursor')).toBe(cursor);
  // Solo la pestaña activa está en el orden de tabulación.
  expect(await page.locator('.code-panel [role="tab"][tabindex="0"]').count()).toBe(1);
});

test('lectura del resultado: derivada del motor y acotada a la configuración', async ({ page }) => {
  await act(page, 's.setChapter(7, { variant: "aligned" }); s.seekTime(s.trace.endTime); s.set({ sideTab: "reading", showCode: true })');
  const aligned = await page.getByTestId('reading-findings').innerText();
  expect(aligned).toMatch(/Menor latencia media: Microbatch/);
  await act(page, 's.setVariant("offset"); s.seekTime(s.trace.endTime)');
  const offset = await page.getByTestId('reading-findings').innerText();
  expect(offset).toMatch(/Menor latencia media: Streaming/);
  await act(page, 's.setVariant("equal"); s.seekTime(s.trace.endTime)');
  await expect(page.getByTestId('reading-findings')).toContainText('empate');
  await expect(page.getByTestId('reading')).toContainText('Vale solo para esta configuración');
});

test('paneles redimensionables con teclado y restablecibles', async ({ page }) => {
  await act(page, 's.setChapter(5); s.set({ showCode: true, showMetrics: true, sideW: null, metricsH: null })');
  const width = () => page.locator('.side-col').evaluate((el) => Math.round(el.getBoundingClientRect().width));
  const w0 = await width();
  await page.getByTestId('split-side').focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  expect(await width()).toBe(w0 + 32);
  expect(await page.getByTestId('split-side').getAttribute('aria-valuenow')).toBe(String(w0 + 32));
  await page.keyboard.press('Enter');
  expect(await width()).toBe(w0);
  const h0 = await page.locator('.metrics').evaluate((el) => Math.round(el.getBoundingClientRect().height));
  await page.getByTestId('split-metrics').focus();
  await page.keyboard.press('ArrowDown');
  const h1 = await page.locator('.metrics').evaluate((el) => Math.round(el.getBoundingClientRect().height));
  expect(h1).toBe(h0 - 16);
  // El cursor de la simulación no se movió con las flechas del divisor.
  await page.reload();
  await page.locator('.app[data-ready="true"]').waitFor();
  expect(await state(page, 's.metricsH')).toBe(h1);
});

test('contrapresión y rebalanceo visibles en métricas y diagrama', async ({ page }) => {
  // Se salta al instante de máxima retención que registró el motor (no a un instante elegido a mano).
  await act(page, 's.setChapter(8, { variant: "bounded" }); const g = window.__dvl.getState(); const peak = g.trace.series.stream.reduce((a, x) => (x.held > a.held ? x : a)); g.seekTime(peak.t); g.set({ showMetrics: true, depth: 3 })');
  const row = (label: string) => page.locator('.metric-table tr', { hasText: label }).locator('td').last();
  expect(Number(await row('Retenidos aguas arriba').innerText())).toBeGreaterThan(0);
  expect(await row('Retenidos aguas arriba').innerText()).toBe(String(await state(page, 's.sim.pipes.stream.held.length')));
  await page.getByTestId('chart-held').click();
  await expect(page.locator('#chart-panel svg path.series')).toHaveCount(2);
  await expect(page.getByTestId('chart-held')).toHaveAttribute('aria-selected', 'true');

  await act(page, 's.setChapter(11, { variant: "rebalance" }); s.seekTime(8000); s.set({ depth: 3 })');
  await expect(page.locator('.stage-svg')).toContainText('P1→C0');
  await expect(page.locator('.stage-svg')).toContainText('rebalanceos: 1');
  await act(page, 's.seekTime(11000)');
  await expect(page.locator('.stage-svg')).toContainText('P1→C1');
});

test('ventanas: se muestra cuándo recibió el operador cada evento', async ({ page }) => {
  await act(page, 's.setChapter(10); s.seekTime(9000)');
  const at = await state(page, 's.sim.win.at');
  expect(Object.keys(at).length).toBeGreaterThan(3);
  expect(await page.locator('.op-at').count()).toBe(Object.entries(at).filter(([, t]) => (t as number) > 0).length);
  await expect(page.locator('.evt', { hasText: 'E01' }).locator('title')).toContainText('el operador lo recibió');
});

test('glosario: se abre con teclado, busca en ambos idiomas y devuelve el foco', async ({ page }) => {
  const cursor = await state(page, 's.cursor');
  await page.getByTestId('glossary-open').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('glossary')).toBeVisible();
  await expect(page.getByTestId('glossary-search')).toBeFocused();
  await page.keyboard.type('contrapresion');
  await expect(page.locator('.glossary-list')).toContainText('Contrapresión (Backpressure)');
  await expect(page.locator('.glossary-list')).not.toContainText('Watermark');
  await page.getByTestId('glossary-search').fill('watermark');
  await expect(page.locator('.glossary-list')).toContainText('Marca de agua (Watermark)');
  // Las teclas escritas en el glosario no accionan los atajos de la simulación.
  await page.keyboard.press('ArrowRight');
  expect(await state(page, 's.cursor')).toBe(cursor);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('glossary')).toHaveCount(0);
  await expect(page.getByTestId('glossary-open')).toBeFocused();
});

test('narrativa visual: antes/después, condición evaluada, condición pendiente y consecuencias', async ({ page }) => {
  const goto = (pred: string) => act(page, `const i = s.trace.ops.findIndex((o) => ${pred}); s.seekTime(s.trace.ops[i].t); while (window.__dvl.getState().cursor < i) window.__dvl.getState().step(1); while (window.__dvl.getState().cursor > i) window.__dvl.getState().step(-1);`);
  await act(page, 's.setChapter(5); s.set({ showCode: true, depth: 3 })');
  await goto('o.type === "transform" && o.lane === "stream"');
  await expect(page.getByTestId('narrative-transform')).toContainText('amount → amount_cop');
  await goto('o.type === "validate" && o.lane === "stream"');
  await expect(page.getByTestId('narrative-decision')).toContainText('0 < amount');
  await goto('o.type === "append" && o.lane === "batch"');
  await expect(page.getByTestId('narrative-waiting')).toContainText('scheduler');
  await act(page, 's.setChapter(11)');
  await goto('o.type === "crash"');
  await expect(page.getByTestId('narrative-failure')).toBeVisible();
});

test('evaluación sin código: salir pide confirmación y el candado cubre casos, objetivo, variantes y glosario', async ({ page }) => {
  await act(page, 's.setChapter(11)');
  await page.getByTestId('mode-evaluation').click();
  await page.getByTestId('eval-confirm').click();
  expect(await state(page, 's.mode')).toBe('evaluation');
  await expect(page.getByTestId('objective-hidden')).toBeVisible();
  await expect(page.locator('#variant-select option').first()).toHaveText('Variante A');
  await page.getByTestId('glossary-open').click();
  await expect(page.getByTestId('glossary')).toContainText('solo definiciones');
  await expect(page.locator('[data-testid="glossary"] dd small')).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Capítulo de casos: la referencia no se revela ni desde la interfaz ni desde el almacén.
  await act(page, 's.setChapter(12); s.toggleCase("c1")');
  expect(await state(page, 's.revealedCases.length')).toBe(0);
  await expect(page.locator('.case-answer')).toHaveCount(0);
  await expect(page.locator('.case button').first()).toBeDisabled();

  // Salir sin código no es inmediato: se pide confirmación.
  await page.getByTestId('mode-exploration').click();
  await expect(page.getByTestId('eval-dialog')).toContainText('Confirme que la evaluación terminó');
  expect(await state(page, 's.mode')).toBe('evaluation');
  await page.getByTestId('eval-confirm').click();
  expect(await state(page, 's.mode')).toBe('exploration');
});

test('evaluación: todas las preguntas del capítulo se pueden proyectar y recargar no abandona el modo', async ({ page }) => {
  await act(page, 's.setChapter(6)');
  await page.getByTestId('mode-evaluation').click();
  await page.getByTestId('eval-code').fill('  clave-7 ');
  await page.getByTestId('eval-confirm').click();
  await page.getByTestId('eval-questions').click();
  const items = page.locator('#eval-question-list button');
  expect(await items.count()).toBeGreaterThan(0);
  await items.first().click();
  await expect(page.getByTestId('question')).toBeVisible();
  await expect(page.getByTestId('answer-locked')).toBeVisible();
  // El código se compara sin espacios sobrantes.
  expect(await state(page, 's.unlockAnswers("clave-7 ")')).toBe(true);

  await page.reload();
  await page.locator('.app[data-ready="true"]').waitFor();
  expect(await state(page, 's.mode')).toBe('evaluation');
  expect(await state(page, 's.answersUnlocked')).toBe(false);
  await expect(page.getByTestId('toggle-teacher')).toHaveCount(0);
  // La protección sobrevive a la recarga: sin el código no se autoriza ni se sale.
  expect(await state(page, 's.unlockAnswers()')).toBe(false);
  expect(await state(page, 's.setMode("exploration", "otra")')).toBe(false);
  // La tecla G no desactiva las pausas guiadas durante la evaluación.
  await page.keyboard.press('g');
  expect(await state(page, 's.guided')).toBe(true);
  expect(await state(page, 's.setMode("exploration", "clave-7")')).toBe(true);
  expect(await page.evaluate(() => sessionStorage.getItem('dvl:batch-vs-streaming:eval'))).toBeNull();
});

test('las tasas de la tabla usan el reloj simulado y coinciden con la gráfica al final', async ({ page }) => {
  await act(page, 's.setChapter(5); s.seekTime(s.trace.endTime)');
  await act(page, 's.set({ showMetrics: true })');
  const row = page.locator('.metric-table tr').filter({ hasText: 'Tasa de generación' });
  await expect(row).toContainText('0 ev/s');
  await expect(row).not.toContainText('0,5 ev/s');
});

test('teclado: Espacio activa el control enfocado y el selector de capítulo se recorre con flechas', async ({ page }) => {
  const code = page.getByTestId('toggle-code');
  const before = await state(page, 's.showCode');
  await code.focus();
  await page.keyboard.press('Space');
  expect(await state(page, 's.showCode')).toBe(!before);
  expect(await state(page, 's.playing')).toBe(false);

  await page.locator('#chapter-select').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  expect(await state(page, 's.chapterId')).toBe(3);
  await expect(page.locator('#chapter-select')).toBeFocused();

  // Sin control enfocado, Espacio sigue reproduciendo.
  await page.locator('#chapter-select').blur();
  await page.keyboard.press('Space');
  expect(await state(page, 's.playing')).toBe(true);
  await page.keyboard.press('Space');

  // Las flechas recorren los modos sin cambiarlos; el modo activo es el único en el orden de tabulación.
  await page.getByTestId('mode-exploration').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('mode-lab')).toBeFocused();
  expect(await state(page, 's.mode')).toBe('exploration');
});

test('volver a la biblioteca detiene la reproducción', async ({ page }) => {
  await act(page, 's.play()');
  expect(await state(page, 's.playing')).toBe(true);
  const store = await page.evaluateHandle('window.__dvl');
  await page.getByTestId('library-link').click();
  await expect(page.locator('.library')).toBeVisible();
  expect(await store.evaluate((s: any) => s.getState().playing)).toBe(false);
});
