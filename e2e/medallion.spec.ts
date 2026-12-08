import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { fmtCop, fmtInt } from '../src/simulations/medallion/content/format';
import { AVAILABLE_CHAPTERS, stageOf, stagesOf, variantsOf, V1_BASE } from '../src/simulations/medallion/content/chapters';
import { runVariant } from '../src/simulations/medallion/state/scenario';

/**
 * Simulador «Arquitectura Medallion». Las pruebas genéricas (candado, vistas, axe) recorren todos los capítulos
 * disponibles, todas sus variantes y todas sus vistas, así que un capítulo nuevo queda cubierto al declararse. El recorrido
 * numérico (8/4/3/1, 280.000, Bogotá en Gold) es el de los capítulos 1 a 5, que se listan explícitamente: los capítulos
 * posteriores tienen vistas y escenarios propios y sus cifras se prueban en sus propias pruebas. Las cifras esperadas salen del motor
 * (`runVariant`); las del enunciado (4 válidos, 3 rechazados, 1 duplicado, Gold por ciudad y total 280.000) se fijan
 * además aquí a propósito para que un cambio del dominio no las mueva en silencio.
 */

const ROUTE = '/#/sim/medallion';
const READY = '.app[data-module="medallion"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
/** Todos los capítulos con interfaz (la lista sale del contenido, no se escribe a mano). */
const AVAILABLE = AVAILABLE_CHAPTERS.map((c) => c.id);
/** Capítulos 1 a 5: se recorren con el escenario v1 base y sus cifras (4 válidas, 3 rechazadas, 1 duplicada, 280.000). */
const CHAPTERS = [1, 2, 3, 4, 5] as const;

async function open(page: Page, setup = ''): Promise<void> {
  await page.goto(ROUTE);
  await page.locator(READY).waitFor();
  if (setup) await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_med; const s = store.getState(); ${setup}; })()`);
  await page.waitForTimeout(150);
}
const watchErrors = (page: Page): string[] => {
  const errors: string[] = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
};
const max = (page: Page) => page.evaluate<number>('window.__dvl_med.playback.getSnapshot().max');
const pos = (page: Page) => page.evaluate<number>('window.__dvl_med.playback.getSnapshot().position');

test.describe('Medallion: biblioteca y carga diferida', () => {
  test('se abre desde la biblioteca como quinto simulador disponible', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/#/');
    await page.getByTestId('open-medallion').click();
    await page.locator(READY).waitFor();
    await expect(page).toHaveURL(/#\/sim\/medallion/);
    await expect(page.getByTestId('diagram')).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe('Medallion: recorrido de los capítulos 1 a 5 (escenario v1 base)', () => {
  const base = runVariant(V1_BASE);

  test('los 16 capítulos están disponibles y los cinco primeros abren el escenario v1 base', () => {
    expect(AVAILABLE).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    for (const id of CHAPTERS) expect(variantsOf(AVAILABLE_CHAPTERS[id - 1])[0].scenarioId).toBe(V1_BASE.scenarioId);
  });
  const cityOps = base.run.operations.filter((o) => o.kind === 'aggregate');

  test('el motor entrega el escenario del enunciado', () => {
    expect(cityOps.map((o) => [String(o.input.city), Number(o.output.total)])).toEqual(expect.arrayContaining([['Bogotá', 175000], ['Medellín', 50000], ['Cali', 55000]]));
    expect(cityOps).toHaveLength(3);
  });

  for (const chapter of CHAPTERS) {
    test(`capítulo ${chapter}: de las 8 originales a 4 válidas, 3 rechazadas, 1 duplicada y Gold por ciudad`, async ({ page }) => {
      const errors = watchErrors(page);
      await open(page, `s.setChapter(${chapter})`);
      expect(await pos(page)).toBe(0);
      // Avanza una operación con el teclado (atajo del armazón) y salta después al final de la ejecución.
      await page.keyboard.press('ArrowRight');
      expect(await pos(page)).toBe(1);
      await open(page, `s.setChapter(${chapter}); p.seek(p.getSnapshot().max)`);
      expect(await pos(page)).toBe(await max(page));

      const m = base.run.operations.length;
      expect(await max(page)).toBe(m);
      await expect(page.getByTestId('m-accepted-value')).toHaveText('4');
      await expect(page.getByTestId('m-rejected-value')).toHaveText('3');
      await expect(page.getByTestId('m-duplicates-value')).toHaveText('1');
      await expect(page.getByTestId('m-gold-total-value')).toHaveText(fmtCop(280000));
      await expect(page.getByTestId('m-gold-total')).toContainText('resumen derivado');
      await expect(page.getByTestId('m-gold-rows-value')).toHaveText(fmtInt(3));

      // Gold por ciudad: tres líneas (una por ciudad) con las cifras del motor; el total no es una cuarta ciudad.
      const gold = page.getByTestId('gold-info');
      for (const o of cityOps) {
        await expect(gold).toContainText(String(o.input.city));
        await expect(gold).toContainText(fmtCop(Number(o.output.total)));
      }
      await expect(gold.locator('text')).toHaveCount(3);
      await expect(gold).not.toContainText(fmtCop(280000));
      await expect(page.getByTestId('node-gold')).toContainText('resumen derivado');
      await expect(page.getByTestId('node-gold')).toContainText(fmtCop(280000));
      expect(errors).toEqual([]);
    });
  }

  test('las fichas terminan publicadas o bloqueadas sin depender solo del color (texto y marca)', async ({ page }) => {
    await open(page, 's.setChapter(3); p.seek(p.getSnapshot().max)');
    for (const [id, text] of [['R01', 'publicada'], ['R03', 'duplicado']] as const) {
      const label = await page.getByTestId(`ficha-${id}`).getAttribute('aria-label');
      expect(label ?? '', id).toContain(text);
      await expect(page.getByTestId(`ficha-${id}`)).toContainText(/[✓⧉✕]/);
    }
  });
});

test.describe('Medallion: candado de evaluación', () => {
  const RULES = ['R-IMPORTE-NO-NEGATIVO', 'R-REFERENCIAL-CLIENTE', 'R-FECHA-ESTRICTA', 'R-DEDUP-TXN'];
  for (const chapter of AVAILABLE_CHAPTERS) for (const variant of variantsOf(chapter)) {
    test(`capítulo ${chapter.id}, variante ${variant.id}: bajo el candado no se filtran reglas ni motivos y los conectores son neutros`, async ({ page }) => {
      await open(page, `s.setChapter(${chapter.id}); s.setVariant("${variant.id}"); m.setMode("evaluation", "clave"); p.seek(p.getSnapshot().max)`);
      const corpus = await page.evaluate(() => {
        const out: string[] = [document.body.textContent ?? ''];
        for (const el of document.querySelectorAll('*')) {
          out.push(el.getAttribute('title') ?? '', el.getAttribute('aria-label') ?? '');
          for (const a of el.getAttributeNames()) if (a.startsWith('data-') && a !== 'data-testid') out.push(`${a}=${el.getAttribute(a)}`);
        }
        return out.join(' | ');
      });
      for (const rule of RULES) {
        // El listado de código documenta las reglas en comentarios estáticos; el resto del DOM no debe nombrarlas.
        const outside = await page.evaluate((r) => [...document.querySelectorAll('body *')].filter((el) => !el.closest('.code-body') && el.children.length === 0 && (el.textContent ?? '').includes(r)).length, rule);
        expect(outside, rule).toBe(0);
      }
      expect(corpus.length).toBeGreaterThan(0);
      // VC-01: ningún conector distingue aprobado de bloqueado o fallido (solo hay conectores en la vista del diagrama).
      const states = await page.evaluate(() => [...document.querySelectorAll('.med-conn')].map((el) => el.getAttribute('data-state')));
      for (const st of states) expect(st).toBe('idle');
      await expect(page.locator('.med-conn-block, .med-gate')).toHaveCount(0);
    });
  }
});

test.describe('Medallion: vistas del escenario', () => {
  for (const chapter of AVAILABLE_CHAPTERS) {
    test(`capítulo ${chapter.id}: cada vista que declara se abre desde su pestaña sin errores`, async ({ page }) => {
      const errors = watchErrors(page);
      await open(page, `s.setChapter(${chapter.id}); p.seek(p.getSnapshot().max)`);
      const stages = stagesOf(chapter);
      // La vista con la que abre el capítulo es la declarada y se muestra (el diagrama o una vista propia).
      if (stageOf(chapter) === 'diagram') await expect(page.getByTestId('diagram')).toBeVisible();
      else if (stagesOf(chapter).length > 1) await expect(page.locator('#med-view')).toHaveAttribute('data-view', stageOf(chapter));
      await expect(page.locator('.med-stage > :not(.med-notice)').first()).toBeVisible();
      // Una sola vista (el diagrama): sin pestañas. Con varias, una pestaña por vista y la del capítulo abre seleccionada.
      if (stages.length === 1) await expect(page.getByRole('tablist', { name: 'Vista del escenario' })).toHaveCount(0);
      else {
        for (const id of stages) {
          await page.getByTestId(`view-${id}`).click();
          await expect(page.getByTestId(`view-${id}`)).toHaveAttribute('aria-selected', 'true');
          await expect(page.locator('#med-view')).toHaveAttribute('data-view', id);
        }
      }
      if (stages.includes('diagram')) { if (stages.length > 1) await page.getByTestId('view-diagram').click(); await expect(page.getByTestId('diagram')).toBeVisible(); }
      expect(errors).toEqual([]);
    });
  }
});

test.describe('Medallion: accesibilidad (axe a 1280×720)', () => {
  const VIEWS: Record<string, string> = {
    ...Object.fromEntries(AVAILABLE.map((c) => [`capítulo ${c}, inicio`, `s.setChapter(${c})`])),
    ...Object.fromEntries(AVAILABLE.map((c) => [`capítulo ${c}, final`, `s.setChapter(${c}); p.seek(p.getSnapshot().max)`])),
    ...Object.fromEntries(AVAILABLE_CHAPTERS.flatMap((c) => variantsOf(c).slice(1).map((v) => [`capítulo ${c.id}, final, variante ${v.id}`, `s.setChapter(${c.id}); s.setVariant("${v.id}"); p.seek(p.getSnapshot().max)`]))),
    ...Object.fromEntries(AVAILABLE_CHAPTERS.flatMap((c) => stagesOf(c).filter((id) => id !== 'diagram').map((id) => [`capítulo ${c.id}, final, vista ${id}`, `s.setChapter(${c.id}); s.set({ stage: "${id}" }); p.seek(p.getSnapshot().max)`]))),
    ...Object.fromEntries(AVAILABLE_CHAPTERS.flatMap((c) => stagesOf(c).map((id) => [`capítulo ${c.id}, vista ${id}, evaluación`, `s.setChapter(${c.id}); s.set({ stage: "${id}" }); m.setMode("evaluation", "clave"); p.seek(p.getSnapshot().max)`]))),
    'capítulo 4, final, pestaña Registro': 's.setChapter(4); p.seek(p.getSnapshot().max); s.set({ record: "R03", sideTab: "record" })',
    'capítulo 5, final, historial': 's.setChapter(5); p.seek(p.getSnapshot().max); s.set({ sideTab: "history" })',
    'capítulo 2, final, código PySpark': 's.setChapter(2); p.seek(p.getSnapshot().max); s.set({ sideTab: "code", codeKind: "pyspark" })',
    'capítulo 5, panel docente': 's.setChapter(5); p.seek(p.getSnapshot().max); s.set({ teacher: true })',
    'capítulo 4, evaluación': 's.setChapter(4); m.setMode("evaluation", "clave"); p.seek(p.getSnapshot().max)',
  };
  for (const [id, setup] of Object.entries(VIEWS)) {
    test(`axe 1280×720 · ${id}`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 720 });
      await open(page, setup);
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      const summary = violations.map((v) => `${v.id} [${v.impact}] ×${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} — ${(n.failureSummary ?? '').split('\n')[1]?.trim() ?? ''}`).join(' | ')}`);
      expect(summary).toEqual([]);
    });
  }

  test('movimiento reducido no altera el estado lógico y el foco es visible', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 's.setChapter(5); p.seek(p.getSnapshot().max)');
    await expect(page.getByTestId('diagram')).toHaveAttribute('data-reduced', 'true');
    await expect(page.getByTestId('m-gold-total-value')).toHaveText(fmtCop(280000));
    await page.keyboard.press('Tab');
    const outline = await page.evaluate(() => { const el = document.activeElement as HTMLElement; const s = getComputedStyle(el); return { tag: el.tagName, width: s.outlineWidth, style: s.outlineStyle, shadow: s.boxShadow }; });
    expect(outline.tag).not.toBe('BODY');
    expect(outline.style !== 'none' || outline.shadow !== 'none').toBe(true);
  });
});
