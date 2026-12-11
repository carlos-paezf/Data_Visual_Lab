import { tabSkipsLinks } from './helpers';
import { expect, test } from '@playwright/test';

const PLANNED = [
  'mdm', 'dataops'];

test('la biblioteca es la pantalla principal y no carga el código de la simulación', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Data Visual Lab' })).toBeVisible();
  await expect(page).toHaveTitle(/Biblioteca de simulaciones/);
  expect(await page.evaluate(() => Boolean((window as any).__dvl))).toBe(false);
  expect(errors).toEqual([]);
});

test('solo los módulos implementados se pueden abrir; los planificados no son enlaces', async ({ page }) => {
  await page.goto('/');
  // Cada simulador disponible es un enlace; no se cuenta el total de tarjetas para no depender del tamaño del catálogo.
  for (const id of ['batch-vs-streaming', 'etl-vs-elt', 'data-quality', 'integration-vs-federation', 'medallion', 'change-data-capture', 'warehouse-lake-lakehouse', 'data-lineage', 'data-governance']) {
    expect(await page.getByTestId(`open-${id}`).evaluate((el) => el.tagName)).toBe('A');
    await expect(page.getByTestId(`planned-${id}`)).toHaveCount(0);
  }
  await expect(page.getByTestId('open-medallion')).toContainText('Arquitectura Medallion');
  await expect(page.getByTestId('open-etl-vs-elt')).toContainText('ETL vs. ELT');
  await expect(page.getByTestId('open-data-quality')).toContainText('Data Quality & Integrity');
  await expect(page.getByTestId('open-integration-vs-federation')).toBeVisible();
  await expect(page.getByTestId('open-change-data-capture')).toContainText('Carga completa, carga incremental y CDC');
  await expect(page.getByTestId('open-warehouse-lake-lakehouse')).toContainText('Data Warehouse, Data Lake y Lakehouse');
  await expect(page.getByTestId('open-data-lineage')).toContainText('Linaje de datos');
  await expect(page.getByTestId('open-data-governance')).toContainText('Gobernanza de datos');
  for (const id of PLANNED) {
    const card = page.getByTestId(`planned-${id}`);
    await expect(card).toContainText('no disponible');
    expect(await card.evaluate((el) => el.tagName)).toBe('DIV');
    expect(await card.locator('a, button').count()).toBe(0);
  }
});

test('abrir la simulación, volver a la biblioteca y regresar conserva el estado de ejecución', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('open-batch-vs-streaming').click();
  await expect(page).toHaveURL(/#\/sim\/batch-vs-streaming$/);
  await page.waitForFunction(() => Boolean((window as any).__dvl));
  await page.locator('.app[data-ready="true"]').waitFor();
  const read = () => page.evaluate(() => { const x = (window as any).__dvl.getState(); return [x.chapterId, x.simTime, x.cursor]; });
  await page.evaluate(() => { const s = (window as any).__dvl.getState(); s.setChapter(2); s.seekTime(4000); });
  const before = await read();
  await page.getByTestId('library-link').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Data Visual Lab' })).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('sim-time')).toBeVisible();
  expect(before[1]).toBe(4000);
  expect(await read()).toEqual(before);
});

test('una ruta a un módulo planificado o inexistente muestra la biblioteca con un aviso', async ({ page }) => {
  for (const id of ['cdc', 'no-existe']) {
    await page.goto(`/#/sim/${id}`);
    await page.reload();
    await expect(page.getByRole('alert')).toContainText(id);
    await expect(page.getByTestId('open-batch-vs-streaming')).toBeVisible();
  }
});

test('la biblioteca se recorre con teclado', async ({ page, browserName }) => {
  await page.goto('/');
  await page.getByRole('heading', { level: 1 }).waitFor();
  // Orden de tabulación: glosario y, después, la simulación disponible. Las planificadas no reciben foco.
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('glossary-open')).toBeFocused();
  const card = page.getByTestId('open-batch-vs-streaming');
  if (tabSkipsLinks(browserName)) await card.focus(); // Safari no recorre enlaces con Tab por defecto (ver helpers.ts)
  else await page.keyboard.press('Tab');
  await expect(card).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/sim\/batch-vs-streaming$/);
});
