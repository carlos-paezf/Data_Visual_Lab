import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { chapterById, stagesOf, variantsOf } from '../src/simulations/change-data-capture/content/chapters';
import { runVariant } from '../src/simulations/change-data-capture/state/scenario';
import { logExplorerAt } from '../src/simulations/change-data-capture/domain/l2-log';
import { snapshotAt } from '../src/simulations/change-data-capture/domain/l2-snapshot';
import { saveDocShot } from './helpers';

/** Línea L2: capítulos 6 (Transaction Log), 7 (Snapshot inicial) y 8 (Eventos de cambio). Las cifras salen del motor. */
const ROUTE = '/#/sim/change-data-capture';
const READY = '.app[data-module="change-data-capture"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SIZES = [[1280, 720], [1366, 768], [1920, 1080], [2560, 1440], [3840, 2160]] as const;
const SHOT = { 6: 'cap06-transaction-log', 7: 'cap07-snapshot', 8: 'cap08-events' } as const;
const FIRST_STAGE = { 6: 'log-explorer', 7: 'snapshot-inspector', 8: 'event-inspector' } as const;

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
  `s.setChapter(${chapter}); s.setVariant("${variant}"); s.set({ stage: "${stage}" }); ${evaluation ? 'm.setMode("evaluation", "clave");' : 'm.setMode("exploration", "clave");'} ${end ? 'p.seek(p.getSnapshot().max)' : 'p.seek(0)'}`;
const num = (s: string | null) => Number((s ?? '').replace(/[^\d-]/g, '').replace('−', '-'));
const variantRun = (chapter: number, id: string) => { const cr = runVariant(variantsOf(chapterById(chapter)).find((v) => v.id === id)!); return { run: cr.primary.run, total: cr.primary.run.operations.length, facts: cr.facts }; };

test.describe('CDC L2: capítulo 6, Transaction Log', () => {
  test('el explorador cuenta registros, transacciones y eventos como el motor, sin restar posiciones', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, setup(6, 'aborted', 'log-explorer'));
    const { run, total } = variantRun(6, 'aborted');
    const m = logExplorerAt(run, total);
    await expect(page.getByTestId('log-explorer')).toBeVisible();
    expect(num(await page.getByTestId('count-committed').textContent())).toBe(m.counts.committed);
    expect(num(await page.getByTestId('count-aborted').textContent())).toBe(m.counts.aborted);
    expect(num(await page.getByTestId('count-events').textContent())).toBe(m.counts.events);
    await expect(page.locator('tbody[data-tx="A201"]')).toHaveAttribute('data-status', 'aborted');
    for (const g of m.groups) await expect(page.locator(`tbody[data-tx="${g.txId}"]`)).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test('avanzar y retroceder da el mismo estado', async ({ page }) => {
    await open(page, setup(6, 'base', 'log-explorer', false));
    for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight');
    const at12 = await page.getByTestId('log-explorer').innerText();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    expect(await page.getByTestId('log-explorer').innerText()).toBe(at12);
  });

  test('con as-read el evento de A201 se emite antes del ROLLBACK y el destino diverge', async ({ page }) => {
    await open(page, setup(6, 'as-read', 'log-explorer'));
    const { run, total } = variantRun(6, 'as-read');
    expect(logExplorerAt(run, total).counts.eventsUncommitted).toBe(1);
    expect(num(await page.getByTestId('count-events').textContent())).toBe(logExplorerAt(run, total).counts.events);
  });
});

test.describe('CDC L2: capítulo 7, Snapshot inicial', () => {
  test('las seis variantes: huecos y solapamientos del inspector coinciden con el motor', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, 's.setChapter(7); s.set({ stage: "snapshot-inspector" })');
    for (const v of variantsOf(chapterById(7))) {
      await page.evaluate(`window.__dvl_cdc.store.getState().setVariant("${v.id}")`);
      await page.evaluate('window.__dvl_cdc.playback.seek(window.__dvl_cdc.playback.getSnapshot().max)');
      await page.waitForTimeout(120);
      const { run, total } = variantRun(7, v.id);
      const t = snapshotAt(run, total).tally;
      expect(num(await page.getByTestId('snap-gaps').textContent()), `${v.id} huecos`).toBe(t.gaps);
      expect(num(await page.getByTestId('snap-overlaps').textContent()), `${v.id} solapamientos`).toBe(t.overlaps);
    }
    expect(errors).toEqual([]);
  });

  test('el lector alcanza las filas y las transacciones concurrentes', async ({ page }) => {
    await open(page, setup(7, 'fuzzy-from-end', 'snapshot-inspector'));
    await expect(page.getByTestId('snap-reads')).toBeVisible();
    await expect(page.getByTestId('verdict-C104-T001')).toContainText(/hueco/i);
  });
});

test.describe('CDC L2: capítulo 8, Eventos de cambio', () => {
  test('con solo la clave el UPDATE de T001 declara ausentes cliente, importe y row_version', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, setup(8, 'key-only', 'event-inspector'));
    const { run } = variantRun(8, 'key-only');
    const upd = run.events.find((e) => e.operation === 'u' && e.businessKey === 'T001')!;
    await page.locator(`[data-testid="event-list"] button[data-offset="${upd.offset}"]`).click();
    const absent = page.getByTestId('event-absent');
    for (const f of ['before.cliente', 'before.importe', 'before.row_version']) await expect(absent).toContainText(f);
    await expect(page.getByTestId('event-applied-at')).toContainText('ms');
    expect(errors).toEqual([]);
  });

  test('con la imagen completa no hay campos de before ausentes', async ({ page }) => {
    await open(page, setup(8, 'full', 'event-inspector'));
    const { run } = variantRun(8, 'full');
    const upd = run.events.find((e) => e.operation === 'u' && e.businessKey === 'T001')!;
    await page.locator(`[data-testid="event-list"] button[data-offset="${upd.offset}"]`).click();
    await expect(page.getByTestId('event-absent')).not.toContainText('before.importe');
  });
});

test.describe('CDC L2: candado de evaluación', () => {
  test('las vistas propias no muestran la respuesta bajo el candado y sí la muestran sin él', async ({ page }) => {
    await open(page, setup(7, 'fuzzy-from-end', 'snapshot-inspector', true, true));
    const shut = await page.getByTestId('snapshot-inspector').innerText();
    expect(shut).not.toMatch(/hueco|solapamiento|fuzzy-from/i);
    await open(page, setup(7, 'fuzzy-from-end', 'snapshot-inspector', true, false));
    expect(await page.getByTestId('snapshot-inspector').innerText()).toMatch(/hueco/i);
    await open(page, setup(6, 'aborted', 'log-explorer', true, true));
    expect(await page.getByTestId('log-explorer').innerText()).not.toMatch(/ROLLBACK|descartad/);
    await open(page, setup(8, 'key-only', 'event-inspector', true, true));
    expect(await page.getByTestId('event-inspector').innerText()).not.toMatch(/solo la clave|∅ ausente/);
  });
});

test.describe('CDC L2: accesibilidad axe', () => {
  for (const chapter of [6, 7, 8] as const) {
    for (const stage of stagesOf(chapterById(chapter))) {
      test(`capítulo ${chapter}, vista ${stage}`, async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 720 });
        const variant = variantsOf(chapterById(chapter)).at(-1)!.id;
        await open(page, setup(chapter, variant, stage));
        const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
      });
    }
  }
});

const intersects = '(a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5';

test.describe('CDC L2: cinco resoluciones sin desbordes ni solapes', () => {
  for (const [width, height] of SIZES) {
    test.describe(`${width}×${height}`, () => {
      test.use({ viewport: { width, height } });
      for (const chapter of [6, 7, 8] as const) {
        test(`capítulo ${chapter}`, async ({ page, browserName }) => {
          const variant = variantsOf(chapterById(chapter)).at(-1)!.id;
          await open(page, setup(chapter, variant, FIRST_STAGE[chapter]));
          const g = await page.evaluate(`(() => {
            const hit = ${intersects};
            const root = document.documentElement;
            const view = document.querySelector('.cdc-l2');
            const out = [];
            if (!view) return { sw: root.scrollWidth, cw: root.clientWidth, out: ['sin vista L2'] };
            const vr = view.getBoundingClientRect();
            for (const el of Array.from(view.querySelectorAll('.cdc-l2-card, .cdc-l2-pos > div, h3'))) {
              const r = el.getBoundingClientRect();
              if (r.width > 0 && (r.right > vr.right + 1 || r.left < vr.left - 1)) out.push('desborde ' + el.className + ' ' + el.tagName);
            }
            const cards = Array.from(view.querySelectorAll('.cdc-l2-card')).map((e) => [e.getAttribute('aria-label'), e.getBoundingClientRect()]);
            for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) if (hit(cards[i][1], cards[j][1])) out.push('solape ' + cards[i][0] + ' / ' + cards[j][0]);
            return { sw: root.scrollWidth, cw: root.clientWidth, out };
          })()`) as { sw: number; cw: number; out: string[] };
          expect(g.sw, 'sin desborde horizontal').toBeLessThanOrEqual(g.cw);
          expect(g.out).toEqual([]);
          if ([1280, 1920].includes(width)) await saveDocShot(page, browserName, `docs/capturas/change-data-capture/${SHOT[chapter]}-${width}x${height}.png`);
        });
      }
    });
  }
});
