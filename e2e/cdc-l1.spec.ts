import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { chapterById, variantsOf } from '../src/simulations/change-data-capture/content/chapters';
import { fmtInt } from '../src/simulations/change-data-capture/content/format';
import { questionsOf } from '../src/simulations/change-data-capture/content/questions';
import { runVariant } from '../src/simulations/change-data-capture/state/scenario';
import { saveDocShot } from './helpers';

/**
 * Línea L1: capítulos 3 (Full Load), 4 (Incremental), 5 (Mecanismos) y 9 (Eliminaciones). Las cifras esperadas salen del motor
 * (`runVariant`); aquí se comprueban el recorrido, las variantes, las vistas especializadas, el candado y las cinco resoluciones.
 */
const ROUTE = '/#/sim/change-data-capture';
const READY = '.app[data-module="change-data-capture"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const CHAPTERS = [3, 4, 5, 9] as const;
const MAIN: Record<number, string> = { 3: 'fullload', 4: 'incremental', 5: 'mechanisms', 9: 'deletes' };
const SIZES = [[1280, 720], [1366, 768], [1920, 1080], [2560, 1440], [3840, 2160]] as const;
const SHOTS = 'docs/capturas/change-data-capture';
const num = (s: string | null) => Number((s ?? '').replace(/[^\d-]/g, '').replace('−', '-'));

async function open(page: Page, setup = ''): Promise<void> {
  await page.goto(ROUTE);
  await page.locator(READY).waitFor();
  if (setup) await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_cdc; const s = store.getState(); ${setup}; })()`);
  await page.waitForTimeout(200);
}
const watchErrors = (page: Page): string[] => {
  const errors: string[] = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
};
const pos = (page: Page) => page.evaluate<number>('window.__dvl_cdc.playback.getSnapshot().position');
const max = (page: Page) => page.evaluate<number>('window.__dvl_cdc.playback.getSnapshot().max');
const seek = async (page: Page, at: number | 'end') => { await page.evaluate(at === 'end' ? 'window.__dvl_cdc.playback.seek(window.__dvl_cdc.playback.getSnapshot().max)' : `window.__dvl_cdc.playback.seek(${at})`); await page.waitForTimeout(120); };
const setup = (chapter: number, variant?: string, extra = '') => `s.setChapter(${chapter}); ${variant ? `s.setVariant("${variant}");` : ''} s.set({ stage: "${MAIN[chapter]}" }); ${extra}`;

test.describe('CDC L1: capítulos disponibles y recorrido', () => {
  for (const id of CHAPTERS) {
    test(`capítulo ${id}: recorre las operaciones paso a paso, retroceder repite y la conclusión llega al final`, async ({ page }) => {
      const errors = watchErrors(page);
      await open(page, setup(id));
      const c = chapterById(id);
      await expect(page.getByTestId(MAIN[id])).toBeVisible();
      await expect(page.getByTestId('chapter-prerequisite')).toBeVisible();
      expect(await pos(page)).toBe(0);
      for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
      expect(await pos(page)).toBe(4);
      const at4 = await page.getByTestId(MAIN[id]).innerText();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowLeft');
      expect(await pos(page)).toBe(4);
      expect(await page.getByTestId(MAIN[id]).innerText()).toBe(at4);
      await seek(page, 'end');
      expect(await pos(page)).toBe(await max(page));
      await expect(page.getByTestId('chapter-conclusion')).toBeVisible();
      await expect(page.getByTestId('chapter-limitations')).toBeVisible();
      expect(await page.getByTestId('chapter-conclusion').innerText()).toContain(fmtInt(runVariant(variantsOf(c)[0]).facts.expectedSum));
      expect(errors).toEqual([]);
    });
  }

  test('el selector lista los capítulos 3, 4, 5 y 9 como disponibles', async ({ page }) => {
    await open(page);
    const labels = await page.locator('.chapter select option').allTextContents();
    for (const id of CHAPTERS) expect(labels.find((l) => l.startsWith(`Cap. ${id} `)), `cap. ${id}`).not.toContain('en preparación');
  });
});

test.describe('CDC L1: variantes (cifras del motor en la vista)', () => {
  test('capítulo 3: filas y suma publicadas por forma de escribir, y el estado durante la carga', async ({ page }) => {
    const errors = watchErrors(page);
    for (const v of variantsOf(chapterById(3))) {
      const cr = runVariant(v);
      await open(page, setup(3, v.id, 'p.seek(p.getSnapshot().max)'));
      for (const s of cr.facts.strategies) {
        expect(Number((await page.getByTestId(`fl-${s.id}-count`).textContent())?.match(/^([0-9]+) fila/)?.[1]), `${v.id}/${s.id} filas`).toBe(s.rows);
        expect(await page.getByTestId(`fl-${s.id}-count`).textContent(), `${v.id}/${s.id} suma`).toContain(fmtInt(s.sum));
      }
    }
    // Fallo: tras el vaciado la publicada está vacía; al final, parcial (vaciar e insertar) o carga anterior intacta (atómico).
    await open(page, setup(3, 'fail'));
    const ops = runVariant(variantsOf(chapterById(3))[2]).primary.run.operations;
    const trunc = ops.filter((o) => o.kind === 'truncate')[1];
    await seek(page, trunc.index);
    await expect(page.getByTestId('fl-truncate-status')).toHaveAttribute('data-kind', 'empty-window');
    await expect(page.getByTestId('fl-truncate-published').locator('tbody tr[data-key]:not([data-mark="removed"])')).toHaveCount(0);
    await seek(page, 'end');
    await expect(page.getByTestId('fl-truncate-status')).toHaveAttribute('data-kind', 'failed-partial');
    await expect(page.getByTestId('fl-atomic-fail-status')).toHaveAttribute('data-kind', 'failed-discarded');
    expect(errors).toEqual([]);
  });

  test('capítulo 4: watermark antes → después de la consulta activa, filas leídas y línea del watermark', async ({ page }) => {
    const errors = watchErrors(page);
    for (const v of variantsOf(chapterById(4))) {
      const cr = runVariant(v);
      const primary = cr.primary;
      const q = primary.run.operations.filter((o) => o.actor === 'extractor' && o.kind === 'query')[1];
      await open(page, setup(4, v.id, `p.seek(${q.index})`));
      const d = q.detail as { watermarkBefore: number | string | null; rowsRead: number };
      await expect(page.getByTestId(`inc-${primary.spec.id}-wm`)).toContainText(' → ');
      expect(num(await page.getByTestId(`inc-${primary.spec.id}-read`).textContent()), v.id).toBe(d.rowsRead);
      await expect(page.getByTestId(`inc-${primary.spec.id}-wm-line`)).toBeVisible();
      await seek(page, 'end');
      for (const s of cr.facts.strategies) expect(num(await page.getByTestId(`inc-${s.id}-count`).textContent().then((t) => t?.match(/(\d[\d.]*) filas/)?.[1] ?? '')), `${v.id}/${s.id}`).toBe(s.rows);
    }
    expect(errors).toEqual([]);
  });

  test('capítulo 4: marcas iguales, la fila T010 queda a la izquierda del watermark con la estricta y a la derecha con el cursor compuesto', async ({ page }) => {
    await open(page, setup(4, 'ties', 'p.seek(p.getSnapshot().max)'));
    await expect(page.getByTestId('inc-strict-ties-verdict')).toContainText('divergente');
    await expect(page.getByTestId('inc-composite-verdict')).toContainText('sin divergencia');
    await expect(page.getByTestId('inc-strict-ties-strip').locator('[data-key="T010"]')).toContainText('destino distinto');
  });

  test('capítulo 5: la matriz de captura distingue el DELETE y el ROLLBACK en los tres mecanismos', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, setup(5, 'log', 'p.seek(p.getSnapshot().max)'));
    const m = page.getByTestId('mechanisms-matrix');
    await expect(m).toBeVisible();
    const del = m.locator('tr[data-type="DELETE"]');
    await expect(del.locator('td[data-state="unseen"]')).toHaveCount(1);
    await expect(del.locator('td[data-state="captured"]')).toHaveCount(2);
    const rb = m.locator('tr[data-tx="A201"]');
    await expect(rb.locator('td[data-state="no-trace"]')).toHaveCount(2);
    await expect(rb.locator('td[data-state="discarded"]')).toHaveCount(1);
    for (const v of ['polling', 'triggers', 'log']) {
      await page.evaluate(`window.__dvl_cdc.store.getState().setVariant("${v}")`);
      await seek(page, 'end');
      await expect(page.getByTestId(`mech-${v}`)).toHaveAttribute('data-primary', 'true');
    }
    expect(errors).toEqual([]);
  });

  test('capítulo 9: huella del DELETE y presencia de la clave en el destino por tratamiento', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, setup(9, 'soft', 'p.seek(p.getSnapshot().max)'));
    await expect(page.getByTestId('del-none-target')).toContainText('presente');
    await expect(page.getByTestId('del-soft-skip-target')).toContainText('presente');
    for (const id of ['soft', 'tombstone', 'cdc']) await expect(page.getByTestId(`del-${id}-target`), id).toContainText('ausente');
    await expect(page.getByTestId('del-soft-artifact')).toContainText('deleted = true');
    await expect(page.getByTestId('del-soft-skip-artifact')).toContainText('no lo actualizó');
    await expect(page.getByTestId('del-tombstone-artifact')).toContainText('ventas_deleted');
    await expect(page.getByTestId('del-cdc-artifact')).toContainText('imagen anterior');
    expect(errors).toEqual([]);
  });
});

test.describe('CDC L1: candado de evaluación', () => {
  for (const id of CHAPTERS) {
    test(`capítulo ${id}: bajo Evaluación el rótulo de la variante es neutro y no aparecen veredictos ni respuestas`, async ({ page }) => {
      await open(page, setup(id, variantsOf(chapterById(id))[variantsOf(chapterById(id)).length - 1].id, 'm.setMode("evaluation", "clave"); p.seek(p.getSnapshot().max)'));
      await expect(page.locator('.app')).toHaveAttribute('data-mode', 'evaluation');
      const text = await page.getByTestId(MAIN[id]).innerText();
      expect(text).not.toMatch(/divergente\(s\)|sin divergencia/);
      const head = await page.locator('.cdc-compare-head').first().innerText();
      expect(head).toContain('Variante ');
      for (const q of questionsOf(id)) for (const leak of q.leaks) {
        const whole = await page.locator('.cdc-views, .cdc-stage').first().innerText();
        expect(whole, `${q.id}: «${leak}»`).not.toContain(leak);
      }
      await expect(page.getByTestId('chapter-conclusion')).toHaveCount(0);
    });
  }
});

test.describe('CDC L1: movimiento reducido', () => {
  test('con movimiento reducido no hay clases de animación en las vistas de L1 y el estado lógico no cambia', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const id of CHAPTERS) {
      await open(page, setup(id, undefined, 'p.seek(Math.floor(p.getSnapshot().max / 2))'));
      expect(await page.locator('.cdc-l1-anim').count(), `capítulo ${id}`).toBe(0);
    }
  });
  test('sin movimiento reducido la operación activa resalta su elemento', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page, 's.set({ motion: "full" }); ' + setup(4, 'strict', `p.seek(${runVariant(variantsOf(chapterById(4))[0]).primary.run.operations.filter((o) => o.kind === 'query')[1].index})`));
    expect(await page.locator('.cdc-l1-anim').count()).toBeGreaterThan(0);
  });
});

test.describe('CDC L1: accesibilidad (axe a 1280×720)', () => {
  for (const id of CHAPTERS) {
    const vs = variantsOf(chapterById(id));
    for (const v of [vs[0], vs[vs.length - 1]]) {
      test(`axe 1280×720 · capítulo ${id} · ${v.id}`, async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 720 });
        await open(page, setup(id, v.id, 'p.seek(p.getSnapshot().max)'));
        const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        expect(violations.map((x) => `${x.id} [${x.impact}] ×${x.nodes.length}: ${x.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
      });
    }
  }
});

test.describe('CDC L1: cinco resoluciones sin desbordes ni solapes', () => {
  for (const [width, height] of SIZES) {
    test.describe(`${width}×${height}`, () => {
      test.use({ viewport: { width, height } });
      for (const id of CHAPTERS) {
        const vs = variantsOf(chapterById(id));
        for (const v of [vs[0], vs[vs.length - 1]]) {
          test(`capítulo ${id} · ${v.id}`, async ({ page, browserName }) => {
            await open(page, setup(id, v.id, 'p.seek(p.getSnapshot().max)'));
            const g = await page.evaluate((main) => {
              document.getAnimations().forEach((a) => a.finish());
              const root = document.documentElement;
              const view = document.querySelector(`[data-testid="${main}"]`) as HTMLElement;
              const out: string[] = [];
              const hit = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
              if (!view) return { sw: root.scrollWidth, cw: root.clientWidth, out: ['sin vista'] };
              if (view.scrollWidth > view.clientWidth + 1) out.push(`scrollWidth de la vista ${view.scrollWidth}>${view.clientWidth}`);
              const cards = Array.from(view.querySelectorAll('.cdc-l1-card')) as HTMLElement[];
              if (cards.length === 0) out.push('sin tarjetas');
              const boxes = cards.map((c) => c.getBoundingClientRect());
              for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (hit(boxes[i], boxes[j])) out.push(`solape de tarjetas ${i}/${j}`);
              cards.forEach((c, i) => {
                const cr = c.getBoundingClientRect();
                for (const d of Array.from(c.querySelectorAll('*')) as HTMLElement[]) {
                  if (d.closest('.cdc-recon-scroll')) continue;
                  const r = d.getBoundingClientRect();
                  if (r.width > 0 && (r.right > cr.right + 1 || r.left < cr.left - 1)) out.push(`desborde en tarjeta ${i}: ${d.tagName}.${d.className}`);
                }
                if (c.scrollWidth > c.clientWidth + 1) out.push(`scrollWidth tarjeta ${i}`);
              });
              const matrix = document.querySelector('.cdc-l1-matrix');
              if (matrix) { const r = matrix.getBoundingClientRect(); if (r.right > innerWidth + 1) out.push('matriz fuera de pantalla'); }
              for (const sel of ['.cdc-l1-strip', '.cdc-l1-panels']) for (const el of Array.from(view.querySelectorAll(sel)) as HTMLElement[]) {
                const kids = Array.from(el.children).map((k) => k.getBoundingClientRect());
                for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) if (hit(kids[i], kids[j])) out.push(`solape en ${sel} ${i}/${j}`);
              }
              return { sw: root.scrollWidth, cw: root.clientWidth, out };
            }, MAIN[id]);
            expect(g.sw, 'sin desborde horizontal de la página').toBeLessThanOrEqual(g.cw);
            expect(g.out).toEqual([]);
            if ([1280, 1920].includes(width) && v.id === vs[0].id) { await page.getByTestId(MAIN[id]).evaluate((el) => el.scrollIntoView({ block: 'start' })); await page.waitForTimeout(100); }
            if ([1280, 1920].includes(width) && v.id === vs[0].id) await saveDocShot(page, browserName, `${SHOTS}/cap${String(id).padStart(2, '0')}-${MAIN[id]}-${width}x${height}.png`);
          });
        }
      }
    });
  }
});
