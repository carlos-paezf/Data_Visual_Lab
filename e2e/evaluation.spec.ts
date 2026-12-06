import { expect, test, type Page } from '@playwright/test';
import { simReady } from './helpers';

/**
 * Modo evaluación en uso ordinario (es un control pedagógico, no un mecanismo de seguridad:
 * ver el modelo de amenazas en docs/limitaciones-y-evolucion.md).
 * Estas pruebas recorren lo que un estudiante puede hacer con la interfaz: atajos, navegación, recarga y salida.
 */

const state = (page: Page, expr: string) => page.evaluate(`(() => { const s = window.__dvl.getState(); return ${expr}; })()`) as Promise<any>;

async function enter(page: Page, chapter = 7) {
  await page.goto('/#/sim/batch-vs-streaming');
  await simReady(page);
  await page.evaluate(`window.__dvl.getState().setChapter(${chapter})`);
  await page.getByTestId('mode-evaluation').click();
  await page.getByTestId('eval-code').fill('clave-7');
  await page.getByTestId('eval-confirm').click();
  expect(await state(page, 's.mode')).toBe('evaluation');
}

/** Nada de lo que revela una respuesta está en pantalla. */
async function expectLocked(page: Page) {
  await expect(page.getByTestId('answer')).toHaveCount(0);
  await expect(page.getByTestId('reading-findings')).toHaveCount(0);
  await expect(page.locator('.drawer')).toHaveCount(0);
  await expect(page.locator('.explain:not([data-testid="explain-hidden"])')).toHaveCount(0);
  expect(await state(page, '[s.mode, s.answersUnlocked, s.teacher]')).toEqual(['evaluation', false, false]);
}

test('evaluación: ningún atajo de teclado revela respuestas, explicaciones ni el panel docente', async ({ page }) => {
  await enter(page);
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  for (const key of ['c', 'm', 'g', 'd', 'p', '1', '2', '3', '4', 'c', 'Escape', 'ArrowRight', 'ArrowLeft', ' ', ' ', 'r']) {
    await page.keyboard.press(key);
    await expectLocked(page);
  }
  // Las pestañas laterales siguen sin mostrar la lectura del resultado.
  await page.evaluate(() => (window as any).__dvl.getState().set({ showCode: true, sideTab: 'reading' }));
  await expectLocked(page);
});

test('evaluación: recorrer capítulos, ir a la biblioteca y volver, y recargar conservan el candado', async ({ page }) => {
  await enter(page, 2);
  for (let i = 0; i < 4; i++) { await page.getByTestId('next-chapter').click(); await expectLocked(page); }
  await page.getByTestId('library-link').click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.goBack();
  await simReady(page);
  await expectLocked(page);
  await page.reload();
  await simReady(page);
  await expectLocked(page);
  // Proyectar una pregunta muestra el enunciado y nunca la respuesta.
  await page.evaluate(() => (window as any).__dvl.getState().showQuestion('q2'));
  await expect(page.getByTestId('question')).toBeVisible();
  await expect(page.getByTestId('answer-locked')).toBeVisible();
  await expectLocked(page);
});

test('evaluación: salir exige confirmación y el código; un código incorrecto no desbloquea', async ({ page }) => {
  await enter(page);
  await page.getByTestId('mode-exploration').click();
  const dialog = page.getByTestId('eval-dialog');
  await expect(dialog).toBeVisible();
  await page.getByTestId('eval-code').fill('otra');
  await page.getByTestId('eval-confirm').click();
  expect(await state(page, 's.mode')).toBe('evaluation');
  await page.keyboard.press('Escape');
  await expectLocked(page);
  expect(await state(page, 's.unlockAnswers("otra")')).toBe(false);
  expect(await state(page, 's.setMode("lab", "otra")')).toBe(false);
  await page.getByTestId('mode-exploration').click();
  await page.getByTestId('eval-code').fill('clave-7');
  await page.getByTestId('eval-confirm').click();
  expect(await state(page, 's.mode')).toBe('exploration');
});
