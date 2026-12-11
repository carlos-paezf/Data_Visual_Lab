import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { saveShot, settleAnimations } from './helpers';

/**
 * Data Quality & Integrity (Incremento B): recorrido de las siete reglas, granularidad por celda, referencia caída,
 * matriz (selección, filtro, inspector), teclado, evaluación, aislamiento entre simuladores, maquetación y accesibilidad.
 */
const SIM = '/#/sim/data-quality';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const RULES = ['CMP-01', 'VAL-01', 'UNQ-01', 'INT-01', 'ACC-01', 'TIM-01', 'CON-01'];

async function open(page: Page, setup = '') {
  await page.goto(SIM);
  await page.locator('.app[data-module="data-quality"][data-ready="true"]').waitFor();
  if (setup) await run(page, setup);
}
/** Ejecuta código contra el almacén (`s`), la reproducción (`p`) y los modos (`m`) del módulo, solo en desarrollo. */
const run = async (page: Page, code: string) => {
  await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_dq; const s = store.getState(); ${code}; })()`);
  await page.waitForTimeout(120);
};
const position = (page: Page) => page.evaluate(() => (window as unknown as { __dvl_dq: { playback: { getSnapshot(): { position: number } } } }).__dvl_dq.playback.getSnapshot().position);
const cell = (page: Page, record: string, rule: string) => page.locator(`[data-testid="matrix"] button.cell-btn[data-record="${record}"][data-rule="${rule}"]`);

test('recorrido de las siete reglas paso a paso, con las cifras finales del escenario base', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await open(page, 's.setChapter(1); p.seek(0)');
  await expect(page.getByTestId('band-idle')).toBeVisible();
  await expect(page.getByTestId('sim-time')).toHaveText('Regla 0 de 7');
  // Antes de empezar, todas las celdas están sin evaluar y hay diez registros.
  await expect(page.locator('[data-testid="matrix"] button.cell-btn[data-state="NOT_EVALUATED"]')).toHaveCount(70);
  const next = page.getByRole('button', { name: 'Siguiente regla' });
  const incidentsAfter = [1, 2, 3, 4, 5, 6, 7];
  for (let k = 0; k < 7; k++) {
    await next.click();
    await expect(page.getByTestId('sim-time')).toHaveText(`Regla ${k + 1} de 7`);
    await expect(page.locator('[data-field="regla"]')).toContainText(RULES[k]);
    // Las celdas recién evaluadas son exactamente la columna de la regla en curso.
    await expect(page.locator('button.cell-btn[data-fresh="true"]')).toHaveCount(10);
    await expect(page.locator(`button.cell-btn[data-fresh="true"][data-rule="${RULES[k]}"]`)).toHaveCount(10);
    await expect(page.locator('[data-field="impacto"]')).toContainText(`incidencias: ${k === 0 ? 0 : incidentsAfter[k - 1]} → ${incidentsAfter[k]}`);
  }
  await expect(next).toBeDisabled();
  await expect(page.getByTestId('status')).toContainText('FIN');
  await expect(page.locator('.code-line.active').first()).toContainText('falla');
  // Estados de la matriz: 7 incidencias, 5 celdas desconocidas de ACC-01 y 1 de CON-01.
  await expect(page.locator('[data-testid="matrix"] button.cell-btn[data-state="FAIL"]')).toHaveCount(7);
  await expect(page.locator('[data-testid="matrix"] button.cell-btn[data-state="UNKNOWN"]')).toHaveCount(6);
  await page.getByTestId('view-indicators').click();
  const want: Record<string, [string, string, string]> = {
    'CMP-01': ['9 / 10', '90 %', '100 %'], 'VAL-01': ['9 / 10', '90 %', '100 %'], 'UNQ-01': ['9 / 10', '90 %', '100 %'], 'INT-01': ['9 / 10', '90 %', '100 %'],
    'ACC-01': ['4 / 5', '80 %', '50 %'], 'TIM-01': ['9 / 10', '90 %', '100 %'], 'CON-01': ['8 / 9', '88,89 %', '90 %'],
  };
  for (const [rule, [ratio, value, coverage]] of Object.entries(want)) {
    await expect(page.getByTestId(`ind-ratio-${rule}`)).toHaveText(ratio);
    await expect(page.getByTestId(`ind-value-${rule}`)).toContainText(value);
    await expect(page.getByTestId(`ind-coverage-${rule}`)).toHaveText(coverage);
  }
  await expect(page.getByTestId('sum-records')).toHaveText('10');
  await expect(page.getByTestId('sum-incidents')).toHaveText('7');
  await expect(page.getByTestId('sum-affected')).toContainText('6');
  await expect(page.getByTestId('sum-affected')).toContainText('60 %');
  await expect(page.getByTestId('sum-clean')).toHaveText('4');
  // Unidades separadas: un grupo, dos registros en grupos duplicados y un excedente.
  await expect(page.getByTestId('sum-groups')).toHaveText('1');
  await expect(page.getByTestId('sum-ingroups')).toHaveText('2');
  await expect(page.getByTestId('sum-excess')).toHaveText('1');
  expect(errors).toEqual([]);
});

test('el código sigue a la regla en curso (Pandas y SQL) y el historial es navegable', async ({ page }) => {
  await open(page, 's.setChapter(1); s.set({ showSide: true, sideTab: "code" }); p.seek(3)');
  const active = page.locator('.code-line.active');
  await expect(active).toHaveCount(3);
  await expect(active.nth(0)).toContainText('duplicated');
  await expect(active.nth(1)).toContainText('row_number');
  await expect(active.nth(2)).toContainText('unq01');
  await expect(page.locator('.editor .kind').nth(0)).toHaveText('Python · pandas');
  await expect(page.locator('.editor .kind').nth(1)).toHaveText('SQL · PostgreSQL');
  await expect(page.locator('.editor .kind').nth(2)).toHaveText('Python · Pandera');
  await expect(page.locator('.editor-foot').first()).toContainText('Ilustrativo');
  await page.getByTestId('side-explain').click();
  await expect(page.getByTestId('explain')).toContainText('UNQ-01');
  await page.getByTestId('side-history').click();
  await expect(page.locator('.log-row')).toHaveCount(3);
  await page.locator('.log-row').nth(1).click();
  await expect(page.getByTestId('sim-time')).toHaveText('Regla 2 de 7');
});

test('granularidad por celda: 70 pasos, una celda por paso y el indicador parcial', async ({ page }) => {
  await open(page, 's.setChapter(1); p.seek(0)');
  await page.locator('#chapter-select').selectOption('10');
  await expect(page.locator('#variant-select')).toHaveValue('by-rule');
  await page.locator('#variant-select').selectOption('by-cell');
  await expect(page.getByTestId('sim-time')).toHaveText('Celda 0 de 70');
  const next = page.getByRole('button', { name: 'Siguiente celda' });
  for (let i = 0; i < 3; i++) await next.click();
  await expect(page.getByTestId('sim-time')).toHaveText('Celda 3 de 70');
  await expect(page.locator('[data-field="regla"]')).toContainText('CMP-01');
  await expect(page.locator('[data-field="entrada"]')).toContainText('registro R03');
  await expect(page.locator('[data-field="resultado"]')).toContainText('FALLA');
  await expect(page.locator('[data-field="impacto"]')).toContainText('2/2 (100 %) → 2/3 (66,67 %)');
  // Solo la celda inspeccionada está marcada y el resto de la columna sigue sin evaluar.
  await expect(page.locator('button.cell-btn[data-fresh="true"]')).toHaveCount(1);
  await expect(cell(page, 'R03', 'CMP-01')).toHaveAttribute('data-fresh', 'true');
  await expect(cell(page, 'R04', 'CMP-01')).toHaveAttribute('data-state', 'NOT_EVALUATED');
  await run(page, 'p.seek(24)');
  await expect(page.locator('[data-field="entrada"]')).toContainText('registro R04');
  await expect(page.locator('[data-field="evidencia"]')).toContainText('Duplicado excedente de R02');
  await run(page, 'p.seek(70)');
  await expect(page.getByTestId('status')).toContainText('FIN');
  await expect(page.locator('[data-testid="matrix"] button.cell-btn[data-state="FAIL"]')).toHaveCount(7);
});

test('referencia caída: ACC-01 da ERROR en todas sus celdas, sin incidencias y sin indicador calculable', async ({ page }) => {
  await open(page, 's.setChapter(10)');
  await page.locator('#variant-select').selectOption('fallen-ref');
  // Abre justo después de ACC-01.
  expect(await position(page)).toBe(5);
  await expect(page.locator('[data-testid="matrix"] button.cell-btn[data-rule="ACC-01"][data-state="ERROR"]')).toHaveCount(10);
  await expect(page.locator('[data-testid="matrix"] button.cell-btn[data-state="FAIL"][data-rule="ACC-01"]')).toHaveCount(0);
  await expect(page.locator('[data-field="resultado"]')).toContainText('10');
  await expect(page.locator('[data-field="evidencia"]')).toContainText('facturacion');
  await page.locator('[data-testid="incident-list"] summary').click();
  await expect(page.getByTestId('incident-list')).not.toContainText('ACC-01');
  await page.getByTestId('view-indicators').click();
  await expect(page.getByTestId('ind-value-ACC-01')).toContainText('no calculable');
  await expect(page.getByTestId('ind-coverage-ACC-01')).toHaveText('0 %');
  await expect(page.getByTestId('sum-incidents')).toHaveText('4');
  await page.getByTestId('view-table').click();
  await expect(page.getByTestId('table-missing')).toBeVisible();
  await expect(page.getByTestId('table-facturacion')).toBeDisabled();
});

test('matriz: selección de celda, fila y regla, filtro, agrupación y registros con varias incidencias', async ({ page }) => {
  await open(page, 's.setChapter(1); p.seek(7)');
  // Leyenda con los seis estados.
  await expect(page.getByTestId('legend').locator('li')).toHaveCount(6);
  // Nombre accesible de cada celda.
  await expect(cell(page, 'R03', 'CMP-01')).toHaveAttribute('aria-label', 'R03, CMP-01: falla');
  await expect(cell(page, 'R05', 'CON-01')).toHaveAttribute('aria-label', 'R05, CON-01: desconocido');
  // Celda → inspector del registro con la evidencia.
  await cell(page, 'R04', 'UNQ-01').click();
  const inspector = page.getByRole('region', { name: 'Inspector del registro R04' });
  await expect(inspector).toBeVisible();
  await expect(page.getByTestId('cell-detail')).toContainText('Duplicado excedente de R02');
  await expect(page.getByTestId('record-values')).toContainText('luis.mejia@example.invalid');
  await expect(page.getByTestId('record-results').locator('tbody tr')).toHaveCount(7);
  await expect(page.getByTestId('record-incidents')).toContainText('Incidencias (1)');
  await expect(cell(page, 'R04', 'UNQ-01')).toHaveAttribute('aria-pressed', 'true');
  // Elegir otra regla en el inspector mueve la selección de celda.
  await page.getByTestId('record-results').getByRole('button', { name: /R04, INT-01/ }).click();
  await expect(cell(page, 'R04', 'INT-01')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(inspector).toHaveCount(0);
  // Fila → inspector del registro; columna → inspector de la regla.
  await page.getByTestId('row-R03').click();
  await expect(page.getByRole('region', { name: 'Inspector del registro R03' })).toBeVisible();
  await expect(page.getByTestId('record-incidents')).toContainText('Incidencias (2)');
  await page.getByTestId('col-ACC-01').click();
  await expect(page.getByRole('region', { name: 'Inspector de la regla ACC-01' })).toContainText('Estados en este paso');
  await page.keyboard.press('Escape');
  // Filtro solo incidencias: seis registros afectados.
  await page.getByTestId('matrix-filter').selectOption('incidents');
  await expect(page.locator('[data-testid="matrix"] tbody tr[data-record]')).toHaveCount(6);
  await expect(page.getByTestId('matrix-notice')).toContainText('6 de 10');
  await page.getByTestId('matrix-filter').selectOption('ERROR');
  await expect(page.locator('[data-testid="matrix"] tbody tr[data-record]')).toHaveCount(0);
  await page.getByTestId('matrix-filter').selectOption('all');
  await expect(page.locator('[data-testid="matrix"] tbody tr[data-record]')).toHaveCount(10);
  // Agrupar columnas por dimensión.
  await page.getByTestId('matrix-group').check();
  await expect(page.locator('[data-testid="matrix"] thead .dims th')).toHaveCount(7);
  await page.getByTestId('matrix-group').uncheck();
  // Resaltar registros con varias incidencias: solo R03.
  await page.getByTestId('matrix-multi').check();
  await expect(page.locator('[data-testid="matrix"] tr.multi')).toHaveCount(1);
  await expect(page.locator('[data-testid="matrix"] tr.multi')).toHaveAttribute('data-record', 'R03');
  // Alternativa textual de las incidencias.
  await page.locator('[data-testid="incident-list"] summary').click();
  await expect(page.getByTestId('incident-list').locator('li')).toHaveCount(7);
});

test('vistas: tabla paginada de las tres fuentes y catálogo de reglas', async ({ page }) => {
  await open(page, 's.setChapter(1); p.seek(7)');
  await page.getByTestId('view-table').click();
  await expect(page.getByTestId('table-count')).toHaveText('Filas 1–10 de 10');
  await expect(page.getByTestId('grid')).toContainText('luis.mejia@example.invalid');
  await expect(page.getByTestId('grid').locator('td.null').first()).toBeVisible();
  await page.getByTestId('table-clientes').click();
  await expect(page.getByTestId('table-count')).toHaveText('Filas 1–8 de 8');
  await expect(page.getByTestId('grid')).toContainText('Carmen Ortiz');
  await page.getByTestId('table-facturacion').click();
  await expect(page.getByTestId('table-count')).toHaveText('Filas 1–5 de 5');
  await expect(page.getByTestId('grid')).toContainText('F-505');
  await page.getByTestId('table-ventas').click();
  await page.getByTestId('trow-R06').click();
  await expect(page.getByRole('region', { name: 'Inspector del registro R06' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByTestId('view-rules').click();
  const card = page.getByTestId('rule-UNQ-01');
  for (const field of ['Dimensión', 'Tabla · columnas', 'Condición', 'Ámbito', 'Severidad', 'Bloqueante', 'Referencia', 'Umbral', 'Política de tratamiento', 'Responsable', 'Versión']) await expect(card).toContainText(field);
  await expect(card).toContainText('grupo de registros');
  await expect(page.getByTestId('rule-FMT-01')).toBeVisible();
});

test('teclado: la matriz se recorre con flechas sin mover la reproducción, y las pestañas con flechas', async ({ page }) => {
  await open(page, 's.setChapter(1); p.seek(3); s.set({ showSide: false })');
  const first = page.locator('[data-testid="matrix"] button.cell-btn[tabindex="0"]');
  await expect(first).toHaveCount(1);
  await first.focus();
  expect(await first.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator(':focus')).toHaveAttribute('data-rule', 'VAL-01');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator(':focus')).toHaveAttribute('data-record', 'R02');
  await page.keyboard.press('End');
  await expect(page.locator(':focus')).toHaveAttribute('data-rule', 'CON-01');
  await page.keyboard.press('Home');
  await expect(page.locator(':focus')).toHaveAttribute('data-rule', 'CMP-01');
  // Las flechas son de la cuadrícula: la reproducción no se movió.
  expect(await position(page)).toBe(3);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: 'Inspector del registro R02' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: /Inspector del registro/ })).toHaveCount(0);
  // Fuera de la cuadrícula, las flechas siguen siendo del transporte.
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ArrowRight');
  expect(await position(page)).toBe(4);
  // Pestañas de vista con flechas.
  await page.getByTestId('view-matrix').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('view-table')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(page.getByTestId('view-rules')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(page.getByTestId('view-matrix')).toHaveAttribute('aria-selected', 'true');
});

test('reproducción automática, pausa, retroceso, salto y reinicio', async ({ page }) => {
  await open(page, 's.setChapter(1); p.seek(0); p.setSpeed(2)');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('status')).toContainText('REPRODUCIENDO');
  await expect.poll(() => position(page)).toBeGreaterThanOrEqual(2);
  await page.keyboard.press('Space');
  const at = await position(page);
  await page.waitForTimeout(900);
  expect(await position(page)).toBe(at);
  await page.keyboard.press('ArrowLeft');
  expect(await position(page)).toBe(at - 1);
  await page.keyboard.press('r');
  expect(await position(page)).toBe(0);
  await expect(page.getByTestId('band-idle')).toBeVisible();
  await run(page, 'p.seek(5); p.play()');
  await expect(page.getByTestId('status')).toContainText('FIN', { timeout: 8000 });
});

test('maquetación: en 1280×720 la banda se resume en una línea y en 1920×1080 muestra los diez campos', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await open(page, 's.setChapter(1); p.seek(4)');
  await expect(page.getByTestId('band-compact')).toBeVisible();
  await expect(page.locator('[data-field]')).toHaveCount(0);
  await expect(page.getByTestId('band-compact')).toContainText('INT-01');
  const box = await page.getByTestId('band-compact').boundingBox();
  expect(box!.height).toBeLessThan(40);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForTimeout(250);
  await expect(page.getByTestId('band-compact')).toHaveCount(0);
  await expect(page.locator('[data-testid="band"] [data-field]')).toHaveCount(10);
});

for (const [width, height] of [[1280, 720], [1920, 1080]] as const) {
  test(`sin desplazamiento horizontal ni texto bajo 10,5 px en ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, 's.setChapter(1); p.seek(7)');
    for (const view of ['matrix', 'table', 'indicators', 'rules']) {
      await run(page, `s.set({ view: "${view}" })`);
      const overflow = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth - window.innerWidth, app: (document.querySelector('.app') as HTMLElement).scrollWidth - (document.querySelector('.app') as HTMLElement).clientWidth }));
      expect(overflow.doc, view).toBeLessThanOrEqual(0);
      expect(overflow.app, view).toBeLessThanOrEqual(0);
      const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.dq *')].filter((el) => el.childNodes.length && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())
        && parseFloat(getComputedStyle(el).fontSize) < 10.5 && el.offsetParent !== null).map((el) => `${el.className}:${getComputedStyle(el).fontSize}`));
      expect(small, view).toEqual([]);
    }
  });
}

test('movimiento reducido: sin animaciones y mismo resultado', async ({ page }) => {
  await open(page, 's.setChapter(1); s.set({ motion: "reduced" }); p.seek(2)');
  await expect(page.locator('.app')).toHaveClass(/reduced/);
  const fresh = page.locator('button.cell-btn[data-fresh="true"]').first();
  expect(await fresh.evaluate((el) => getComputedStyle(el).animationDuration)).toBe('0s');
  // La marca de las celdas recién evaluadas se conserva sin animación.
  await expect(page.locator('button.cell-btn[data-fresh="true"]')).toHaveCount(10);
  await run(page, 's.set({ motion: "auto" })');
  expect(await page.locator('button.cell-btn[data-fresh="true"]').first().evaluate((el) => getComputedStyle(el).animationName)).toBe('dq-reveal');
});

test('evaluación: explicación, tratamiento, indicadores y resumen ocultos hasta que el docente autoriza', async ({ page }) => {
  await open(page, 's.setChapter(1); p.seek(7); s.set({ question: { id: "q-dq-denominador", revealed: true } })');
  await expect(page.getByTestId('question')).toBeVisible();
  await page.getByTestId('mode-evaluation').click();
  await page.getByTestId('eval-dialog').waitFor();
  await page.getByTestId('eval-code').fill('clave-9');
  await page.getByTestId('eval-confirm').click();
  // Al cambiar de modo se retira la pregunta proyectada.
  await expect(page.getByTestId('question')).toHaveCount(0);
  await expect(page.getByTestId('objective-hidden')).toBeVisible();
  await expect(page.getByTestId('toggle-teacher')).toHaveCount(0);
  // Banda: se conservan los datos y la regla; se omiten evidencia, impacto, explicación y tratamiento.
  for (const f of ['entrada', 'regla', 'condicion', 'observado', 'resultado', 'codigo']) await expect(page.locator(`[data-field="${f}"]`)).toHaveCount(1);
  for (const f of ['evidencia', 'impacto', 'explicacion', 'tratamiento']) await expect(page.locator(`[data-field="${f}"]`)).toHaveCount(0);
  await expect(page.getByTestId('announcer')).not.toContainText('cumplen');
  // La matriz conserva los estados (son datos); el resaltado de varias incidencias no se ofrece.
  await expect(cell(page, 'R03', 'CMP-01')).toHaveAttribute('aria-label', 'R03, CMP-01: falla');
  await expect(page.getByTestId('matrix-multi')).toHaveCount(0);
  await cell(page, 'R04', 'UNQ-01').click();
  await expect(page.getByTestId('record-values')).toContainText('luis.mejia@example.invalid');
  await expect(page.getByTestId('record-results')).toContainText('falla');
  await expect(page.getByTestId('record-incidents')).toHaveCount(0);
  await expect(page.getByTestId('cell-detail')).not.toContainText('Duplicado excedente');
  await page.keyboard.press('Escape');
  // Panel lateral sin explicación y sin el recuento de incidencias.
  await expect(page.getByTestId('side-explain')).toHaveCount(0);
  await expect(page.locator('.vars').first()).not.toContainText('incidencias');
  await expect(page.locator('.vars').nth(1)).not.toContainText('incidencias');
  // Indicadores y resumen.
  await page.getByTestId('view-indicators').click();
  await expect(page.getByTestId('indicators-locked')).toBeVisible();
  await expect(page.locator('[data-testid^="ind-value-"]')).toHaveCount(0);
  await expect(page.getByTestId('summary')).toHaveCount(0);
  await run(page, 's.set({ showMetrics: true })');
  await expect(page.getByTestId('metrics')).toContainText('se ocultan durante la evaluación');
  await expect(page.getByTestId('metric-incidents')).toHaveCount(0);
  await page.getByTestId('view-rules').click();
  await expect(page.getByTestId('rule-UNQ-01')).not.toContainText('Política de tratamiento');
  // Ningún title ni aria-label delata una respuesta.
  const labels = await page.evaluate(() => [...document.querySelectorAll('[title], [aria-label]')].map((el) => `${el.getAttribute('title') ?? ''} ${el.getAttribute('aria-label') ?? ''}`).join(' | '));
  expect(labels).not.toMatch(/excedente|alcanza el umbral|tratamiento|cuarentena|evidencia|superviviente/i);
  // Preguntas del banco: la respuesta no se puede revelar.
  await page.getByTestId('eval-questions').click();
  await page.getByTestId('eval-question-q-dq-bloqueantes').click();
  await expect(page.getByTestId('answer-locked')).toBeVisible();
  await expect(page.getByTestId('reveal')).toHaveCount(0);
  expect(await page.content()).not.toContain('Una regla bloqueante incumplida impide la declaración');
  // Recargar conserva el candado; la clave de sesión es propia del módulo.
  await page.reload();
  await page.locator('.app[data-ready="true"]').waitFor();
  await expect(page.getByTestId('objective-hidden')).toBeVisible();
  expect(await page.evaluate(() => Object.keys(sessionStorage))).toEqual(['dvl:data-quality:eval']);
});

/** Cadenas que adelantan una respuesta: no deben estar en el DOM (texto, `sr-only`, `title`, `aria-label`) con el candado. */
const LOCK_LEAKS = [
  /Tratamiento:/, /Etapa pendiente/, /aprueba Negocio/, /\bMotivo\b/, /el FAIL técnico se mantiene/i,
  /hipótesis/i, /¿se multiplicaron/, /¿igual a count/, /Posible origen/, /cuadra por compensación/, /Migración del 15/, /Reasignar presupuesto/,
  /VP \d+ · FP/, /Enmascaradas \d/, /manifiesto de anomal/i, /(#|--)[^\n|]*(NOT_APPLICABLE|UNKNOWN)/, /da UNKNOWN/, /se omiten por brevedad/i, /(#|--) *(excedentes|superviviente)/i,
  /fuente: Migración/i, /R03 · Cuarentena/, /Tratado · [\d.]+ \/ [\d.]+/, /Anomalías solapadas/,
];

for (const chapter of Array.from({ length: 16 }, (_, i) => i + 1)) {
  test(`candado: el capítulo ${chapter} no adelanta respuestas en ningún paso (texto, sr-only, title y aria-label)`, async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, `s.setChapter(${chapter}); m.setMode("evaluation", "abc")`);
    const snap = await page.evaluate(() => (window as unknown as { __dvl_dq: { playback: { getSnapshot(): { steps?: number; total?: number } } } }).__dvl_dq.playback.getSnapshot());
    const total = Number(snap.steps ?? snap.total ?? 7);
    const seen: string[] = [];
    for (let at = 0; at <= total; at += Math.max(1, Math.floor(total / 12))) {
      await run(page, `p.seek(${at})`);
      seen.push(`[at=${at}] ` + await page.evaluate(() => {
        const out: string[] = [document.body.innerText];
        for (const el of document.body.querySelectorAll('*')) {
          if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
          if (el.classList.contains('sr-only')) out.push(el.textContent ?? '');
          out.push(el.getAttribute('title') ?? '', el.getAttribute('aria-label') ?? '', el.getAttribute('data-state') ?? '');
        }
        return out.join(' | ');
      }));
    }
    const hits = seen.flatMap((text) => LOCK_LEAKS.map((re) => {
      const m = re.exec(text);
      return m ? `${text.slice(0, 7)} ${re}: …${text.slice(Math.max(0, m.index - 50), m.index + 60).replace(/\s+/g, ' ')}…` : '';
    }).filter(Boolean));
    expect(hits, `capítulo ${chapter}`).toEqual([]);
  });
}

test('presentación a 1920×1080: la banda muestra solo lo esencial y un solo listado; exploración lo muestra todo', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await open(page, 's.setChapter(1); p.seek(5); m.setMode("presentation")');
  const visible = await page.locator('[data-testid="band"] .band-grid > div').evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => e.getAttribute('data-field')));
  expect(visible).toEqual(['entrada', 'regla', 'observado', 'resultado', 'explicacion']);
  expect(await page.locator('.editors .editor:visible').count()).toBe(1);
  await run(page, 'm.setMode("exploration")');
  await expect(page.locator('[data-testid="band"] [data-field="condicion"]')).toBeVisible();
  expect(await page.locator('.editors .editor:visible').count()).toBe(3);
});

/** Texto visible, `sr-only`, `title` y `aria-label` de una región (o de todo el documento). */
const textOf = (page: Page, selector: string) => page.evaluate((sel) => {
  const root = document.querySelector(sel) ?? document.body;
  const out: string[] = [(root as HTMLElement).innerText];
  for (const el of root.querySelectorAll('*')) out.push(el.classList.contains('sr-only') ? el.textContent ?? '' : '', el.getAttribute('title') ?? '', el.getAttribute('aria-label') ?? '');
  return out.join(' | ');
}, selector);

test('evidencia frente a respuesta · cap. 12: la tabla del síntoma permanece visible con el candado y en exploración', async ({ page }) => {
  await open(page, 's.setChapter(12); p.seek(3); m.setMode("evaluation")');
  const table = page.getByTestId('cause-numbers');
  for (const n of ['745.000', '685.000', '280.000', '160.000']) await expect(table).toContainText(n);
  expect(await textOf(page, '[data-testid="cause-view"]')).not.toMatch(/causa raíz|compensación|hipótesis/i);
  await run(page, 'm.setMode("exploration")');
  await expect(page.getByTestId('cause-numbers')).toContainText('745.000');
});

test('evidencia frente a respuesta · cap. 14: el rótulo de la variante es neutro con el candado y completo en exploración', async ({ page }) => {
  await open(page, 's.setChapter(14); s.setVariant("leakage"); p.seek(4); m.setMode("evaluation")');
  await expect(page.getByTestId('band')).toBeVisible();
  const regions = ['[data-testid="band"]', '.timeline', '[data-testid="ml-view"]', '.side-panel'];
  for (const sel of regions) {
    if (await page.locator(sel).count()) expect(await textOf(page, sel), sel).not.toMatch(/Variante experimental/);
  }
  await expect(page.getByTestId('band')).toContainText('Cuarta tubería');
  await page.getByTestId('side-history').click();
  await expect(page.locator('.side-panel')).toContainText('Cuarta tubería');
  expect(await textOf(page, '.side-panel')).not.toMatch(/Variante experimental/);
  expect(await textOf(page, '[data-testid="sim-time"]')).not.toMatch(/Variante experimental/);
  await run(page, 'm.setMode("exploration")');
  await expect(page.getByTestId('band')).toContainText('Variante experimental');
});

for (const [w, h] of [[1280, 720], [1920, 1080]] as const) {
  test(`D-5 · la bitácora del cap. 13 no parte identificadores ni fechas tras el guion (${w}×${h})`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await open(page, 's.setChapter(13); s.setVariant("responsible"); p.seek(99)');
    const cells = page.locator('[data-testid="rem-log"] .nobr');
    expect(await cells.count()).toBeGreaterThan(0);
    const lines = await cells.evaluateAll((els) => els.map((el) => { const r = document.createRange(); r.selectNodeContents(el); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; }));
    expect(lines.every((n) => n === 1), JSON.stringify(lines)).toBe(true);
  });
}

test('candado · el `value` de las opciones de variante no expone los ids y la selección sigue funcionando', async ({ page }) => {
  await open(page, 's.setChapter(14); m.setMode("evaluation")');
  const values = await page.locator('#variant-select option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  expect(values).toEqual(values.map((_, i) => String(i)));
  expect(values.join(' ')).not.toMatch(/leakage|clean|heavy|default/);
  await page.locator('#variant-select').selectOption('2');
  const chosen = await page.evaluate(() => (window as unknown as { __dvl_dq: { store: { getState(): { variantId: string } } } }).__dvl_dq.store.getState().variantId);
  await page.locator('#variant-select').selectOption('0');
  const first = await page.evaluate(() => (window as unknown as { __dvl_dq: { store: { getState(): { variantId: string } } } }).__dvl_dq.store.getState().variantId);
  expect(chosen).not.toBe(first);
  await expect(page.locator('#variant-select')).toHaveValue('0');
  await run(page, 'm.setMode("exploration")');
  await expect(page.locator('#variant-select')).toHaveValue(first);
});

test('evidencia frente a respuesta · cap. 13: quién actúa permanece visible y el aprobador se oculta con el candado', async ({ page }) => {
  await open(page, 's.setChapter(13); p.seek(5); m.setMode("evaluation")');
  const band = page.getByTestId('band');
  await expect(band.locator('[data-field="actor"]')).toBeVisible();
  await expect(band.locator('[data-field="aprobador"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="rem-row-5"] td').nth(2)).not.toHaveText('');
  expect(await textOf(page, '[data-testid="band"]')).not.toMatch(/Aprueba/);
  await run(page, 'm.setMode("exploration")');
  await expect(band.locator('[data-field="aprobador"]')).toBeVisible();
  await expect(band.locator('[data-field="actor"]')).toBeVisible();
});

test('docente: las preguntas se proyectan sin respuesta y se revelan con el botón', async ({ page }) => {
  await open(page, 's.setChapter(1); p.seek(7); s.set({ teacher: true, showSide: false, teacherTab: "questions" })');
  await expect(page.getByRole('complementary', { name: 'Panel del docente' })).toBeVisible();
  await expect(page.locator('.q-card')).toHaveCount(3);
  await page.getByTestId('ask-q-dq-incidencias-afectados').click();
  await expect(page.getByTestId('question')).toBeVisible();
  await expect(page.getByTestId('answer')).toHaveCount(0);
  await page.getByTestId('reveal').click();
  await expect(page.getByTestId('answer')).toContainText('7 incidencias');
  await expect(page.getByTestId('answer')).toContainText('R01, R02, R09 y R10');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.getByTestId('question')).toHaveCount(0);
  await page.getByTestId('tab-notes').click();
  await expect(page.locator('#drawer-panel')).toContainText('Guion sugerido');
});

test('aislamiento: la evaluación y el estado de Data Quality no afectan al otro simulador', async ({ page }) => {
  await open(page, 's.setChapter(10); s.setVariant("by-cell"); p.seek(24); m.setMode("evaluation", "abc")');
  await page.goto('/#/sim/etl-vs-elt');
  await page.locator('.app[data-module="etl-vs-elt"][data-ready="true"]').waitFor();
  await expect(page.locator('.app')).toHaveAttribute('data-mode', 'exploration');
  await expect(page.getByTestId('objective-hidden')).toHaveCount(0);
  await page.evaluate(() => { const e = (window as unknown as { __dvl_etl: { store: { getState(): { setChapter(n: number): void } }; playback: { seek(n: number): void } } }).__dvl_etl; e.store.getState().setChapter(2); e.playback.seek(5); });
  await page.goto(SIM);
  await page.locator('.app[data-module="data-quality"][data-ready="true"]').waitFor();
  await expect(page.locator('.app')).toHaveAttribute('data-mode', 'evaluation');
  // La evaluación sobrevive a la navegación; la posición y el capítulo se reinician con el módulo (no hay estado compartido).
  expect(await page.evaluate(() => Object.keys(sessionStorage).sort())).toEqual(['dvl:data-quality:eval']);
  await page.goBack();
  await page.locator('.app[data-module="etl-vs-elt"][data-ready="true"]').waitFor();
  await expect(page.locator('.app')).toHaveAttribute('data-mode', 'exploration');
});

test('la biblioteca abre el simulador y la ruta carga con el término del módulo', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('open-data-quality').click();
  await expect(page).toHaveURL(/#\/sim\/data-quality$/);
  await page.locator('.app[data-module="data-quality"][data-ready="true"]').waitFor();
  await expect(page.getByRole('heading', { level: 1, name: /Data Quality & Integrity/ })).toBeAttached();
  await expect(page.locator('#chapter-select')).toHaveValue('1');
  await expect(page.locator('#chapter-select option')).toHaveCount(16);
});

test('capítulo 2: el perfil de la columna amount marca −45.000 como atípico y 150.000 no', async ({ page }) => {
  await open(page, 's.setChapter(2); p.seek(0)');
  await expect(page.getByTestId('band-idle')).toBeVisible();
  await expect(page.locator('[data-testid^="view-"]')).toHaveCount(2);
  const next = page.getByRole('button', { name: 'Siguiente columna' });
  for (let i = 0; i < 6; i++) await next.click();
  await expect(page.getByTestId('sim-time')).toHaveText('Columna 6 de 11');
  await expect(page.getByTestId('profile-title')).toContainText('amount');
  await expect(page.getByTestId('profile-q1')).toHaveText('62.500');
  await expect(page.getByTestId('profile-q3')).toHaveText('117.500');
  await expect(page.getByTestId('profile-iqr')).toHaveText('55.000');
  await expect(page.getByTestId('profile-outliers')).toContainText('45.000');
  await expect(page.getByTestId('profile-outliers')).not.toContainText('150.000');
  await expect(page.getByTestId('profile-rules')).toContainText('VAL-01');
  await expect(page.getByTestId('profile-rules')).toContainText('ACC-01');
  await expect(page.locator('[data-field]')).toHaveCount(10);
  // Una columna con nulos: el perfil los cuenta; la regla decide si es incidencia.
  await page.getByTestId('profile-col-phone').click();
  await expect(page.getByTestId('profile-nulls')).toHaveText('1');
  await expect(page.getByTestId('profile-rules')).toContainText('Ninguna de las siete reglas');
  await page.getByTestId('view-table').click();
  await expect(page.getByTestId('grid')).toBeVisible();
  // La variante de clientes perfila otra tabla.
  await page.locator('#variant-select').selectOption('customers');
  await expect(page.getByTestId('sim-time')).toHaveText(/Columna \d+ de \d+/);
});

test('capítulos 3 a 8 abren en el punto de su regla y el 8 cambia con el umbral y el instante', async ({ page }) => {
  await open(page, 's.setChapter(3)');
  expect(await position(page)).toBe(8);
  await expect(page.getByTestId('sim-time')).toHaveText('Regla 8 de 8');
  await expect(cell(page, 'R09', 'FMT-02')).toHaveAttribute('data-state', 'NOT_APPLICABLE');
  await expect(cell(page, 'R03', 'CMP-01')).toHaveAttribute('data-state', 'FAIL');
  await run(page, 's.setChapter(6)');
  await expect(page.locator('[data-field="regla"]')).toContainText('UNQ-01');
  await run(page, 's.setChapter(7)');
  await expect(page.locator('[data-field="regla"]')).toContainText('CON-01');
  await run(page, 's.setChapter(8)');
  await expect(page.locator('[data-field="regla"]')).toContainText('TIM-01');
  await expect(cell(page, 'R07', 'TIM-01')).toHaveAttribute('data-state', 'FAIL');
  await page.locator('#variant-select').selectOption('days-30');
  await expect(cell(page, 'R07', 'TIM-01')).toHaveAttribute('data-state', 'PASS');
  await page.locator('#variant-select').selectOption('later');
  await expect(page.locator('[data-testid="matrix"] button.cell-btn[data-rule="TIM-01"][data-state="FAIL"]')).toHaveCount(10);
  await run(page, 's.setChapter(5)');
  await expect(page.getByTestId('ind-ratio-ACC-01')).toHaveText('4 / 5');
  await expect(page.getByTestId('ind-coverage-ACC-01')).toHaveText('50 %');
});

test('capítulo 9: la restricción rechaza, la detección acepta y avisa después', async ({ page }) => {
  await open(page, 's.setChapter(9)');
  await expect(page.getByTestId('integrity-mode')).toContainText('Con restricciones');
  await expect(page.getByTestId('integrity-sales').locator('tbody tr')).toHaveCount(4);
  await page.getByRole('button', { name: 'Siguiente operación' }).click();
  await expect(page.getByTestId('sim-time')).toHaveText('Operación 1 de 6');
  await expect(page.locator('[data-field="resultado"]')).toContainText('RECHAZADA por pk_ventas');
  await expect(page.getByTestId('integrity-sales').locator('tbody tr')).toHaveCount(4);
  await expect(page.locator('[data-field="codigo"]')).toContainText('INSERT INTO ventas');
  await page.locator('#variant-select').selectOption('detection');
  await page.getByRole('button', { name: 'Siguiente operación' }).click();
  await expect(page.locator('[data-field="resultado"]')).toContainText('ACEPTADA');
  await expect(page.getByTestId('integrity-sales').locator('tbody tr')).toHaveCount(5);
  await expect(page.getByTestId('integrity-violations')).toContainText('1 violación detectada');
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Siguiente operación' }).click();
  await expect(page.getByTestId('integrity-violations')).toContainText('6 violaciones detectadas');
  await expect(page.getByTestId('status')).toContainText('FIN');
  await page.locator('#variant-select').selectOption('cascade');
  await run(page, 'p.seek(6)');
  await expect(page.getByTestId('integrity-sales').locator('tbody tr')).toHaveCount(3);
});

test('capítulo 11: índice parcial alto con bloqueantes, propósitos y laboratorio con campos de confirmación diferida', async ({ page }) => {
  await open(page, 's.setChapter(11)');
  await expect(page.getByTestId('index-value')).toHaveText('89,81 %');
  await expect(page.getByTestId('index-status')).toContainText('Parcial');
  await expect(page.getByTestId('index-verdict')).toContainText('no apto');
  await expect(page.getByTestId('index-blocked')).toContainText('ACC-01');
  await expect(page.getByTestId('index-term-accuracy')).toContainText('cobertura insuficiente');
  await expect(page.getByTestId('purpose-finance')).toContainText('no apto');
  await expect(page.getByTestId('purpose-segmentation')).toContainText('apto');
  await expect(page.getByTestId('purpose-segmentation')).not.toContainText('no apto');
  await expect(page.getByTestId('index-lab')).toHaveCount(0);
  // Laboratorio: pesos acotados, borrador sin confirmar y política.
  await run(page, 'm.setMode("lab")');
  await expect(page.getByTestId('index-lab')).toBeVisible();
  const weight = page.getByTestId('lab-weight-validity');
  await weight.fill('500');
  await expect(page.getByTestId('index-value')).toHaveText('89,81 %');
  await weight.press('Enter');
  await expect(weight).toHaveValue('100');
  await expect(page.getByTestId('index-value')).not.toHaveText('89,81 %');
  await weight.fill('');
  await weight.blur();
  await expect(weight).toHaveValue('100');
  await page.getByTestId('lab-missing').selectOption('block');
  await expect(page.getByTestId('index-value')).toHaveText('no calculable');
  await page.getByTestId('lab-missing').selectOption('zero');
  await page.getByTestId('lab-blocking').uncheck();
  await expect(page.getByTestId('index-blocked')).toHaveCount(0);
  // Una variante restablece la configuración.
  await page.locator('#variant-select').selectOption('zero');
  await expect(page.getByTestId('lab-weight-validity')).toHaveValue('1');
});

test('evaluación en los capítulos de perfil, integridad e índice: sin respuestas visibles', async ({ page }) => {
  await open(page, 's.setChapter(9); s.setVariant("detection"); p.seek(3); m.setMode("evaluation")');
  await expect(page.getByTestId('integrity-violations')).toHaveCount(0);
  await expect(page.getByTestId('ops')).toHaveCount(0);
  await expect(page.locator('[data-field="resultado"], [data-field="evidencia"], [data-field="explicacion"]')).toHaveCount(0);
  await expect(page.locator('[data-field="condicion"]')).toHaveCount(0);
  await expect(page.getByTestId('integrity-sales')).not.toContainText('Control posterior');
  await run(page, 's.setChapter(2); p.seek(6)');
  await expect(page.getByTestId('profile-outliers')).toHaveCount(0);
  await expect(page.getByTestId('profile-rules')).toHaveCount(0);
  await expect(page.getByTestId('profile-q1')).toHaveText('62.500');
  await run(page, 's.setChapter(11)');
  await expect(page.getByTestId('index-locked')).toBeVisible();
  await expect(page.getByTestId('index-value')).toHaveCount(0);
  await expect(page.getByTestId('purpose-finance')).toHaveCount(0);
  const text = await page.locator('.dq-stage').innerText();
  expect(text).not.toMatch(/89,81|no apto|Parcial/);
  const labels = await page.evaluate(() => [...document.querySelectorAll('[title], [aria-label]')].map((el) => `${el.getAttribute('title') ?? ''} ${el.getAttribute('aria-label') ?? ''}`).join(' | '));
  expect(labels).not.toMatch(/atípic|rechazad|aceptad|bloqueante|\bapto\b/i);
});

test('capítulo 12: la investigación va del síntoma a la fuente y la migración es solo una hipótesis', async ({ page }) => {
  await open(page, 's.setChapter(12); p.seek(0)');
  await expect(page.getByTestId('cause-city-reported')).toHaveText('280.000');
  await expect(page.getByTestId('cause-city-expected')).toHaveText('160.000');
  await expect(page.getByTestId('cause-total-reported')).toHaveText('745.000');
  await expect(page.getByTestId('cause-total-expected')).toHaveText('685.000');
  await expect(page.getByTestId('cause-empty')).toBeVisible();
  const next = page.getByRole('button', { name: 'Siguiente eslabón' });
  for (let i = 0; i < 4; i++) await next.click();
  await expect(page.getByTestId('sim-time')).toHaveText('Eslabón 4 de 7');
  await expect(page.getByTestId('cause-node-join')).toContainText('causa inmediata');
  await expect(page.getByTestId('cause-node-crm')).toHaveCount(0);
  for (let i = 0; i < 3; i++) await next.click();
  await expect(page.getByTestId('cause-node-crm')).toContainText('causa raíz');
  await expect(page.getByTestId('cause-node-migration')).toContainText('hipótesis');
  await expect(page.getByTestId('cause-edges')).toContainText('CRM sin unicidad en customer_id → JOIN ventas–clientes');
  await expect(page.locator('[data-field]')).toHaveCount(10);
  await page.locator('#variant-select').selectOption('incidents');
  await run(page, 'p.seek(7)');
  await expect(page.getByTestId('cause-traces').locator('tbody tr')).toHaveCount(7);
  await expect(page.getByTestId('cause-traces')).toContainText('Plataforma digital');
});

test('capítulo 13: plan responsable con la excepción que mantiene FAIL, procedencia y dimensiones que empeoran', async ({ page }) => {
  await open(page, 's.setChapter(13); p.seek(0)');
  await expect(page.getByTestId('rem-empty')).toBeVisible();
  await run(page, 'p.seek(5)');
  await expect(page.getByTestId('rem-row-5')).toContainText('Excepción autorizada');
  await expect(page.getByTestId('rem-row-5')).toContainText('falla → falla');
  await expect(page.getByTestId('rem-row-5')).toContainText('Excepción aceptada');
  await expect(page.getByTestId('rem-row-1')).toContainText('confirmado');
  await run(page, 'p.seek(7)');
  await expect(page.getByTestId('rem-published-now')).toContainText('7 · 625.000 COP');
  await expect(page.getByTestId('rem-published-original')).toContainText('10 · 850.000 COP');
  await expect(page.getByTestId('rem-published-delta')).toContainText('−1 ventas');
  await expect(page.getByTestId('rem-row-2')).toContainText('Registro retirado de la versión publicada');
  await expect(page.getByTestId('rem-row-3')).toContainText('cuarentena');
  await expect(page.getByTestId('rem-dimensions')).toContainText('85,71 %');
  await expect(page.getByTestId('rem-treatments')).toContainText('R07 · TIM-01');
  await page.locator('#variant-select').selectOption('impute');
  await run(page, 'p.seek(3)');
  await expect(page.getByTestId('rem-log')).toContainText('supuesto');
  await expect(page.getByTestId('rem-log')).toContainText('estimado');
  await page.locator('#variant-select').selectOption('exclude-all');
  await run(page, 'p.seek(6)');
  await expect(page.getByTestId('rem-published-now')).toContainText('4 ·');
});

test('capítulo 15: roles y etapas de la incidencia según la bitácora', async ({ page }) => {
  await open(page, 's.setChapter(15); p.seek(0)');
  await expect(page.getByTestId('roles-matrix').locator('tbody tr')).toHaveCount(8);
  await expect(page.getByTestId('gov-stages').locator('li')).toHaveCount(10);
  await run(page, 'p.seek(6)');
  await expect(page.getByTestId('gov-stage-6')).toContainText('Propietario de datos');
  await expect(page.locator('[data-field="regla"]')).toContainText('6. Asignar responsable');
  await run(page, 'p.seek(10)');
  await expect(page.getByTestId('gov-stage-10')).toContainText('Auditoría');
  await page.locator('#variant-select').selectOption('R08|CON-01');
  await run(page, 'p.seek(10)');
  await expect(page.getByTestId('gov-stage-10')).toContainText('Sin responsable');
  await expect(page.getByTestId('gov-incident')).toContainText('En revisión');
  await page.locator('#variant-select').selectOption('R07|TIM-01');
  await run(page, 'p.seek(6)');
  await expect(page.getByTestId('gov-stage-6')).toContainText('Negocio');
});

test('evaluación en causa raíz, remediación y gobernanza: sin respuestas visibles', async ({ page }) => {
  await open(page, 's.setChapter(12); p.seek(7); m.setMode("evaluation")');
  await expect(page.getByTestId('cause-edges')).toHaveCount(0);
  await expect(page.getByTestId('cause-node-crm')).not.toContainText('causa raíz');
  await expect(page.getByTestId('cause-node-migration')).not.toContainText('hipótesis');
  await run(page, 's.setChapter(13); p.seek(5)');
  await expect(page.getByTestId('rem-dimensions')).toHaveCount(0);
  await expect(page.getByTestId('rem-treatments')).toHaveCount(0);
  await expect(page.getByTestId('rem-log')).not.toContainText('Excepción aceptada');
  await expect(page.getByTestId('rem-log')).not.toContainText('falla');
  await run(page, 's.setChapter(15); p.seek(10)');
  await expect(page.getByTestId('gov-stage-6')).not.toContainText('Propietario');
  await expect(page.getByTestId('gov-incident')).not.toContainText('Remediada');
  await expect(page.getByTestId('roles-matrix')).toHaveCount(0);
  await expect(page.locator('[data-field="resultado"], [data-field="evidencia"]')).toHaveCount(0);
  const labels = await page.evaluate(() => [...document.querySelectorAll('[title], [aria-label]')].map((el) => `${el.getAttribute('title') ?? ''} ${el.getAttribute('aria-label') ?? ''}`).join(' | '));
  expect(labels).not.toMatch(/causa raíz|causa inmediata|hipótesis|excepción aceptada|rechazad/i);
});

test('capítulo 14: el tratado no mejora al contaminado, la fuga se marca inválida y el laboratorio muestra pedido, aceptado y ajustes', async ({ page }) => {
  await open(page, 's.setChapter(14)');
  await expect(page.getByTestId('band-idle')).toBeVisible();
  await expect(page.getByTestId('ml-empty')).toBeVisible();
  await page.getByRole('button', { name: 'Siguiente tubería' }).click();
  await page.getByRole('button', { name: 'Siguiente tubería' }).click();
  await page.getByRole('button', { name: 'Siguiente tubería' }).click();
  await expect(page.getByTestId('ml-f1-reference')).toHaveText('56,25 %');
  await expect(page.getByTestId('ml-f1-contaminated')).toHaveText('49,31 %');
  await expect(page.getByTestId('ml-f1-treated')).toHaveText('47,55 %');
  await expect(page.getByTestId('ml-reading')).toContainText('no mejora el F1');
  await expect(page.getByTestId('ml-reading')).toContainText('no corrige');
  await expect(page.getByTestId('ml-effective')).toContainText('803');
  await expect(page.getByTestId('ml-config')).toContainText('Pedido');
  await expect(page.getByTestId('ml-leakage')).toHaveCount(0);
  // Variante experimental: aparte, inválida y sin entrar en la lectura.
  await run(page, 's.setVariant("leakage"); p.seek(4)');
  await expect(page.getByTestId('ml-leakage')).toContainText('inválida');
  await expect(page.getByTestId('ml-leak-note')).toContainText('no es un buen resultado');
  await expect(page.getByTestId('ml-pipelines')).not.toContainText('Variante experimental');
  await expect(page.getByTestId('ml-reading')).not.toContainText(/fuga|experimental/i);
  // Laboratorio: confirmación diferida, acotado por el dominio y constancia del ajuste.
  await run(page, 'm.setMode("lab"); s.setVariant("default"); p.seek(3)');
  const rate = page.getByTestId('lab-ml-missingRate');
  await rate.fill('150');
  await expect(page.getByTestId('ml-f1-treated')).toHaveText('47,55 %');
  await rate.press('Enter');
  await expect(page.getByTestId('ml-adjustments')).toContainText('Celdas nulas');
  await expect(page.getByTestId('ml-adjustments')).toContainText('Por encima del máximo');
  await expect(page.getByTestId('ml-config')).toContainText('1,5');
  await expect(page.getByTestId('ml-config')).toContainText('60 %');
  await page.getByTestId('lab-ml-leakage').check();
  await expect(page.getByTestId('sim-time')).toContainText('de 4');
  await page.getByTestId('lab-ml-noiseSd').fill('');
  await page.getByTestId('lab-ml-noiseSd').blur();
  await expect(page.getByTestId('lab-ml-noiseSd')).toHaveValue('0.3');
});

test('evaluación en calidad para ML: sin métricas, contaminación efectiva ni la palabra inválida', async ({ page }) => {
  await open(page, 's.setChapter(14); s.setVariant("leakage"); p.seek(4); m.setMode("evaluation")');
  await expect(page.getByTestId('ml-pipelines')).toBeVisible();
  await expect(page.getByTestId('ml-effective')).toHaveCount(0);
  await expect(page.getByTestId('ml-reading')).toHaveCount(0);
  await expect(page.getByTestId('ml-adjustments')).toHaveCount(0);
  await expect(page.locator('[data-field="resultado"], [data-field="evidencia"], [data-field="explicacion"]')).toHaveCount(0);
  const text = await page.locator('.dq-stage').innerText();
  expect(text).not.toMatch(/F1|Exactitud|Precisi[oó]n|Recall|inv[aá]lid|fuga|buen resultado|derivada de la etiqueta|se obtiene a partir/i);
  await page.getByTestId('side-history').click();
  await expect(page.locator('.side-body')).not.toContainText(/inv[aá]lid|F1/i);
  const labels = await page.evaluate(() => [...document.querySelectorAll('[title], [aria-label]')].map((el) => `${el.getAttribute('title') ?? ''} ${el.getAttribute('aria-label') ?? ''}`).join(' | '));
  expect(labels).not.toMatch(/inv[aá]lid|fuga|mejor resultado/i);
  const code = await page.locator('.dq').innerText();
  expect(code).not.toMatch(/FUGA|derivar_de_la_etiqueta/);
});

test('capítulo 16: unidad par y registro, enmascaradas, cambio de esquema y ajustes por capacidad', async ({ page }) => {
  await open(page, 's.setChapter(16); p.seek(5)');
  await expect(page.getByTestId('gen-total')).toContainText('214');
  await expect(page.getByTestId('gen-tp')).toHaveText('VP 63');
  await expect(page.getByTestId('gen-precision')).toHaveText('100 %');
  await expect(page.getByTestId('gen-unruled')).toContainText('5');
  await page.getByTestId('gen-unit').selectOption('record');
  await expect(page.getByTestId('gen-recall')).toHaveText('92,42 %');
  await expect(page.getByTestId('gen-fn')).toHaveText('FN 5');
  await run(page, 's.setVariant("masked"); p.seek(5)');
  await expect(page.getByTestId('gen-masked')).toHaveText('13');
  await expect(page.getByTestId('gen-masked-examples')).toContainText('R00001 · CON-01');
  await run(page, 's.setVariant("schema"); p.seek(5)');
  await expect(page.getByTestId('gen-schema')).toContainText('detectado como error');
  await expect(page.getByTestId('gen-excluded')).toContainText('214');
  await run(page, 's.setVariant("capacity"); p.seek(5)');
  await expect(page.locator('[data-testid="gen-adjustments"] tr[data-source="capacity"]').first()).toBeVisible();
  await expect(page.getByTestId('gen-adjustments')).toContainText('Capacidad del dataset');
});

test('capítulo 16 en Laboratorio: confirmación diferida, N grande con 50 filas por página y volumen lógico', async ({ page }) => {
  await open(page, 'm.setMode("lab"); s.setChapter(16); p.seek(5)');
  const n = page.getByTestId('lab-gen-n');
  await n.fill('5000');
  await expect(page.getByTestId('gen-total')).toContainText('214');
  await n.press('Enter');
  await expect(page.getByTestId('gen-total')).toContainText('5.350');
  await expect(page.getByTestId('gen-rendered')).toContainText('50');
  await page.getByTestId('lab-gen-overlap').fill('900');
  await page.getByTestId('lab-gen-overlap').press('Enter');
  await expect(page.getByTestId('gen-adjustments')).toContainText('Solapamiento de anomalías');
  await page.getByTestId('lab-gen-schemaChange').check();
  await expect(page.getByTestId('gen-schema')).toContainText('email');
  await page.getByTestId('view-matrix').click();
  await expect(page.locator('[data-testid="matrix"] tbody tr[data-record]')).toHaveCount(50);
  await expect(page.getByTestId('matrix-notice')).toContainText('Se muestran 50 de 5');
  await expect(page.getByTestId('matrix-notice')).toContainText('volumen lógico');
  await page.getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expect(page.locator('[data-testid="matrix"] tbody tr[data-record]')).toHaveCount(50);
});

test('evaluación en el laboratorio del generador: sin ajustes, manifiesto ni comparación', async ({ page }) => {
  await open(page, 's.setChapter(16); s.setVariant("capacity"); p.seek(5); m.setMode("evaluation")');
  await expect(page.getByTestId('gen-volume')).toBeVisible();
  for (const id of ['gen-adjustments', 'gen-manifest', 'gen-confusion', 'gen-hard', 'gen-unit', 'gen-lab']) await expect(page.getByTestId(id)).toHaveCount(0);
  const text = await page.locator('.dq-stage').innerText();
  expect(text).not.toMatch(/capacidad|Precisi[oó]n|Recall|VP |«desconocido»|CMP-01|R00001/i);
  await expect(page.locator('[data-field="resultado"], [data-field="evidencia"], [data-field="impacto"]')).toHaveCount(0);
  const labels = await page.evaluate(() => [...document.querySelectorAll('[title], [aria-label]')].map((el) => `${el.getAttribute('title') ?? ''} ${el.getAttribute('aria-label') ?? ''}`).join(' | '));
  expect(labels).not.toMatch(/capacidad|enmascarad|falso/i);
});

test('ningún estado, tratamiento ni tipo se muestra con su identificador en inglés', async ({ page }) => {
  const RAW = /\b(OPEN|UNDER_REVIEW|QUARANTINED|REMEDIATED|ACCEPTED_EXCEPTION|CLOSED|PASS|FAIL|UNKNOWN|NOT_APPLICABLE|NOT_EVALUATED|ERROR|string|integer|boolean)\b/;
  await open(page);
  const cases: [number, string | null, number, string?][] = [[1, null, 7], [2, 'sales', 6], [3, null, 8], [5, null, 5], [8, 'later', 7], [9, 'detection', 6], [10, 'by-cell', 70], [10, 'fallen-ref', 7], [11, 'default', 7], [12, 'chain', 7], [12, 'incidents', 7], [13, 'responsible', 7], [13, 'impute', 3], [15, 'R06|ACC-01', 10], [15, 'R07|TIM-01', 10], [14, 'default', 3], [14, 'leakage', 4], [16, 'pair', 5], [16, 'schema', 5], [16, 'capacity', 5]];
  for (const [chapter, variant, at] of cases) {
    await run(page, `s.setChapter(${chapter}); ${variant ? `s.setVariant(${JSON.stringify(variant)});` : ''} p.seek(${at}); s.set({ showSide: false })`);
    for (const view of await page.locator('[data-testid^="view-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid') ?? ''))) {
      await page.getByTestId(view).click();
      const text = await page.locator('.dq-stage').innerText();
      const m = RAW.exec(text); expect(m ? JSON.stringify(text.slice(Math.max(0, m.index - 60), m.index + 40)) : null, `cap. ${chapter} ${variant ?? ''} ${view}`).toBeNull();
    }
  }
});

const AXE_STATES: { id: string; setup: string }[] = [
  { id: 'matriz paso 7', setup: 's.setChapter(1); p.seek(7)' },
  { id: 'matriz agrupada y resaltada', setup: 's.setChapter(1); p.seek(7); s.set({ group: true, multi: true })' },
  { id: 'matriz con celda e inspector', setup: 's.setChapter(1); p.seek(7); s.select({ record: "R04", rule: "UNQ-01" })' },
  { id: 'inspector de regla', setup: 's.setChapter(1); p.seek(7); s.select({ record: null, rule: "ACC-01" })' },
  { id: 'tabla', setup: 's.setChapter(1); p.seek(7); s.set({ view: "table", showSide: false })' },
  { id: 'indicadores', setup: 's.setChapter(1); p.seek(7); s.set({ view: "indicators" })' },
  { id: 'reglas', setup: 's.setChapter(1); p.seek(7); s.set({ view: "rules" })' },
  { id: 'por celda', setup: 's.setChapter(10); s.setVariant("by-cell"); p.seek(24)' },
  { id: 'referencia caída', setup: 's.setChapter(10); s.setVariant("fallen-ref"); p.seek(7)' },
  { id: 'referencia caída: tabla', setup: 's.setChapter(10); s.setVariant("fallen-ref"); s.set({ view: "table" })' },
  { id: 'código, explicación', setup: 's.setChapter(1); p.seek(5); s.set({ showSide: true, sideTab: "explain" })' },
  { id: 'historial', setup: 's.setChapter(10); s.setVariant("by-cell"); p.seek(12); s.set({ showSide: true, sideTab: "history" })' },
  { id: 'métricas', setup: 's.setChapter(1); p.seek(7); s.set({ showMetrics: true, showSide: false })' },
  { id: 'docente', setup: 'm.setMode("lab"); s.setChapter(10); s.set({ teacher: true, teacherTab: "questions" })' },
  { id: 'pregunta abierta', setup: 's.setChapter(10); s.set({ question: { id: "q-dq-fail-error", revealed: true } })' },
  { id: 'presentación', setup: 'm.setMode("presentation"); s.setChapter(1); p.seek(4)' },
  { id: 'evaluación', setup: 's.setChapter(1); p.seek(7); m.setMode("evaluation")' },
  { id: 'perfil: importe', setup: 's.setChapter(2); p.seek(6)' },
  { id: 'perfil: texto', setup: 's.setChapter(2); p.seek(5)' },
  { id: 'perfil: tabla', setup: 's.setChapter(2); p.seek(6); s.set({ view: "table" })' },
  { id: 'integridad: restricciones', setup: 's.setChapter(9); p.seek(3)' },
  { id: 'integridad: detección', setup: 's.setChapter(9); s.setVariant("detection"); p.seek(6)' },
  { id: 'integridad: código', setup: 's.setChapter(9); p.seek(4); s.set({ showSide: true, sideTab: "code" })' },
  { id: 'integridad: evaluación', setup: 's.setChapter(9); p.seek(4); m.setMode("evaluation")' },
  { id: 'índice', setup: 's.setChapter(11)' },
  { id: 'índice: laboratorio', setup: 'm.setMode("lab"); s.setChapter(11)' },
  { id: 'índice: evaluación', setup: 's.setChapter(11); m.setMode("evaluation")' },
  { id: 'oportunidad', setup: 's.setChapter(8); s.setVariant("later")' },
  { id: 'causa raíz', setup: 's.setChapter(12); p.seek(7)' },
  { id: 'causa raíz: incidencias', setup: 's.setChapter(12); s.setVariant("incidents"); p.seek(5)' },
  { id: 'causa raíz: evaluación', setup: 's.setChapter(12); p.seek(7); m.setMode("evaluation")' },
  { id: 'remediación', setup: 's.setChapter(13); p.seek(7)' },
  { id: 'remediación: imputar', setup: 's.setChapter(13); s.setVariant("impute"); p.seek(3); s.set({ showSide: true, sideTab: "code" })' },
  { id: 'remediación: evaluación', setup: 's.setChapter(13); p.seek(7); m.setMode("evaluation")' },
  { id: 'gobernanza', setup: 's.setChapter(15); p.seek(8)' },
  { id: 'gobernanza: en revisión', setup: 's.setChapter(15); s.setVariant("R08|CON-01"); p.seek(10); s.set({ showSide: true, sideTab: "explain" })' },
  { id: 'gobernanza: evaluación', setup: 's.setChapter(15); p.seek(8); m.setMode("evaluation")' },
  { id: 'completitud con FMT-02', setup: 's.setChapter(3)' },
  { id: 'ML: tres tuberías', setup: 's.setChapter(14); p.seek(3)' },
  { id: 'ML: variante experimental', setup: 's.setChapter(14); s.setVariant("leakage"); p.seek(4)' },
  { id: 'ML: laboratorio', setup: 'm.setMode("lab"); s.setChapter(14); p.seek(3)' },
  { id: 'ML: evaluación', setup: 's.setChapter(14); s.setVariant("leakage"); p.seek(4); m.setMode("evaluation")' },
  { id: 'laboratorio del generador', setup: 's.setChapter(16); p.seek(5)' },
  { id: 'generador: capacidad', setup: 's.setChapter(16); s.setVariant("capacity"); p.seek(5)' },
  { id: 'generador: modo laboratorio', setup: 'm.setMode("lab"); s.setChapter(16); p.seek(5)' },
  { id: 'generador: matriz con N grande', setup: 's.setChapter(16); s.setGen({ n: 1500 }); p.seek(5); s.set({ view: "matrix" })' },
  { id: 'generador: evaluación', setup: 's.setChapter(16); s.setVariant("masked"); p.seek(5); m.setMode("evaluation")' },
  { id: 'evaluación: indicadores', setup: 's.setChapter(1); p.seek(7); s.set({ view: "indicators" }); m.setMode("evaluation")' },
];

// 1280 y 1920: todos los estados. 1366, 2560 y 3840: estados base por capítulo y los de evaluación (5 resoluciones).
const AXE_EXTRA = AXE_STATES.filter((s) => !s.id.includes(':') || s.id.includes('evaluación'));
for (const [width, height, states] of [[1280, 720, AXE_STATES], [1920, 1080, AXE_STATES], [1366, 768, AXE_EXTRA], [2560, 1440, AXE_EXTRA], [3840, 2160, AXE_EXTRA]] as const) {
  for (const state of states) {
    test(`axe ${width}×${height} · ${state.id}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page, state.setup);
      await page.waitForTimeout(250);
      await settleAnimations(page);
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      const summary = violations.map((v) => `${v.id} [${v.impact}] ×${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} — ${(n.failureSummary ?? '').split('\n')[1]?.trim() ?? ''}`).join(' | ')}`);
      expect(summary).toEqual([]);
    });
  }
}

/* Capturas de documentación del estado final del capítulo 10. Solo se escriben desde Chromium. */
for (const [width, height] of [[1280, 720], [1920, 1080]] as const) {
  test(`capturas del capítulo 10 · ${width}×${height}`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Las capturas de documentación solo se escriben desde Chromium.');
    await page.setViewportSize({ width, height });
    await open(page, 's.setChapter(10); s.setVariant("by-cell"); p.seek(p.getSnapshot().max)');
    await saveShot(page, `docs/capturas/data-quality/cap10-por-celda-final-${width}x${height}.png`);
    await run(page, 's.setVariant("fallen-ref"); p.seek(7); s.select({ record: "R06", rule: "ACC-01" })');
    await saveShot(page, `docs/capturas/data-quality/cap10-referencia-caida-${width}x${height}.png`);
    await run(page, 's.setChapter(1); p.seek(7); s.set({ view: "indicators" })');
    await saveShot(page, `docs/capturas/data-quality/cap1-indicadores-${width}x${height}.png`);
    await run(page, 's.setChapter(2); p.seek(6)');
    await saveShot(page, `docs/capturas/data-quality/cap2-perfil-importe-${width}x${height}.png`);
    await run(page, 's.setChapter(9); s.setVariant("detection"); p.seek(6)');
    await saveShot(page, `docs/capturas/data-quality/cap9-integridad-deteccion-${width}x${height}.png`);
    await run(page, 'm.setMode("lab"); s.setChapter(11)');
    await saveShot(page, `docs/capturas/data-quality/cap11-indice-laboratorio-${width}x${height}.png`);
    await run(page, 'm.setMode("exploration"); s.setChapter(12); p.seek(7)');
    await saveShot(page, `docs/capturas/data-quality/cap12-causa-raiz-${width}x${height}.png`);
    await run(page, 's.setChapter(13); p.seek(7)');
    await saveShot(page, `docs/capturas/data-quality/cap13-remediacion-${width}x${height}.png`);
    await run(page, 's.setChapter(15); s.setVariant("R07|TIM-01"); p.seek(10)');
    await saveShot(page, `docs/capturas/data-quality/cap15-gobernanza-${width}x${height}.png`);
    await run(page, 's.setChapter(14); p.seek(3)');
    await saveShot(page, `docs/capturas/data-quality/cap14-ml-${width}x${height}.png`);
    await run(page, 's.setVariant("leakage"); p.seek(4)');
    await saveShot(page, `docs/capturas/data-quality/cap14-ml-fuga-${width}x${height}.png`);
    await run(page, 's.setChapter(16); s.setVariant("masked"); p.seek(5)');
    await saveShot(page, `docs/capturas/data-quality/cap16-laboratorio-${width}x${height}.png`);
    await run(page, 'm.setMode("lab"); s.setChapter(16); s.setGen({ n: 3000 }); p.seek(5)');
    await saveShot(page, `docs/capturas/data-quality/cap16-n-grande-${width}x${height}.png`);
    await run(page, 's.set({ view: "matrix" })');
    await saveShot(page, `docs/capturas/data-quality/cap16-matriz-paginada-${width}x${height}.png`);
  });
}
