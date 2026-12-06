// Benchmark de la interfaz (requiere `npm run dev` activo). Uso: node scripts/bench-ui.mjs [etiqueta]
// Mide, por volumen de eventos: recálculo al cambiar un parámetro, salto al final, paso a paso,
// reproducción a 4x (fps y tareas largas), nodos del DOM y memoria (solo Chromium expone el heap).
// «…_y_pintar» incluye dos fotogramas de espera: su suelo es ≈ 33 ms. Los campos sin «pintar» son solo el trabajo síncrono del motor.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const label = process.argv[2] ?? 'ui';
const SIZES = [100, 500, 1500, 3000, 10000];
const browser = await chromium.launch({ args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.goto((process.env.BENCH_URL ?? 'http://localhost:5173/') + '#/sim/batch-vs-streaming');
await page.waitForFunction(() => Boolean(window.__dvl));
await page.evaluate(() => { const s = window.__dvl.getState(); s.setMode('lab'); s.setChapter(13); s.set({ showMetrics: true, showCode: true, guided: false }); });

const rows = [];
for (const n of SIZES) {
  const row = await page.evaluate(async (n) => {
    const store = window.__dvl;
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const timed = async (fn) => { const t = performance.now(); fn(); const sync = performance.now() - t; await frame(); return [sync, performance.now() - t]; };
    const cfg = structuredClone(store.getState().config);
    const rate = 50;
    cfg.gen = { segments: [{ from: 0, to: (n / rate) * 1000, rate }], seed: 42, errorProb: 0.05, dupProb: 0, delayProb: 0, maxDelay: 0 };
    cfg.duration = (n / rate) * 1000 + 14000;
    cfg.stream = { ...cfg.stream, serviceTime: 100, consumers: 8, partitions: 8 };
    cfg.incidents = [];
    const [loadSync, loadTotal] = await timed(() => store.getState().loadCustom(cfg));
    const events = store.getState().trace.events.length;
    const ops = store.getState().trace.ops.length;
    const end = store.getState().trace.endTime;
    const [seekSync, seekTotal] = await timed(() => store.getState().seekTime(end));
    const [backSync, backTotal] = await timed(() => store.getState().seekTime(end * 0.4));
    let stepTotal = 0;
    for (let i = 0; i < 10; i++) stepTotal += (await timed(() => store.getState().step(1)))[1];
    // Arrastre de la línea de tiempo hacia atrás: un salto por fotograma, del final al 10 %, en 120 pasos.
    store.getState().seekTime(end);
    await frame();
    const drag = [];
    for (let i = 1; i <= 120; i++) {
      const t = performance.now();
      store.getState().seekTime(end * (1 - (0.9 * i) / 120));
      await new Promise((r) => requestAnimationFrame(r));
      drag.push(performance.now() - t);
    }
    const [injSync, injTotal] = await timed(() => store.getState().inject('capacity'));
    // Reproducción a 4x durante 3 s reales.
    store.getState().seekTime(store.getState().trace.endTime * 0.3);
    const long = [];
    const obs = new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push(e.duration); });
    obs.observe({ entryTypes: ['longtask'] });
    store.getState().set({ speed: 4 });
    store.getState().play();
    let frames = 0; let worst = 0; let last = performance.now();
    const t0 = last;
    while (performance.now() - t0 < 3000) { await new Promise((r) => requestAnimationFrame(r)); const now = performance.now(); worst = Math.max(worst, now - last); last = now; frames++; }
    store.getState().pause();
    obs.disconnect();
    // Lecturas sobre la traza de N eventos, antes de cambiar parámetros. El heap se lee tras forzar el recolector.
    globalThis.gc?.();
    const dom = { all: document.querySelectorAll('*').length, svg: document.querySelectorAll('svg *').length };
    const heap = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
    // Se mide al final: el panel de parámetros reconstruye la carga con los límites del laboratorio,
    // de modo que por encima de ese tope la traza resultante es menor (se registra su tamaño).
    // Cambio de parámetro (intervalo de Batch): desde la llamada hasta la nueva traza pintada (incluye el diferido del almacén).
    const before = store.getState().trace;
    const tp = performance.now();
    store.getState().setParam('batchInterval', 3);
    while (store.getState().trace === before && performance.now() - tp < 5000) await new Promise((r) => requestAnimationFrame(r));
    await frame();
    const paramTotal = performance.now() - tp;
    const afterParam = { ev: store.getState().trace.events.length, ops: store.getState().trace.ops.length, changed: store.getState().trace !== before };
    const r1 = (v) => Math.round(v * 10) / 10;
    return {
      eventos: events, operaciones: ops,
      cargar_ms: r1(loadSync), cargar_y_pintar_ms: r1(loadTotal),
      ir_al_final_ms: r1(seekSync), ir_al_final_y_pintar_ms: r1(seekTotal),
      retroceder_y_pintar_ms: r1(backTotal), paso_y_pintar_ms: r1(stepTotal / 10),
      inyectar_ms: r1(injSync), inyectar_y_pintar_ms: r1(injTotal),
      cambiar_parametro_y_pintar_ms: r1(paramTotal), eventos_tras_parametro: afterParam.ev, operaciones_tras_parametro: afterParam.ops, traza_recalculada: afterParam.changed,
      arrastre_atras_fotogramas_mas_33ms: drag.filter((d) => d > 33.4).length, arrastre_atras_peor_ms: r1(Math.max(...drag)), arrastre_atras_medio_ms: r1(drag.reduce((a, b) => a + b, 0) / drag.length),
      fps_4x: Math.round(frames / 3), peor_frame_ms: r1(worst), tareas_largas: long.length, bloqueo_total_ms: r1(long.reduce((a, b) => a + b, 0)),
      nodos_dom: dom.all, nodos_svg: dom.svg, heap_mb: heap,
    };
  }, n);
  rows.push(row);
  console.log(JSON.stringify(row));
}
mkdirSync('bench-results', { recursive: true });
writeFileSync(`bench-results/${label}.json`, JSON.stringify(rows, null, 2));
await browser.close();
