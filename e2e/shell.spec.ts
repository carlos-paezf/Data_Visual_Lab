import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * Armazón compartido con un segundo dominio: el fixture de transformación tabular (pasos discretos, sin
 * reloj simulado ni motor de eventos). Se sirve solo desde la página de pruebas del servidor de desarrollo;
 * no está en el catálogo público ni en el build.
 */
const HARNESS = '/tests/fixtures/harness.html';
const FIXTURE = `${HARNESS}#/sim/fixture-tabular`;
const BVS = `${HARNESS}#/sim/batch-vs-streaming`;

const ready = (page: Page) => page.locator('.app[data-ready="true"]').waitFor();
/** Abre un módulo en la página de pruebas y espera a que sea ESE módulo el que está montado (el cambio de fragmento no recarga). */
const open = async (page: Page, url: string) => {
  await page.goto(url);
  await page.locator(`.app[data-module="${url.split('/sim/')[1]}"][data-ready="true"]`).waitFor();
};
const fx = <T,>(page: Page, code: string) => page.evaluate(`(() => { const f = window.__fixture; return ${code}; })()`) as Promise<T>;
const position = (page: Page) => fx<number>(page, 'f.playback.getSnapshot().position');

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  (page as any).__errors = errors;
  await page.goto(FIXTURE);
  await ready(page);
});
test.afterEach(async ({ page }) => { expect((page as any).__errors, 'errores de consola').toEqual([]); });

test('el fixture se integra con el armazón y solo muestra los controles que soporta', async ({ page }) => {
  await expect(page.locator('.app')).toHaveAttribute('data-module', 'fixture-tabular');
  await expect(page.locator('h1')).toHaveText('Simulación: Tabular transform fixture');
  await expect(page.getByTestId('library-link')).toBeVisible();
  for (const id of ['step-back', 'play', 'step-fwd', 'restart', 'timeline']) await expect(page.getByTestId(id)).toBeVisible();
  // Sin velocidades, capítulos, variantes, laboratorio ni panel del docente: el armazón no los dibuja.
  await expect(page.getByRole('group', { name: 'Velocidad de reproducción' })).toHaveCount(0);
  for (const id of ['prev-chapter', 'next-chapter', 'mode-lab', 'toggle-teacher', 'toggle-metrics', 'pacing-temporal']) await expect(page.getByTestId(id)).toHaveCount(0);
  await expect(page.locator('#chapter-select, #variant-select')).toHaveCount(0);
  await expect(page.getByTestId('mode-evaluation')).toBeVisible();
  // La posición se expresa en pasos, no en segundos.
  await expect(page.getByTestId('sim-time')).toHaveText('Paso 0 de 11');
  await expect(page.getByTestId('status')).toContainText('EN PAUSA');
});

test('paso a paso y retroceso: tabla, explicación y código siguen la posición lógica', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.getByTestId('step-fwd').click();
  await page.getByTestId('step-fwd').click();
  await page.getByTestId('step-fwd').click();
  await expect(page.getByTestId('sim-time')).toHaveText('Paso 3 de 11');
  await expect(page.getByTestId('stage-f1')).toHaveText('normalizada');
  await expect(page.getByTestId('pais-f1')).toHaveText('«CO»');
  await expect(page.getByTestId('fx-explain')).toContainText('se recorta y se pasa a mayúsculas');
  await expect(page.locator('.code-line.active')).toContainText('mayusculas(recortar(fila.pais))');
  await expect(page.locator('.code-line.active .annot')).toContainText('→ «CO»');
  await expect(page.locator('.exec')).toHaveText('▶ Normalizar campo');
  // Retroceso: el estado anterior se restaura exactamente.
  await page.getByTestId('step-back').click();
  await expect(page.getByTestId('stage-f1')).toHaveText('válida');
  await expect(page.getByTestId('pais-f1')).toHaveText('« co »');
  await expect(page.locator('.code-line.active')).toContainText('faltan_campos');
  // Teclado: los atajos comunes del armazón actúan sobre la reproducción del módulo.
  await page.locator('body').click({ position: { x: 5, y: 300 } });
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('fx-published')).toHaveText('Publicadas: f1');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('fx-published')).toHaveText('Publicadas: —');
  // Línea de progreso: salto directo a una posición.
  await page.getByTestId('timeline').focus();
  await page.keyboard.press('End');
  await expect(page.getByTestId('fx-published')).toHaveText('Publicadas: f1, f3');
  await expect(page.getByTestId('fx-rejected')).toHaveText('Rechazadas: f2');
  await expect(page.getByTestId('status')).toContainText('FIN');
  await page.getByTestId('restart').click();
  await expect(page.getByTestId('sim-time')).toHaveText('Paso 0 de 11');
});

test('reproducción automática: avanza sola hasta el final y se detiene', async ({ page }) => {
  await page.getByTestId('play').click();
  await expect(page.getByTestId('status')).toContainText('REPRODUCIENDO');
  await expect(page.getByTestId('sim-time')).toHaveText('Paso 11 de 11', { timeout: 15_000 });
  await expect(page.getByTestId('status')).toContainText('FIN');
  expect(await fx(page, 'f.playback.getSnapshot().status')).toBe('ended');
});

test('Espacio sobre una casilla la marca y no reproduce ni pausa (gate F5)', async ({ page }) => {
  // Casilla insertada en el escenario: el atajo global no debe consumir su tecla de activación.
  await page.evaluate(() => {
    const box = document.createElement('input');
    box.type = 'checkbox'; box.id = 'zz-box'; box.setAttribute('aria-label', 'Casilla de prueba');
    document.querySelector('.app')!.appendChild(box);
  });
  await page.locator('#zz-box').focus();
  await page.keyboard.press(' ');
  await expect(page.locator('#zz-box')).toBeChecked();
  await expect(page.getByTestId('status')).toContainText('EN PAUSA');
  expect(await fx(page, 'f.playback.getSnapshot().status')).not.toBe('playing');
});

test('R3-06 · abrir una pregunta no enfoca «Revelar»: Espacio no revela la respuesta', async ({ page }) => {
  await fx(page, 'f.ui.set({ question: { id: "q-orden", revealed: false } })');
  await expect(page.getByTestId('reveal')).toBeVisible();
  await expect(page.getByTestId('reveal')).not.toBeFocused();
  await page.keyboard.press(' ');
  await expect(page.getByTestId('answer')).toHaveCount(0);
});

test('inspector especializado del dominio: fila antes y después, con historial navegable', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await fx(page, 'f.playback.seek(4)');
  await page.getByRole('button', { name: 'Inspeccionar la fila f1' }).click();
  const inspector = page.getByRole('region', { name: 'Inspector de la fila f1' });
  await expect(inspector).toBeVisible();
  await expect(inspector.getByTestId('row-pais')).toHaveText('«CO»');
  await expect(inspector.getByTestId('row-diff')).toContainText('« co »');
  await expect(inspector.locator('.hist .log-row')).toHaveCount(4);
  // El historial salta al paso elegido: el inspector muestra la fila antes de normalizar.
  await inspector.locator('.hist .log-row').nth(1).click();
  expect(await position(page)).toBe(2);
  await expect(inspector.getByTestId('row-pais')).toHaveText('« co »');
  await page.keyboard.press('Escape');
  await expect(inspector).toHaveCount(0);
  await expect(page.locator('.code-body')).toBeVisible();
});

test('navegar por la interfaz no altera el estado lógico', async ({ page }) => {
  await fx(page, 'f.playback.seek(5)');
  const before = await page.getByTestId('fx-table').innerText();
  await page.getByTestId('toggle-code').click();
  await page.getByTestId('toggle-code').click();
  await page.getByTestId('mode-presentation').click();
  await expect(page.locator('.app')).toHaveAttribute('data-mode', 'presentation');
  await page.getByTestId('mode-exploration').click();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.getByRole('button', { name: 'Inspeccionar la fila f2' }).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('c');
  expect(await position(page)).toBe(5);
  expect(await page.getByTestId('fx-table').innerText()).toBe(before);
  expect(await fx(page, 'f.playback.getSnapshot().status')).toBe('paused');
});

test('modo evaluación: candado, pregunta proyectada y aislamiento respecto de Batch vs. Stream', async ({ page }) => {
  await fx(page, 'f.playback.seek(3)');
  await page.getByTestId('mode-evaluation').click();
  await page.getByTestId('eval-dialog').waitFor();
  await page.getByTestId('eval-code').fill('aula-9');
  await page.getByTestId('eval-confirm').click();
  await expect(page.locator('.app')).toHaveAttribute('data-mode', 'evaluation');
  expect(await position(page), 'cambiar de modo no mueve la reproducción').toBe(3);
  await expect(page.getByTestId('fx-caption').or(page.getByTestId('fx-explain')).first()).toContainText('oculta durante la evaluación');
  await expect(page.getByTestId('objective-hidden')).toHaveCount(1);
  // Pregunta del módulo con la infraestructura compartida: bloqueada hasta que el docente autorice.
  await page.getByTestId('eval-questions').click();
  await page.locator('.eval-question-list button').first().click();
  await expect(page.getByTestId('question')).toContainText('¿Por qué se valida la estructura');
  await expect(page.getByTestId('answer-locked')).toBeVisible();
  await page.getByTestId('unlock-answers').click();
  await page.getByTestId('eval-code').fill('otra');
  await page.getByTestId('eval-confirm').click();
  await expect(page.locator('#eval-error')).toBeVisible();
  await page.getByTestId('eval-code').fill('aula-9');
  await page.getByTestId('eval-confirm').click();
  await page.getByTestId('reveal').click();
  await expect(page.getByTestId('answer')).toContainText('Respuesta de referencia');
  // La marca de evaluación es del fixture: Batch vs. Stream no entra en evaluación.
  const keys = await page.evaluate(() => Object.keys(sessionStorage));
  expect(keys).toContain('dvl:fixture-tabular:eval');
  expect(keys).not.toContain('dvl:batch-vs-streaming:eval');
  await open(page, BVS);
  await expect(page.locator('.app')).toHaveAttribute('data-module', 'batch-vs-streaming');
  await expect(page.locator('.app')).toHaveAttribute('data-mode', 'exploration');
  expect(await fx(page, 'f.modes.getState().mode')).toBe('evaluation');
});

test('cambiar de simulador detiene la reproducción, libera suscripciones y no comparte estado', async ({ page }) => {
  await fx(page, 'f.playback.seek(2)');
  expect(await fx<number>(page, 'f.subscriptions()')).toBeGreaterThan(0);
  await page.getByTestId('play').click();
  await expect(page.getByTestId('status')).toContainText('REPRODUCIENDO');
  // A la biblioteca: el armazón se desmonta, pausa y suelta todas sus suscripciones.
  await page.getByTestId('library-link').click();
  await expect(page.locator('.app')).toHaveCount(0);
  await page.getByTestId('glossary-open').waitFor();
  expect(await fx(page, 'f.playback.getSnapshot().status')).not.toBe('playing');
  expect(await fx(page, 'f.subscriptions()')).toBe(0);
  const left = await position(page);
  // Sin armazón montado no quedan atajos ni bucles: nada mueve la reproducción.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press(' ');
  await page.waitForTimeout(900);
  expect(await position(page)).toBe(left);
  // Batch vs. Stream arranca con su propio estado y sus acciones no tocan el fixture.
  await open(page, BVS);
  const bvsStart = await page.evaluate(() => (window as any).__dvl.getState().simTime);
  await page.getByTestId('step-fwd').click();
  await page.keyboard.press('ArrowRight');
  expect(await page.evaluate(() => (window as any).__dvl.getState().cursor)).toBeGreaterThanOrEqual(1);
  expect(await position(page)).toBe(left);
  expect(await fx(page, 'f.subscriptions()')).toBe(0);
  const bvsAt = await page.evaluate(() => (window as any).__dvl.getState().simTime);
  expect(bvsAt).toBeGreaterThanOrEqual(bvsStart);
  // De vuelta al fixture: conserva su posición y Batch vs. Stream la suya; un solo armazón suscrito.
  await open(page, FIXTURE);
  await expect(page.getByTestId('sim-time')).toHaveText(`Paso ${left} de 11`);
  await page.getByTestId('step-fwd').click();
  expect(await position(page)).toBe(left + 1);
  expect(await page.evaluate(() => (window as any).__dvl.getState().simTime)).toBe(bvsAt);
  const subs = await fx<number>(page, 'f.subscriptions()');
  await page.getByTestId('step-fwd').click();
  await page.getByTestId('step-back').click();
  expect(await fx(page, 'f.subscriptions()'), 'las suscripciones no crecen con el uso').toBe(subs);
});

test('maquetación compacta: el panel lateral se superpone bajo demanda y el foco vuelve a su conmutador', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(page.locator('.app')).toHaveClass(/compact/);
  await expect(page.locator('.side-col')).toHaveCount(0);
  await expect(page.getByTestId('fx-caption')).toBeVisible();
  await page.getByTestId('toggle-code').click();
  await expect(page.locator('.side-col')).toBeFocused();
  await page.keyboard.press('c');
  await expect(page.locator('.side-col')).toHaveCount(0);
  await expect(page.getByTestId('toggle-code')).toBeFocused();
});

test('QA3-01 · una respuesta revelada no sigue a la vista al volver a entrar en evaluación', async ({ page }) => {
  await page.getByTestId('mode-evaluation').click();
  await page.getByTestId('eval-confirm').click();
  await page.getByTestId('eval-questions').click();
  await page.locator('.eval-question-list button').first().click();
  await page.getByTestId('unlock-answers').click();
  await page.getByTestId('eval-confirm').click();
  await page.getByTestId('reveal').click();
  await expect(page.getByTestId('answer')).toBeVisible();
  // Salir de una evaluación sin código pide confirmación; al volver a entrar, el candado está puesto de nuevo.
  await page.getByTestId('mode-exploration').click();
  await page.getByTestId('eval-confirm').click();
  await expect(page.locator('.app')).toHaveAttribute('data-mode', 'exploration');
  await expect(page.getByTestId('question'), 'el módulo retira la pregunta al cambiar de modo').toHaveCount(0);
  await page.getByTestId('mode-evaluation').click();
  await page.getByTestId('eval-code').fill('aula-9');
  await page.getByTestId('eval-confirm').click();
  await expect(page.getByTestId('answer')).toHaveCount(0);
  // El componente compartido tampoco muestra la respuesta si un módulo conserva la pregunta revelada con el candado puesto.
  await fx(page, 'f.ui.set({ question: { id: "q-orden", revealed: true } })');
  await expect(page.getByTestId('question')).toBeVisible();
  await expect(page.getByTestId('answer')).toHaveCount(0);
  await expect(page.getByTestId('answer-locked')).toBeVisible();
  expect(await page.locator('.app').innerText()).not.toContain('ocultaría el defecto');
});

test('QA3-02 · en compacto, el cierre automático de paneles no mueve el foco: Espacio reproduce', async ({ page }) => {
  for (const url of [FIXTURE, BVS]) {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await open(page, url);
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(page.locator('.app')).toHaveClass(/compact/);
    await expect(page.locator('.side-col')).toHaveCount(0);
    await expect(page.getByTestId('toggle-code'), url).not.toBeFocused();
    await page.keyboard.press(' ');
    await expect(page.getByTestId('status'), url).toContainText('REPRODUCIENDO');
    await expect(page.locator('.side-col')).toHaveCount(0);
    await page.keyboard.press(' ');
  }
  // Carga directa en compacto.
  await page.goto(HARNESS);
  await expect(page.locator('.app')).toHaveCount(0);
  await open(page, FIXTURE);
  await expect(page.locator('.side-col')).toHaveCount(0);
  await expect(page.getByTestId('toggle-code')).not.toBeFocused();
});

test('QA3-03 / QA3-04 · Esc cierra el panel superpuesto y el estado final no nombra capítulos', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByTestId('toggle-code').click();
  await expect(page.locator('.side-col')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.side-col')).toHaveCount(0);
  await expect(page.getByTestId('toggle-code')).toBeFocused();
  await fx(page, 'f.playback.seek(11)');
  await expect(page.getByTestId('status')).toHaveText(/■\s*FIN$/);
  await open(page, BVS);
  await page.evaluate(() => { const s = (window as any).__dvl.getState(); s.setChapter(1); s.seekTime(s.trace.endTime); });
  await expect(page.getByTestId('status')).toContainText('FIN DEL CAPÍTULO');
});

for (const [width, height] of [[1920, 1080], [1280, 720]] as const) {
  test(`axe ${width}×${height}: el fixture sobre el armazón no tiene infracciones WCAG A/AA`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await fx(page, 'f.playback.seek(7)');
    await page.getByRole('button', { name: 'Inspeccionar la fila f2' }).click();
    await page.waitForTimeout(300);
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  });
}
