import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/** ETL vs. ELT: reproducción, vistas, modos, evaluación, laboratorio, aislamiento entre simuladores y accesibilidad. */
const SIM = '/#/sim/etl-vs-elt';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function open(page: Page, setup = '') {
  await page.goto(SIM);
  await page.locator('.app[data-module="etl-vs-elt"][data-ready="true"]').waitFor();
  if (setup) await run(page, setup);
}
/** Ejecuta código contra el almacén (`s`), la reproducción (`p`) y los modos (`m`) del módulo, solo en desarrollo. */
const run = async (page: Page, code: string) => {
  await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_etl; const s = store.getState(); ${code}; })()`);
  await page.waitForTimeout(120);
};
const tally = async (page: Page, lane: 'etl' | 'elt') => (await page.getByTestId(`tally-${lane}`).innerText()).replace(/\s+/g, ' ');

test('recorrido completo del escenario base: mismos resultados en las dos tuberías', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await open(page, 's.setChapter(2); p.seek(0)');
  await expect(page.getByTestId('sim-time')).toContainText('0');
  await expect(page.getByTestId('flow-start').or(page.getByTestId('sources'))).toBeVisible();
  const next = page.getByRole('button', { name: /Siguiente operación/ });
  for (let i = 0; i < 2; i++) await next.click();
  // Tras dos pasos, ELT ya está dentro del destino (zona Raw) y ETL sigue fuera (staging).
  await expect(page.getByTestId('now-etl')).toContainText('Dejar en staging');
  await expect(page.getByTestId('now-elt')).toContainText('Cargar en la zona Raw');
  await expect(page.locator('[data-testid="lane-elt"] .dest [data-node="landing"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="lane-etl"] .dest [data-node="landing"]')).toHaveCount(0);
  for (let i = 0; i < 12; i++) await next.click();
  await expect(next).toBeDisabled();
  for (const lane of ['etl', 'elt'] as const) {
    expect(await tally(page, lane)).toContain('adquiridos 8 · publicados 4 · cuarentena 3 · duplicados 1');
    await expect(page.getByTestId(`kpi-${lane}`)).toHaveText('4 ventas · $280.000');
    await expect(page.getByTestId(`target-${lane}`)).toHaveText('4 filas');
  }
  // ELT conserva los ocho originales en Raw; el staging temporal de ETL se purga.
  await expect(page.getByTestId('landing-elt')).toContainText('8 copias');
  await expect(page.getByTestId('landing-etl')).toContainText('purgado');
  await expect(page.getByTestId('status')).toContainText('FIN');
  expect(errors).toEqual([]);
});

test('reproducción automática, pausa, retroceso, salto y reinicio', async ({ page }) => {
  await open(page, 's.setChapter(2); p.seek(0); p.setSpeed(2)');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('status')).toContainText('REPRODUCIENDO');
  await expect.poll(() => page.evaluate(() => (window as any).__dvl_etl.playback.getSnapshot().position)).toBeGreaterThanOrEqual(2);
  await page.keyboard.press('Space');
  const at = await page.evaluate(() => (window as any).__dvl_etl.playback.getSnapshot().position);
  await page.waitForTimeout(900);
  expect(await page.evaluate(() => (window as any).__dvl_etl.playback.getSnapshot().position)).toBe(at);
  await page.keyboard.press('ArrowLeft');
  expect(await page.evaluate(() => (window as any).__dvl_etl.playback.getSnapshot().position)).toBe(at - 1);
  await run(page, 'p.seek(8)');
  await expect(page.getByTestId('now-etl')).toContainText('Resolver duplicados');
  await expect(page.locator('[data-testid="lane-etl"] .chip[data-rid="R03"]')).toHaveAttribute('data-status', 'duplicate');
  await page.keyboard.press('r');
  await expect(page.getByTestId('now-etl')).toHaveText('Sin ejecutar');
  // Reproducir hasta el final se detiene solo.
  await run(page, 'p.seek(12); p.play()');
  await expect(page.getByTestId('status')).toContainText('FIN', { timeout: 8000 });
});

test('código sincronizado, explicación, historial navegable e inspector de registro', async ({ page }) => {
  await open(page, 's.setChapter(2); s.set({ showSide: true, sideTab: "code" }); p.seek(5)');
  const active = page.locator('.code-line.active');
  await expect(active).toHaveCount(2);
  await expect(active.nth(0)).toContainText('pd.to_numeric');
  await expect(active.nth(1)).toContainText('CAST(REPLACE(amount');
  await expect(page.locator('.editor .kind').nth(0)).toHaveText('Python · pandas');
  await expect(page.locator('.editor .kind').nth(1)).toHaveText('SQL · PostgreSQL');
  await page.getByTestId('side-explain').click();
  await expect(page.getByTestId('explain')).toContainText('Dónde se ejecuta: Motor de transformación externo');
  await expect(page.getByTestId('explain')).toContainText('Dónde se ejecuta: Dentro del destino analítico (SQL)');
  await page.getByTestId('side-history').click();
  await page.locator('.log-row').nth(1).click();
  await expect(page.getByTestId('sim-time')).toContainText('2');
  // Inspector: R05 tiene importe negativo; conserva el valor original y la regla que incumple.
  await run(page, 'p.seek(6)');
  await page.locator('[data-testid="lane-etl"] .chip[data-rid="R05"]').click();
  await expect(page.getByTestId('record-issue')).toContainText('AMOUNT_NON_NEGATIVE');
  await expect(page.getByTestId('record-diff')).toContainText('«-5.000»');
  await expect(page.getByTestId('record-diff')).toContainText('-5000');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('record-issue')).toHaveCount(0);
});

test('vistas: tablas con filtro, JOIN que infla el indicador, linaje y carga no idempotente', async ({ page }) => {
  await open(page, 's.setChapter(5); p.seek(14)');
  await page.getByTestId('table-filter').selectOption('quarantined');
  await expect(page.getByTestId('table-count')).toContainText('3 filas');
  await page.getByTestId('table-select').selectOption('analytics');
  await page.getByTestId('table-filter').selectOption('all');
  await expect(page.getByTestId('grid')).toContainText('T007');
  await expect(page.getByTestId('grid')).toContainText('PK');

  await run(page, 's.setChapter(8); s.setVariant("dup-naive"); p.seek(11)');
  await page.getByTestId('join-left').click();
  await expect(page.getByTestId('join-facts')).toContainText('inflada por clave repetida');
  await page.getByTestId('join-inner').click();
  await expect(page.getByTestId('join-facts')).toContainText('R07');
  await run(page, 'p.seek(14)');
  await expect(page.getByTestId('kpi-etl')).toHaveText('7 ventas · $535.000');

  await run(page, 's.setChapter(12)');
  await page.getByTestId('lineage-value').selectOption('city:Bogotá');
  await expect(page.getByTestId('lineage-contributors')).toHaveText('R01, R04');
  await expect(page.getByTestId('lineage-rules')).toContainText('v1');
  await page.locator('.lin-node[data-node="rec:R04"]').click();
  await expect(page.locator('.lin-node.rel').first()).toBeVisible();

  await run(page, 's.setChapter(10); s.setVariant("append"); p.seek(17)');
  await expect(page.getByTestId('load-dups-etl')).toContainText('filas repetidas: 4');
  await run(page, 's.setVariant("merge"); p.seek(17)');
  await expect(page.getByTestId('load-dups-elt')).toContainText('filas repetidas: 0');
});

test('capítulo de extracción: la incremental no ve el borrado ni el cambio confirmado tarde', async ({ page }) => {
  await open(page, 's.setChapter(3); s.setVariant("incremental"); p.seek(4)');
  await expect(page.getByTestId('lanes')).toHaveCount(0);
  await expect(page.getByTestId('ext-drift')).toContainText('T003');
  await expect(page.getByTestId('ext-drift')).toContainText('T001');
  await run(page, 's.setVariant("cdc"); p.seek(4)');
  await expect(page.getByTestId('ext-drift')).toContainText('El destino coincide con la fuente');
});

test('modos: presentación oculta el panel docente; laboratorio permite inyectar, corregir y auditar', async ({ page }) => {
  await open(page, 's.setChapter(7); s.setVariant("null-quarantine")');
  await page.getByTestId('toggle-teacher').click();
  await expect(page.getByRole('complementary', { name: 'Panel del docente' })).toBeVisible();
  await expect(page.getByTestId('tab-incidents')).toBeDisabled();
  const before = await page.evaluate(() => (window as any).__dvl_etl.playback.getSnapshot().position);
  await page.getByTestId('mode-presentation').click();
  await expect(page.getByRole('complementary', { name: 'Panel del docente' })).toHaveCount(0);
  // Cambiar de modo no mueve la reproducción ni recalcula.
  expect(await page.evaluate(() => (window as any).__dvl_etl.playback.getSnapshot().position)).toBe(before);
  await page.getByTestId('mode-lab').click();
  await page.keyboard.press('d');
  await page.getByTestId('tab-incidents').click();
  await page.getByTestId('inject-unknown-customer').click();
  await run(page, 'p.seek(p.getSnapshot().max)');
  expect(await tally(page, 'elt')).toContain('adquiridos 10');
  // Corrección manual en cuarentena: se trata como dato, se audita y el registro se revalida.
  await page.getByTestId('fix-value-R92').fill('<script>alert(1)</script>');
  await page.getByTestId('fix-R92').click();
  await expect(page.getByTestId('audit')).toContainText('Corrección manual');
  await expect(page.locator('.q-item[data-rid="R92"]')).toContainText('«<script>alert(1)</script>»');
  await page.getByTestId('fix-value-R92').fill('30.000');
  await page.getByTestId('fix-R92').click();
  await expect(page.locator('.q-item[data-rid="R92"]')).toHaveCount(0);
  await page.getByTestId('decide-exclude-R05').click();
  await expect(page.getByTestId('audit')).toContainText('Excluir de la publicación');
});

test('laboratorio: generador acotado, hipótesis y opciones que cambian el resultado', async ({ page }) => {
  await open(page, 'm.setMode("lab"); s.setChapter(16); s.set({ teacher: true, teacherTab: "scenario" })');
  await page.getByTestId('lab-records').fill('999999');
  await page.getByTestId('lab-records').press('Enter');
  await page.getByTestId('lab-records').blur();
  await expect(page.getByTestId('lab-records')).toHaveValue('2000');
  await run(page, 'p.seek(p.getSnapshot().max)');
  await expect(page.getByTestId('node-count').first()).toBeVisible();
  await page.getByTestId('lab-records').fill('12');
  await page.getByTestId('lab-records').press('Enter');
  await page.getByTestId('lab-hypothesis').fill('Con APPEND y dos ejecuciones se duplican las filas');
  const once = await page.getByTestId('target-etl').innerText();
  await page.getByTestId('opt-loadStrategy').selectOption('append');
  await page.getByTestId('opt-runs').check();
  await run(page, 'p.seek(p.getSnapshot().max)');
  const twice = await page.getByTestId('target-etl').innerText();
  expect(Number.parseInt(twice, 10)).toBe(Number.parseInt(once, 10) * 2);
  await expect(page.getByTestId('scenario-audit')).toContainText('loadStrategy = append');
  await page.getByTestId('scenario-reset').click();
  await expect(page.getByTestId('opt-loadStrategy')).toHaveValue('merge');
});

test('evaluación: respuestas y explicaciones ocultas hasta que el docente las autoriza', async ({ page }) => {
  await open(page, 's.setChapter(7); p.seek(6)');
  await page.getByTestId('mode-evaluation').click();
  await page.getByTestId('eval-dialog').waitFor();
  await page.getByTestId('eval-code').fill('clave-9');
  await page.getByTestId('eval-confirm').click();
  await expect(page.getByTestId('objective-hidden')).toBeVisible();
  await expect(page.getByTestId('toggle-teacher')).toHaveCount(0);
  await expect(page.getByTestId('caption').or(page.getByTestId('announcer')).first()).toContainText('oculta');
  await expect(page.locator('.eos .why')).toHaveCount(0);
  await page.keyboard.press('d');
  await expect(page.getByRole('complementary', { name: 'Panel del docente' })).toHaveCount(0);
  await page.getByTestId('eval-questions').click();
  await page.getByTestId('eval-question-q-nulo-vs-invalido').click();
  await expect(page.getByTestId('answer-locked')).toBeVisible();
  await expect(page.getByTestId('reveal')).toHaveCount(0);
  expect(await page.content()).not.toContain('R92 es un dato incompleto');
  // Recargar conserva el candado; la clave de sesión es propia del módulo.
  await page.reload();
  await page.locator('.app[data-ready="true"]').waitFor();
  await expect(page.getByTestId('objective-hidden')).toBeVisible();
  expect(await page.evaluate(() => Object.keys(sessionStorage))).toEqual(['dvl:etl-vs-elt:eval']);
});

test('aislamiento: la evaluación y el estado de un simulador no afectan al otro', async ({ page }) => {
  await open(page, 's.setChapter(9); p.seek(5); m.setMode("evaluation", "abc")');
  await page.goto('/#/sim/batch-vs-streaming');
  await page.locator('.app[data-module="batch-vs-streaming"][data-ready="true"]').waitFor();
  await expect(page.locator('.app')).toHaveAttribute('data-mode', 'exploration');
  await expect(page.getByTestId('objective-hidden')).toHaveCount(0);
  await page.evaluate(() => { const s = (window as any).__dvl.getState(); s.setChapter(2); s.seekTime(4000); });
  const bvs = () => page.evaluate(() => { const s = (window as any).__dvl.getState(); return [s.chapterId, s.simTime, s.cursor]; });
  const before = await bvs();
  await page.goto(SIM);
  await page.locator('.app[data-module="etl-vs-elt"][data-ready="true"]').waitFor();
  await expect(page.locator('.app')).toHaveAttribute('data-mode', 'evaluation');
  expect(await page.evaluate(() => { const e = (window as any).__dvl_etl; return [e.store.getState().chapterId, e.playback.getSnapshot().position]; })).toEqual([9, 5]);
  await page.goBack();
  await page.locator('.app[data-module="batch-vs-streaming"][data-ready="true"]').waitFor();
  expect(before[1]).toBe(4000);
  expect(await bvs()).toEqual(before);
});

test('teclado: pestañas de vistas con flechas, fichas activables y foco visible', async ({ page }) => {
  await open(page, 's.setChapter(2); p.seek(6); s.set({ showSide: false })');
  await page.getByTestId('lens-sources').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.lens-tabs [role="tab"][aria-selected="true"]')).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page.getByTestId('lens-flow')).toHaveAttribute('aria-selected', 'true');
  const chip = page.locator('[data-testid="lane-etl"] .chip').first();
  await chip.focus();
  expect(await chip.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: /Inspector del registro/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: /Inspector del registro/ })).toHaveCount(0);
});

test('movimiento reducido: sin animaciones y mismo resultado', async ({ page }) => {
  await open(page, 's.setChapter(2); s.set({ reducedMotion: true }); p.seek(14)');
  await expect(page.locator('.app')).toHaveClass(/reduced/);
  const chip = page.locator('.chip').first();
  expect(await chip.evaluate((el) => getComputedStyle(el).animationDuration)).toBe('0s');
  await expect(page.getByTestId('kpi-elt')).toHaveText('4 ventas · $280.000');
});

const AXE_VIEWS: { id: string; setup: string }[] = [
  { id: 'operación', setup: 's.setChapter(2); s.set({ lens: "flow", showSide: false }); p.seek(7)' },
  { id: 'código', setup: 's.setChapter(2); s.set({ showSide: true, sideTab: "code" }); p.seek(7)' },
  { id: 'inspector', setup: 's.setChapter(2); p.seek(7); s.set({ selected: { rid: "R06", field: "date" } })' },
  { id: 'tablas', setup: 's.setChapter(5); p.seek(14)' },
  { id: 'registro', setup: 's.setChapter(6); p.seek(9)' },
  { id: 'cuarentena en laboratorio', setup: 'm.setMode("lab"); s.setChapter(7); p.seek(14); s.set({ showSide: false })' },
  { id: 'join', setup: 's.setChapter(8); s.setVariant("dup-naive"); p.seek(11); s.set({ showSide: false })' },
  { id: 'agregación', setup: 's.setChapter(9); p.seek(14)' },
  { id: 'carga', setup: 's.setChapter(10); s.setVariant("append"); p.seek(17)' },
  { id: 'capas', setup: 's.setChapter(11); p.seek(14)' },
  { id: 'linaje', setup: 's.setChapter(12)' },
  { id: 'costos', setup: 'm.setMode("lab"); s.setChapter(13)' },
  { id: 'zonas', setup: 's.setChapter(14); s.setVariant("none"); p.seek(3)' },
  { id: 'fallos', setup: 's.setChapter(15); s.setVariant("load-partial"); p.seek(14)' },
  { id: 'extracción', setup: 's.setChapter(3); s.setVariant("incremental"); p.seek(4)' },
  { id: 'fuentes', setup: 's.setChapter(2); s.set({ lens: "sources", showSide: false })' },
  { id: 'métricas', setup: 's.setChapter(9); p.seek(14); s.set({ showMetrics: true, showSide: false })' },
  { id: 'docente: escenario', setup: 'm.setMode("lab"); s.setChapter(16); s.set({ teacher: true, teacherTab: "scenario" })' },
  { id: 'docente: incidentes', setup: 'm.setMode("lab"); s.setChapter(7); s.set({ teacher: true, teacherTab: "incidents" })' },
  { id: 'pregunta abierta', setup: 's.setChapter(8); s.set({ question: { id: "q-inner-oculta", revealed: true } })' },
  { id: 'presentación', setup: 'm.setMode("presentation"); s.setChapter(2); p.seek(9)' },
  { id: 'evaluación', setup: 's.setChapter(7); p.seek(6); m.setMode("evaluation")' },
];

for (const [width, height] of [[1920, 1080], [1280, 720]] as const) {
  for (const view of AXE_VIEWS) {
    test(`axe ${width}×${height} · ${view.id}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page, view.setup);
      await page.waitForTimeout(250);
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      const summary = violations.map((v) => `${v.id} [${v.impact}] ×${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} — ${(n.failureSummary ?? '').split('\n')[1]?.trim() ?? ''}`).join(' | ')}`);
      expect(summary).toEqual([]);
    });
  }
}

/* ── Correcciones de las revisiones independientes de la Fase 3 ────────── */

test('FE-01 · Evaluación: las vistas no muestran veredictos, clasificaciones ni remedios', async ({ page }) => {
  await open(page, 's.setChapter(10); s.setVariant("append"); p.seek(17)');
  await expect(page.getByTestId('load')).toContainText('Repetir la carga duplica las filas');
  await run(page, 'm.setMode("evaluation", "abc")');
  await expect(page.getByTestId('load')).toBeVisible();
  await expect(page.getByTestId('load')).not.toContainText('Repetir la carga');
  await expect(page.getByTestId('load')).not.toContainText('Estrategia de carga');
  await run(page, 's.set({ lens: "aggregate" })');
  await expect(page.getByTestId('agg-verdict')).toHaveCount(0);
  await run(page, 's.set({ lens: "zones" })');
  await expect(page.getByTestId('zones')).not.toContainText('propiedad de la sigla');
  await run(page, 's.set({ lens: "quarantine" })');
  const quarantine = page.getByTestId('quarantine');
  await expect(quarantine.locator('.q-item').first()).toBeVisible();
  for (const text of ['Posible corrección', 'Regla incumplida', 'Valor esperado', 'Inválido']) await expect(quarantine).not.toContainText(text);
  // El inspector de un registro apartado tampoco explica la regla ni propone el remedio.
  await quarantine.locator('.q-item .link').first().click();
  await expect(page.getByTestId('record-issue')).toBeVisible();
  await expect(page.getByTestId('record-issue')).not.toContainText('Posible corrección');
  await expect(page.getByTestId('record-issue')).not.toContainText('Valor esperado');
});

test('FE-01 (segunda comprobación) · Evaluación: Carga, Linaje e inspector no razonan el resultado', async ({ page }) => {
  // Carga con fallo parcial y reintento: abierta explica; con candado solo lista paso, operación y estado.
  await open(page, 's.setChapter(15); s.setVariant("load-append"); p.seek(99)');
  await expect(page.getByTestId('load')).toContainText('publicación parcial');
  await run(page, 'm.setMode("evaluation", "abc")');
  await expect(page.getByTestId('load')).toBeVisible();
  for (const text of ['publicación parcial', 'APPEND', 'sin transacción: quedaron']) await expect(page.getByTestId('load-etl').locator('.load-events')).not.toContainText(text);
  await expect(page.getByTestId('load-etl').locator('.load-events')).toContainText('Fallida');
  // Linaje de un registro descartado por un INNER JOIN: el nodo no dice por qué quedó fuera.
  await run(page, 's.setChapter(8); s.setVariant("inner"); p.seek(99); s.set({ lens: "lineage", lineage: { type: "record", rid: "R07" } })');
  await expect(page.getByTestId('lineage')).toContainText('Apartado');
  for (const text of ['Descartado sin registro', 'INNER JOIN sin validación']) await expect(page.getByTestId('lineage')).not.toContainText(text);
  // Inspector de un registro con cambios: se ve la regla, no la clase de cambio.
  await run(page, 's.set({ lens: "record", selected: { rid: "R01", field: null } })');
  for (const text of ['Conversión de tipo', 'Cambio de formato', 'Cambio de contenido']) {
    await expect(page.getByTestId('record')).not.toContainText(text);
    await expect(page.locator('body')).not.toContainText(text);
  }
});

test('FE-07 (segunda comprobación) · un valor fuera de rango vuelve al vigente sin recalcular ni auditar', async ({ page }) => {
  await open(page, 'm.setMode("lab"); s.setChapter(16); s.set({ teacher: true, teacherTab: "scenario" })');
  const field = page.getByTestId('lab-records');
  const audit = () => page.evaluate(() => (window as any).__dvl_etl.store.getState().audit.length);
  const min = Number(await field.getAttribute('min'));
  await field.fill(String(min));
  await field.press('Enter');
  const before = await audit();
  await field.fill(String(min - 2));
  await field.press('Enter');
  await expect(field).toHaveValue(String(min));
  await field.blur();
  expect(await audit()).toBe(before);
});

test('FE-07 · los campos numéricos se aplican al confirmar, no en cada pulsación', async ({ page }) => {
  await open(page, 'm.setMode("lab"); s.setChapter(16); s.set({ teacher: true, teacherTab: "scenario" })');
  const field = page.getByTestId('lab-records');
  const records = () => page.evaluate(() => (window as any).__dvl_etl.store.getState().lab.records);
  const audit = () => page.evaluate(() => (window as any).__dvl_etl.store.getState().audit.length);
  const before = await audit();
  await field.fill('');
  expect(await records()).toBe(24);
  await field.pressSequentially('500');
  expect(await records()).toBe(24);
  expect(await audit()).toBe(before);
  await field.press('Enter');
  expect(await records()).toBe(500);
  expect(await audit()).toBe(before + 1);
  // Un valor vacío o no numérico no se aplica: el campo vuelve al valor vigente.
  await field.fill('');
  await field.blur();
  await expect(field).toHaveValue('500');
});

test('FE-04 · en 1280×720 los carriles se resumen cuando la vista no es Operación', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await open(page, 's.setChapter(10); s.setVariant("append"); p.seek(17)');
  await expect(page.getByTestId('lanes')).toHaveAttribute('data-mini', 'true');
  await expect(page.getByTestId('tally-etl')).toBeVisible();
  await expect(page.locator('.lane .node').first()).toBeHidden();
  const tall = (await page.locator('.lens-body').boundingBox())?.height ?? 0;
  await page.getByTestId('lens-flow').click();
  await expect(page.getByTestId('lanes')).toHaveAttribute('data-mini', 'false');
  await expect(page.locator('.lane .node').first()).toBeVisible();
  const short = (await page.locator('.lens-body').boundingBox())?.height ?? 0;
  expect(tall).toBeGreaterThan(short + 120);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await run(page, 's.set({ lens: "load" })');
  await expect(page.getByTestId('lanes')).toHaveAttribute('data-mini', 'false');
});

test('FE-08 · la vista JOIN arranca con el tipo de JOIN que usa el pipeline', async ({ page }) => {
  await open(page, 'm.setMode("lab"); s.setChapter(8); s.setVariant("dup-naive"); p.seek(11)');
  const mode = await page.evaluate(() => (window as any).__dvl_etl.store.getState().scenario.options.joinMode);
  const type = await page.evaluate(() => (window as any).__dvl_etl.store.getState().joinType);
  expect(type).toBe(mode === 'left' ? 'left' : 'inner');
  await expect(page.getByTestId('join-result')).toContainText(`Resultado del ${type.toUpperCase()} JOIN`);
});

test('QA-01 · con la salida bloqueada, el reintento de carga no publica nada', async ({ page }) => {
  await open(page, 'm.setMode("lab"); s.setChapter(8); s.setOption({ joinMode: "inner", outputGate: true, failure: { stage: "load", atomic: true, retry: true } }); p.seek(p.getSnapshot().max)');
  await expect(page.getByTestId('target-etl')).toHaveText('0 filas');
  await expect(page.getByTestId('target-elt')).toHaveText('0 filas');
  await expect(page.getByTestId('halted-elt')).toContainText('Publicación bloqueada');
});
