// Benchmark de la interfaz de Integración vs. Federación. Uso: node scripts/bench-ivf-ui.mjs [etiqueta]
// Requiere un servidor activo (BENCH_URL; por defecto el de desarrollo). Para medir producción:
//   VITE_DVL_BENCH=1 npx vite build --outDir <dir> && npx vite preview --outDir <dir> --port 4176
// «…_pintado» incluye dos fotogramas de espera: su suelo es ≈ 33 ms.
// Parte 1: laboratorio (cap. 16) con N registros generados. Parte 2: cambio de capítulo y de paso a 1920×1080.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const label = process.argv[2] ?? 'ivf-ui';
const SIZES = [100, 500, 2000, 5000, 10000];
const browser = await chromium.launch({ args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto((process.env.BENCH_URL ?? 'http://localhost:5173/') + '#/sim/integration-vs-federation');
await page.waitForFunction(() => Boolean(window.__dvl_ivf));
// El módulo se carga de forma diferida: no se mide hasta que la vista está montada (si no, la 1.ª fila mide una pantalla vacía).
await page.locator('.app[data-module="integration-vs-federation"][data-ready="true"]').waitFor();
await page.evaluate(async () => { const { store, modes } = window.__dvl_ivf; modes.setMode('lab'); store.getState().setChapter(16); await new Promise((r) => setTimeout(r, 300)); });
await page.locator('[data-testid="lab-view"]').waitFor();

const lab = [];
for (const n of SIZES) {
  lab.push(await page.evaluate(async (n) => {
    const { store, modes } = window.__dvl_ivf;
    const s = () => store.getState();
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const round = (x) => Math.round(x * 10) / 10;
    const timed = async (fn) => { const t = performance.now(); fn(); const sync = performance.now() - t; await frame(); return [round(sync), round(performance.now() - t)]; };
    const long = [];
    const obs = new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push(e.duration); });
    obs.observe({ entryTypes: ['longtask'] });
    modes.setMode('lab'); s().setChapter(16); await frame();
    const row = { registros: n };
    [row.parametros_ms, row.parametros_pintado_ms] = await timed(() => s().set({ labReq: { ...s().labReq, records: n, seed: 7 } }));
    row.aceptados = s().labReq.records;
    s().set({ labPredRows: 0, labPredBest: 'none' }); await frame();
    [, row.registrar_pintado_ms] = await timed(() => s().set({ labRegistered: true }));
    [row.ejecutar_ms, row.ejecutar_pintado_ms] = await timed(() => s().set({ labRan: true }));
    // Comprobación: la ejecución ocurrió (no se mide una pantalla vacía).
    row.ejecutado = s().labRegistered && s().labRan;
    row.resultado_visible = document.querySelectorAll('[data-testid^="lab-result"], [data-testid^="lab-outcome"]').length;
    obs.disconnect();
    row.tareas_largas = long.length; row.tarea_larga_max_ms = round(Math.max(0, ...long));
    globalThis.gc?.();
    row.dom = document.querySelectorAll('*').length;
    row.heap_mb = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
    s().set({ labRegistered: false }); await frame();
    return row;
  }, n));
}

const chapters = await page.evaluate(async () => {
  const { store, playback, modes } = window.__dvl_ivf;
  const s = () => store.getState();
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const round = (x) => Math.round(x * 10) / 10;
  modes.setMode('exploration');
  const out = [];
  for (let c = 1; c <= 16; c++) {
    let t = performance.now(); s().setChapter(c); await frame();
    const cap = round(performance.now() - t);
    const max = playback.getSnapshot().max;
    t = performance.now(); if (max > 0) playback.step(1); await frame();
    const paso = round(performance.now() - t);
    t = performance.now(); playback.seek(max); await frame();
    const fin = round(performance.now() - t);
    t = performance.now(); playback.seek(0); await frame();
    const inicio = round(performance.now() - t);
    out.push({ capitulo: c, cambiar_pintado_ms: cap, paso_pintado_ms: paso, ir_al_final_pintado_ms: fin, retroceder_pintado_ms: inicio, pasos: max, dom: document.querySelectorAll('*').length });
  }
  return out;
});

await browser.close();
mkdirSync('bench-results', { recursive: true });
writeFileSync(`bench-results/${label}.json`, JSON.stringify({ entorno: { navegador: 'chromium', viewport: '1920x1080', fecha: new Date().toISOString().slice(0, 10), url: process.env.BENCH_URL ?? 'desarrollo' }, laboratorio: lab, capitulos: chapters, errores_consola: errors }, null, 2));
console.table(lab);
console.table(chapters);
console.log('errores de consola:', errors.length);
