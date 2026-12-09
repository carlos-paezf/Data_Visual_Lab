import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { CHAPTERS } from '../src/simulations/warehouse-lake-lakehouse/content/chapters';

/**
 * Revisión R3 del simulador Warehouse / Lake / Lakehouse (hallazgos R3-01, R3-03, R3-04, R3-05, R3-06, R3-10).
 * `window.__dvl_wll` existe solo en desarrollo o con VITE_DVL_BENCH=1. Se ejecuta en Chromium y WebKit.
 */
const ROUTE = '/#/sim/warehouse-lake-lakehouse';
const READY = '.app[data-module="warehouse-lake-lakehouse"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function open(page: Page, w: number, h: number, setup = ''): Promise<void> {
  await page.setViewportSize({ width: w, height: h });
  await page.goto(ROUTE);
  await page.locator(READY).waitFor();
  await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_wll; const s = store.getState(); ${setup}; })()`);
  await page.locator('.wll-stage').first().waitFor();
  await page.waitForTimeout(250);
}

/** Aplica un estado y espera a que el diseño se asiente. */
async function apply(page: Page, code: string): Promise<void> {
  await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_wll; const s = store.getState(); ${code}; })()`);
  await page.waitForTimeout(220);
}

type Box = { x: number; y: number; w: number; h: number };
const viewMin = (vh: number): number => Math.min(440, Math.max(220, vh * 0.34));
const variantsOf = (ch: number) => CHAPTERS.find((c) => c.id === ch)!.variants;

/* ───────────── R3-01: sin superposiciones en ninguna combinación ───────────── */
const SIZES = [[1280, 720], [1366, 768]] as const;

test.describe('R3-01: ninguna superposición entre cabecera, vista, narrativa, métricas, lateral y controles', () => {
  for (const [w, h] of SIZES) {
    for (const ch of CHAPTERS.map((c) => c.id)) {
      test(`${w}×${h} cap. ${ch}: presentación/exploración × escala 1/1,4 × paso intermedio y final`, async ({ page }) => {
        test.setTimeout(120_000);
        await open(page, w, h, `s.setChapter(${ch})`);
        const main = variantsOf(ch)[0].id;
        await apply(page, `s.setVariant(${JSON.stringify(main)})`);
        for (const mode of ['presentation', 'exploration'] as const) {
          for (const fs of [1, 1.4]) {
            for (const at of ['mid', 'end'] as const) {
              // R5: al entrar en Presentación un efecto de App.tsx cierra el panel lateral; se cambia de modo, se espera a que ese efecto
              // corra y SOLO después se abre el lateral (con C, como haría el usuario), para medir el caso real con el lateral abierto.
              await apply(page, `m.setMode(${JSON.stringify(mode)})`);
              await apply(page, `s.set({ showSide: true, showMetrics: true, fontScale: ${fs} }); const max = p.getSnapshot().max; p.seek(${at === 'mid' ? 'Math.max(1, Math.floor(max / 2))' : 'max'})`);
              const r = await page.evaluate(() => {
                const box = (e: Element | null) => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
                const q = (s: string) => document.querySelector(s);
                const boxes: Record<string, Box | null> = {
                  cabecera: box(q('.app-header')), vista: box(q('.wll-scroll')), narrativa: box(q('.wll-narr')), metricas: box(q('[data-testid="metrics"]')),
                  lateral: box(q('.side-col')), controles: box(q('footer.controls')),
                };
                return { vh: innerHeight, docH: document.documentElement.scrollHeight, boxes };
              });
              const tag = `${w}×${h} cap. ${ch} ${mode} escala ${fs} ${at}`;
              expect(r.boxes.lateral, `${tag}: el panel lateral está realmente abierto`).not.toBeNull();
              expect(r.boxes.lateral!.w, `${tag}: el panel lateral tiene ancho`).toBeGreaterThan(50);
              expect(r.docH, `${tag}: sin desplazamiento de página`).toBeLessThanOrEqual(r.vh);
              expect(r.boxes.vista, `${tag}: vista presente`).not.toBeNull();
              expect(r.boxes.vista!.h, `${tag}: altura útil de la vista`).toBeGreaterThanOrEqual(viewMin(h) - 1);
              const names = Object.keys(r.boxes);
              for (let i = 0; i < names.length; i += 1) for (let j = i + 1; j < names.length; j += 1) {
                const a = r.boxes[names[i]]; const b = r.boxes[names[j]];
                if (!a || !b || a.w <= 0 || a.h <= 0 || b.w <= 0 || b.h <= 0) continue;
                const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x); const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
                expect(ox > 1 && oy > 1, `${tag}: ${names[i]} (${JSON.stringify(a)}) se superpone con ${names[j]} (${JSON.stringify(b)}) en ${ox.toFixed(0)}×${oy.toFixed(0)} px`).toBe(false);
              }
              const c = r.boxes.controles!;
              expect(c.y + c.h, `${tag}: controles dentro del viewport`).toBeLessThanOrEqual(r.vh + 0.5);
            }
          }
        }
      });
    }
  }
});

/* ───────────── R3-06 y R3-10: axe sobre todas las variantes (regiones desplazables enfocables, serias/críticas y orden de encabezados) ───────────── */
const AXE_CASES = [[1280, 720, 1], [1280, 720, 1.4], [1920, 1080, 1]] as const;

test.describe('R3-06 / R3-10: axe en todas las variantes de los 16 capítulos', () => {
  for (const ch of CHAPTERS.map((c) => c.id)) {
    test(`cap. ${ch}: scrollable-region-focusable, violaciones serias o críticas y heading-order`, async ({ page }) => {
      test.setTimeout(180_000);
      await open(page, 1280, 720, `s.setChapter(${ch})`);
      const found: string[] = [];
      for (const v of variantsOf(ch)) {
        for (const [w, h, fs] of AXE_CASES) {
          await page.setViewportSize({ width: w, height: h });
          await apply(page, `s.setChapter(${ch}); s.setVariant(${JSON.stringify(v.id)}); m.setMode("exploration"); s.set({ showSide: true, showMetrics: true, fontScale: ${fs} }); p.seek(Math.max(1, Math.floor(p.getSnapshot().max / 2)))`);
          const res = await new AxeBuilder({ page }).withTags(TAGS).analyze();
          for (const viol of res.violations) {
            if (viol.id === 'scrollable-region-focusable' || viol.id === 'heading-order' || viol.impact === 'serious' || viol.impact === 'critical') {
              found.push(`${v.id} ${w}×${h} escala ${fs}: ${viol.id} (${viol.impact}) ${viol.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
            }
          }
        }
      }
      expect([...new Set(found)], 'violaciones de accesibilidad').toEqual([]);
    });
  }
});
/* ───────────── R3-04 y R3-05: palabras íntegras y motivos completos ───────────── */
const RES5 = [[1024, 768], [1280, 720], [1366, 768], [1536, 864], [1920, 1080]] as const;

test.describe('R3-04: ninguna celda ni encabezado parte una palabra', () => {
  for (const [w, h] of RES5) {
    test(`${w}×${h}: los 16 capítulos, con lateral y métricas abiertos`, async ({ page }) => {
      test.setTimeout(240_000);
      await open(page, w, h, 's.setChapter(1)');
      const broken: string[] = [];
      for (const ch of CHAPTERS.map((c) => c.id)) {
        await apply(page, `s.setChapter(${ch}); s.setVariant(${JSON.stringify(variantsOf(ch)[0].id)}); m.setMode('exploration'); s.set({ showSide: true, showMetrics: true, fontScale: 1 }); p.seek(p.getSnapshot().max)`);
        const found = await page.evaluate(() => {
          const out: string[] = [];
          const sel = '.wll-table th, .wll-table td, .metric-block dt, .metric-block dd, .wll-narr li, .wll-narr dd';
          for (const el of document.querySelectorAll(sel)) {
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden') continue;
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
              const text = n.textContent ?? '';
              for (const m of text.matchAll(/[^\s\-–/_.,;:()·→«»]{4,}/g)) {
                const r = document.createRange();
                r.setStart(n, m.index ?? 0); r.setEnd(n, (m.index ?? 0) + m[0].length);
                const tops = new Set([...r.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top / 4)));
                if (tops.size > 1) out.push(`${m[0]} (${el.tagName.toLowerCase()})`);
              }
            }
          }
          return out;
        });
        for (const f of found) broken.push(`cap. ${ch}: ${f}`);
      }
      expect(broken, `palabras partidas a ${w}×${h}`).toEqual([]);
    });
  }
});

test.describe('R3-05: el motivo de «no disponible» se lee completo', () => {
  for (const [w, h] of [[1280, 720], [1920, 1080]] as const) {
    test(`${w}×${h}: los «no disponible» están visibles con su motivo (completo si h > 800; compacto con title si h ≤ 800)`, async ({ page }) => {
      test.setTimeout(240_000);
      await open(page, w, h, 's.setChapter(1)');
      let seen = 0;
      for (const ch of CHAPTERS.map((c) => c.id)) {
        await apply(page, `s.setChapter(${ch}); s.setVariant(${JSON.stringify(variantsOf(ch)[0].id)}); m.setMode('exploration'); s.set({ showSide: false, showMetrics: true, fontScale: 1 }); p.seek(Math.max(1, Math.floor(p.getSnapshot().max / 2)))`);
        // R5: solo se cuentan los «no disponible» REALMENTE visibles (no `display: none`, con caja) y con su etiqueta y su motivo accesible.
        const r = await page.evaluate(() => [...document.querySelectorAll('[data-testid="metrics"] [data-available="false"]')].map((fact) => {
          const e = fact.querySelector('dd.na small');
          const fr = fact.getBoundingClientRect();
          const cs = e ? getComputedStyle(e) : null;
          const lh = cs ? parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3 : 1;
          return {
            visible: getComputedStyle(fact).display !== 'none' && fr.width > 0 && fr.height > 0,
            label: (fact.querySelector('dt')?.textContent ?? '').trim(),
            value: (fact.querySelector('dd.na > span')?.textContent ?? '').trim(),
            text: (e?.textContent ?? '').trim(), title: e?.getAttribute('title') ?? '',
            ellipsis: cs?.textOverflow === 'ellipsis', clippedX: e ? e.scrollWidth > e.clientWidth + 1 : false, clippedY: e ? e.scrollHeight > e.clientHeight + 1 : false,
            lines: e ? Math.round(e.getBoundingClientRect().height / lh) : 0,
          };
        }));
        for (const x of r) {
          expect(x.visible, `cap. ${ch}: «${x.label}» (no disponible) está oculta`).toBe(true);
          expect(x.label.length, `cap. ${ch}: métrica sin etiqueta`).toBeGreaterThan(0);
          expect(x.value, `cap. ${ch}: «${x.label}» debe decir «no disponible»`).toBe('no disponible');
          expect(x.text.length, `cap. ${ch}: «${x.label}» sin motivo`).toBeGreaterThan(0);
          expect(x.title, `cap. ${ch}: «${x.label}» motivo accesible (title)`).toBe(x.text);
          seen += 1;
          if (h > 800) {
            // Alturas amplias: el motivo se lee completo, sin elipsis ni recorte.
            expect(x.ellipsis, `cap. ${ch}: «${x.text}» usa puntos suspensivos`).toBe(false);
            expect(x.clippedX || x.clippedY, `cap. ${ch}: «${x.text}» recortado`).toBe(false);
            expect(x.lines, `cap. ${ch}: «${x.text}» ocupa demasiadas líneas`).toBeLessThanOrEqual(4);
          } else {
            // Alturas bajas (≤ 800 px): una línea compacta; el motivo completo vive en `title` y en el texto accesible.
            expect(x.lines, `cap. ${ch}: «${x.label}» compacta en una línea`).toBeLessThanOrEqual(1);
          }
        }
      }
      expect(seen, 'se comprobó algún «no disponible» realmente visible').toBeGreaterThan(5);
    });
  }
});
