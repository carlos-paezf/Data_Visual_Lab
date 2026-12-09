import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { CH13_VARIANTS } from '../src/simulations/change-data-capture/content/chapters/ch13';
import { CH14_VARIANTS } from '../src/simulations/change-data-capture/content/chapters/ch14';
import { fmtDiff, fmtInt } from '../src/simulations/change-data-capture/content/format';
import { runVariant } from '../src/simulations/change-data-capture/state/scenario';
import { saveDocShot } from './helpers';

/**
 * Línea L4: capítulo 13 (Evolución de esquemas) y capítulo 14 (Retención y recuperación). Las cifras esperadas salen del motor
 * (`runVariant`), no de la prosa; el candado se comprueba sobre las vistas propias.
 */
const ROUTE = '/#/sim/change-data-capture';
const READY = '.app[data-module="change-data-capture"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SIZES = [[1280, 720], [1366, 768], [1920, 1080], [2560, 1440], [3840, 2160]] as const;
const VIEWS = { 13: ['schemas', 'recon'], 14: ['l4-retention', 'l4-window', 'recon'] } as const;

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
const setup = (chapter: number, variant: string, stage: string, end = true, evaluation = false): string =>
  `s.setChapter(${chapter}); s.setVariant("${variant}"); s.set({ stage: "${stage}" }); ${evaluation ? 'm.setMode("evaluation", "clave");' : ''} ${end ? 'p.seek(p.getSnapshot().max)' : 'p.seek(0)'}`;
const pos = (page: Page) => page.evaluate<number>('window.__dvl_cdc.playback.getSnapshot().position');
const max = (page: Page) => page.evaluate<number>('window.__dvl_cdc.playback.getSnapshot().max');
const num = (s: string | null) => Number((s ?? '').replace(/[^\d-]/g, '').replace('−', '-'));

test.describe('CDC L4: capítulo 13, evolución de esquemas', () => {
  test('recorre las cinco variantes y la decisión de cada consumidor coincide con el motor', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, 's.setChapter(13)');
    await expect(page.getByTestId('schemas')).toBeVisible();
    await expect(page.getByTestId('schemas-producer')).toContainText('DDL declarada (PostgreSQL)');
    await expect(page.getByTestId('schemas-producer')).toContainText('Schema Registry');
    for (const v of CH13_VARIANTS) {
      await page.evaluate(`window.__dvl_cdc.store.getState().setVariant("${v.id}")`);
      await page.evaluate('window.__dvl_cdc.playback.seek(window.__dvl_cdc.playback.getSnapshot().max)');
      await page.waitForTimeout(120);
      const f = runVariant(v).facts;
      await expect(page.getByTestId('schemas-version-ev-8')).toHaveText('v2');
      await expect(page.getByTestId('schemas-version-ev-5')).toHaveText('v1');
      for (const s of f.strategies) {
        const row = page.getByTestId(`detect-${s.id}`);
        if (s.counts === null) {
          await expect(page.getByTestId(`detect-${s.id}-diff`)).toHaveText('no evaluable');
          await expect(page.getByTestId(`decision-${s.id}-ev-8`)).toHaveAttribute('data-decision', 'rejected');
          await expect(page.getByTestId(`decision-${s.id}-ev-9`)).toHaveAttribute('data-decision', 'held');
        } else {
          await expect(row, `${v.id}/${s.id}`).toContainText(fmtInt(s.rows));
          await expect(page.getByTestId(`detect-${s.id}-diff`)).toHaveText(fmtDiff(s.diffCOP ?? 0));
          await expect(page.getByTestId(`decision-${s.id}-ev-8`)).toHaveAttribute('data-decision', 'applied');
          for (const key of s.keysByStatus.different ?? []) await expect(row).toContainText(key);
        }
      }
    }
    expect(errors).toEqual([]);
  });

  test('avanzar y retroceder da el mismo estado y el estricto bloquea al llegar al evento nuevo', async ({ page }) => {
    await open(page, setup(13, 'optional', 'schemas', false));
    const total = await max(page);
    for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowRight');
    const at20 = await page.getByTestId('schemas').innerText();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    expect(await pos(page)).toBe(20);
    expect(await page.getByTestId('schemas').innerText()).toBe(at20);
    await page.evaluate(`window.__dvl_cdc.playback.seek(${total})`);
    await expect(page.getByTestId('decision-strict-ev-8')).toContainText('rechazado');
    await expect(page.getByTestId('decision-strict-ev-8')).toContainText('esquema v2 desconocido');
    await expect(page.getByTestId('kept-strict')).toContainText('pendientes conservados 1');
    await expect(page.getByTestId('chapter-conclusion')).toBeVisible();
  });

  test('el candado oculta decisiones y reconciliación y deja visibles versión y campos', async ({ page }) => {
    await open(page, setup(13, 'rename', 'schemas', true, true));
    await expect(page.locator('.app')).toHaveAttribute('data-mode', 'evaluation');
    await expect(page.getByTestId('schemas-events')).toBeVisible();
    await expect(page.getByTestId('schemas-events')).toContainText('−cliente');
    await expect(page.getByTestId('schemas-decision-hidden')).toBeVisible();
    await expect(page.getByTestId('schemas-detect-hidden')).toBeVisible();
    const text = (await page.locator('.cdc-l4-card').allInnerTexts()).join(' '); // la tarjeta narrativa (no es .cdc-l4-card) describe la operación activa y no forma parte de la vista
    expect(text).not.toMatch(/cliente = nulo|rechazado|aplicado/);
    await expect(page.getByTestId('chapter-conclusion')).toHaveCount(0);
    await page.getByTestId('view-recon').click();
    expect(await page.getByTestId('recon').innerText()).not.toContain('valor distinto');
  });
});

test.describe('CDC L4: capítulo 14, retención y recuperación', () => {
  test('desconexión corta: el retraso crece en posiciones y en ms y la posición necesaria sigue retenida', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, setup(14, 'short', 'l4-retention', false));
    const run = runVariant(CH14_VARIANTS[0]).primary.run;
    const disc = run.operations.find((o) => o.kind === 'disconnect')!.index;
    const reconnect = run.operations.find((o) => o.kind === 'reconnect')!.index;
    await page.evaluate(`window.__dvl_cdc.playback.seek(${disc})`);
    await expect(page.getByTestId('retention-verdict')).toContainText('Retraso recuperable');
    await page.evaluate(`window.__dvl_cdc.playback.seek(${reconnect - 1})`);
    await expect(page.getByTestId('lag-positions')).toHaveText('10 posiciones');
    expect(num(await page.getByTestId('lag-oldest').textContent())).toBeGreaterThan(20000);
    await expect(page.getByTestId('ret-restart')).toHaveText('4');
    await expect(page.getByTestId('ret-from')).toHaveText('1');
    await page.evaluate(`window.__dvl_cdc.playback.seek(${await max(page)})`);
    await expect(page.getByTestId('retention-verdict')).toContainText('Retraso recuperado');
    await page.getByTestId('view-l4-window').click();
    await expect(page.getByTestId('window-wide-check')).toContainText('recuperable');
    await page.getByTestId('view-recon').click();
    const f = runVariant(CH14_VARIANTS[0]).facts.primary;
    expect(await page.getByTestId('recon-wide-diff').textContent()).toBe(fmtDiff(f.diffCOP ?? 0));
    expect(errors).toEqual([]);
  });

  test('desconexión larga: el conector se detiene, no continúa en silencio y la reconciliación no es evaluable', async ({ page }) => {
    await open(page, setup(14, 'long', 'l4-retention'));
    await expect(page.getByTestId('retention-verdict')).toContainText('recovery-required');
    await expect(page.getByTestId('ret-restart')).toHaveText('4');
    await expect(page.getByTestId('ret-from')).toHaveText('11');
    await expect(page.getByTestId('lag-positions')).toContainText('no disponible');
    await expect(page.getByTestId('retention-phases')).toContainText('recovery-required');
    await page.getByTestId('view-l4-window').click();
    await expect(page.getByTestId('window-narrow-check')).toContainText('ventana perdida');
    await expect(page.getByTestId('window-wide-check')).toContainText('recuperable');
    await page.getByTestId('view-recon').click();
    await expect(page.getByTestId('recon-narrow-diff')).toHaveText('no evaluable');
    // A partir del recovery-required no hay más operaciones del conector: el motor termina ahí.
    const f = runVariant(CH14_VARIANTS[1]).facts;
    expect(f.primary.eventsApplied).toBe(5);
  });

  test('recuperación: nuevo snapshot, checkpoint reiniciado y reconciliación sin diferencias', async ({ page }) => {
    await open(page, setup(14, 'recovery', 'l4-retention'));
    await expect(page.getByTestId('retention-verdict')).toContainText('Recuperado con un nuevo snapshot');
    await expect(page.getByTestId('retention-phases')).toContainText('Nuevo snapshot consistente');
    await expect(page.getByTestId('retention-phases')).toContainText('Checkpoint reiniciado');
    await page.getByTestId('view-recon').click();
    await expect(page.getByTestId('recon-resnapshot-diff')).toHaveText('0');
    await expect(page.getByTestId('recon-stop-diff')).toHaveText('no evaluable');
  });

  test('el candado oculta veredicto e hitos y deja visibles posiciones y retraso', async ({ page }) => {
    await open(page, setup(14, 'long', 'l4-retention', true, true));
    await expect(page.getByTestId('retention-strip')).toBeVisible();
    await expect(page.getByTestId('lag-positions')).toBeVisible();
    await expect(page.getByTestId('retention-verdict-hidden')).toBeVisible();
    const text = (await page.locator('.cdc-l4-card').allInnerTexts()).join(' '); // la tarjeta narrativa (no es .cdc-l4-card) describe la operación activa y no forma parte de la vista
    expect(text).not.toMatch(/recovery-required|Ventana de recuperación perdida/);
    await page.getByTestId('view-l4-window').click();
    const w = (await page.locator('.cdc-l4-card').allInnerTexts()).join(' ');
    expect(w).not.toMatch(/recovery-required|ventana perdida|recuperable/);
  });
});

test.describe('CDC L4: accesibilidad (axe a 1280×720)', () => {
  const cases: Array<[number, string, string]> = [
    ...CH13_VARIANTS.flatMap((v) => VIEWS[13].map((s) => [13, v.id, s] as [number, string, string])),
    ...CH14_VARIANTS.flatMap((v) => VIEWS[14].map((s) => [14, v.id, s] as [number, string, string])),
  ];
  for (const [chapter, variant, stage] of cases) {
    for (const evaluation of [false, true]) {
      test(`axe · capítulo ${chapter} · ${variant} · ${stage}${evaluation ? ' · evaluación' : ''}`, async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 720 });
        await open(page, setup(chapter, variant, stage, true, evaluation));
        const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        expect(violations.map((v) => `${v.id} [${v.impact}] ×${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
      });
    }
  }
});

test.describe('CDC L4: cinco resoluciones sin desbordes ni solapes y capturas', () => {
  for (const [width, height] of SIZES) {
    test.describe(`${width}×${height}`, () => {
      test.use({ viewport: { width, height } });
      const cases: Array<[number, string, string]> = [
        ...CH13_VARIANTS.map((v) => [13, v.id, 'schemas'] as [number, string, string]),
        ...CH14_VARIANTS.flatMap((v) => ['l4-retention', 'l4-window'].map((s) => [14, v.id, s] as [number, string, string])),
      ];
      for (const [chapter, variant, stage] of cases) {
        test(`capítulo ${chapter} · ${variant} · ${stage}`, async ({ page, browserName }) => {
          await open(page, setup(chapter, variant, stage));
          const g = await page.evaluate(() => {
            const root = document.documentElement;
            const bad: string[] = [];
            for (const el of Array.from(document.querySelectorAll('.cdc-l4-card, .cdc-l4-strip li'))) {
              const r = el.getBoundingClientRect();
              if (r.width > 0 && (r.right > root.clientWidth + 1 || r.left < -1)) bad.push(`${el.className} fuera de la ventana`);
            }
            for (const el of Array.from(document.querySelectorAll('.cdc-l4-card dd, .cdc-l4-card dt, .cdc-l4-card h3, .cdc-l4-card p'))) {
              const card = el.closest('.cdc-l4-card');
              if (card && el.getBoundingClientRect().right > card.getBoundingClientRect().right + 1) bad.push(`${el.tagName} desborda su tarjeta`);
            }
            return { sw: root.scrollWidth, cw: root.clientWidth, bad };
          });
          expect(g.sw, 'sin desborde horizontal').toBeLessThanOrEqual(g.cw);
          expect(g.bad).toEqual([]);
          if ([1280, 1920].includes(width)) {
            await page.evaluate(() => { window.scrollTo(0, 0); for (const el of Array.from(document.querySelectorAll('*'))) if (el.scrollTop > 0) el.scrollTop = 0; });
            await saveDocShot(page, browserName, `docs/capturas/change-data-capture/cap${chapter}-${stage.replace('l4-', '')}-${variant}-${width}x${height}.png`);
          }
        });
      }
    });
  }
});
