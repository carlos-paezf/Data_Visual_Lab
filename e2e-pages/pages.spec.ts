import { expect, test, type Page } from '@playwright/test';
import { codeMark } from '../src/shared/modes/modes';

/**
 * Pruebas de publicación (docs/github-pages.md, «Pruebas»). Se ejecutan contra el build de producción servido bajo
 * /Data_Visual_Lab/ por scripts/serve-pages.mjs (playwright.pages.config.ts), nunca contra el servidor de desarrollo.
 * Criterios: biblioteca desde subdirectorio, enlaces directos a todos los simuladores, capítulos y variantes,
 * recarga, atrás y adelante, regreso a la biblioteca, copiar y reutilizar enlaces, parámetros inválidos, candado de
 * evaluación, catalog.json, recursos compilados, CSP y ausencia de ganchos de depuración.
 */

interface PubVariant { id: string; title: string; href: string }
interface PubChapter { id: string; title: string; href: string; objectives: string[]; variants: PubVariant[] }
interface PubSim { id: string; title: string; status: 'available' | 'planned'; href?: string; modes?: string[]; chapters?: PubChapter[] }
interface PubCatalog { schemaVersion: number; app: { commit: string | null }; simulations: PubSim[] }

const BASE_PATH = '/Data_Visual_Lab/';

/** Errores de la página: excepciones, console.error, violaciones de CSP y recursos que fallan o responden ≥ 400. */
function watch(page: Page) {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${String(e)}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console.error: ${m.text()}`); });
  // Una petición abortada por una navegación o recarga (p. ej. la precarga en reposo del glosario) no es un fallo.
  page.on('requestfailed', (r) => {
    const why = r.failure()?.errorText ?? '';
    if (!/ERR_ABORTED|cancelled|Load request cancelled/i.test(why)) problems.push(`requestfailed: ${r.url()} ${why}`);
  });
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`); });
  return problems;
}

async function cspViolations(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __cspViolations: string[] }).__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { __cspViolations: string[] }).__cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  return () => page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations);
}

let catalog: PubCatalog;
const available = () => catalog.simulations.filter((s): s is Required<PubSim> => s.status === 'available');

test.beforeAll(async ({ request }) => {
  const res = await request.get('catalog.json');
  expect(res.status()).toBe(200);
  catalog = await res.json();
});

const ready = (page: Page, id: string) => page.locator(`.app[data-module="${id}"][data-ready="true"]`).waitFor({ timeout: 20_000 });
const chapterValue = (page: Page) => page.locator('#chapter-select').inputValue();
/** Navegación dentro del documento, como un enlace: cambia el fragmento y crea una entrada de historial. */
const goHash = (page: Page, hash: string) => page.evaluate((h) => { window.location.hash = h; }, hash);

test.describe('publicación bajo /Data_Visual_Lab/', () => {
  test('1 y 11. la biblioteca carga desde el subdirectorio con todos los recursos compilados', async ({ page }) => {
    const problems = watch(page);
    const violations = await cspViolations(page);
    await page.goto('./');
    expect(new URL(page.url()).pathname).toBe(BASE_PATH);
    await expect(page.getByRole('heading', { level: 1, name: 'Data Visual Lab' })).toBeVisible();
    for (const s of available()) await expect(page.getByTestId(`open-${s.id}`)).toBeVisible();
    for (const s of catalog.simulations.filter((x) => x.status === 'planned')) {
      await expect(page.getByTestId(`planned-${s.id}`)).toBeVisible();
      await expect(page.getByTestId(`open-${s.id}`)).toHaveCount(0);
    }
    // Los recursos se pidieron bajo /Data_Visual_Lab/ (rutas relativas), nunca desde la raíz del dominio.
    const assets = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname));
    expect(assets.length).toBeGreaterThan(0);
    for (const a of assets) expect(a.startsWith('/Data_Visual_Lab/')).toBe(true);
    expect(await violations()).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('2, 11 y 12. todos los simuladores abren por enlace directo; chunks, CSP y sin ganchos de depuración', async ({ page }) => {
    test.setTimeout(180_000);
    const problems = watch(page);
    const violations = await cspViolations(page);
    for (const s of available()) {
      await page.goto(`./${s.href.slice(2)}`);
      await ready(page, s.id);
      await expect(page.locator('.app .stage')).toBeVisible();
      await expect(page).toHaveTitle(new RegExp(`^${s.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} — Data Visual Lab$`));
      const hooks = await page.evaluate(() => Object.keys(window).filter((k) => k.startsWith('__dvl')));
      expect(hooks, `ganchos de depuración en ${s.id}`).toEqual([]);
    }
    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/unsafe-/);
    const chunks = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname).filter((p) => p.endsWith('.js')));
    expect(chunks.length).toBeGreaterThan(available().length);
    for (const c of chunks) expect(c).toMatch(/^\/Data_Visual_Lab\/assets\//);
    expect(await violations()).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('3 y 10. cada capítulo publicado en catalog.json abre ese capítulo; las variantes, esa variante', async ({ page }) => {
    test.setTimeout(240_000);
    const problems = watch(page);
    for (const s of available()) {
      // Un documento nuevo por simulador: WebKit limita a 100 cada 10 s las navegaciones de fragmento y las llamadas
      // a `replaceState` de un documento y, al superarlo, descarta en silencio el `location.hash` de la prueba. El
      // recorrido de los 109 capítulos en segundos lo agotaría; un uso humano no se acerca a ese ritmo.
      await page.goto('about:blank');
      await page.goto(`./${s.href.slice(2)}`);
      await ready(page, s.id);
      for (const c of s.chapters) {
        await goHash(page, c.href.slice(2));
        await expect.poll(() => chapterValue(page), { message: `${s.id} capítulo ${c.id}` }).toBe(c.id);
        await expect(page.getByTestId('link-notice'), `${s.id} capítulo ${c.id}: aviso inesperado`).toHaveCount(0);
      }
      // Una variante no predeterminada por simulador (la segunda del primer capítulo que tenga dos o más).
      const withVariants = s.chapters.find((c) => c.variants.length > 1);
      if (withVariants) {
        const v = withVariants.variants[1];
        await goHash(page, v.href.slice(2));
        await expect.poll(() => chapterValue(page)).toBe(withVariants.id);
        await expect(page.locator('#variant-select')).toHaveValue(v.id);
        await expect(page.getByTestId('link-notice')).toHaveCount(0);
        // La URL refleja la variante elegida.
        expect(decodeURIComponent(new URL(page.url()).hash)).toContain(`variant=${v.id}`);
      }
    }
    expect(problems).toEqual([]);
  });

  test('4. recargar conserva simulador, capítulo, variante y modo, también tras cambiarlos dentro del simulador', async ({ page }) => {
    const problems = watch(page);
    const s = available().find((x) => x.chapters.some((c) => c.variants.length > 1))!;
    const c = s.chapters.find((x) => x.variants.length > 1)!;
    await page.goto(`./#/sim/${s.id}?chapter=${c.id}&variant=${encodeURIComponent(c.variants[1].id)}&mode=presentation`);
    await ready(page, s.id);
    await expect(page.locator('.app')).toHaveAttribute('data-mode', 'presentation');
    await page.reload();
    await ready(page, s.id);
    expect(await chapterValue(page)).toBe(c.id);
    await expect(page.locator('#variant-select')).toHaveValue(c.variants[1].id);
    await expect(page.locator('.app')).toHaveAttribute('data-mode', 'presentation');
    // Cambio dentro del simulador: la URL se sustituye (sin historial) y la recarga lo conserva.
    await page.getByTestId('mode-exploration').click();
    const other = s.chapters.find((x) => x.id !== c.id)!;
    await page.locator('#chapter-select').selectOption(other.id);
    await expect.poll(() => new URL(page.url()).hash).toMatch(new RegExp(`^#/sim/${s.id}\\?chapter=${other.id}(&variant=[^&]+)?&mode=exploration$`));
    await page.reload();
    await ready(page, s.id);
    expect(await chapterValue(page)).toBe(other.id);
    await expect(page.locator('.app')).toHaveAttribute('data-mode', 'exploration');
    await expect(page.getByTestId('link-notice')).toHaveCount(0);
    expect(problems).toEqual([]);
  });

  test('5 y 6. atrás y adelante entre biblioteca, simuladores y capítulos; regreso a la biblioteca', async ({ page }) => {
    const problems = watch(page);
    const [a, b] = available();
    await page.goto('./');
    await page.getByTestId(`open-${a.id}`).click();
    await ready(page, a.id);
    await goHash(page, a.chapters[1].href.slice(2));
    await expect.poll(() => chapterValue(page)).toBe(a.chapters[1].id);
    await goHash(page, b.href.slice(2));
    await ready(page, b.id);

    await page.goBack();
    await ready(page, a.id);
    await expect.poll(() => chapterValue(page)).toBe(a.chapters[1].id);
    // La primera entrada del simulador quedó sustituida por su URL canónica (capítulo inicial): volver a ella
    // reabre ese capítulo, no el último visitado.
    await page.goBack();
    await expect.poll(() => chapterValue(page)).toBe(a.chapters[0].id);
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: 'Data Visual Lab' })).toBeVisible();
    await page.goForward();
    await ready(page, a.id);
    await expect.poll(() => chapterValue(page)).toBe(a.chapters[0].id);
    await page.goForward();
    await expect.poll(() => chapterValue(page)).toBe(a.chapters[1].id);
    await page.goForward();
    await ready(page, b.id);

    // Un cambio de capítulo dentro del simulador no crea entradas de historial: «atrás» vuelve al destino anterior.
    await page.locator('#chapter-select').selectOption(b.chapters[2].id);
    await page.locator('#chapter-select').selectOption(b.chapters[3].id);
    await page.goBack();
    await ready(page, a.id);
    await expect.poll(() => chapterValue(page)).toBe(a.chapters[1].id);

    // Regreso a la biblioteca desde la cabecera del simulador.
    await page.getByTestId('library-link').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Data Visual Lab' })).toBeVisible();
    expect(new URL(page.url()).hash).toBe('#/');
    expect(problems).toEqual([]);
  });

  test('5b. atrás y adelante restauran también el modo y la variante de cada entrada', async ({ page }) => {
    const problems = watch(page);
    const s = available().find((x) => x.chapters.some((c) => c.variants.length > 1))!;
    const c = s.chapters.find((x) => x.variants.length > 1)!;
    await page.goto(`./#/sim/${s.id}?chapter=${c.id}`);
    await ready(page, s.id);
    await goHash(page, `#/sim/${s.id}?chapter=${c.id}&variant=${encodeURIComponent(c.variants[1].id)}&mode=presentation`);
    await expect(page.locator('.app')).toHaveAttribute('data-mode', 'presentation');
    await expect(page.locator('#variant-select')).toHaveValue(c.variants[1].id);
    await page.goBack();
    await expect(page.locator('.app')).toHaveAttribute('data-mode', 'exploration');
    await expect(page.locator('#variant-select')).toHaveValue(c.variants[0].id);
    await page.goForward();
    await expect(page.locator('.app')).toHaveAttribute('data-mode', 'presentation');
    await expect(page.locator('#variant-select')).toHaveValue(c.variants[1].id);
    await expect(page.getByTestId('link-notice')).toHaveCount(0);
    expect(problems).toEqual([]);
  });

  test('5c. a 1280×720 la cabecera de cada simulador muestra «Copiar enlace» sin desbordar', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 720 });
    for (const s of available()) {
      await page.goto(`./${s.href.slice(2)}`);
      await ready(page, s.id);
      const button = page.getByTestId('copy-link');
      await expect(button, s.id).toBeVisible();
      const box = (await button.boundingBox())!;
      expect(box.x + box.width, `${s.id}: botón dentro de la ventana`).toBeLessThanOrEqual(1280);
      const overflow = await page.locator('.app-header').evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow, `${s.id}: la cabecera no desborda`).toBeLessThanOrEqual(1);
      // El panel se abre, se maneja con teclado y Escape devuelve el foco al botón.
      await button.click();
      await expect(page.getByTestId('copy-link-chapter')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('copy-link-chapter')).toHaveCount(0);
      await expect(button).toBeFocused();
    }
  });

  test('7. copiar enlace (simulación, capítulo y completo) y reutilizarlo en otra pestaña', async ({ page, context, browserName }) => {
    const problems = watch(page);
    if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const s = available().find((x) => x.chapters.some((c) => c.variants.length > 1))!;
    const c = s.chapters.find((x) => x.variants.length > 1)!;
    await page.goto(`./#/sim/${s.id}?chapter=${c.id}&variant=${encodeURIComponent(c.variants[1].id)}&mode=laboratory`);
    await ready(page, s.id);

    const copied: Record<string, string> = {};
    for (const scope of ['simulation', 'chapter', 'full'] as const) {
      await page.getByTestId('copy-link').click();
      await page.getByTestId(`copy-link-${scope}`).click();
      const out = page.getByTestId('copy-link-url');
      await expect(out).toBeVisible();
      copied[scope] = (await out.evaluate((el) => (el instanceof HTMLInputElement ? el.value : el.textContent ?? ''))).trim();
      if (browserName === 'chromium') expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(copied[scope]);
      await page.keyboard.press('Escape');
    }
    const origin = new URL(page.url()).origin;
    expect(copied.simulation).toBe(`${origin}${BASE_PATH}#/sim/${s.id}`);
    expect(copied.chapter).toBe(`${origin}${BASE_PATH}#/sim/${s.id}?chapter=${c.id}`);
    expect(copied.full).toBe(`${origin}${BASE_PATH}#/sim/${s.id}?chapter=${c.id}&variant=${encodeURIComponent(c.variants[1].id)}&mode=laboratory`);

    const other = await context.newPage();
    const otherProblems = watch(other);
    await other.goto(copied.full);
    await ready(other, s.id);
    expect(await chapterValue(other)).toBe(c.id);
    await expect(other.locator('#variant-select')).toHaveValue(c.variants[1].id);
    await expect(other.locator('.app')).toHaveAttribute('data-mode', 'lab');
    expect([...problems, ...otherProblems]).toEqual([]);
  });

  test('8. rutas y parámetros inválidos muestran un mensaje comprensible y permiten volver', async ({ page }) => {
    const s = available()[0];
    await page.goto(`./#/sim/${s.id}?chapter=99999&foo=1&mode=root`);
    await ready(page, s.id);
    const notice = page.getByTestId('link-notice');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('99999');
    await expect(notice).toContainText('foo');
    expect(await chapterValue(page)).toBe(s.chapters[0].id);
    await page.getByTestId('link-notice-close').click();
    await expect(notice).toHaveCount(0);

    await page.goto('./#/sim/no-existe');
    await expect(page.getByRole('alert')).toContainText('no-existe');
    await page.goto('./#/cualquier/cosa');
    await expect(page.getByTestId('route-invalid')).toBeVisible();
    await page.goto(`./#/sim/${s.id}?chapter=99999`);
    await ready(page, s.id);
    await page.getByTestId('link-notice').getByRole('link', { name: 'Volver a la biblioteca' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Data Visual Lab' })).toBeVisible();
  });

  test('9. un enlace no desactiva el candado de evaluación ni revela respuestas', async ({ page }) => {
    const problems = watch(page);
    const s = available().find((x) => x.chapters.some((c) => c.variants.length > 1))!;
    const c = s.chapters.find((x) => x.variants.length > 1)!;
    // Evaluación protegida en curso en esta pestaña (lo que deja el docente al activarla con código).
    // Se siembra UNA vez (no en cada carga): la recarga posterior prueba que la app conserva la protección.
    await page.goto('./');
    await page.evaluate(([key, mark]) => sessionStorage.setItem(key, mark), [`dvl:${s.id}:eval`, codeMark('docente-1234')!]);
    await goHash(page, `#/sim/${s.id}?chapter=${c.id}&mode=exploration&unlock=1&answersUnlocked=true`);
    await ready(page, s.id);
    await expect(page.locator('.app')).toHaveAttribute('data-mode', 'evaluation');
    await expect(page.getByTestId('objective-hidden')).toBeVisible();
    await expect(page.getByTestId('link-notice')).toContainText('evaluación en curso');
    // Con candado la variante no aparece en la URL ni en el enlace copiado, aunque se pida una.
    await goHash(page, `#/sim/${s.id}?chapter=${c.id}&variant=${encodeURIComponent(c.variants[1].id)}`);
    await expect.poll(() => chapterValue(page)).toBe(c.id);
    await expect.poll(() => decodeURIComponent(new URL(page.url()).hash)).toBe(`#/sim/${s.id}?chapter=${c.id}&mode=evaluation`);
    await page.getByTestId('copy-link').click();
    await page.getByTestId('copy-link-full').click();
    const url = await page.getByTestId('copy-link-url').evaluate((el) => (el instanceof HTMLInputElement ? el.value : el.textContent ?? ''));
    expect(url).not.toContain('variant=');
    expect(url).toContain('mode=evaluation');
    await page.keyboard.press('Escape');
    // Recargar no abandona la evaluación ni su protección: salir desde la interfaz sigue exigiendo el código.
    await page.reload();
    await ready(page, s.id);
    await expect(page.locator('.app')).toHaveAttribute('data-mode', 'evaluation');
    await expect(page.getByTestId('objective-hidden')).toBeVisible();
    await page.getByTestId('mode-exploration').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.app')).toHaveAttribute('data-mode', 'evaluation');
    expect(await page.evaluate((key) => sessionStorage.getItem(key), `dvl:${s.id}:eval`)).toBe(codeMark('docente-1234'));
    expect(problems).toEqual([]);
  });

  test('10. catalog.json: esquema, identificadores únicos, sin respuestas y consultable desde otro origen', async ({ page, request }) => {
    expect(catalog.schemaVersion).toBe(1);
    const ids = catalog.simulations.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of available()) {
      const chapterIds = s.chapters.map((c) => c.id);
      expect(new Set(chapterIds).size).toBe(chapterIds.length);
      // Subconjunto ordenado de los cuatro modos. Sin enumerar identificadores (A.8): lo que se espera de cada simulador se deriva de
      // lo que publica. Un simulador que no ofrece el modo «laboratorio» tiene su laboratorio como capítulo final, así que ese
      // capítulo se reconoce por su título (/laboratorio/i); si no lo es, el simulador debe ofrecer los cuatro modos. La regla no se
      // puede aplicar a la inversa (laboratorio final ⇒ tres modos): siete de los nueve módulos publican un capítulo final
      // «Laboratorio» Y el modo «laboratorio», y el catálogo (schemaVersion 1) no expone nada que los distinga por el capítulo.
      const order = ['presentation', 'exploration', 'laboratory', 'evaluation'];
      expect(s.modes).toEqual(order.filter((m) => s.modes.includes(m)));
      expect(s.modes).toEqual(expect.arrayContaining(['exploration', 'evaluation']));
      const lastChapter = s.chapters[s.chapters.length - 1];
      if (s.modes.includes('laboratory')) expect(s.modes, `${s.id}: con «laboratorio» ofrece los cuatro modos`).toEqual(order);
      else {
        expect(lastChapter.title, `${s.id}: sin el modo «laboratorio», su laboratorio es el capítulo final`).toMatch(/laboratorio/i);
        expect(s.modes, `${s.id}: sin «laboratorio» ofrece presentación, exploración y evaluación`).toEqual(['presentation', 'exploration', 'evaluation']);
      }
    }
    for (const s of catalog.simulations.filter((x) => x.status === 'planned')) {
      expect(s.href).toBeUndefined();
      expect(s.chapters).toBeUndefined();
    }
    const res = await request.get('catalog.json');
    const raw = await res.text();
    for (const k of ['"answer"', '"why"', '"misconceptions"', '"questions"', '"evalCode"']) expect(raw).not.toContain(k);
    // GitHub Pages envía esta cabecera (comprobado en la URL publicada); el servidor de prueba la imita.
    expect(res.headers()['access-control-allow-origin']).toBe('*');

    // Consulta desde otro origen: una página de otro origen local pide el JSON con fetch (un dominio público simulado
    // lo bloquearía Private Network Access de Chromium hacia 127.0.0.1). Si CORS lo impidiera, fetch fallaría.
    // `Access-Control-Allow-Origin` no es legible desde JS: se comprueba arriba.
    const live = process.env.DVL_PAGES_URL;
    const catalogUrl = live ? new URL('catalog.json', live).href : `http://127.0.0.1:4180${BASE_PATH}catalog.json`;
    // Local: `localhost` y `127.0.0.1` son orígenes distintos; la página (un 404 fuera del prefijo) no tiene la CSP
    // del sitio. Despliegue real: una página de un curso ficticio servida por la propia prueba (route) pide el JSON
    // publicado; la petición al catálogo sí sale a la red y la CORS es la real de GitHub Pages.
    const host = live ? 'https://curso.example.test' : 'http://localhost:4180';
    if (live) await page.route(`${host}/**`, (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Curso</title>' }));
    await page.goto(`${host}/curso/`);
    const fetched = await page.evaluate(async (u) => {
      const r = await fetch(u, { mode: 'cors' });
      return { ok: r.ok, origin: location.origin, schema: (await r.json()).schemaVersion };
    }, catalogUrl);
    expect(fetched).toEqual({ ok: true, origin: host, schema: 1 });
  });
});
