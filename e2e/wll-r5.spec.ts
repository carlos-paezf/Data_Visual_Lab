import { expect, test, type Page } from '@playwright/test';
import { CHAPTERS } from '../src/simulations/warehouse-lake-lakehouse/content/chapters';
import { INCIDENTS } from '../src/simulations/warehouse-lake-lakehouse/domain';
import { incidentVariantId } from '../src/simulations/warehouse-lake-lakehouse/integration/scenarios-e16';

/**
 * Revisión R5 del simulador Warehouse / Lake / Lakehouse.
 * Texto visible de la vista principal (`.wll-scroll`) de los capítulos 8, 15 y 16: sin identificadores internos.
 * `window.__dvl_wll` existe solo en desarrollo o con VITE_DVL_BENCH=1. Se ejecuta en Chromium y WebKit.
 */
const ROUTE = '/#/sim/warehouse-lake-lakehouse';
const READY = '.app[data-module="warehouse-lake-lakehouse"][data-ready="true"]';

async function apply(page: Page, code: string): Promise<void> {
  await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_wll; const s = store.getState(); ${code}; })()`);
  await page.waitForTimeout(220);
}

/** Vocabulario de excepción: nombres propios de la industria que se escriben en camelCase. */
const CAMEL_ALLOWED = new Set(['pushdown', 'iceberg', 'DuckDB', 'PostgreSQL', 'JavaScript', 'TypeScript', 'MinIO', 'BigQuery', 'ClickHouse', 'SQLite', 'LinkedIn', 'GitHub', 'MapReduce', 'OpenLineage', 'DataFrame', 'PySpark', 'DeltaLake']);
const INTERNAL_NAMES = /decideAccess|computeUnits|filesOpened|renderSql|renderPlanJson|failure-before-cas|external-recovery-required|currentUnchanged|orphansAfterClean/;

/** Hallazgos de un texto visible: devuelve cada fragmento problemático. */
export function leaksIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\b[a-z]+[A-Z][A-Za-z]*\b/g)) if (!CAMEL_ALLOWED.has(m[0])) out.push(`camelCase «${m[0]}»`);
  for (const m of text.matchAll(/[=:]\s*(true|false|null|undefined)\b/g)) out.push(`valor crudo «${m[0]}»`);
  for (const m of text.matchAll(/\(\s*I\d{1,2}(?:\s*,\s*I\d{1,2})*\s*\)/g)) out.push(`id de invariante «${m[0]}»`);
  for (const m of text.matchAll(/\b[a-z][A-Za-z]*\s*[<>]\s*\d/g)) out.push(`comparación interna «${m[0]}»`);
  const f = INTERNAL_NAMES.exec(text);
  if (f) out.push(`nombre interno «${f[0]}»`);
  return out;
}

const SCAN_JS = `(() => { const el = document.querySelector('.wll-scroll'); return el ? el.innerText : null; })()`;

const targets = (ch: number): string[] => {
  const ids = CHAPTERS.find((c) => c.id === ch)!.variants.map((v) => v.id);
  return ch === 16 ? [...new Set([...ids, ...INCIDENTS.map((i) => incidentVariantId(i.id))])] : ids;
};

test.describe('R5: la vista principal (.wll-scroll) de los capítulos 8, 15 y 16 no muestra identificadores internos', () => {
  for (const ch of [8, 15, 16]) {
    test(`cap. ${ch}: todas las variantes, al inicio, a mitad y al final`, async ({ page }) => {
      test.setTimeout(240_000);
      await page.setViewportSize({ width: 1600, height: 1000 });
      await page.goto(ROUTE);
      await page.locator(READY).waitFor();
      const found: string[] = [];
      let scanned = 0;
      for (const v of targets(ch)) {
        await apply(page, `s.setChapter(${ch}); s.setVariant(${JSON.stringify(v)}); m.setMode('exploration')`);
        for (const [atName, at] of [['inicio', '0'], ['mitad', 'Math.max(1, Math.floor(p.getSnapshot().max / 2))'], ['final', 'p.getSnapshot().max']] as const) {
          await apply(page, `p.seek(${at})`);
          const text = await page.evaluate<string | null>(SCAN_JS);
          expect(text, `cap. ${ch} ${v}: existe la vista principal`).not.toBeNull();
          scanned += 1;
          for (const l of leaksIn(text ?? '')) found.push(`${v} @${atName}: ${l}`);
        }
      }
      expect(scanned).toBeGreaterThan(3);
      expect([...new Set(found)], 'identificadores internos visibles').toEqual([]);
    });
  }

  test('el detector detecta lo que debe (la prueba no es vacía)', () => {
    expect(leaksIn('currentUnchanged = true').length).toBeGreaterThan(0);
    expect(leaksIn('orphans > 0 y orphansAfterClean = 0').length).toBeGreaterThan(0);
    expect(leaksIn('cae entre escribir y publicar (I5, I6)').length).toBeGreaterThan(0);
    expect(leaksIn('sum(monto) = null').length).toBeGreaterThan(0);
    expect(leaksIn('decideAccess y computeUnits')).toEqual(expect.arrayContaining(['camelCase «decideAccess»']));
    expect(leaksIn('La versión vigente no cambia; quedan archivos huérfanos.')).toEqual([]);
  });
});
