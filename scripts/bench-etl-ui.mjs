// Benchmark de la interfaz de ETL vs. ELT. Uso: node scripts/bench-etl-ui.mjs [etiqueta]
// Requiere un servidor activo (BENCH_URL; por defecto el de desarrollo). Para medir producción:
//   VITE_DVL_BENCH=1 npx vite build --outDir <dir> && npx vite preview --outDir <dir> --port 4174
// «…_pintado» incluye dos fotogramas de espera: su suelo es ≈ 33 ms. Los tiempos son del simulador, no de un motor de datos real.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const label = process.argv[2] ?? 'etl-ui';
const SIZES = [24, 100, 500, 1000, 2000];
const browser = await chromium.launch({ args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.goto((process.env.BENCH_URL ?? 'http://localhost:5173/') + '#/sim/etl-vs-elt');
await page.waitForFunction(() => Boolean(window.__dvl_etl));
await page.evaluate(() => { const { store, modes } = window.__dvl_etl; modes.setMode('lab'); store.getState().setChapter(16); store.getState().set({ showMetrics: true, showSide: true }); });

const rows = [];
for (const n of SIZES) {
  rows.push(await page.evaluate(async (n) => {
    const { store, playback } = window.__dvl_etl;
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const round = (x) => Math.round(x * 10) / 10;
    const timed = async (fn) => { const t = performance.now(); fn(); const sync = performance.now() - t; await frame(); return [round(sync), round(performance.now() - t)]; };
    const long = [];
    const obs = new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push(e.duration); });
    obs.observe({ entryTypes: ['longtask'] });
    const row = { registros: n };
    [row.cambiar_parametro_ms, row.cambiar_parametro_pintado_ms] = await timed(() => store.getState().setLab({ records: n, sources: 4, seed: 42 }));
    const max = playback.getSnapshot().max;
    [row.ir_al_final_ms, row.ir_al_final_pintado_ms] = await timed(() => playback.seek(max));
    [row.retroceder_ms, row.retroceder_pintado_ms] = await timed(() => playback.seek(Math.floor(max / 2)));
    let worst = 0; let total = 0;
    for (let i = 0; i <= max; i++) { const [, t] = await timed(() => playback.seek(i)); worst = Math.max(worst, t); total += t; }
    row.paso_medio_pintado_ms = round(total / (max + 1)); row.paso_peor_pintado_ms = round(worst);
    for (const lens of ['tables', 'record', 'join', 'aggregate', 'load', 'lineage', 'quarantine', 'flow']) row[`vista_${lens}_pintado_ms`] = (await timed(() => store.getState().set({ lens })))[1];
    [row.incidente_ms, row.incidente_pintado_ms] = await timed(() => store.getState().toggleIncident('type-change'));
    store.getState().toggleIncident('type-change'); await frame();
    // Reproducción a 2x durante 3 s reales.
    playback.seek(0); playback.setSpeed(2); playback.play();
    let frames = 0; let gap = 0; let last = performance.now(); const t0 = last;
    while (performance.now() - t0 < 3000) { await new Promise((r) => requestAnimationFrame(r)); const now = performance.now(); gap = Math.max(gap, now - last); last = now; frames++; }
    playback.pause(); playback.setSpeed(1); obs.disconnect();
    row.fps = Math.round(frames / 3); row.peor_fotograma_ms = round(gap);
    row.tareas_largas = long.length; row.tarea_larga_max_ms = round(Math.max(0, ...long));
    globalThis.gc?.();
    row.dom = document.querySelectorAll('*').length;
    row.heap_mb = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
    return row;
  }, n));
}
await browser.close();
mkdirSync('bench-results', { recursive: true });
writeFileSync(`bench-results/${label}.json`, JSON.stringify(rows, null, 2));
console.table(rows.map(({ registros, cambiar_parametro_ms, cambiar_parametro_pintado_ms, ir_al_final_pintado_ms, paso_medio_pintado_ms, paso_peor_pintado_ms, fps, tareas_largas, tarea_larga_max_ms, dom, heap_mb }) => ({ registros, cambiar_parametro_ms, cambiar_parametro_pintado_ms, ir_al_final_pintado_ms, paso_medio_pintado_ms, paso_peor_pintado_ms, fps, tareas_largas, tarea_larga_max_ms, dom, heap_mb })));
