import { expect, test, type Page } from '@playwright/test';

/** G03: el glosario y los simuladores se cargan bajo demanda; si la carga falla, la página no queda vacía. */

const LOAD_ERROR = 'No se pudo cargar el glosario. Comprueba la conexión y vuelve a intentarlo.';

/** WebKit no enfoca los botones al hacer clic: se abre con teclado para comprobar la devolución del foco. */
async function openGlossary(page: Page) {
  await page.getByTestId('glossary-open').focus();
  await page.keyboard.press('Enter');
}

function watchConsole(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  // Las peticiones abortadas a propósito generan un error de red en consola: no son un fallo de la aplicación.
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|Load failed|due to access control/i.test(m.text())) errors.push(m.text()); });
  return errors;
}

test('el glosario se abre desde la biblioteca y la búsqueda devuelve resultados', async ({ page }) => {
  const errors = watchConsole(page);
  await page.goto('/');
  await openGlossary(page);
  await expect(page.getByTestId('glossary')).toBeVisible();
  await expect(page.getByTestId('glossary-search')).toBeFocused();
  await page.getByTestId('glossary-search').fill('watermark');
  await expect(page.getByTestId('glossary').locator('dt', { hasText: /watermark/i }).first()).toBeVisible();
  await page.getByTestId('glossary-search').fill('zzzz-sin-resultados');
  await expect(page.locator('.glossary-count')).toHaveText(/^0 términos/);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('glossary')).toHaveCount(0);
  await expect(page.getByTestId('glossary-open')).toBeFocused();
  expect(errors).toEqual([]);
});

test('(a) con la precarga hecha, el glosario abre sin conexión', async ({ page, context }) => {
  await page.goto('/');
  // La precarga marca <html data-glossary-ready="true"> cuando los módulos ya se evaluaron (sin esperas fijas).
  await page.locator('html[data-glossary-ready="true"]').waitFor({ state: 'attached', timeout: 20_000 });
  await context.setOffline(true);
  await openGlossary(page);
  await expect(page.getByTestId('glossary')).toBeVisible();
  await page.getByTestId('glossary-search').fill('lakehouse');
  await expect(page.getByTestId('glossary').locator('dt').first()).toBeVisible();
  await context.setOffline(false);
});

test('(b) sin precarga y sin conexión el glosario avisa con reintento y no rompe la página', async ({ page, context }) => {
  const errors = watchConsole(page);
  await context.route(/GlossaryPanel|glossary-[\w-]+\.js/, (route) => route.abort());
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Data Visual Lab' })).toBeVisible();
  await openGlossary(page);
  const dialog = page.getByTestId('glossary-error');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('role', 'dialog');
  await expect(dialog.getByRole('alert')).toHaveText(LOAD_ERROR);
  await expect(page.getByTestId('glossary-retry')).toBeFocused();
  // La biblioteca sigue viva detrás del aviso.
  await expect(page.getByRole('heading', { level: 1, name: 'Data Visual Lab' })).toBeVisible();
  // Con la red de vuelta, «Reintentar» carga el glosario.
  await context.unroute(/GlossaryPanel|glossary-[\w-]+\.js/);
  await page.getByTestId('glossary-retry').click();
  await expect(page.getByTestId('glossary')).toBeVisible();
  await expect(page.getByTestId('glossary-search')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('glossary-open')).toBeFocused();
  expect(errors).toEqual([]);
});

test('(b2) el aviso del glosario se cierra con Escape y devuelve el foco', async ({ page, context }) => {
  await context.route(/GlossaryPanel|glossary-[\w-]+\.js/, (route) => route.abort());
  await page.goto('/');
  await openGlossary(page);
  await expect(page.getByTestId('glossary-error')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('glossary-error')).toHaveCount(0);
  await expect(page.getByTestId('glossary-open')).toBeFocused();
});

test('(c)(d) un simulador no visitado sin conexión muestra la frontera de error y se vuelve a la biblioteca', async ({ page, context }) => {
  const errors = watchConsole(page);
  await page.goto('/');
  await expect(page.getByTestId('open-medallion')).toBeVisible();
  await context.setOffline(true);
  await page.getByTestId('open-medallion').click();
  const heading = page.getByRole('heading', { level: 1, name: 'No se pudo cargar la simulación' });
  await expect(heading).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();
  // (d) Volver a la biblioteca sin conexión funciona.
  await page.getByRole('link', { name: 'Volver a la biblioteca' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Data Visual Lab' })).toBeVisible();
  await expect(page.getByTestId('open-medallion')).toBeVisible();
  // React registra en consola el error que captura la frontera: es el aviso esperado, no un fallo.
  expect(errors.filter((e) => !/ModuleLoadError/.test(e))).toEqual([]);
  await context.setOffline(false);
});

test('(c2) «Reintentar» abre el simulador cuando vuelve la conexión', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByTestId('open-etl-vs-elt')).toBeVisible();
  await context.setOffline(true);
  await page.getByTestId('open-etl-vs-elt').click();
  await expect(page.getByRole('heading', { level: 1, name: 'No se pudo cargar la simulación' })).toBeVisible();
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /ETL vs\. ELT/ })).toBeVisible();
});
