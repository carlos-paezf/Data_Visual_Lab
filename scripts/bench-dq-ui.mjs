// Benchmark de la interfaz de Data Quality (cap. 16, generador). Uso: node scripts/bench-dq-ui.mjs [etiqueta]
// Requiere un servidor activo (BENCH_URL; por defecto el de desarrollo). Para medir producción:
//   VITE_DVL_BENCH=1 npx vite build --outDir <dir> && npx vite preview --outDir <dir> --port 4175
// «…_pintado» incluye dos fotogramas de espera: su suelo es ≈ 33 ms. N = registros base pedidos al generador.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const label = process.argv[2] ?? 'dq-ui';
const SIZES = [10, 100, 500, 2000, 5000, 10000];
const browser = await chromium.launch({ args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.goto((process.env.BENCH_URL ?? 'http://localhost:5173/') + '#/sim/data-quality');
await page.waitForFunction(() => Boolean(window.__dvl_dq));
await page.evaluate(() => { const { store, modes } = window.__dvl_dq; modes.setMode('lab'); store.getState().setChapter(16); store.getState().set({ showMetrics: true, showSide: true }); });

const rows = [];
for (const n of SIZES) {
  rows.push(await page.evaluate(async (n) => {
    const { store, playback } = window.__dvl_dq;
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const round = (x) => Math.round(x * 10) / 10;
    const timed = async (fn) => { const t = performance.now(); fn(); const sync = performance.now() - t; await frame(); return [round(sync), round(performance.now() - t)]; };
    const long = [];
    const obs = new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push(e.duration); });
    obs.observe({ entryTypes: ['longtask'] });
    const row = { registros: n };
    [row.generar_ms, row.generar_pintado_ms] = await timed(() => store.getState().setGen({ n, seed: 42 }));
    row.celdas = store.getState().evaluation?.cells.length ?? null;
    const max = playback.getSnapshot().max;
    [, row.ir_al_final_pintado_ms] = await timed(() => playback.seek(max));
    [, row.retroceder_pintado_ms] = await timed(() => playback.seek(Math.floor(max / 2)));
    playback.seek(max); await frame();
    for (const view of ['matrix', 'table', 'indicators', 'generator']) row[`vista_${view}_pintado_ms`] = (await timed(() => store.getState().set({ view })))[1];
    store.getState().set({ view: 'matrix' }); await frame();
    [, row.pagina_pintado_ms] = await timed(() => store.getState().set({ page: 1 }));
    [, row.unidad_pintado_ms] = await timed(() => store.getState().setUnit('record'));
    store.getState().setUnit('pair'); await frame();
    obs.disconnect();
    row.tareas_largas = long.length; row.tarea_larga_max_ms = round(Math.max(0, ...long));
    globalThis.gc?.();
    row.dom = document.querySelectorAll('*').length;
    row.heap_mb = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
    return row;
  }, n));
}
await browser.close();
mkdirSync('bench-results', { recursive: true });
writeFileSync(`bench-results/${label}.json`, JSON.stringify({ entorno: { navegador: 'chromium', viewport: '1920x1080', fecha: new Date().toISOString().slice(0, 10), url: process.env.BENCH_URL ?? 'desarrollo' }, filas: rows }, null, 2));
console.table(rows);
