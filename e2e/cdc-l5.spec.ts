import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { CH15_VARIANTS } from '../src/simulations/change-data-capture/content/chapters/ch15';
import { runVariant } from '../src/simulations/change-data-capture/state/scenario';
import { saveDocShot } from './helpers';

/**
 * Línea L5: capítulo 15 (reconciliación y gobernanza) y capítulo 16 (laboratorio). Las categorías y las cifras esperadas salen del
 * motor (`runVariant`), nunca se escriben a mano.
 */
const ROUTE = '/#/sim/change-data-capture';
const READY = '.app[data-module="change-data-capture"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SIZES = [[1280, 720], [1366, 768], [1920, 1080], [2560, 1440], [3840, 2160]] as const;
const SHOTS = 'docs/capturas/change-data-capture';

async function open(page: Page, setup = ''): Promise<void> {
  await page.goto(ROUTE);
  await page.locator(READY).waitFor();
  if (setup) await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_cdc; const s = store.getState(); ${setup}; })()`);
  await page.waitForTimeout(150);
}
const watchErrors = (page: Page): string[] => {
  const errors: string[] = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
};
const toEnd = `p.seek(p.getSnapshot().max)`;
const ch15 = (variant: string, extra = '') => `s.setChapter(15); s.setVariant(${JSON.stringify(variant)}); ${extra} ${toEnd}`;
const facts = (i: number, id: string) => runVariant(CH15_VARIANTS[i]).facts.strategies.find((s) => s.id === id)!;

async function register(page: Page, statement = 'Espero que el destino coincida con el oráculo.', divergences = '0', diff = '0'): Promise<void> {
  await page.getByTestId('lab-hyp-statement').fill(statement);
  await page.getByTestId('lab-hyp-divergences').fill(divergences);
  await page.getByTestId('lab-hyp-diff').fill(diff);
  await page.getByTestId('lab-hyp-register').click();
  await expect(page.getByTestId('lab-hypothesis-summary')).toBeVisible();
}

test.describe('L5 · capítulo 15: una categoría por variante', () => {
  test('incremental sin borrados: la clave excedente, su diferencia y CDC sin divergencia', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, ch15('inc-sin-borrados'));
    const inc = facts(0, 'incremental');
    const key = inc.keysByStatus.extra![0];
    await expect(page.getByTestId(`recon-incremental-${key}`)).toHaveAttribute('data-recon', 'extra');
    await expect(page.getByTestId(`recon-cdc-${key}`)).not.toHaveAttribute('data-recon', 'extra');
    await expect(page.getByTestId('recon-incremental-diff')).toContainText(`+${String(inc.diffCOP).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`);
    await expect(page.getByTestId(`recon-detail-incremental-${key}-diff`)).toContainText('+75.000');
    await expect(page.getByTestId('quality-notice')).toContainText('no sustituyen las validaciones de calidad');
    expect(errors).toEqual([]);
  });

  test('edición manual: la clave editada aparece distinta', async ({ page }) => {
    await open(page, ch15('edicion-manual'));
    const key = facts(1, 'cdc').keysByStatus.different![0];
    await expect(page.getByTestId(`recon-cdc-${key}`)).toHaveAttribute('data-recon', 'different');
    await expect(page.getByTestId(`recon-detail-cdc-${key}-diff`)).toContainText('−');
  });

  test('append con evento duplicado: duplicadas con append y ninguna con escritura versionada', async ({ page }) => {
    await open(page, ch15('append-duplicado'));
    for (const key of facts(2, 'append').keysByStatus.duplicate!) {
      await expect(page.getByTestId(`recon-append-${key}`)).toHaveAttribute('data-recon', 'duplicate');
      await expect(page.getByTestId(`recon-versioned-${key}`)).not.toHaveAttribute('data-recon', 'duplicate');
    }
    await expect(page.getByTestId('recon-versioned-diff')).toHaveText('0');
  });

  test('bloqueo por esquema: no evaluable, sin diferencia ni conteo, y el tolerante sí se evalúa', async ({ page }) => {
    await open(page, ch15('bloqueo-esquema'));
    await expect(page.getByTestId('recon-strict-diff')).toHaveText('no evaluable');
    await expect(page.getByTestId('recon-detail-strict-na')).toContainText('No se emite veredicto');
    await expect(page.getByTestId('recon-tolerant-diff')).not.toHaveText('no evaluable');
    await page.getByTestId('view-recon-governance').click();
    await expect(page.getByTestId('gov-strict-not-evaluable-decides')).toHaveText('Equipo de plataforma');
    await expect(page.getByTestId('gov-metric-reconcile.diffCOP-strict')).toHaveAttribute('data-null', 'true');
    await expect(page.getByTestId('gov-metric-reconcile.diffCOP-strict')).toContainText('no disponible');
  });

  test('gobernanza: quién decide por categoría y métricas con definición, unidad y alcance', async ({ page }) => {
    await open(page, ch15('inc-sin-borrados'));
    await page.getByTestId('view-recon-governance').click();
    await expect(page.getByTestId('gov-incremental-extra-decides')).toHaveText('Data steward');
    await expect(page.getByTestId('gov-roles')).toContainText('Propietario del origen');
    await expect(page.getByTestId('gov-roles')).toContainText('Equipo de plataforma');
    const row = page.locator('[data-metric="reconcile.diffCOP"]');
    await expect(row).toContainText('Diferencia monetaria');
    await expect(row).toContainText('pesos (COP)');
    await expect(row).toContainText('reconciliación');
  });

  test('con el candado, ni la matriz ni la gobernanza revelan categorías o diferencias', async ({ page }) => {
    await open(page, `${ch15('inc-sin-borrados')}; m.setMode("evaluation", "clave")`);
    await expect(page.getByTestId('recon-details-hidden')).toBeVisible();
    const text = await page.getByTestId('recon').innerText();
    expect(text).not.toMatch(/sobra|falta|\+75\.000/);
    await expect(page.getByTestId('recon-incremental-T003')).not.toHaveAttribute('data-recon', /.+/);
    await page.getByTestId('view-recon-governance').click();
    await expect(page.getByTestId('gov-hidden')).toBeVisible();
    await expect(page.getByTestId('chapter-conclusion')).toHaveCount(0);
  });

  test('recorre las cuatro variantes sin errores de consola', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, 's.setChapter(15)');
    for (const v of CH15_VARIANTS) {
      await page.evaluate(`window.__dvl_cdc.store.getState().setVariant(${JSON.stringify(v.id)})`);
      await page.evaluate('window.__dvl_cdc.playback.seek(Math.floor(window.__dvl_cdc.playback.getSnapshot().max / 2))');
      await expect(page.getByTestId('recon')).toBeVisible();
      await page.evaluate('window.__dvl_cdc.playback.seek(window.__dvl_cdc.playback.getSnapshot().max)');
      await expect(page.getByTestId('chapter-conclusion')).toBeVisible();
    }
    expect(errors).toEqual([]);
  });
});

test.describe('L5 · capítulo 16: laboratorio', () => {
  test('exige la hipótesis antes de ejecutar, congela los parámetros y compara con el oráculo (100 operaciones)', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, 's.setChapter(16)');
    await expect(page.getByTestId('lab-view')).toBeVisible();
    await expect(page.getByTestId('lab-run')).toBeDisabled();
    await page.getByTestId('lab-preset-cdc-correcto').click();
    await expect(page.getByTestId('lab-param-operations')).toHaveValue('100');
    await register(page);
    await expect(page.getByTestId('lab-param-operations')).toBeDisabled();
    await expect(page.getByTestId('lab-hyp-register')).toHaveCount(0);
    await page.getByTestId('lab-run').click();
    await expect(page.getByTestId('lab-status')).toHaveText('Experimento ejecutado');
    await expect(page.getByTestId('lab-diff-cop')).toHaveText('0');
    await expect(page.getByTestId('lab-oracle')).toContainText('coincide con el motor');
    await expect(page.getByTestId('lab-verdict-divergences')).toContainText('acierto');
    await expect(page.getByTestId('lab-metric-reconcile.divergences')).toHaveText('0');
    expect(errors).toEqual([]);
  });

  test('una hipótesis errada se contrasta con el resultado y «no evaluable» no se muestra como 0', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, 's.setChapter(16)');
    await page.getByTestId('lab-preset-esquema-estricto').click();
    await register(page, 'Espero cero divergencias aunque el esquema es incompatible.');
    await page.getByTestId('lab-run').click();
    await expect(page.getByTestId('lab-status')).toHaveText('Experimento ejecutado');
    await expect(page.getByTestId('lab-recon-na')).toContainText('no evaluable');
    await expect(page.getByTestId('lab-metric-reconcile.divergences')).toContainText('no disponible');
    await expect(page.getByTestId('lab-verdict-verdict')).toContainText('distinto');
    await expect(page.getByTestId('lab-comparison-summary')).toContainText('difiere');
    expect(errors).toEqual([]);
  });

  test('ejecuta 5.000 operaciones mostrando «Ejecutando…» y sin errores de consola', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, 's.setChapter(16)');
    await page.getByTestId('lab-preset-volumen-5000').click();
    await expect(page.getByTestId('lab-param-operations')).toHaveValue('5000');
    await expect(page.getByTestId('lab-experimental-badge')).toHaveCount(0);
    await register(page);
    // El cálculo bloquea el hilo de la página, así que Playwright no puede sondear mientras dura: un observador registra lo que se mostró.
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { __seen: string[] }).__seen = seen;
      new MutationObserver(() => { const b = document.querySelector('[data-testid="lab-run"]')?.textContent ?? ''; const st = document.querySelector('[data-testid="lab-status"]')?.textContent ?? ''; seen.push(`${b}|${st}`); })
        .observe(document.querySelector('[data-testid="lab-view"]')!, { subtree: true, childList: true, characterData: true, attributes: true });
    });
    await page.getByTestId('lab-run').click();
    await expect(page.getByTestId('lab-status')).toHaveText('Experimento ejecutado');
    const seen = await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
    expect(seen.some((x) => x === 'Ejecutando…|Ejecutando el experimento')).toBe(true);
    await expect(page.getByTestId('lab-run')).toHaveText('Ejecutar experimento');
    await expect(page.getByTestId('lab-profile')).toContainText('5.000');
    await expect(page.getByTestId('lab-oracle')).toContainText('coincide con el motor');
    expect(errors).toEqual([]);
  });

  test('volumen ofrecido acotado a 5.000 y experimental rotulado hasta 10.000', async ({ page }) => {
    await open(page, 's.setChapter(16)');
    await page.getByTestId('lab-param-operations').fill('8000');
    await expect(page.getByTestId('lab-requested-operations')).toHaveText('8000');
    await expect(page.getByTestId('lab-accepted-operations')).toHaveText('5000');
    await expect(page.locator('[data-param="operations"]')).toContainText('acotado provisionalmente');
    await page.getByTestId('lab-experimental').check();
    await expect(page.getByTestId('lab-accepted-operations')).toHaveText('8000');
    await expect(page.getByTestId('lab-experimental-badge')).toBeVisible();
    await page.getByTestId('lab-param-operations').fill('99999');
    await expect(page.getByTestId('lab-accepted-operations')).toHaveText('10000');
  });

  test('porcentajes que no suman 100 y combinaciones incompatibles se explican antes de ejecutar', async ({ page }) => {
    await open(page, 's.setChapter(16)');
    await page.getByTestId('lab-param-insertPct').fill('50');
    await page.getByTestId('lab-param-updatePct').fill('30');
    await page.getByTestId('lab-param-deletePct').fill('10');
    await expect(page.getByTestId('lab-accepted-insertPct')).toContainText('50');
    await expect(page.getByTestId('lab-effective-insertPct')).toContainText('56');
    await expect(page.locator('[data-param="insertPct"]')).toContainText('reescalan');
    await page.getByTestId('lab-param-initialRecords').fill('0');
    await expect(page.getByTestId('lab-rejected')).toContainText('sin filas iniciales');
    await page.getByTestId('lab-hyp-statement').fill('Esta hipótesis no se podrá registrar.');
    await page.getByTestId('lab-hyp-divergences').fill('0');
    await page.getByTestId('lab-hyp-diff').fill('0');
    await page.getByTestId('lab-hyp-register').click();
    await expect(page.getByTestId('lab-hyp-errors')).toContainText('sin filas iniciales');
    await expect(page.getByTestId('lab-run')).toBeDisabled();
  });

  test('con el candado el laboratorio muestra sus resultados (experimento activo) y la conclusión sigue oculta', async ({ page }) => {
    await open(page, 's.setChapter(16); m.setMode("evaluation", "clave")');
    await expect(page.getByTestId('lab-active-note')).toBeVisible();
    await page.getByTestId('lab-preset-append-duplicados').click();
    await register(page);
    await page.getByTestId('lab-run').click();
    await expect(page.getByTestId('lab-status')).toHaveText('Experimento ejecutado');
    await expect(page.getByTestId('lab-recon-duplicate')).toBeVisible();
    await page.evaluate(`window.__dvl_cdc.playback.seek(window.__dvl_cdc.playback.getSnapshot().max)`);
    await expect(page.getByTestId('chapter-conclusion')).toHaveCount(0);
  });

  test('«Nuevo experimento» reinicia el laboratorio', async ({ page }) => {
    await open(page, 's.setChapter(16)');
    await page.getByTestId('lab-preset-cdc-correcto').click();
    await register(page);
    await page.getByTestId('lab-reset').click();
    await expect(page.getByTestId('lab-hyp-register')).toBeVisible();
    await expect(page.getByTestId('lab-param-operations')).toBeEnabled();
  });
});

test.describe('L5 · accesibilidad (axe a 1280×720)', () => {
  const lab = async (page: Page, preset: string, mode = '') => {
    await open(page, `s.setChapter(16); ${mode}`);
    await page.getByTestId(`lab-preset-${preset}`).click();
    await register(page);
    await page.getByTestId('lab-run').click();
    await expect(page.getByTestId('lab-status')).toHaveText('Experimento ejecutado');
  };
  const SETUPS: Record<string, (page: Page) => Promise<void>> = {
    'capítulo 15, matriz, bloqueo por esquema': (page) => open(page, ch15('bloqueo-esquema')),
    'capítulo 15, matriz, append': (page) => open(page, ch15('append-duplicado')),
    'capítulo 15, gobernanza, incremental': async (page) => { await open(page, ch15('inc-sin-borrados')); await page.getByTestId('view-recon-governance').click(); },
    'capítulo 15, gobernanza, evaluación': async (page) => { await open(page, `${ch15('edicion-manual')}; m.setMode("evaluation", "clave")`); await page.getByTestId('view-recon-governance').click(); },
    'capítulo 16, laboratorio vacío': (page) => open(page, 's.setChapter(16)'),
    'capítulo 16, laboratorio ejecutado (duplicados)': (page) => lab(page, 'append-duplicados'),
    'capítulo 16, laboratorio ejecutado (no evaluable)': (page) => lab(page, 'esquema-estricto'),
    'capítulo 16, laboratorio ejecutado, evaluación': (page) => lab(page, 'cdc-correcto', 'm.setMode("evaluation", "clave");'),
  };
  for (const [name, setup] of Object.entries(SETUPS)) {
    test(`axe 1280×720 · ${name}`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 720 });
      await setup(page);
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      expect(violations.map((v) => `${v.id} [${v.impact}] ×${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    });
  }
});

test.describe('L5 · cinco resoluciones sin desbordes y capturas', () => {
  for (const [width, height] of SIZES) {
    test.describe(`${width}×${height}`, () => {
      test.use({ viewport: { width, height } });
      const noOverflow = (page: Page) => page.evaluate(() => {
        const root = document.documentElement;
        const wide = Array.from(document.querySelectorAll('.cdc-l5-lab, .cdc-l5-block, .cdc-l5-cards, .cdc-l5-form')).filter((el) => el.getBoundingClientRect().right > root.clientWidth + 1).map((el) => el.className);
        return { sw: root.scrollWidth, cw: root.clientWidth, wide };
      });
      const shot = async (page: Page, browserName: string, name: string, top = true) => {
        if (![1280, 1920].includes(width)) return;
        if (top) await page.evaluate(() => document.querySelector('.cdc-stage')?.scrollTo(0, 0));
        await saveDocShot(page, browserName, `${SHOTS}/${name}-${width}x${height}.png`);
      };

      test('capítulo 15: matriz y gobernanza', async ({ page, browserName }) => {
        await open(page, ch15('inc-sin-borrados'));
        let g = await noOverflow(page);
        expect(g.sw).toBeLessThanOrEqual(g.cw);
        expect(g.wide).toEqual([]);
        await shot(page, browserName, 'cap15-matriz');
        await page.getByTestId('view-recon-governance').click();
        g = await noOverflow(page);
        expect(g.sw).toBeLessThanOrEqual(g.cw);
        expect(g.wide).toEqual([]);
        await shot(page, browserName, 'cap15-gobernanza');
      });

      test('capítulo 16: laboratorio ejecutado', async ({ page, browserName }) => {
        await open(page, 's.setChapter(16)');
        await shot(page, browserName, 'cap16-laboratorio');
        await page.getByTestId('lab-preset-append-duplicados').click();
        await register(page);
        await page.getByTestId('lab-run').click();
        await expect(page.getByTestId('lab-status')).toHaveText('Experimento ejecutado');
        const g = await noOverflow(page);
        expect(g.sw).toBeLessThanOrEqual(g.cw);
        expect(g.wide).toEqual([]);
        await page.getByTestId('lab-recon-block').scrollIntoViewIfNeeded();
        await shot(page, browserName, 'cap16-resultado', false);
      });
    });
  }
});
