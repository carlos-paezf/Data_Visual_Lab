import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { AVAILABLE_CHAPTERS, chapterById, stagesOf, variantsOf } from '../src/simulations/medallion/content/chapters';

/**
 * Lote correctivo U (Fase 6, revisiones R3 y R4): interfaz del simulador Medallion. Una prueba de regresión por hallazgo:
 * R3-01 objetivo, R3-03 texto SVG, R3-04 Presentación, R3-05 narrativa a 720p, R3-06 regiones desplazables, R3-07 foco del inspector,
 * R3-08 laboratorio, R3-09 desbordes a 2560 y 3840, R3-10 tipografía mínima, R3-11 cierre del capítulo, R4-02 claves y retroceso,
 * R4-03 fugas bajo el candado y R4-04 rótulos de variante.
 */

const ROUTE = '/#/sim/medallion';
const READY = '.app[data-module="medallion"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function open(page: Page, setup = '', size?: { width: number; height: number }): Promise<void> {
  if (size) await page.setViewportSize(size);
  await page.goto(ROUTE);
  await page.locator(READY).waitFor();
  if (setup) await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_med; const s = store.getState(); ${setup}; })()`);
  await page.waitForTimeout(200);
}
const END = 'p.seek(p.getSnapshot().max)';
const LOCK = 'm.setMode("evaluation", "clave")';

test.describe('R3-01 · objetivo de la cabecera', () => {
  test('dos líneas como máximo, texto completo en el DOM y en la pestaña Explicación', async ({ page }) => {
    await open(page, 's.setChapter(6)', { width: 1920, height: 1080 });
    const info = await page.evaluate(() => {
      const el = document.querySelector('.objective') as HTMLElement;
      const lh = parseFloat(getComputedStyle(el).lineHeight);
      return { h: el.getBoundingClientRect().height, lh, title: el.getAttribute('title'), text: el.textContent ?? '' };
    });
    const objective = chapterById(6).objective;
    expect(info.h).toBeLessThanOrEqual(info.lh * 2 + 2);
    expect(info.title).toBe(objective);
    expect(info.text).toContain(objective);
    await page.getByTestId('side-explain').click();
    await expect(page.getByTestId('explain-objective')).toContainText(objective);
  });
});

test.describe('R3-03 · texto SVG dentro de su caja', () => {
  for (const [w, h, setup] of [[1280, 720, 's.setChapter(4); ' + END], [1920, 1080, 's.setChapter(4); ' + END], [1280, 720, 's.setChapter(1); s.set({ layer: "silver" }); p.seek(20)']] as const) {
    test(`${w}×${h}: ningún texto de nodo, ficha o subproceso rebasa su caja (${setup.slice(0, 22)})`, async ({ page }) => {
      await open(page, setup, { width: w, height: h });
      const over = await page.evaluate(() => {
        const out: string[] = [];
        for (const g of document.querySelectorAll<SVGGElement>('.med-node, .med-ficha, .med-chip, .med-ghost')) {
          const rect = g.querySelector('rect');
          if (!rect) continue;
          const rx = rect.x.baseVal.value; const rw = rect.width.baseVal.value;
          for (const t of g.querySelectorAll<SVGTextElement>('text')) {
            if (t.classList.contains('med-node-flag')) continue;
            const b = t.getBBox();
            if (b.x + b.width > rx + rw + 0.75) out.push(`${(t.textContent ?? '').slice(0, 30)} +${Math.round(b.x + b.width - rx - rw)}`);
          }
        }
        return out;
      });
      expect(over).toEqual([]);
    });
  }
});

test.describe('R3-04 · valores por defecto de la Presentación', () => {
  test('abre sin panel lateral y con las métricas esenciales; C vuelve a abrir el panel; Exploración muestra todas', async ({ page }) => {
    await open(page, 'm.setMode("presentation"); ' + END);
    await expect(page.locator('.side-col')).toHaveCount(0);
    await expect(page.getByTestId('metrics')).toHaveAttribute('data-essential', 'true');
    await expect(page.getByTestId('m-accepted')).toBeVisible();
    await expect(page.getByTestId('m-gold-total')).toBeVisible();
    await expect(page.getByTestId('m-received')).toHaveCount(0);
    await expect(page.getByTestId('m-gold-average')).toHaveCount(0);
    await page.keyboard.press('c');
    await expect(page.locator('.side-col')).toHaveCount(1);
    await open(page, 'm.setMode("exploration"); ' + END);
    await expect(page.getByTestId('m-received')).toBeVisible();
    await expect(page.locator('.side-col')).toHaveCount(1);
  });
});

test.describe('R3-05 · la narrativa cabe a 720p en Presentación', () => {
  for (const [chapter, pos] of [[1, 'p.seek(12)'], [4, 'p.seek(20)'], [4, END]] as const) {
    test(`capítulo ${chapter}, ${pos}: la tarjeta de narrativa está completa dentro del escenario`, async ({ page }) => {
      await open(page, `m.setMode("presentation"); s.setChapter(${chapter}); ${pos}`, { width: 1280, height: 720 });
      const box = await page.evaluate(() => {
        const n = document.querySelector('[data-testid="narrative"]')!.getBoundingClientRect();
        const c = document.querySelector('.controls')!.getBoundingClientRect();
        const st = document.querySelector('.med-stage') as HTMLElement;
        return { bottom: n.bottom, top: n.top, controls: c.top, vh: window.innerHeight, h: n.height, scrolls: st.scrollHeight > st.clientHeight + 1 };
      });
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.bottom).toBeLessThanOrEqual(box.controls + 1);
    });
  }
});

test.describe('R3-06 · regiones desplazables enfocables', () => {
  test('axe a 1280×720 en Presentación, capítulo 7 (gv-summary)', async ({ page }) => {
    await open(page, 'm.setMode("presentation"); s.setChapter(7); ' + END, { width: 1280, height: 720 });
    const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(violations.map((v) => `${v.id} ×${v.nodes.length}`)).toEqual([]);
  });

  test('toda región con desplazamiento real es enfocable o contiene un control enfocable (todas las vistas, 1280×720)', async ({ page }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 1280, height: 720 });
    const bad: string[] = [];
    for (const ch of AVAILABLE_CHAPTERS) for (const st of stagesOf(ch)) {
      await open(page, `s.setChapter(${ch.id}); s.set({ stage: "${st}" }); ${END}`);
      const found = await page.evaluate(() => {
        const out: string[] = [];
        for (const el of document.querySelectorAll<HTMLElement>('.med *')) {
          const cs = getComputedStyle(el);
          const scrolls = (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1) || (/(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1);
          if (!scrolls || el.closest('svg')) continue;
          const focusable = el.tabIndex >= 0 || el.querySelector('a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])');
          if (!focusable) out.push(`${el.tagName.toLowerCase()}.${el.className}`);
        }
        return out;
      });
      for (const f of found) bad.push(`cap. ${ch.id} ${st}: ${f}`);
    }
    expect(bad).toEqual([]);
  });
});

test.describe('R3-07 · foco del inspector de registro', () => {
  test('el foco vuelve a la ficha al cerrar con el botón y con Escape', async ({ page }) => {
    await open(page, 's.setChapter(4); p.seek(20)', { width: 1920, height: 1080 });
    const active = () => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName);
    const ficha = page.getByTestId('ficha-R05');
    await ficha.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('inspector-title')).toBeVisible();
    await page.getByRole('button', { name: 'Cerrar inspector de registro' }).click();
    await expect(page.getByTestId('inspector-title')).toHaveCount(0);
    expect(await active()).toBe('ficha-R05');
    await ficha.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('inspector-title')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('inspector-title')).toHaveCount(0);
    expect(await active()).toBe('ficha-R05');
  });
});

test.describe('R3-08 · laboratorio sin transporte ni métricas ajenas', () => {
  test('el capítulo 16 no muestra reproducción, reloj ni métricas de otra ejecución; los demás sí', async ({ page }) => {
    await open(page, 's.setChapter(16)', { width: 1920, height: 1080 });
    await expect(page.getByTestId('sim-time')).toHaveCount(0);
    await expect(page.getByTestId('metrics')).toHaveCount(0);
    await expect(page.getByTestId('toggle-metrics')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Reproducir' })).toHaveCount(0);
    await page.getByTestId('side-explain').click();
    await expect(page.getByTestId('explain-lab')).toBeVisible();
    await expect(page.getByTestId('explain-op')).toHaveCount(0);
    await open(page, 's.setChapter(8)');
    await expect(page.getByTestId('sim-time')).toBeVisible();
    await expect(page.getByTestId('metrics')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reproducir' })).toBeVisible();
  });
});

test.describe('R3-09 · desbordes a 2560 y 3840', () => {
  for (const [w, h] of [[2560, 1440], [3840, 2160]] as const) {
    test(`${w}×${h}: sin etiquetas solapadas en métricas, sin palabras partidas en las tablas y selectores a su contenido`, async ({ page }) => {
      await open(page, 'm.setMode("exploration"); s.setChapter(8); ' + END, { width: w, height: h });
      const r = await page.evaluate(() => {
        const overlaps: string[] = [];
        const cells = [...document.querySelectorAll<HTMLElement>('.facts > div')].map((e) => ({ e, r: e.getBoundingClientRect() }));
        for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) {
          const a = cells[i].r; const b = cells[j].r;
          if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps.push(`${cells[i].e.textContent?.slice(0, 20)} / ${cells[j].e.textContent?.slice(0, 20)}`);
        }
        const clippedDt = [...document.querySelectorAll<HTMLElement>('.facts dt')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent);
        const broken = [...document.querySelectorAll<HTMLElement>('.qv-table td, .qv-table th')].filter((e) => getComputedStyle(e).overflowWrap === 'anywhere').length;
        const sel = document.querySelector<HTMLSelectElement>('#chapter-select')!;
        return { overlaps, clippedDt, broken, docW: document.documentElement.scrollWidth, vw: window.innerWidth, selClipped: sel.scrollWidth > sel.clientWidth + 1 };
      });
      expect(r.overlaps).toEqual([]);
      expect(r.clippedDt).toEqual([]);
      expect(r.broken).toBe(0);
      expect(r.docW).toBeLessThanOrEqual(r.vw);
      expect(r.selClipped).toBe(false);
    });
  }
});

test.describe('R3-10 · tipografía mínima de 12 px', () => {
  test('ningún texto visible del módulo baja de 12 px a 1280×720 (HTML; el SVG escala con su caja)', async ({ page }) => {
    const small: string[] = [];
    for (const ch of [1, 4, 7, 8, 11, 15]) {
      await open(page, `s.setChapter(${ch}); ${END}`, { width: 1280, height: 720 });
      const found = await page.evaluate(() => {
        const out: string[] = [];
        for (const el of document.querySelectorAll<HTMLElement>('.med *')) {
          if (el.closest('svg') || el.closest('.sr-only') || el.closest('.timeline') || el.closest('.code-body')) continue;
          const own = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0);
          if (!own) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) continue;
          const fs = parseFloat(getComputedStyle(el).fontSize);
          if (fs < 11.95) out.push(`${el.tagName.toLowerCase()}.${el.className} ${fs}px "${(el.textContent ?? '').trim().slice(0, 24)}"`);
        }
        return [...new Set(out)];
      });
      for (const f of found) small.push(`cap. ${ch}: ${f}`);
    }
    expect(small).toEqual([]);
  });
});

test.describe('R3-11 · prerrequisito, conclusión y limitaciones en la narrativa', () => {
  test('el prerrequisito se ve al inicio; conclusión y limitaciones, al final', async ({ page }) => {
    const withPrereq = AVAILABLE_CHAPTERS.find((c) => c.prerequisite);
    expect(withPrereq).toBeTruthy();
    const id = withPrereq!.id;
    await open(page, `s.setChapter(${id})`);
    await expect(page.getByTestId('chapter-prerequisite')).toContainText(withPrereq!.prerequisite!.slice(0, 30));
    await expect(page.getByTestId('chapter-conclusion')).toHaveCount(0);
    await open(page, `s.setChapter(${id}); p.seek(3)`);
    await expect(page.getByTestId('chapter-prerequisite')).toHaveCount(0);
    await expect(page.getByTestId('chapter-closing')).toHaveCount(0);
    await open(page, `s.setChapter(${id}); ${END}`);
    await expect(page.getByTestId('chapter-conclusion')).toContainText(withPrereq!.conclusion.slice(0, 30));
    await expect(page.getByTestId('chapter-limitations').locator('li')).toHaveCount(withPrereq!.limitations.length);
  });

  test('bajo el candado se ocultan la conclusión y las limitaciones', async ({ page }) => {
    await open(page, `s.setChapter(4); ${LOCK}; ${END}`);
    await expect(page.getByTestId('chapter-conclusion')).toHaveCount(0);
    await expect(page.getByTestId('chapter-limitations')).toHaveCount(0);
    expect(await page.locator('.med').textContent()).not.toContain(chapterById(4).conclusion.slice(0, 30));
  });

  test('los 16 capítulos muestran su cierre al llegar al final', async ({ page }) => {
    for (const ch of AVAILABLE_CHAPTERS.filter((c) => c.stage !== 'lab')) {
      await open(page, `s.setChapter(${ch.id}); ${END}`);
      await expect(page.getByTestId('chapter-conclusion'), `cap. ${ch.id}`).toBeVisible();
      await expect(page.getByTestId('chapter-limitations'), `cap. ${ch.id}`).toBeVisible();
    }
  });
});

test.describe('R4-02 · claves únicas y retroceso exacto', () => {
  test('recorrer todas las posiciones de todos los capítulos no produce errores de React (claves duplicadas)', async ({ page }) => {
    test.setTimeout(300_000);
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await open(page);
    for (const ch of AVAILABLE_CHAPTERS) {
      await page.evaluate(`window.__dvl_med.store.getState().setChapter(${ch.id})`);
      await page.evaluate(`(async () => { const p = window.__dvl_med.playback; const max = p.getSnapshot().max; for (let i = 0; i <= max; i++) { p.seek(i); await new Promise((r) => requestAnimationFrame(r)); } for (let i = max; i >= 0; i--) { p.seek(i); await new Promise((r) => requestAnimationFrame(r)); } })()`);
    }
    expect(errors.filter((e) => /same key|unique "key"|Each child/.test(e))).toEqual([]);
    expect(errors).toEqual([]);
  });

  for (const ch of [1, 4, 9, 11, 12, 15]) {
    test(`capítulo ${ch}: la vista en una posición no depende de la ruta (secuencial, salto directo y retroceso)`, async ({ page }) => {
      await open(page, `s.setChapter(${ch})`);
      const max = await page.evaluate<number>('window.__dvl_med.playback.getSnapshot().max');
      const targets = [3, Math.floor(max / 2), max];
      const snap = () => page.evaluate(`document.querySelector('.med-stage').innerHTML`) as Promise<string>;
      const goto = async (p: number) => { await page.evaluate(`window.__dvl_med.playback.seek(${p})`); await page.waitForTimeout(40); };
      const sequential: Record<number, string> = {};
      for (let p = 0; p <= max; p++) { await goto(p); if (targets.includes(p)) sequential[p] = await snap(); }
      for (const t of targets) {
        await goto(0); await goto(t);
        expect(await snap(), `salto directo a ${t}`).toBe(sequential[t]);
        await goto(max); await goto(t);
        expect(await snap(), `retroceso a ${t}`).toBe(sequential[t]);
      }
    });
  }
});

test.describe('R4-03 · fugas del estado final bajo el candado', () => {
  const text = (page: Page) => page.evaluate(`document.querySelector('.med-view-body').innerText`) as Promise<string>;

  test('capítulo 12, Publicación atómica: «Vigente al terminar» y «Estado final» solo al final y nunca con candado', async ({ page }) => {
    const base = 's.setChapter(12); s.set({ stage: "bf-lifecycle" })';
    await open(page, base);
    expect(await text(page)).toContain('se muestra al llegar al final');
    await open(page, `${base}; ${END}`);
    const end = await text(page);
    expect(end).not.toContain('se muestra al llegar al final');
    expect(end).toContain('publicada y vigente');
    await open(page, `${base}; ${LOCK}; ${END}`);
    const locked = await text(page);
    expect(locked).toContain('oculto en evaluación');
    expect(locked).not.toContain('publicada y vigente');
    expect(locked).not.toMatch(/sustituida/);
  });

  test('capítulo 11, Comparador: la versión que crea la ejecución no existe antes ni figura como vigente bajo el candado', async ({ page }) => {
    const base = 's.setChapter(11); s.set({ stage: "ver-compare" })';
    await open(page, base);
    const rows = (p: Page) => p.locator('[aria-label^="Versiones del producto ventas_por_ciudad"] tbody tr').count();
    const before = await rows(page);
    await open(page, `${base}; ${END}`);
    expect(await rows(page)).toBe(before + 1);
    await open(page, `${base}; ${LOCK}; ${END}`);
    const locked = await text(page);
    expect(locked).not.toContain('vigente (publicada)');
    expect(locked).toContain('oculto en evaluación');
  });

  test('capítulo 12, Productos: la versión vigente es la de la posición, no la final', async ({ page }) => {
    await open(page, 's.setChapter(12); s.set({ stage: "prod-explorer" })');
    const t0 = await text(page);
    expect(t0).toMatch(/versión vigente\s*@1/i);
    await open(page, `s.setChapter(12); s.set({ stage: "prod-explorer" }); ${END}`);
    expect(await text(page)).toMatch(/versión vigente\s*@2/i);
  });
});

test.describe('R4-04 · rótulos de variante bajo el candado', () => {
  test('ningún nombre de variante aparece en pantalla, atributos o descripciones con el candado puesto', async ({ page }) => {
    test.setTimeout(300_000);
    const leaks: string[] = [];
    for (const ch of AVAILABLE_CHAPTERS) {
      const variants = variantsOf(ch);
      if (variants.length < 2) continue;
      for (const v of variants) {
        await open(page, `s.setChapter(${ch.id}); s.setVariant("${v.id}"); ${LOCK}; ${END}`);
        for (const st of stagesOf(ch)) {
          await page.evaluate(`window.__dvl_med.store.getState().set({ stage: "${st}" })`);
          await page.waitForTimeout(60);
          const corpus = await page.evaluate(() => {
            const out: string[] = [document.body.innerText];
            for (const el of document.querySelectorAll('*')) { for (const a of ['title', 'aria-label']) out.push(el.getAttribute(a) ?? ''); }
            return out.join(' | ');
          });
          for (const other of variants) if (other.label.length > 12 && corpus.includes(other.label)) leaks.push(`cap. ${ch.id} ${v.id}/${st}: «${other.label.slice(0, 40)}»`);
        }
      }
    }
    expect(leaks).toEqual([]);
  });
});
