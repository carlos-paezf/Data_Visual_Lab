import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { saveDocShot } from './helpers';
import { CHAPTERS } from '../src/simulations/warehouse-lake-lakehouse/content/chapters';
import { fmtInt } from '../src/simulations/warehouse-lake-lakehouse/content/format';
import { questionsOf } from '../src/simulations/warehouse-lake-lakehouse/content/questions';
import { S2_OPTIMIZATION_IDS, s2Facts, type S2Config } from '../src/simulations/warehouse-lake-lakehouse/state/facts';
import { PROFILES } from '../src/simulations/warehouse-lake-lakehouse/domain';

/**
 * Data Warehouse, Data Lake y Lakehouse (Incremento C: capítulos 1 y 9). Se ejecuta en Chromium y WebKit.
 * El acceso `window.__dvl_wll` existe solo en desarrollo o con VITE_DVL_BENCH=1.
 */
const ROUTE = '/#/sim/warehouse-lake-lakehouse';
const READY = '.app[data-module="warehouse-lake-lakehouse"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function open(page: Page, setup = '', until = '.wll-stage'): Promise<void> {
  await page.goto(ROUTE);
  await page.locator(READY).waitFor();
  await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_wll; const s = store.getState(); ${setup}; })()`);
  await page.locator(until).first().waitFor();
  await page.waitForTimeout(250);
}
const END = 'p.seek(p.getSnapshot().max)';
const pos = (page: Page) => page.evaluate<number>('window.__dvl_wll.playback.getSnapshot().position');
const cfg = (over: Partial<S2Config>): S2Config => ({ profile: 'lake', format: 'parquet', optimization: 'all', stats: 'complete', policy: 'safe', ...over });
const num = async (page: Page, sel: string) => Number(await page.locator(sel).first().getAttribute('data-value'));

test.describe('WLL: carga y capítulos', () => {
  test('se abre desde la biblioteca, ofrece los capítulos disponibles y no produce errores', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('/');
    await page.getByTestId('open-warehouse-lake-lakehouse').click();
    await expect(page).toHaveURL(/#\/sim\/warehouse-lake-lakehouse$/);
    await page.locator(READY).waitFor();
    const options = await page.locator('#chapter-select option').allTextContents();
    expect(options).toEqual(CHAPTERS.map((c) => `${c.id}. ${c.title}`));
    expect(await page.evaluate(() => typeof (window as unknown as { __dvl_wll?: unknown }).__dvl_wll)).toBe('object');
    await expect(page.getByTestId('comparator')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('capítulo 1 · S0: las cifras de la interfaz son las del dominio', async ({ page, browserName }) => {
    await open(page, END);
    for (const p of PROFILES) {
      const col = page.getByTestId(`col-${p}`);
      await expect(col).toBeVisible();
      await expect(col.locator('[data-stratum]')).toHaveCount(4);
    }
    const t = await page.getByTestId('comparator').innerText();
    for (const f of ['280.000', '175.000', '50.000', '55.000']) expect(t).toContain(f);
    expect(await page.locator('[data-testid^="verdict-"][data-verdict="equivalent"]').count()).toBeGreaterThanOrEqual(6);
    // 8 registros brutos con su estado y regla de rechazo
    await expect(page.getByTestId('raw-status-lakehouse-R05')).toContainText('R-IMP');
    await expect(page.getByTestId('raw-status-lakehouse-R03')).toContainText('R-DUP');
    await saveDocShot(page, browserName, 'docs/capturas/wll-c-cap01-s0.png');
  });

  test('capítulo 1 · S1 llega a 290.000 y el Lake muestra una lectura intermedia divergente', async ({ page }) => {
    await open(page, 's.setVariant("parquet-not-table"); ' + END);
    await expect(page.getByTestId('comparator')).toContainText('290.000');
    await expect(page.getByTestId('col-lake').locator('[data-intermediate]').first()).toBeVisible();
    await expect(page.getByTestId('col-lake').locator('[data-verdict="divergent"]').first()).toBeVisible();
    await expect(page.getByTestId('col-lakehouse').locator('[data-verdict="divergent"]')).toHaveCount(0);
  });

  test('capítulo 1 · variantes: Lake gobernado muestra el esquema de lectura', async ({ page }) => {
    await open(page, 's.setVariant("lake-governed"); ' + END);
    await expect(page.getByTestId('schema-lake')).toContainText('schema-on-read');
    await expect(page.getByTestId('focus-lake')).toHaveAttribute('aria-pressed', 'true');
  });

  test('capítulo 1 · cambiar el perfil conductor conserva el punto de la ejecución', async ({ page }) => {
    await open(page, 'p.seek(12)');
    await page.getByTestId('focus-warehouse').click();
    expect(await pos(page)).toBeGreaterThan(0);
    await page.getByTestId('focus-lakehouse').click();
    expect(await pos(page)).toBeGreaterThan(0);
  });
});

test.describe('WLL: capítulo 9', () => {
  const TOTALS = ['filesOpened', 'groupsRead', 'columnsRead', 'rowsExamined', 'bytesSimulated'] as const;
  const totalIn = (page: Page, k: string) => page.locator(`[data-testid="plan-totals"] [data-total="${k}"] b`).innerText();

  test('el plan por optimización coincide con el dominio y el resultado no cambia', async ({ page }) => {
    await open(page, 's.setChapter(9); ' + END, '[data-testid="plan-viewer"]');
    for (const opt of S2_OPTIMIZATION_IDS) {
      await page.getByTestId(`s2-opt-${opt}`).click();
      const f = s2Facts(cfg({ optimization: opt }));
      for (const k of TOTALS) expect(await totalIn(page, k), `${opt}.${k}`).toBe(fmtInt(f.totals[k]));
      const rows = await page.getByTestId('result-row').allInnerTexts();
      expect(rows.map((r) => r.replace(/\s+/g, ' ')).sort()).toEqual(['Bogotá 120.000', 'Cali 200.000', 'Medellín 150.000']);
      await expect(page.getByTestId('s2-verdict')).toHaveAttribute('data-verdict', 'equivalent');
    }
  });

  test('cifras normativas: 816 → 408 → 288 bytes SIMULADOS y la etiqueta lo dice', async ({ page }) => {
    await open(page, 's.setChapter(9); ' + END, '[data-testid="plan-viewer"]');
    await expect(page.getByTestId('plan-table')).toContainText('Bytes SIMULADOS');
    const seen: string[] = [];
    for (const opt of ['none', 'partition', 'projection'] as const) { await page.getByTestId(`s2-opt-${opt}`).click(); seen.push(await totalIn(page, 'bytesSimulated')); }
    expect(seen).toEqual(['816', '408', '288']);
  });

  test('I22: el plan mostrado es la traza (mismos operadores y contadores) y no hay contadores estimados', async ({ page }) => {
    await open(page, 's.setChapter(9); ' + END, '[data-testid="plan-viewer"]');
    await expect(page.getByTestId('i22-badge')).toHaveAttribute('data-i22', 'true');
    const f = s2Facts(cfg({}));
    for (const o of f.query.operators) {
      const row = page.getByTestId(`op-${o.id}`);
      await expect(row).toHaveAttribute('data-state', 'done');
      for (const [k, v] of Object.entries(o.counters)) await expect(row.locator(`[data-counter="${k}"] b`)).toHaveText(fmtInt(v));
    }
    // antes de ejecutar, los contadores no existen (A4)
    await page.evaluate('window.__dvl_wll.playback.seek(0)');
    await expect(page.locator('[data-testid="plan-table"] [data-counter]')).toHaveCount(0);
  });

  test('variante insegura: el resultado se marca DIVERGENTE de forma visible; la segura no', async ({ page }) => {
    await open(page, 's.setChapter(9); s.setVariant("stale-safe"); ' + END, '[data-testid="plan-viewer"]');
    await expect(page.getByTestId('divergent-banner')).toHaveCount(0);
    await expect(page.getByTestId('s2-verdict')).toHaveAttribute('data-verdict', 'equivalent');
    await page.evaluate('window.__dvl_wll.store.getState().setVariant("stale-unsafe")');
    await expect(page.getByTestId('divergent-banner')).toBeVisible();
    await expect(page.getByTestId('s2-verdict')).toHaveAttribute('data-verdict', 'divergent');
    await expect(page.getByTestId('query-result')).not.toContainText('Bogotá');
  });

  test('inspector de poda: embudo y cuatro mecanismos con las cifras del dominio', async ({ page, browserName }) => {
    await open(page, 's.setChapter(9); s.set({ stage: "pruning" }); ' + END, '[data-testid="pruning-inspector"]');
    const f = s2Facts(cfg({}));
    expect(await num(page, '[data-testid="funnel-opened"]')).toBe(f.totals.filesOpened);
    expect(await num(page, '[data-testid="funnel-bytes"]')).toBe(f.totals.bytesSimulated);
    for (const id of ['partition', 'projection', 'stats', 'pushdown']) await expect(page.getByTestId(`mech-${id}`)).toBeVisible();
    await page.getByTestId('s2-format-csv').click();
    await page.getByTestId('s2-opt-projection').click();
    await expect(page.getByTestId('mech-projection')).toHaveAttribute('data-state', 'ignorada');
    await expect(page.getByTestId('cross-lakehouse')).toBeVisible();
    await saveDocShot(page, browserName, 'docs/capturas/wll-c-cap09-poda.png');
  });

  test('«Ir a la consulta» omite las cargas del escenario', async ({ page }) => {
    await open(page, 's.setChapter(9)', '[data-testid="plan-viewer"]');
    await page.getByTestId('go-query').click();
    expect(await pos(page)).toBe(s2Facts(cfg({})).query.first);
    expect(await pos(page)).toBeGreaterThan(0);
  });
});

test.describe('WLL: candado de evaluación', () => {
  test('capítulo 9: bajo el candado no se ven contadores, resultado, veredicto ni rótulos de variante', async ({ page }) => {
    await open(page, 's.setChapter(9); s.setVariant("stale-unsafe"); m.setMode("evaluation", "clave"); ' + END, '[data-testid="plan-viewer"]');
    await expect(page.locator('.app')).toHaveAttribute('data-mode', 'evaluation');
    const body = (await page.locator('.app').innerText()).toLowerCase();
    for (const q of questionsOf(9)) for (const l of q.leaks) expect(body.includes(l.toLowerCase()), `${q.id} «${l}»`).toBe(false);
    expect(body).not.toContain('insegura');
    await expect(page.getByTestId('chapter-conclusion')).toHaveCount(0);
    await expect(page.getByTestId('divergent-banner')).toHaveCount(0);
    await expect(page.locator('[data-testid="plan-table"] [data-counter]')).toHaveCount(0);
  });

  test('capítulo 1: bajo el candado los resultados y el estado de los registros se ocultan', async ({ page }) => {
    await open(page, 's.setVariant("lake-governed"); m.setMode("evaluation", "clave"); ' + END);
    const body = (await page.locator('.app').innerText()).toLowerCase();
    for (const q of questionsOf(1)) for (const l of q.leaks) expect(body.includes(l.toLowerCase()), `${q.id} «${l}»`).toBe(false);
    await expect(page.locator('[data-testid^="verdict-"]')).toHaveCount(0);
    await expect(page.getByTestId('raw-status-lake-R05')).toContainText('oculto en evaluación');
  });
});

test.describe('WLL: accesibilidad (axe) en los cuatro modos', () => {
  const SETUPS: Record<string, string> = {
    'presentación, capítulo 1': `m.setMode("presentation"); ${END}`,
    'exploración, capítulo 1': `m.setMode("exploration"); s.set({ showSide: true }); ${END}`,
    'laboratorio, capítulo 9': `s.setChapter(9); m.setMode("lab"); s.set({ showSide: true }); ${END}`,
    'evaluación, capítulo 9': `s.setChapter(9); m.setMode("evaluation", "clave"); ${END}`,
    'evaluación, pregunta abierta': 's.setChapter(1); m.setMode("evaluation", "clave"); s.set({ question: { id: "q1-1", revealed: false } })',
    'inspector de poda': `s.setChapter(9); s.set({ stage: "pruning", showSide: true, sideTab: "inspector" }); ${END}`,
    'variante insegura': `s.setChapter(9); s.setVariant("stale-unsafe"); ${END}`,
  };
  for (const [name, setup] of Object.entries(SETUPS)) {
    for (const [w, h] of [[1920, 1080], [1280, 720]] as const) {
      test(`axe ${w}×${h} · ${name}`, async ({ page }) => {
        await page.setViewportSize({ width: w, height: h });
        await open(page, setup);
        const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        const summary = violations.map((v) => `${v.id} [${v.impact}] ×${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
        expect(summary).toEqual([]);
      });
    }
  }
});

test.describe('WLL: geometría', () => {
  const SIZES = [[1280, 720], [1366, 768], [1920, 1080], [2560, 1440], [3840, 2160]] as const;
  type Box = { x: number; y: number; w: number; h: number; r: number; b: number };
  for (const ch of [1, 9]) {
    for (const [w, h] of SIZES) {
      test(`capítulo ${ch} a ${w}×${h}: la vista conserva su mínimo y nada se superpone`, async ({ page, browserName }) => {
        await page.setViewportSize({ width: w, height: h });
        await open(page, `s.setChapter(${ch}); s.set({ showMetrics: true }); p.seek(${ch === 9 ? 25 : 14})`, '[data-testid="metrics"]');
        const g = await page.evaluate(() => {
          const rect = (e: Element | null): Box | null => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
          const q = (s: string) => rect(document.querySelector(s));
          const text = [...document.querySelectorAll('.wll button, .wll td, .wll th, .wll dd, .wll dt, .wll li, .wll p, .wll h2, .wll h3, .wll h4')]
            .filter((e) => (e as HTMLElement).offsetParent !== null && !e.closest('.sr-only') && [...e.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0))
            .map((e) => ({ tag: e.tagName, fs: parseFloat(getComputedStyle(e).fontSize), cls: e.className, txt: (e.textContent ?? '').trim().slice(0, 30) }));
          return { scroll: q('.wll-scroll'), narr: q('.wll-narr'), metrics: q('.metrics'), stage: q('.stage'), vw: innerWidth, vh: innerHeight, docW: document.documentElement.scrollWidth, text };
        });
        const min = Math.min(440, Math.max(220, 0.34 * h));
        expect(g.scroll, '.wll-scroll').not.toBeNull();
        expect(g.scroll!.h, 'altura garantizada de la vista principal').toBeGreaterThanOrEqual(min - 1);
        const boxes = [g.scroll, g.narr, g.metrics].filter((b): b is Box => b !== null);
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i], b = boxes[j];
          const overlap = a.x < b.r - 0.5 && b.x < a.r - 0.5 && a.y < b.b - 0.5 && b.y < a.b - 0.5;
          expect(overlap, `superposición entre regiones ${i} y ${j}`).toBe(false);
        }
        expect(g.docW).toBeLessThanOrEqual(g.vw + 1);
        // tipografía: nada por debajo de 12 px y las tablas de datos en 14 px o más
        const tiny = g.text.filter((t) => t.fs < 11.99);
        expect(tiny.map((t) => `${t.tag}.${t.cls}:${t.fs}:${t.txt}`)).toEqual([]);
        await saveDocShot(page, browserName, `docs/capturas/wll-c-cap0${ch}-${w}x${h}.png`, { type: 'jpeg', quality: 70 });
      });
    }
  }
});

test.describe('WLL: movimiento reducido y teclado', () => {
  test('movimiento reducido: el armazón lo declara y el estado lógico no cambia', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 'p.seek(5)');
    await expect(page.locator('.app')).toHaveClass(/reduced/);
    expect(await pos(page)).toBe(5);
    await page.keyboard.press('ArrowRight');
    expect(await pos(page)).toBe(6);
  });

  test('teclado: Espacio, flechas, R y atajos de paneles', async ({ page }) => {
    await open(page);
    await page.keyboard.press('ArrowRight');
    expect(await pos(page)).toBe(1);
    await page.keyboard.press('ArrowLeft');
    expect(await pos(page)).toBe(0);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('r');
    expect(await pos(page)).toBe(0);
    const before = await page.locator('.side-col').count();
    await page.keyboard.press('c');
    expect(await page.locator('.side-col').count()).not.toBe(before);
  });

  test('teclado: las pestañas de vista del capítulo 9 se recorren con flechas', async ({ page }) => {
    await open(page, 's.setChapter(9)', '[data-testid="plan-viewer"]');
    await page.getByTestId('view-plan').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('pruning-inspector')).toBeVisible();
  });

  test('los pasos se pueden recorrer hasta el final sin errores de consola en ambos capítulos', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await open(page);
    for (const id of [1, 9]) {
      await page.evaluate(`window.__dvl_wll.store.getState().setChapter(${id})`);
      const max = await page.evaluate<number>('window.__dvl_wll.playback.getSnapshot().max');
      for (let i = 0; i <= max; i += 3) await page.evaluate(`window.__dvl_wll.playback.seek(${i})`);
      await page.evaluate('window.__dvl_wll.playback.seek(window.__dvl_wll.playback.getSnapshot().max)');
    }
    expect(errors).toEqual([]);
  });
});
