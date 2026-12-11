import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { saveDocShot } from './helpers';

/**
 * Gobernanza de datos · F3 (interfaz): R2 (candado) y R4 (accesibilidad y experiencia), A.18. Se ejecuta en Chromium y WebKit.
 * El acceso `window.__dvl_dg` existe solo en desarrollo o con VITE_DVL_BENCH=1.
 */
const ROUTE = '/#/sim/data-governance';
const READY = '.app[data-module="data-governance"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SHOTS = 'docs/data-governance/capturas';

async function open(page: Page, route = ROUTE, keepMode = false): Promise<void> {
  await page.goto(route);
  await page.locator(READY).waitFor();
  if (!keepMode) await page.evaluate(`window.__dvl_dg.modes.setMode('exploration')`);
  await page.locator('.dg-stage').first().waitFor();
}
/** Abre un capítulo y una variante (opcional) y lleva la reproducción a una posición. */
async function go(page: Page, chapter: number, variant?: string, position?: number, stage?: string): Promise<void> {
  await page.evaluate(`(() => { const { store, playback } = window.__dvl_dg; const s = store.getState(); s.setChapter(${chapter}); ${variant ? `s.setVariant('${variant}');` : ''} ${stage ? `store.getState().set({ stage: '${stage}' });` : ''} ${position !== undefined ? `playback.seek(${position});` : ''} })()`);
  await page.waitForTimeout(350);
}
const scrollTop = (page: Page) => page.locator('.dg-scroll').evaluate((el) => el.scrollTop);

test.describe('F3 · R4-M1: el desplazamiento al cambiar de capítulo', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('cambiar de capítulo o de variante deja la vista arriba; avanzar hasta el final dentro de la misma combinación sí desplaza', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page);
    await go(page, 1, 'm01', 6);
    // Dentro de la misma combinación: volver al inicio y avanzar hasta el final lleva la vista a la conclusión.
    await go(page, 1, undefined, 0);
    await page.evaluate('window.__dvl_dg.playback.seek(6)');
    const overflow = await page.locator('.dg-scroll').evaluate((el) => el.scrollHeight - el.clientHeight);
    expect(overflow, 'la prueba exige contenido que desborde').toBeGreaterThan(0);
    await expect.poll(() => scrollTop(page)).toBeGreaterThan(0);
    // Cambiar de capítulo: la vista vuelve al inicio aunque el capítulo se abra en su final.
    await go(page, 2);
    expect(await scrollTop(page)).toBe(0);
    await go(page, 3);
    expect(await scrollTop(page)).toBe(0);
    await go(page, 1);
    expect(await scrollTop(page)).toBe(0);
    // Cambiar de variante también.
    await page.evaluate('window.__dvl_dg.playback.seek(0)');
    await page.evaluate('window.__dvl_dg.playback.seek(6)');
    await expect.poll(() => scrollTop(page)).toBeGreaterThan(0);
    await go(page, 1, 'm02');
    expect(await scrollTop(page)).toBe(0);
  });

  test('con el desplazamiento al máximo, pasar a otro capítulo no lo conserva', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page);
    await go(page, 1, 'm01', 6);
    await page.locator('.dg-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight; });
    expect(await scrollTop(page)).toBeGreaterThan(0);
    await go(page, 4);
    expect(await scrollTop(page)).toBe(0);
  });
});

test.describe('F3 · R4-M2: la conclusión del laboratorio espera al contraste', () => {
  test('capítulo 16 en exploración: sin conclusión hasta contrastar el caso', async ({ page, browserName }) => {
    await open(page);
    await go(page, 16, 'a', 6);
    await expect(page.getByTestId('lab-view')).toBeVisible();
    await expect(page.getByTestId('chapter-conclusion')).toHaveCount(0);
    await expect(page.getByTestId('chapter-conclusion-pending')).toBeVisible();
    expect(await page.getByTestId('chapter-closing').innerText()).not.toContain('Permitir con obligaciones');
    await saveDocShot(page, browserName, `${SHOTS}/f3-cap16-conclusion-oculta.png`);
    await page.getByTestId('lab-outcome-PERMIT+O').check();
    await page.getByTestId('lab-principal').selectOption('rule-permit');
    await page.getByTestId('lab-run').click();
    await expect(page.getByTestId('chapter-conclusion')).toBeVisible();
    await expect(page.getByTestId('chapter-conclusion-pending')).toHaveCount(0);
    await saveDocShot(page, browserName, `${SHOTS}/f3-cap16-conclusion-tras-contraste.png`);
  });
});

test.describe('F3 · R2: candado', () => {
  test('la tarjeta de solicitud muestra el rótulo neutro y no el código del caso', async ({ page }) => {
    await open(page);
    await go(page, 11, 'sla-incumplido', 6, 'engine');
    const card = page.getByTestId('request-card');
    const code = await card.locator('h2 code').innerText();
    await page.evaluate(`window.__dvl_dg.modes.setMode('evaluation', 'clave-7')`);
    await page.waitForTimeout(250);
    const label = (await card.getAttribute('aria-label')) ?? '';
    expect(label).toMatch(/^Tarjeta de solicitud (Variante|Caso|Escenario|[A-Za-zÁ-ú]+) [A-Z]$/);
    expect(label).not.toContain(code);
    expect(await card.locator('h2').innerText()).not.toContain(code);
  });

  test('un enlace profundo con mode=evaluation no fija la variante', async ({ page }) => {
    await open(page, `${ROUTE}?chapter=11&variant=sla-incumplido&mode=evaluation`, true);
    const state = await page.evaluate<{ variantId: string; mode: string }>(`({ variantId: window.__dvl_dg.store.getState().variantId, mode: window.__dvl_dg.modes.getState().mode })`);
    expect(state.mode).toBe('evaluation');
    expect(state.variantId).not.toBe('sla-incumplido');
    expect(await page.evaluate('location.hash')).not.toContain('sla-incumplido');
    // El rechazo no nombra la variante ni delata cuál es la pedida.
    const body = await page.locator('body').innerText();
    expect(body).not.toContain('sla-incumplido');
  });

  test('sin el candado, el mismo enlace sí fija la variante', async ({ page }) => {
    await open(page, `${ROUTE}?chapter=11&variant=sla-incumplido&mode=exploration`, true);
    expect(await page.evaluate('window.__dvl_dg.store.getState().variantId')).toBe('sla-incumplido');
  });
});

test.describe('F3 · R4-M3: fases y vistas que no se derivan de ellas', () => {
  test('la auditoría muestra el aviso y la fase 0 no dice «sin fases aplicadas»', async ({ page, browserName }) => {
    await open(page);
    await go(page, 13, undefined, 0);
    const note = page.getByTestId('instant-note');
    await expect(note).toBeVisible();
    await expect(note).toHaveAttribute('role', 'note');
    await expect(note).toContainText('instante de la variante');
    const narrative = page.getByTestId('narrative-idle');
    await expect(narrative).not.toContainText('Sin fases aplicadas');
    expect(await page.getByTestId('announcer').innerText()).not.toMatch(/sin fases aplicadas/i);
    expect(await page.getByTestId('progress-detail').innerText()).not.toMatch(/sin fases aplicadas/i);
    await saveDocShot(page, browserName, `${SHOTS}/f3-cap13-auditoria-fase0.png`);
  });

  test('en el motor no hay aviso y el texto de la fase 0 se conserva; las demás vistas del capítulo 10 sí lo llevan', async ({ page, browserName }) => {
    await open(page);
    await go(page, 10, undefined, 0, 'engine');
    await expect(page.getByTestId('instant-note')).toHaveCount(0);
    await expect(page.getByTestId('narrative-idle')).toContainText('Sin fases aplicadas');
    await go(page, 10, undefined, 3, 'lifecycle');
    await expect(page.getByTestId('instant-note')).toContainText('Motor de políticas');
    await saveDocShot(page, browserName, `${SHOTS}/f3-cap10-ciclo-de-vida-aviso.png`);
  });

  test('todas las vistas sin fases llevan el aviso', async ({ page }) => {
    await open(page);
    const cases: [number, string][] = [[2, 'raci'], [3, 'catalog'], [6, 'permissions'], [7, 'grants'], [10, 'lifecycle'], [11, 'contract'], [13, 'audit'], [14, 'impact'], [15, 'indicators']];
    for (const [chapter, stage] of cases) {
      await go(page, chapter, undefined, 2, stage);
      await expect(page.getByTestId('instant-note'), `${chapter}/${stage}`).toBeVisible();
    }
    for (const [chapter, stage] of [[1, 'engine'], [9, 'comparator']] as [number, string][]) {
      await go(page, chapter, undefined, 2, stage);
      await expect(page.getByTestId('instant-note'), `${chapter}/${stage}`).toHaveCount(0);
    }
  });
});

test.describe('F3 · R4-M4: las variantes cambian lo que se ve', () => {
  test('capítulo 4: «antes de la deriva» y «tras reclasificar» muestran retículas distintas', async ({ page, browserName }) => {
    await open(page);
    await go(page, 4, 'm03', 6);
    await page.getByTestId('catalog-tab-clasificacion').click();
    const lat = page.getByTestId('lattice-matrix');
    await expect(lat).toBeVisible();
    await expect(page.getByTestId('lattice-instant')).toBeVisible();
    const now = (variant: string) => page.evaluate(`(() => { window.__dvl_dg.store.getState().setVariant('${variant}'); window.__dvl_dg.playback.seek(6); })()`).then(() => page.waitForTimeout(250)).then(() => page.locator('[data-testid^="lat-correo-"][data-now="true"]').getAttribute('data-testid'));
    const before = await page.locator('[data-testid^="lat-correo-"][data-now="true"]').getAttribute('data-testid');
    await saveDocShot(page, browserName, `${SHOTS}/f3-cap04-antes-de-la-deriva.png`);
    const after = await now('m03-reclasificado');
    expect(after).not.toBe(before);
    expect(before).toBe('lat-correo-confidencial');
    expect(after).toBe('lat-correo-interno');
    await saveDocShot(page, browserName, `${SHOTS}/f3-cap04-tras-reclasificar.png`);
    await expect(page.locator('tr.is-current')).toHaveCount(1);
  });

  test('capítulo 6: la matriz de permisos resalta la solicitud de la variante', async ({ page, browserName }) => {
    await open(page);
    await go(page, 6, 'm01', 6);
    const marked = () => page.locator('[data-testid="perm-matrix"] [data-current="true"]').first();
    await expect(marked()).toBeVisible();
    await expect(marked()).toContainText('solicitud de la variante');
    const first = await page.locator('[data-testid="perm-matrix"] .dg-perm-cell.is-current').first().getAttribute('data-testid');
    await saveDocShot(page, browserName, `${SHOTS}/f3-cap06-m01.png`);
    await go(page, 6, 'm21', 6);
    await expect(marked()).toBeVisible();
    const second = await page.locator('[data-testid="perm-matrix"] .dg-perm-cell.is-current').first().getAttribute('data-testid');
    expect(second).not.toBe(first);
    await saveDocShot(page, browserName, `${SHOTS}/f3-cap06-m21.png`);
  });

  test('capítulo 15: el panel de indicadores nombra la solicitud de la variante', async ({ page, browserName }) => {
    await open(page);
    await go(page, 15, 'm26sin', 6);
    const cur = page.getByTestId('indicators-current');
    await expect(cur).toBeVisible();
    const a = await cur.innerText();
    await saveDocShot(page, browserName, `${SHOTS}/f3-cap15-m26sin.png`);
    await go(page, 15, 'm26con', 6);
    const b = await cur.innerText();
    expect(b).not.toBe(a);
    await saveDocShot(page, browserName, `${SHOTS}/f3-cap15-m26con.png`);
    await page.evaluate(`window.__dvl_dg.modes.setMode('evaluation', 'clave-7')`);
    await page.waitForTimeout(250);
    expect(await cur.innerText()).not.toMatch(/M26/);
  });
});

test.describe('F3 · R4-M5 y B4: cuadrículas', () => {
  test('RACI, retícula y permisos son role=grid con celdas de nombre completo', async ({ page, browserName }) => {
    await open(page);
    await go(page, 2, undefined, 6, 'raci');
    const grid = page.getByRole('grid', { name: 'Matriz RACI' });
    await expect(grid).toBeVisible();
    await expect(grid.getByRole('row').first()).toBeVisible();
    expect(await grid.getByRole('gridcell').count()).toBeGreaterThan(10);
    // Nombre accesible completo (rol, actividad y valor); la letra y los glifos van con aria-hidden y no entran en él.
    const names = await grid.getByRole('gridcell').locator('button').evaluateAll((els) => els.map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()));
    expect(names.every((n) => /^[^,]+, .+: .*(Responsable|Aprobador|Consultado|Informado)/.test(n))).toBe(true);
    expect(names.some((n) => /: .*Aprobador y responsable/.test(n))).toBe(true);
    await expect(grid.getByRole('button', { name: /^Owner, .+: Aprobador/ }).first()).toBeVisible();
    await saveDocShot(page, browserName, `${SHOTS}/f3-cap02-raci-grid.png`);
    await go(page, 4, 'm03', 6, 'catalog');
    await page.getByTestId('catalog-tab-clasificacion').click();
    await expect(page.getByRole('grid', { name: 'Retícula de clasificación' })).toBeVisible();
    expect(await page.getByRole('grid', { name: 'Retícula de clasificación' }).getByRole('gridcell').count()).toBeGreaterThan(8);
    await go(page, 6, 'm01', 6, 'permissions');
    await expect(page.getByRole('grid', { name: 'Matriz de permisos' })).toBeVisible();
    const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
  });

  test('comparador, ciclo de vida, contrato y autorizaciones: una sola parada de tabulación por cuadrícula', async ({ page }) => {
    await open(page);
    const check = async (chapter: number, stage: string, variant?: string) => {
      await go(page, chapter, variant, 6, stage);
      const grids = await page.locator('.dg-view-body table[role="grid"]').evaluateAll((tables) => tables.map((t) => {
        const wrap = t.closest('.dg-table-wrap');
        return { wrapStop: wrap?.getAttribute('tabindex') === '0', stops: t.querySelectorAll('[tabindex="0"]').length };
      }));
      for (const g of grids) { expect(g.wrapStop, `${chapter}/${stage}: contenedor enfocable`).toBe(false); expect(g.stops, `${chapter}/${stage}: celdas en la tabulación`).toBe(1); }
      return grids.length;
    };
    expect(await check(9, 'comparator')).toBeGreaterThan(0);
    expect(await check(10, 'lifecycle')).toBeGreaterThan(0);
    expect(await check(11, 'contract')).toBeGreaterThan(0);
    expect(await check(7, 'grants')).toBeGreaterThan(0);
  });
});

test.describe('F3 · R4-B1: estimador del lote', () => {
  test('un campo vacío, 0 o 401 se marca y no hay estimación', async ({ page, browserName }) => {
    await open(page);
    await go(page, 16, 'a', 6);
    await page.getByTestId('lab-tab-lote').click();
    const cost = page.getByTestId('lab-cost');
    const subjects = page.getByTestId('lab-dataSubjects');
    await subjects.fill('');
    await expect(cost).not.toContainText('NaN');
    await expect(cost).toHaveAttribute('data-level', 'invalid');
    await expect(subjects).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('lab-err-dataSubjects')).toBeVisible();
    await expect(page.getByTestId('lab-batch-run')).toBeDisabled();
    await saveDocShot(page, browserName, `${SHOTS}/f3-lote-campo-vacio.png`);
    await subjects.fill('0');
    await expect(cost).not.toContainText('0 ms');
    await expect(subjects).toHaveAttribute('aria-invalid', 'true');
    await subjects.fill('401');
    await expect(subjects).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('lab-err-dataSubjects')).toContainText('capacidad medida');
    await expect(page.getByTestId('lab-requests')).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('lab-batch-run')).toBeDisabled();
    await subjects.fill('60');
    await expect(subjects).not.toHaveAttribute('aria-invalid', 'true');
    await expect(cost).toHaveAttribute('data-level', /ok|warn/);
    await expect(cost).toContainText('ms');
    await expect(page.getByTestId('lab-batch-run')).toBeEnabled();
  });
});
