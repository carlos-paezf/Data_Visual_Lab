import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { AVAILABLE_CHAPTERS, stagesOf, variantsOf } from '../src/simulations/change-data-capture/content/chapters';
import { runVariant } from '../src/simulations/change-data-capture/state/scenario';
import { saveDocShot } from './helpers';

/**
 * Simulador «Carga completa, carga incremental y CDC». Las cifras esperadas salen del motor (`runVariant`); el recorrido genérico
 * (axe, vistas, candado) cubre todos los capítulos disponibles, variantes y vistas.
 */
const ROUTE = '/#/sim/change-data-capture';
const READY = '.app[data-module="change-data-capture"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const AVAILABLE = AVAILABLE_CHAPTERS.map((c) => c.id);
const SIZES = [[1280, 720], [1366, 768], [1920, 1080], [2560, 1440], [3840, 2160]] as const;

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
const pos = (page: Page) => page.evaluate<number>('window.__dvl_cdc.playback.getSnapshot().position');
const max = (page: Page) => page.evaluate<number>('window.__dvl_cdc.playback.getSnapshot().max');
const num = (s: string | null) => Number((s ?? '').replace(/[^\d-]/g, '').replace('−', '-'));

test.describe('CDC: biblioteca', () => {
  test('se abre desde la biblioteca y carga diferida sin errores', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/#/');
    await page.getByTestId('open-change-data-capture').click();
    await page.locator(READY).waitFor();
    await expect(page).toHaveURL(/#\/sim\/change-data-capture/);
    await expect(page.getByTestId('view-compare')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('los capítulos no disponibles aparecen «en preparación» en el selector', async ({ page }) => {
    await open(page);
    const labels = await page.locator('.chapter select option').allTextContents();
    expect(labels).toHaveLength(16);
    expect(labels.filter((l) => l.includes('en preparación'))).toHaveLength(16 - AVAILABLE.length);
  });
});

test.describe('CDC: capítulo 1, Fundamentos', () => {
  const facts = runVariant(variantsOf(AVAILABLE_CHAPTERS[0])[0]).facts;

  test('avanza paso a paso, retroceder repite el estado y al final cada estrategia muestra sus cifras del motor', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page);
    expect(await pos(page)).toBe(0);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    expect(await pos(page)).toBe(2);
    const at2 = await page.getByTestId('compare').innerText();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    expect(await pos(page)).toBe(2);
    expect(await page.getByTestId('compare').innerText()).toBe(at2);
    await page.evaluate('window.__dvl_cdc.playback.seek(window.__dvl_cdc.playback.getSnapshot().max)');
    await page.waitForTimeout(150);
    for (const s of facts.strategies) {
      expect(num(await page.getByTestId(`compare-${s.id}-rows`).textContent()), s.id).toBe(s.rows);
      expect(num(await page.getByTestId(`compare-${s.id}-sum`).textContent()), s.id).toBe(s.sum);
    }
    expect(num(await page.getByTestId('compare-oracle-sum').textContent())).toBe(facts.expectedSum);
    await expect(page.getByTestId('chapter-conclusion')).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe('CDC: capítulo 2, cambios operacionales', () => {
  test('INSERT, UPDATE, DELETE, C104 de dos sentencias y la variante con A201', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, 's.setChapter(2)');
    await expect(page.getByTestId('node-source')).toBeVisible();
    const total = await max(page);
    for (let i = 0; i < total; i++) await page.keyboard.press('ArrowRight');
    expect(await pos(page)).toBe(total);
    await page.getByTestId('view-transactions').click();
    await expect(page.getByTestId('tx-C104-status')).toContainText('confirmada');
    await expect(page.locator('[data-tx="C104"] li')).toHaveCount(2);
    await page.evaluate('window.__dvl_cdc.store.getState().setVariant("aborted")');
    await page.evaluate('window.__dvl_cdc.playback.seek(window.__dvl_cdc.playback.getSnapshot().max)');
    await expect(page.getByTestId('tx-A201-status')).toContainText('abortada');
    expect(errors).toEqual([]);
  });

  test('el DELETE retira la fila del origen y el evento queda en el log', async ({ page }) => {
    await open(page, 's.setChapter(2)');
    const total = await max(page);
    for (let i = 0; i < total; i++) await page.keyboard.press('ArrowRight');
    await expect(page.locator('[data-testid="diagram-source-rows"] [data-key="T003"]')).toHaveCount(0);
    await expect(page.getByTestId('diagram-log')).toContainText('DELETE');
  });
});

test.describe('CDC: modos, candado y teclado', () => {
  test('los cuatro modos se pueden elegir y Evaluación oculta la conclusión', async ({ page }) => {
    await open(page);
    for (const mode of ['presentation', 'exploration', 'lab']) {
      await page.getByTestId(`mode-${mode}`).click();
      await expect(page.locator('.app')).toHaveAttribute('data-mode', mode);
    }
    await open(page, 's.setChapter(2); m.setMode("evaluation", "clave"); p.seek(p.getSnapshot().max)');
    await expect(page.locator('.app')).toHaveAttribute('data-mode', 'evaluation');
    await expect(page.getByTestId('chapter-conclusion')).toHaveCount(0);
    await page.getByTestId('view-transactions').click();
    const text = await page.getByTestId('transactions').innerText();
    expect(text).not.toMatch(/COMMIT|ROLLBACK|confirmada|abortada/);
  });

  test('teclado: Espacio, flechas y R', async ({ page }) => {
    await open(page);
    await page.keyboard.press('ArrowRight');
    expect(await pos(page)).toBe(1);
    await page.keyboard.press('ArrowLeft');
    expect(await pos(page)).toBe(0);
    await page.keyboard.press('Space');
    await page.waitForTimeout(400);
    await page.keyboard.press('Space');
    await page.keyboard.press('r');
    expect(await pos(page)).toBe(0);
  });

  test('movimiento reducido: la ficha queda sin animar y el estado lógico no cambia', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 's.setChapter(2); s.set({ stage: "diagram" }); p.seek(5)');
    await expect(page.getByTestId('token')).toHaveAttribute('data-reduced', 'true');
    expect(await pos(page)).toBe(5);
  });
});

test.describe('CDC: accesibilidad (axe a 1280×720)', () => {
  const VIEWS: Record<string, string> = {
    ...Object.fromEntries(AVAILABLE_CHAPTERS.flatMap((c) => stagesOf(c).map((id) => [`capítulo ${c.id}, vista ${id}, final`, `s.setChapter(${c.id}); s.set({ stage: "${id}" }); p.seek(p.getSnapshot().max)`]))),
    ...Object.fromEntries(AVAILABLE_CHAPTERS.flatMap((c) => stagesOf(c).map((id) => [`capítulo ${c.id}, vista ${id}, evaluación`, `s.setChapter(${c.id}); s.set({ stage: "${id}" }); m.setMode("evaluation", "clave"); p.seek(p.getSnapshot().max)`]))),
    'panel lateral, código': 's.setChapter(2); s.set({ sideTab: "code" }); p.seek(6)',
    'panel lateral, evento': 's.setChapter(1); s.set({ sideTab: "event" }); p.seek(8)',
    'panel docente': 's.setChapter(2); m.setMode("exploration"); s.set({ teacher: true }); p.seek(6)',
  };
  for (const [id, setup] of Object.entries(VIEWS)) {
    test(`axe 1280×720 · ${id}`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 720 });
      await open(page, setup);
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      const summary = violations.map((v) => `${v.id} [${v.impact}] ×${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
      expect(summary).toEqual([]);
    });
  }
});

const intersects = `(a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5`;

test.describe('CDC: narrativa, conclusión y ficha del diagrama', () => {
  for (const [width, height] of SIZES) {
    test.describe(`${width}×${height}`, () => {
      test.use({ viewport: { width, height } });
      for (const chapter of AVAILABLE) {
        test(`capítulo ${chapter}: la tarjeta narrativa no se superpone ni desborda y la conclusión es alcanzable`, async ({ page }) => {
          await open(page, `s.setChapter(${chapter})`);
          const total = await max(page);
          for (const at of [3, Math.floor(total / 2), Math.floor((2 * total) / 3), total]) {
            await page.evaluate(`window.__dvl_cdc.playback.seek(${at})`);
            await page.waitForTimeout(100);
            const bad = await page.evaluate(`(() => {
              const hit = ${intersects};
              const narr = document.querySelector('.cdc-narr'); if (!narr) return ['sin tarjeta narrativa'];
              const out = [];
              const kids = Array.from(narr.querySelectorAll('header > *, .n-f')).map((e) => [e.className || e.tagName, e.getBoundingClientRect()]);
              for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) if (hit(kids[i][1], kids[j][1])) out.push('solape ' + kids[i][0] + ' / ' + kids[j][0]);
              for (const f of Array.from(narr.querySelectorAll('.n-f'))) {
                if (f.scrollWidth > f.clientWidth + 1) out.push('scrollWidth en ' + f.dataset.k);
                const fr = f.getBoundingClientRect();
                for (const d of Array.from(f.querySelectorAll('*'))) { const r = d.getBoundingClientRect(); if (r.width > 0 && r.right > fr.right + 1) out.push('desborde ' + f.dataset.k + ' ' + d.tagName); }
              }
              return out;
            })()`);
            expect(bad, `posición ${at}`).toEqual([]);
          }
          const closing = page.getByTestId('chapter-closing');
          await closing.scrollIntoViewIfNeeded();
          const visible = await page.evaluate(`(() => {
            const el = document.querySelector('[data-testid="chapter-closing"]'); el.scrollIntoView({ block: 'end' });
            const r = el.getBoundingClientRect();
            const pts = [[r.left + 6, r.bottom - 6], [r.left + 6, Math.min(r.top + 6, innerHeight - 8)]];
            return pts.map(([x, y]) => { const t = document.elementFromPoint(x, y); return !!t && el.contains(t); });
          })()`);
          expect(visible, 'la conclusión no queda bajo otro panel').toEqual([true, true]);
        });
      }
    });
  }

  test('la ficha animada no cubre el texto de ningún nodo en ningún paso', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 's.setChapter(2); s.set({ stage: "diagram" })');
    const total = await max(page);
    for (let at = 1; at <= total; at++) {
      await page.evaluate(`window.__dvl_cdc.playback.seek(${at})`);
      const bad = await page.evaluate(`(() => {
        const hit = ${intersects};
        const tok = document.querySelector('.cdc-token rect'); if (!tok) return [];
        const t = tok.getBoundingClientRect();
        return Array.from(document.querySelectorAll('.cdc-svg text')).filter((x) => !x.closest('.cdc-token') && hit(t, x.getBoundingClientRect())).map((x) => x.textContent);
      })()`);
      expect(bad, `operación ${at}`).toEqual([]);
    }
  });

  test('en Presentación las limitaciones quedan plegadas y la conclusión visible', async ({ page }) => {
    await open(page, 's.setChapter(2); m.setMode("presentation"); p.seek(p.getSnapshot().max)');
    await expect(page.getByTestId('chapter-conclusion')).toBeVisible();
    const lim = page.locator('details[data-testid="chapter-limitations"]');
    await expect(lim).toHaveCount(1);
    expect(await lim.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);
  });
});

test.describe('CDC: cinco resoluciones sin desbordes ni solapes', () => {
  for (const [width, height] of SIZES) {
    test.describe(`${width}×${height}`, () => {
      test.use({ viewport: { width, height } });
      for (const chapter of AVAILABLE) {
        test(`capítulo ${chapter}`, async ({ page, browserName }) => {
          await open(page, `s.setChapter(${chapter}); p.seek(p.getSnapshot().max)`);
          const g = await page.evaluate(() => {
            const root = document.documentElement;
            const boxes = ['.app-header', '.stage-col', '.controls'].map((sel) => document.querySelector(sel)?.getBoundingClientRect().toJSON() ?? null);
            const out: Array<{ sel: string; right: number; left: number }> = [];
            for (const el of Array.from(document.querySelectorAll('.cdc-narr, .cdc-compare, .cdc-diagram-wrap, .cdc-tx, .controls'))) { const r = el.getBoundingClientRect(); out.push({ sel: el.className, right: r.right, left: r.left }); }
            return { sw: root.scrollWidth, cw: root.clientWidth, boxes, out };
          });
          expect(g.sw, 'sin desborde horizontal').toBeLessThanOrEqual(g.cw);
          for (const o of g.out) { expect(o.right, o.sel).toBeLessThanOrEqual(width + 1); expect(o.left, o.sel).toBeGreaterThanOrEqual(-1); }
          const [head, stage, controls] = g.boxes;
          if (head && stage) expect(head.bottom).toBeLessThanOrEqual(stage.top + 1);
          if (stage && controls) expect(stage.bottom).toBeLessThanOrEqual(controls.top + 1);
          if ([1280, 1920].includes(width)) await saveDocShot(page, browserName, `docs/capturas/change-data-capture/cap${chapter}-${width}x${height}.png`);
        });
      }
    });
  }
});
