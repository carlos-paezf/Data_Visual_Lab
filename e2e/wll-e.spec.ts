import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { saveDocShot } from './helpers';
import { chapterById } from '../src/simulations/warehouse-lake-lakehouse/content/chapters';
import { questionsOf } from '../src/simulations/warehouse-lake-lakehouse/content/questions';
import { evaluateWorkload, INCIDENTS, LAB_CAPACITY, workloadById } from '../src/simulations/warehouse-lake-lakehouse/domain';
import { buildView } from '../src/simulations/warehouse-lake-lakehouse/state/view';
import { readsAt } from '../src/simulations/warehouse-lake-lakehouse/state/models-e-snap';
import { txModel } from '../src/simulations/warehouse-lake-lakehouse/state/models-e-tx';
import { govModel } from '../src/simulations/warehouse-lake-lakehouse/state/models-e-gov';
import { readsOf } from '../src/simulations/warehouse-lake-lakehouse/state/models-e-compact';

/**
 * Incremento E: capítulos 10 a 16 del simulador Warehouse / Lake / Lakehouse. Se ejecuta en Chromium y WebKit.
 * `window.__dvl_wll` existe solo en desarrollo o con VITE_DVL_BENCH=1.
 */
const ROUTE = '/#/sim/warehouse-lake-lakehouse';
const READY = '.app[data-module="warehouse-lake-lakehouse"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const END = 'p.seek(p.getSnapshot().max)';
const SEL = { profile: 'lake', format: 'parquet', optimization: 'all' } as const;
const CHAPTERS_E = [10, 11, 12, 13, 14, 15, 16] as const;
/** Elemento principal de la vista de cada capítulo. */
const STAGE_TESTID: Readonly<Record<number, string>> = { 10: 'transaction-viewer', 11: 'transaction-viewer', 12: 'snapshot-explorer', 13: 'compaction-viewer', 14: 'cost-view', 15: 'governance-inspector', 16: 'lab-workspace' };
const SHORT: Readonly<Record<number, string>> = { 10: 'transacciones', 11: 'concurrencia', 12: 'versionado', 13: 'compactacion', 14: 'costos', 15: 'gobernanza', 16: 'laboratorio' };

async function open(page: Page, setup = '', until = '.wll-stage'): Promise<void> {
  await page.goto(ROUTE);
  await page.locator(READY).waitFor();
  await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_wll; const s = store.getState(); ${setup}; })()`);
  await page.locator(until).first().waitFor();
  await page.waitForTimeout(250);
}
const pos = (page: Page) => page.evaluate<number>('window.__dvl_wll.playback.getSnapshot().position');
const inChapter = (ch: number, extra = '') => `s.setChapter(${ch}); ${extra}`;
const inVariant = (ch: number, v: string, extra = '') => `s.setChapter(${ch}); s.setVariant(${JSON.stringify(v)}); ${extra}`;
const num = async (page: Page, testId: string): Promise<number | null> => {
  const v = await page.getByTestId(testId).first().getAttribute('data-value');
  return v === null ? null : Number(v);
};

test.describe('WLL E: carga de los capítulos 10 a 16', () => {
  for (const ch of CHAPTERS_E) {
    test(`capítulo ${ch}: carga sin errores, su vista principal aparece y el selector lo ofrece`, async ({ page }) => {
      const errors: string[] = [];
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('pageerror', (e) => errors.push(String(e)));
      await open(page, inChapter(ch, END), `[data-testid="${STAGE_TESTID[ch]}"]`);
      await expect(page.getByTestId(STAGE_TESTID[ch]).first()).toBeVisible();
      const c = chapterById(ch);
      expect(await page.locator('#chapter-select option').allTextContents()).toContain(`${c.id}. ${c.title}`);
      expect(await page.locator('#chapter-select option').count()).toBe(16);
      expect(errors).toEqual([]);
    });

    test(`capítulo ${ch}: recorre todas las variantes hasta el final sin errores y con la conclusión del dominio`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      await open(page, inChapter(ch));
      for (const v of chapterById(ch).variants) {
        await page.evaluate(`window.__dvl_wll.store.getState().setVariant(${JSON.stringify(v.id)})`);
        const max = await page.evaluate<number>('window.__dvl_wll.playback.getSnapshot().max');
        for (let i = 0; i <= max; i += 5) await page.evaluate(`window.__dvl_wll.playback.seek(${i})`);
        await page.evaluate('window.__dvl_wll.playback.seek(window.__dvl_wll.playback.getSnapshot().max)');
        await page.waitForTimeout(80);
        const conclusion = page.getByTestId('chapter-conclusion');
        if (await conclusion.count()) {
          const view = buildView(ch, v.id, v.focus, SEL, 10_000);
          const text = (await conclusion.innerText()).replace(/\s+/g, ' ');
          expect(text).toContain(chapterById(ch).conclusion(view.facts).replace(/\s+/g, ' ').slice(0, 80));
        }
      }
      expect(errors).toEqual([]);
    });
  }
});

test.describe('WLL E: las cifras de la interfaz son las del dominio', () => {
  test('capítulo 10: versión vigente, commits y abortos del Visor de transacciones', async ({ page }) => {
    for (const v of ['commit-atomico', 'fallo-antes-del-cas']) {
      await open(page, inVariant(10, v, END), '[data-testid="transaction-viewer"]');
      const view = buildView(10, v, 'lakehouse', SEL, 10_000);
      expect(await num(page, 'tx-current'), v).toBe(txModel(view.focus.state).current);
      expect(await num(page, 'tx-commits'), v).toBe(Number(view.focus.state.counters['commits']));
    }
  });

  test('capítulo 11: conflictos y reintentos por variante', async ({ page }) => {
    for (const v of chapterById(11).variants) {
      await open(page, inVariant(11, v.id, END), '[data-testid="transaction-viewer"]');
      const m = txModel(buildView(11, v.id, v.focus, SEL, 10_000).focus.state);
      expect(await num(page, 'tx-conflicts'), v.id).toBe(m.conflicts);
      expect(m.actors.length).toBeGreaterThan(0);
    }
  });

  test('capítulo 12: cada lectura por versión muestra el total del motor', async ({ page }) => {
    await open(page, inVariant(12, 'reads', END), '[data-testid="snapshot-explorer"]');
    const view = buildView(12, 'reads', 'lakehouse', SEL, 10_000);
    const reads = readsAt(view.focus.run, view.total).filter((r) => r.outcome === 'ok');
    expect(reads.length).toBeGreaterThanOrEqual(5);
    const totals = await page.locator('[data-testid="snap-read-row"][data-outcome="ok"]').evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-total'))));
    expect(totals).toEqual(reads.map((r) => r.total));
    await open(page, inVariant(12, 'retention', END), '[data-testid="snapshot-explorer"]');
    await expect(page.locator('[data-testid="snap-read-row"][data-outcome="unavailable"]').first()).toBeVisible();
  });

  test('capítulo 13: archivos abiertos y de borrado leídos por cada consulta', async ({ page }) => {
    await open(page, inVariant(13, 'archivos-pequenos', END), '[data-testid="compaction-viewer"]');
    const view = buildView(13, 'archivos-pequenos', 'lakehouse', SEL, 10_000);
    const reads = readsOf(view);
    const opened = await page.getByTestId('read-row').evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-opened'))));
    expect(opened).toEqual(reads.map((r) => r.filesOpened));
    expect(Math.min(...opened)).toBeLessThan(Math.max(...opened));
    await expect(page.getByTestId('compaction-simulated')).toContainText('SIMULADOS');
  });

  test('capítulo 14: el ganador de cada carga y su costo salen de la fórmula única', async ({ page }) => {
    await open(page, inVariant(14, 'cargas-de-trabajo', END), '[data-testid="cost-view"]');
    for (const id of ['W-BI', 'W-ARCH', 'W-MIX', 'W-HYB', 'W-NONE']) {
      await page.getByTestId('cost-load-select').selectOption(id);
      const ev = evaluateWorkload(workloadById(id)!);
      await expect(page.getByTestId('cost-winner')).toHaveAttribute('data-winner', ev.winner);
      for (const o of ev.options) {
        const row = page.getByTestId(`cost-opt-${id}-${o.option}`);
        if (o.totalMilli !== null) await expect(row).toHaveAttribute('data-total', String(o.totalMilli));
        await expect(row).toHaveAttribute('data-feasible', String(o.feasible));
      }
    }
    await expect(page.getByTestId('cost-view')).toContainText('ilustrativ');
  });

  test('capítulo 14: la ráfaga se rechaza o responde distinto con 1, 2 y 4 unidades', async ({ page }) => {
    await open(page, inVariant(14, 'separacion-computo', END), '[data-testid="cost-view"]');
    const rejected = await Promise.all([1, 2, 4].map((u) => page.getByTestId(`cost-units-${u}`).getAttribute('data-rejected')));
    const worst = await Promise.all([1, 2, 4].map((u) => page.getByTestId(`cost-units-${u}`).getAttribute('data-max-response')));
    expect(rejected.map(Number)[0]).toBeGreaterThan(0);
    expect(Number(worst[0])).toBeGreaterThan(Number(worst[2]));
  });

  test('capítulo 15: auditoría (incluidos los rechazos) y recomendación por carga', async ({ page }) => {
    await open(page, inVariant(15, 'roles', END), '[data-testid="governance-inspector"]');
    const view = buildView(15, 'roles', 'lakehouse', SEL, 10_000);
    const g = govModel(view.focus.state)!;
    expect(await num(page, 'gov-audit-total')).toBe(g.auditSummary.total);
    expect(g.auditSummary.denied).toBeGreaterThan(0);
    expect(await num(page, 'gov-audit-denied')).toBe(g.auditSummary.denied);
    await open(page, inVariant(15, 'decision', END), '[data-testid="governance-inspector"]');
    const winners = await page.locator('[data-testid^="gov-winner-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-value')));
    expect(new Set(winners).size).toBeGreaterThan(1);
    expect(winners).toContain('none');
    expect(winners.filter((w) => w === 'lakehouse').length).toBeLessThan(winners.length);
  });

  test('capítulo 16: capacidad oficial y experimental rotuladas con los valores del dominio', async ({ page }) => {
    await open(page, inChapter(16), '[data-testid="lab-workspace"]');
    expect(await num(page, 'lab-capacity-official')).toBe(LAB_CAPACITY.official);
    expect(await num(page, 'lab-capacity-experimental')).toBe(LAB_CAPACITY.experimental);
    expect(LAB_CAPACITY.official).toBe(5000);
    expect(LAB_CAPACITY.experimental).toBe(10_000);
  });
});

test.describe('WLL E: laboratorio y aviso/rechazo desde la interfaz', () => {
  test('un experimento aceptado se ejecuta solo al pulsar «Ejecutar» y se compara con el oráculo', async ({ page }) => {
    await open(page, inVariant(16, 'laboratorio'), '[data-testid="lab-workspace"]');
    const before = await pos(page);
    await page.getByTestId('lab-param-records').fill('300');
    await page.waitForTimeout(150);
    expect(await pos(page)).toBe(before); // teclear no ejecuta nada
    await page.getByTestId('lab-run').click();
    await expect(page.getByTestId('lab-estimate-state')).toHaveAttribute('data-state', 'ok', { timeout: 20_000 });
    await expect(page.getByTestId('lab-verdict')).toBeVisible();
    await expect(page.getByTestId('lab-eff-records')).toContainText('300');
  });

  test('un caso con AVISO se ejecuta y avisa; un caso RECHAZADO por estimación no se ejecuta y dice por qué', async ({ page }) => {
    await open(page, inVariant(16, 'laboratorio'), '[data-testid="lab-workspace"]');
    await page.getByTestId('lab-param-records').fill('5000');
    await page.getByTestId('lab-param-versions').fill('20');
    await page.getByTestId('lab-param-concurrentWriters').fill('3');
    await expect(page.getByTestId('lab-preview')).toHaveAttribute('data-state', 'warn');
    const t0 = Date.now();
    await page.getByTestId('lab-run').click();
    await expect(page.getByTestId('lab-estimate-state')).toHaveAttribute('data-state', 'warn', { timeout: 30_000 });
    expect(Date.now() - t0).toBeLessThan(25_000);

    await page.getByTestId('lab-param-records').fill('10000');
    await expect(page.getByTestId('lab-preview')).toHaveAttribute('data-state', 'rejected');
    await expect(page.getByTestId('lab-preview-reason')).toContainText('supera el límite');
    await page.getByTestId('lab-run').click();
    await expect(page.getByTestId('lab-estimate-state')).toHaveAttribute('data-state', 'rejected', { timeout: 10_000 });
    await expect(page.getByTestId('lab-not-executed')).toBeVisible();
  });

  test('la interfaz no se bloquea mientras se escribe en el formulario ni tras un rechazo (el hilo responde)', async ({ page }) => {
    await open(page, inVariant(16, 'limites'), '[data-testid="lab-workspace"]');
    await page.getByTestId('lab-run').click();
    const t = await page.evaluate(() => new Promise<number>((resolve) => { const t0 = performance.now(); requestAnimationFrame(() => resolve(performance.now() - t0)); }));
    expect(t).toBeLessThan(3000);
  });

  test('incidentes: los 18 son seleccionables y 10 y 15 piden recuperación externa, 14 no está disponible', async ({ page }) => {
    await open(page, inVariant(16, 'incidentes', END), '[data-testid="incident-workspace"]');
    const options = await page.getByTestId('incident-select').locator('option').count();
    expect(options).toBe(INCIDENTS.length);
    const expected: Record<number, string> = { 10: 'external-recovery-required', 15: 'external-recovery-required', 14: 'unavailable' };
    for (const i of [1, 10, 14, 15]) {
      await page.getByTestId('incident-select').selectOption({ index: i - 1 });
      await page.evaluate('window.__dvl_wll.playback.seek(window.__dvl_wll.playback.getSnapshot().max)');
      await expect(page.getByTestId('inc-outcome')).toHaveAttribute('data-outcome', expected[i] ?? 'converges');
    }
  });
});

test.describe('WLL E: candado de evaluación', () => {
  for (const ch of CHAPTERS_E) {
    test(`capítulo ${ch}: bajo el candado ninguna superficie delata la respuesta ni el rótulo de la variante`, async ({ page }) => {
      await open(page, inChapter(ch, `m.setMode("evaluation", "clave"); ${END}`), '.wll-stage');
      await expect(page.locator('.app')).toHaveAttribute('data-mode', 'evaluation');
      const body = (await page.locator('.app').innerText()).toLowerCase();
      for (const q of questionsOf(ch)) for (const l of q.leaks) expect(body.includes(l.toLowerCase()), `${q.id} «${l}»`).toBe(false);
      await expect(page.getByTestId('chapter-conclusion')).toHaveCount(0);
    });
  }
});

test.describe('WLL E: accesibilidad (axe) en los cuatro modos', () => {
  const MODES: Record<string, string> = {
    presentación: 'm.setMode("presentation")',
    exploración: 'm.setMode("exploration"); s.set({ showSide: true })',
    laboratorio: 'm.setMode("lab"); s.set({ showSide: true })',
    evaluación: 'm.setMode("evaluation", "clave")',
  };
  for (const ch of CHAPTERS_E) {
    for (const mode of Object.keys(MODES)) {
      for (const [w, h] of [[1920, 1080], [1280, 720]] as const) {
        test(`axe ${w}×${h} · capítulo ${ch} · ${mode}`, async ({ page }) => {
          await page.setViewportSize({ width: w, height: h });
          await open(page, inChapter(ch, `${MODES[mode]}; ${END}`), `[data-testid="${STAGE_TESTID[ch]}"]`);
          const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
          const summary = violations.map((v) => `${v.id} [${v.impact}] ×${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
          expect(summary).toEqual([]);
        });
      }
    }
  }
  test('axe · evaluación con pregunta abierta en el capítulo 14', async ({ page }) => {
    await open(page, inChapter(14, 'm.setMode("evaluation", "clave"); s.set({ question: { id: "q14-1", revealed: false } })'));
    expect((await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations.map((v) => v.id)).toEqual([]);
  });
  test('axe · laboratorio con un rechazo por estimación', async ({ page }) => {
    await open(page, inVariant(16, 'laboratorio'), '[data-testid="lab-workspace"]');
    await page.getByTestId('lab-param-records').fill('10000');
    await page.getByTestId('lab-param-versions').fill('20');
    await page.getByTestId('lab-param-concurrentWriters').fill('3');
    await page.getByTestId('lab-run').click();
    await page.getByTestId('lab-not-executed').waitFor();
    expect((await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations.map((v) => v.id)).toEqual([]);
  });
});

test.describe('WLL E: geometría de las vistas nuevas', () => {
  const SIZES = [[1280, 720], [1366, 768], [1920, 1080], [2560, 1440], [3840, 2160]] as const;
  type Box = { x: number; y: number; w: number; h: number; r: number; b: number };
  /** Cada vista nueva con el capítulo (y variante) que la muestran. */
  const VIEWS: [string, number, string, string][] = [
    ['transacciones', 10, 'fallo-antes-del-cas', 'transaction-viewer'], ['concurrencia', 11, 'retry-disjuntas', 'transaction-viewer'], ['snapshots', 12, 'reads', 'snapshot-explorer'],
    ['compactacion', 13, 'archivos-pequenos', 'compaction-viewer'], ['costos', 14, 'cargas-de-trabajo', 'cost-view'], ['gobernanza', 15, 'roles', 'governance-inspector'], ['laboratorio', 16, 'laboratorio', 'lab-workspace'],
  ];
  for (const [name, ch, variant, testId] of VIEWS) {
    for (const [w, h] of SIZES) {
      test(`${name} (capítulo ${ch}) a ${w}×${h}: conserva su mínimo, nada se superpone y la tipografía es legible`, async ({ page }) => {
        await page.setViewportSize({ width: w, height: h });
        await open(page, inVariant(ch, variant, `s.set({ showMetrics: true }); ${END}`), `[data-testid="${testId}"]`);
        const g = await page.evaluate(() => {
          const rect = (e: Element | null): Box | null => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
          const q = (s: string) => rect(document.querySelector(s));
          const text = [...document.querySelectorAll('.wll button, .wll td, .wll th, .wll dd, .wll dt, .wll li, .wll p, .wll h2, .wll h3, .wll h4, .wll label, .wll select, .wll legend')]
            .filter((e) => (e as HTMLElement).offsetParent !== null && !e.closest('.sr-only') && [...e.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0))
            .map((e) => ({ tag: e.tagName, fs: parseFloat(getComputedStyle(e).fontSize), cls: e.className, txt: (e.textContent ?? '').trim().slice(0, 30) }));
          return { scroll: q('.wll-scroll'), narr: q('.wll-narr'), metrics: q('.metrics'), vw: innerWidth, docW: document.documentElement.scrollWidth, text };
        });
        const min = Math.min(440, Math.max(220, 0.34 * h));
        expect(g.scroll, '.wll-scroll').not.toBeNull();
        expect(g.scroll!.h, 'altura garantizada de la vista').toBeGreaterThanOrEqual(min - 1);
        const boxes = [g.scroll, g.narr, g.metrics].filter((b): b is Box => b !== null);
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i], b = boxes[j];
          expect(a.x < b.r - 0.5 && b.x < a.r - 0.5 && a.y < b.b - 0.5 && b.y < a.b - 0.5, `superposición entre regiones ${i} y ${j}`).toBe(false);
        }
        expect(g.docW).toBeLessThanOrEqual(g.vw + 1);
        expect(g.text.filter((t) => t.fs < 11.99).map((t) => `${t.tag}.${t.cls}:${t.fs}:${t.txt}`)).toEqual([]);
      });
    }
  }
});

test.describe('WLL E: teclado y movimiento reducido', () => {
  test('capítulo 14: el selector de carga se maneja con teclado y la vista cambia de ganador', async ({ page }) => {
    await open(page, inVariant(14, 'cargas-de-trabajo', END), '[data-testid="cost-view"]');
    await page.getByTestId('cost-load-select').focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('cost-load-select')).not.toHaveValue('W-BI');
    await expect(page.getByTestId('cost-winner')).toBeVisible();
  });

  test('capítulo 16: «Ejecutar» se alcanza y se activa con el teclado', async ({ page }) => {
    await open(page, inVariant(16, 'laboratorio'), '[data-testid="lab-workspace"]');
    await page.getByTestId('lab-param-records').fill('200');
    await page.getByTestId('lab-run').focus();
    await expect(page.getByTestId('lab-run')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('lab-estimate-state')).toHaveAttribute('data-state', 'ok', { timeout: 20_000 });
  });

  test('las tablas con desplazamiento se alcanzan con Tab y las flechas avanzan la reproducción (capítulo 13)', async ({ page }) => {
    await open(page, inChapter(13, END), '[data-testid="compaction-viewer"]');
    const region = page.locator('.wll-table-wrap[role="region"]').first();
    await expect(region).toHaveAttribute('tabindex', '0');
    await region.focus();
    await expect(region).toBeFocused();
    await page.evaluate('window.__dvl_wll.playback.seek(3)');
    await page.locator('body').click({ position: { x: 2, y: 2 } });
    await page.keyboard.press('ArrowRight');
    expect(await pos(page)).toBe(4);
  });

  test('movimiento reducido: el estado de la reproducción no cambia (capítulos 10 y 12)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const ch of [10, 12]) {
      await open(page, inChapter(ch, 'p.seek(4)'));
      await expect(page.locator('.app')).toHaveClass(/reduced/);
      expect(await pos(page)).toBe(4);
      await page.keyboard.press('ArrowRight');
      expect(await pos(page)).toBe(5);
    }
  });
});

test.describe('WLL E: capturas de documentación', () => {
  for (const ch of CHAPTERS_E) {
    for (const [w, h] of [[1280, 720], [1920, 1080]] as const) {
      test(`captura del capítulo ${ch} a ${w}×${h}`, async ({ page, browserName }) => {
        await page.setViewportSize({ width: w, height: h });
        const mid = ch === 16 ? 'laboratorio' : ch === 14 ? 'cargas-de-trabajo' : null;
        await open(page, `${mid ? `s.setChapter(${ch}); s.setVariant(${JSON.stringify(mid)});` : inChapter(ch)} s.set({ showMetrics: true }); ${END}`, `[data-testid="${STAGE_TESTID[ch]}"]`);
        if (ch === 16) { await page.getByTestId('lab-run').click(); await page.getByTestId('lab-verdict').waitFor({ timeout: 20_000 }); }
        if (ch === 14) await page.getByTestId('cost-options').scrollIntoViewIfNeeded();
        else if (ch === 16) await page.getByTestId('lab-verdict').scrollIntoViewIfNeeded();
        else await page.evaluate(() => { document.querySelector('.wll-scroll')?.scrollTo(0, 0); });
        await page.waitForTimeout(150);
        await saveDocShot(page, browserName, `docs/capturas/wll-e-cap${ch}-${SHORT[ch]}-${w}x${h}.png`);
      });
    }
  }
});
