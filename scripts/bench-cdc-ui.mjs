// Benchmark de la INTERFAZ del simulador CDC (laboratorio cap. 16 y muestra de capítulos) sobre una compilación de producción con gancho.
// Uso:  node scripts/bench-cdc-ui.mjs [etiqueta]            (etiqueta por defecto: cdc-ui-produccion)
// El script es autónomo: compila con VITE_DVL_BENCH=1 en un directorio temporal (nunca en dist), sirve con `vite preview` en un puerto
// libre (distinto de 5173) y borra el directorio temporal al terminar. Con BENCH_URL usa un servidor ya activo y no compila.
// Variables: BENCH_SIZES="100,500" (subconjunto), BENCH_REPS=3, BENCH_CHAPTERS="1,6,7,11,14,16", BENCH_KEEP=1 (conserva el directorio).
// Mide el tiempo REAL de la aplicación (performance.now). «…_pintado» incluye dos requestAnimationFrame: su suelo es ≈ 33 ms a 60 Hz.
// Ganchos: window.__dvl_cdc ({store, playback, modes}) y window.__dvl_cdc_lab ({store}); solo existen con VITE_DVL_BENCH=1.
import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { cpus, totalmem, platform, release } from 'node:os';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const label = process.argv[2] ?? 'cdc-ui-produccion';
const SIZES = (process.env.BENCH_SIZES ?? '100,500,2000,5000,10000').split(',').map(Number);
const CHAPTERS = (process.env.BENCH_CHAPTERS ?? '1,6,7,11,14,16').split(',').map(Number);
const REPS = Number(process.env.BENCH_REPS ?? 3);
const WARMUP = 1;
const OUT_DIR = 'dist-bench-cdc-tmp';
/** Registros iniciales proporcionales: operaciones / 25 (el preset de 5.000 operaciones usa 200), con mínimo 20. */
const PROFILES = {
  'log-cdc por defecto': {},
  'log-cdc, duplicados 10 %, desorden 10 %': { duplicatePct: 10, reorderPct: 10 },
};
const initialOf = (n) => Math.max(20, Math.round(n / 25));

const sh = (c) => { try { return execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
const freePort = () => new Promise((res, rej) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); s.on('error', rej); });
const vite = resolve('node_modules/vite/bin/vite.js');

// ---- estadística ---------------------------------------------------------------------------------------------
const round = (x) => (x === null || x === undefined ? null : Math.round(x * 10) / 10);
function stats(values) {
  const v = values.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const q = (p) => v[Math.min(v.length - 1, Math.max(0, Math.ceil(p * v.length) - 1))];
  const med = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  return { n: v.length, mediana: round(med), p95: round(q(0.95)), min: round(v[0]), max: round(v[v.length - 1]) };
}
const summarize = (runs) => {
  const keys = Object.keys(runs[0]).filter((k) => typeof runs[0][k] === 'number');
  return Object.fromEntries(keys.map((k) => [k, stats(runs.map((r) => r[k]))]));
};

// ---- compilación y servidor ----------------------------------------------------------------------------------
let server = null;
let URL = process.env.BENCH_URL ?? null;
let built = false;
const cleanup = () => {
  if (server && !server.killed) { try { if (platform() === 'win32') execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' }); else server.kill(); } catch { /* ya terminó */ } }
  if (built && process.env.BENCH_KEEP !== '1' && existsSync(OUT_DIR)) rmSync(OUT_DIR, { recursive: true, force: true });
};
process.on('exit', cleanup);

if (!URL) {
  console.log(`compilando (VITE_DVL_BENCH=1) en ${OUT_DIR} …`);
  execSync(`node "${vite}" build --outDir ${OUT_DIR} --emptyOutDir`, { stdio: 'inherit', env: { ...process.env, VITE_DVL_BENCH: '1' } });
  built = true;
  const port = await freePort();
  server = spawn(process.execPath, [vite, 'preview', '--outDir', OUT_DIR, '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' });
  URL = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(URL)).ok) break; } catch { /* aún no */ } await new Promise((r) => setTimeout(r, 200)); }
  console.log(`servidor de vista previa en ${URL}`);
}

// ---- laboratorio: una iteración dentro de la página ---------------------------------------------------------------
async function labIteration(page, n, initial, extra) {
  return page.evaluate(async ({ n, initial, extra }) => {
    const cdc = window.__dvl_cdc; const lab = window.__dvl_cdc_lab.store;
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const R = (x) => Math.round(x * 10) / 10;
    const $ = (id) => document.querySelector(`[data-testid="${id}"]`);
    const nodes = () => document.getElementsByTagName('*').length;
    const out = {};
    let lt = [];
    const po = new PerformanceObserver((l) => { lt.push(...l.getEntries()); });
    po.observe({ entryTypes: ['longtask'] });

    // Estado inicial: laboratorio vacío en el capítulo 16, modo exploración.
    lab.getState().reset();
    cdc.modes.setMode('exploration');
    cdc.store.getState().set({ teacher: false, sideTab: 'explain', showSide: true, showMetrics: true });
    if (cdc.store.getState().chapterId !== 16) cdc.store.getState().setChapter(16);
    await frame();
    if (!$('lab-view')) throw new Error('no se montó la vista del laboratorio');
    await sleep(50);
    globalThis.gc?.(); await sleep(20); globalThis.gc?.();
    const heap0 = performance.memory ? performance.memory.usedJSHeapSize : null;
    out.dom_inicial = nodes();

    // Parámetros: operaciones, registros iniciales y semilla. Por encima de 5.000 se activa el volumen experimental.
    lab.getState().setExperimental(n > 5000);
    lab.getState().setParam('operations', n); lab.getState().setParam('initialRecords', initial); lab.getState().setParam('seed', 7);
    for (const [k, v] of Object.entries(extra)) lab.getState().setParam(k, v);
    await frame();
    const t = performance.now();
    const ok = lab.getState().registerHypothesis({ statement: 'Con CDC por log el destino converge al origen.', notEvaluable: false, divergences: 0, diffCOP: 0 });
    await frame();
    out.registrar_pintado_ms = R(performance.now() - t);
    if (!ok) throw new Error(`hipótesis rechazada: ${JSON.stringify(lab.getState().hypothesisErrors)}`);
    const frozen = lab.getState().frozen;
    out.operaciones_aceptadas = frozen.accepted?.operations ?? -1;
    out.iniciales_aceptados = frozen.accepted?.initialRecords ?? -1;
    await sleep(60);

    // Ejecución. Hitos: clic → primer fotograma → resultado en el almacén → resultado en el DOM → pintado.
    lt = [];
    let tOutcome = null; let tRunning = null;
    const unsub = lab.subscribe((s) => { if (s.running && tRunning === null) tRunning = performance.now(); if (s.outcome && tOutcome === null) tOutcome = performance.now(); });
    let tDom = null;
    const mo = new MutationObserver(() => { if (tDom === null && $('lab-comparison')) tDom = performance.now(); });
    mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    const btn = $('lab-run');
    const t0 = performance.now();
    let first = null; let firstText = null; let firstStatus = null;
    requestAnimationFrame(() => { first = performance.now() - t0; firstText = $('lab-run')?.textContent ?? null; firstStatus = $('lab-status')?.textContent ?? null; });
    btn.click();
    const syncClick = performance.now() - t0;
    const textAfterClick = $('lab-run')?.textContent ?? null;
    await new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('timeout esperando resultado')), 180000);
      const poll = () => { if (tDom !== null) { clearTimeout(to); resolve(); } else setTimeout(poll, 5); };
      poll();
    });
    await frame();
    const tShown = performance.now();
    unsub(); mo.disconnect();
    out.clic_sync_ms = R(syncClick);
    out.ejecutando_en_dom_tras_clic = textAfterClick === 'Ejecutando…' ? 1 : 0;
    out.ejecutando_visible_primer_fotograma = firstText === 'Ejecutando…' && firstStatus === 'Ejecutando el experimento' ? 1 : 0;
    out.primer_fotograma_ms = R(first ?? -1);
    out.resultado_en_almacen_ms = R((tOutcome ?? tDom) - t0);
    const o = lab.getState().outcome;
    out.motor_runlab_ms = R(o?.ms ?? -1); // runLab completo: guion + ejecución + oráculo + reconciliación + métricas (reloj interno del dominio)
    out.fase_calculo_ms = R(tOutcome - first - t0); // del primer fotograma al resultado en el almacén (incluye el cede de hilo, runLab y checkHypothesis)
    out.render_react_ms = R(tDom - tOutcome); // del almacén al DOM actualizado (render y confirmación de React)
    out.estilo_y_pintado_ms = R(tShown - tDom); // del DOM al pintado (estilos, composición, dos fotogramas)
    out.total_ejecucion_ms = R(tShown - t0);
    await sleep(60);
    const d = lt.map((e) => e.duration);
    out.lt_n = d.length; out.lt_max_ms = R(Math.max(0, ...d)); out.lt_suma_ms = R(d.reduce((a, b) => a + b, 0));
    out.resultado_ok = lab.getState().error === null && lab.getState().outcome !== null ? 1 : 0;
    out.conciliacion_coincide = o?.agree === true ? 1 : o?.agree === false ? 0 : -1;

    out.dom_resultado = nodes();
    out.filas_tr = document.getElementsByTagName('tr').length;
    globalThis.gc?.(); await sleep(20); globalThis.gc?.();
    out.heap_mb = performance.memory ? R(performance.memory.usedJSHeapSize / 1048576) : null;
    out.heap_delta_mb = performance.memory && heap0 !== null ? R((performance.memory.usedJSHeapSize - heap0) / 1048576) : null;

    lab.getState().reset(); await frame();
    po.disconnect();
    return out;
  }, { n, initial, extra });
}

// ---- capítulos: una iteración por capítulo ----------------------------------------------------------------------
async function chapterIteration(page, c) {
  return page.evaluate(async (c) => {
    const { store, playback, modes } = window.__dvl_cdc;
    const s = () => store.getState();
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const R = (x) => Math.round(x * 10) / 10;
    const out = {};
    let lt = [];
    const po = new PerformanceObserver((l) => { lt.push(...l.getEntries()); });
    po.observe({ entryTypes: ['longtask'] });
    const timed = async (name, fn) => {
      lt = [];
      const t = performance.now(); fn(); const sync = performance.now() - t; await frame();
      out[`${name}_pintado_ms`] = R(performance.now() - t); out[`${name}_sync_ms`] = R(sync);
      await sleep(40);
      out[`${name}_lt_max_ms`] = R(Math.max(0, ...lt.map((e) => e.duration)));
    };
    modes.setMode('exploration');
    s().set({ teacher: false, sideTab: 'explain', showSide: true, showMetrics: true });
    // Parte siempre de otro capítulo para que «cambiar capítulo» cambie de verdad.
    s().setChapter(c === 2 ? 3 : 2); await frame(); await sleep(30);
    await timed('cambiar_capitulo', () => { s().setChapter(c); });
    const variants = [...document.querySelectorAll('#variant-select option')].map((o) => o.value);
    out.variantes = variants.length;
    if (variants.length > 1) {
      const other = variants.find((v) => v !== s().variantId) ?? variants[1];
      await timed('cambiar_variante', () => { s().setVariant(other); });
      s().setVariant(variants[0]); await frame();
    }
    const max = playback.getSnapshot().max;
    out.pasos = max;
    await timed('saltar_al_final', () => { playback.seek(max); });
    out.dom_final = document.getElementsByTagName('*').length;
    playback.seek(0); await frame(); await sleep(30);
    // Avance paso a paso: hasta 40 pasos consecutivos desde el inicio.
    const steps = []; const n = Math.min(40, max); lt = [];
    for (let i = 0; i < n; i++) { const t = performance.now(); playback.step(1); await frame(); steps.push(performance.now() - t); }
    await sleep(40);
    steps.sort((a, b) => a - b);
    const q = (p) => steps[Math.min(steps.length - 1, Math.max(0, Math.ceil(p * steps.length) - 1))];
    out.paso_n = n; out.paso_mediana_ms = R(steps[Math.floor(steps.length / 2)] ?? 0); out.paso_p95_ms = R(q(0.95) ?? 0); out.paso_max_ms = R(steps[steps.length - 1] ?? 0);
    out.paso_lt_max_ms = R(Math.max(0, ...lt.map((e) => e.duration)));
    po.disconnect();
    return out;
  }, c);
}

// ---- ejecución ---------------------------------------------------------------------------------------------------
const browser = await chromium.launch({ args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const browserVersion = browser.version();
const errors = []; const warnings = [];
const newPage = async (tag) => {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${tag}: ${e}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${tag}: ${m.text()}`); else if (m.type() === 'warning') warnings.push(`${tag}: ${m.text()}`); });
  await page.goto(`${URL}#/sim/change-data-capture`);
  await page.waitForFunction(() => Boolean(window.__dvl_cdc && window.__dvl_cdc_lab));
  await page.locator('.app[data-module="change-data-capture"][data-ready="true"]').waitFor();
  return { ctx, page };
};

const lab = [];
for (const n of SIZES) {
  for (const [perfil, extra] of Object.entries(PROFILES)) {
    const initial = initialOf(n);
    const { ctx, page } = await newPage(`lab ${n} ${perfil}`);
    const warm = []; const runs = [];
    try {
      for (let i = 0; i < WARMUP + REPS; i++) { const r = await labIteration(page, n, initial, extra); (i < WARMUP ? warm : runs).push(r); }
    } catch (e) { errors.push(`lab ${n} ${perfil}: ${e}`); }
    await ctx.close();
    if (runs.length === 0) { lab.push({ operaciones: n, perfil, registros_iniciales: initial, error: 'sin mediciones' }); continue; }
    const resumen = summarize(runs);
    lab.push({ operaciones: n, perfil, parametros_extra: extra, registros_iniciales: initial, repeticiones: REPS, calentamiento: WARMUP, resumen, crudos: runs, calentamiento_crudos: warm });
    const g = (k) => resumen[k];
    console.log(`${String(n).padStart(6)} ${perfil.slice(0, 12).padEnd(12)} total ${g('total_ejecucion_ms').mediana}/${g('total_ejecucion_ms').max} ms | runLab ${g('motor_runlab_ms').mediana} | cálculo ${g('fase_calculo_ms').mediana} | react ${g('render_react_ms').mediana} | pintado ${g('estilo_y_pintado_ms').mediana} | 1.º fotograma ${g('primer_fotograma_ms').mediana} (ejecutando visible ${g('ejecutando_visible_primer_fotograma').min}) | lt max ${g('lt_max_ms').max} ms | dom ${g('dom_resultado').mediana} | heap ${g('heap_mb')?.mediana} MB`);
  }
}

const chapters = [];
{
  const { ctx, page } = await newPage('capítulos');
  for (const c of CHAPTERS) {
    const warm = []; const runs = [];
    try {
      for (let i = 0; i < WARMUP + REPS; i++) { const r = await chapterIteration(page, c); (i < WARMUP ? warm : runs).push(r); }
    } catch (e) { errors.push(`capítulo ${c}: ${e}`); }
    if (runs.length === 0) { chapters.push({ capitulo: c, error: 'sin mediciones' }); continue; }
    const resumen = summarize(runs);
    chapters.push({ capitulo: c, repeticiones: REPS, calentamiento: WARMUP, resumen, crudos: runs, calentamiento_crudos: warm });
    const g = (k) => resumen[k]?.mediana;
    console.log(`cap ${String(c).padStart(2)} cambiar ${g('cambiar_capitulo_pintado_ms')} | variante ${g('cambiar_variante_pintado_ms') ?? 'n/a'} | final ${g('saltar_al_final_pintado_ms')} | paso p95 ${g('paso_p95_ms')} (max ${resumen.paso_max_ms.max}) | pasos ${g('pasos')} | lt max ${Math.max(0, ...['cambiar_capitulo', 'cambiar_variante', 'saltar_al_final', 'paso'].map((k) => resumen[`${k}_lt_max_ms`]?.max ?? 0))} ms`);
  }
  await ctx.close();
}
await browser.close();

// ---- paquete (solo informativo) ---------------------------------------------------------------------------------
let paquete = null;
if (built && existsSync(`${OUT_DIR}/assets`)) {
  paquete = readdirSync(`${OUT_DIR}/assets`).filter((f) => f.endsWith('.js')).map((f) => ({ archivo: f, bytes: readFileSync(`${OUT_DIR}/assets/${f}`).length, contiene_laboratorio_cdc: readFileSync(`${OUT_DIR}/assets/${f}`, 'utf8').includes('cdc-l5-lab') })).filter((a) => a.contiene_laboratorio_cdc);
}

const commit = sh('git rev-parse HEAD');
mkdirSync('bench-results', { recursive: true });
writeFileSync(`bench-results/${label}.json`, JSON.stringify({
  entorno: {
    fecha: new Date().toISOString(), url: URL, compilacion: 'producción con gancho (VITE_DVL_BENCH=1), directorio temporal',
    commit, navegador: `chromium ${browserVersion} (Playwright, headless)`, viewport: '1920x1080',
    indicadores_chromium: ['--enable-precise-memory-info', '--js-flags=--expose-gc'],
    equipo: { cpu: cpus()[0]?.model, hilos: cpus().length, memoria_gb: Math.round((totalmem() / 2 ** 30) * 10) / 10, so: `${platform()} ${release()}`, node: process.version },
    metodo: { calentamiento: WARMUP, repeticiones: REPS, registros_iniciales: 'operaciones / 25, mínimo 20', experimental: 'activado solo por encima de 5.000', capitulos: CHAPTERS, paso_a_paso: 'hasta 40 pasos consecutivos por repetición', perfiles: PROFILES, estadistica: 'mediana y máximo sobre las repeticiones (n pequeño: p95 solo indicativo)' },
  },
  laboratorio: lab,
  capitulos: chapters,
  paquete,
  errores_consola: errors,
  advertencias_consola: warnings,
}, null, 2));
console.log('errores de consola:', errors.length, errors.slice(0, 5));
cleanup();
