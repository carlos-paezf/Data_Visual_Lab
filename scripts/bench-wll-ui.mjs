// Benchmark de la INTERFAZ del simulador warehouse-lake-lakehouse (laboratorio cap. 16 y muestra de capítulos) sobre una compilación de producción con gancho.
// Uso:  node scripts/bench-wll-ui.mjs [etiqueta]            (etiqueta por defecto: wll-ui-produccion)
// El script es autónomo: compila con VITE_DVL_BENCH=1 en un directorio temporal (nunca en dist), sirve con `vite preview` en un puerto
// libre (distinto de 5173) y borra el directorio temporal al terminar. Con BENCH_URL usa un servidor ya activo y no compila.
// Variables: BENCH_SIZES="100,500" (registros del laboratorio), BENCH_REPS=3, BENCH_CHAPTERS="1,4,9,11,12,14,15,16",
//            BENCH_BROWSERS="chromium,webkit", BENCH_KEEP=1 (conserva el directorio temporal).
// Mide el tiempo REAL de la aplicación (performance.now). «…_pintado» incluye dos requestAnimationFrame: su suelo es ≈ 33 ms a 60 Hz.
// Gancho: window.__dvl_wll ({store, playback, modes}); solo existe en DEV o con VITE_DVL_BENCH=1. El laboratorio se maneja con el formulario real
// (store.setLabDraft + clic en [data-testid="lab-run"]); parámetro de volumen: `records` (domain/lab.ts: máx. 10 000; LAB_CAPACITY oficial 5 000, experimental 10 000).
// El estimador (LAB_WARN_MS=1000, LAB_REJECT_MS=3000) se lee de la vista previa de la interfaz; un tamaño rechazado se registra como «rechazado por el estimador», no como error.
// En WebKit no hay performance.memory ni (según versión) PerformanceObserver de longtask: esos campos quedan en null y se anota en el JSON.
import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { cpus, totalmem, platform, release } from 'node:os';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium, webkit } from '@playwright/test';

const label = process.argv[2] ?? 'wll-ui-produccion';
const SIZES = (process.env.BENCH_SIZES ?? '100,500,2000,5000,10000').split(',').map(Number);
const CHAPTERS = (process.env.BENCH_CHAPTERS ?? '1,4,9,11,12,14,15,16').split(',').map(Number);
const REPS = Number(process.env.BENCH_REPS ?? 3);
const BROWSERS = (process.env.BENCH_BROWSERS ?? 'chromium,webkit').split(',').map((s) => s.trim()).filter(Boolean);
const WARMUP = 1;
const OUT_DIR = 'dist-bench-wll-tmp';
const MODULE = 'warehouse-lake-lakehouse';
const LAUNCHERS = { chromium, webkit };
const LAUNCH_ARGS = { chromium: ['--enable-precise-memory-info', '--js-flags=--expose-gc'], webkit: [] };
/** Perfiles del laboratorio (sobre los valores por defecto de la variante «laboratorio»: lakehouse, 6 archivos, partición por mes, 1 ronda).
 *  `records` = n; `files` = max(6, n/100). El coste estimado (domain/lab.ts) es 8 + 0,018·n + rondas·escritores·f·(0,0048·n + 1,5), con f = 1 (CoW), 0,55 (MoR), 0,4 (append). */
const PROFILES = {
  'lakehouse por defecto, con hipótesis': { params: {}, hypothesis: { metric: 'filesOpened', expect: 'lower' } },
  'CoW, 12 rondas, 4 escritores (zona de aviso)': { params: { writeStrategy: 'cow', versions: 12, concurrentWriters: 4 }, hypothesis: null },
  'CoW, 20 rondas, 4 escritores (rechazo desde ≈7 100)': { params: { writeStrategy: 'cow', versions: 20, concurrentWriters: 4 }, hypothesis: null },
};
const filesOf = (n) => Math.max(6, Math.round(n / 100));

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
async function labIteration(page, n, files, profile, seed) {
  return page.evaluate(async ({ n, files, profile, seed }) => {
    const w = window.__dvl_wll; const st = () => w.store.getState();
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const R = (x) => Math.round(x * 10) / 10;
    const $ = (id) => document.querySelector(`[data-testid="${id}"]`);
    const nodes = () => document.getElementsByTagName('*').length;
    const out = {};
    let lt = []; let po = null; let ltOk = false;
    try { po = new PerformanceObserver((l) => { lt.push(...l.getEntries()); }); po.observe({ entryTypes: ['longtask'] }); ltOk = (PerformanceObserver.supportedEntryTypes ?? []).includes('longtask'); } catch { po = null; }

    // Estado inicial: laboratorio de la variante «laboratorio» (capítulo 16), modo exploración, sin ejecución mostrada.
    w.modes.setMode('exploration');
    st().set({ teacher: false, sideTab: 'explain', showSide: true, showMetrics: true });
    if (st().chapterId === 16) st().setChapter(15);
    await frame();
    st().setChapter(16);
    await frame();
    if (!$('lab-workspace') || !$('lab-run')) throw new Error('no se montó el laboratorio (lab-workspace / lab-run)');
    await sleep(50);
    globalThis.gc?.(); await sleep(20); globalThis.gc?.();
    const heap0 = performance.memory ? performance.memory.usedJSHeapSize : null;
    out.dom_inicial = nodes();

    // Borrador: volumen (records) y perfil. Escribir en el formulario NO ejecuta; la vista previa muestra la estimación.
    st().setLabDraft({ params: { records: n, files, seed, ...profile.params }, hypothesis: profile.hypothesis });
    await frame(); await sleep(30);
    const prev = $('lab-preview');
    const previewState = prev?.getAttribute('data-state') ?? null;
    const previewMs = Number($('lab-preview-ms')?.getAttribute('data-value') ?? NaN);
    out.estimador_aviso = previewState === 'warn' ? 1 : 0;
    if (previewState === 'rejected') {
      const reason = $('lab-preview-reason')?.textContent ?? '';
      const m = /\((\d+)\s*ms/.exec(reason);
      st().resetLab(); await frame(); po?.disconnect();
      return { rechazado: true, estimacion_ms: m ? Number(m[1]) : null, motivo: reason };
    }
    out.estimacion_ms = Number.isFinite(previewMs) ? previewMs : -1;
    await sleep(60);

    // Ejecución. Hitos: clic → primer fotograma → resultado en el almacén → resultado en el DOM → pintado.
    lt = [];
    let tOutcome = null; let wasRunning = false;
    const unsub = w.store.subscribe((s) => { if (s.labRunning) wasRunning = true; else if (wasRunning && tOutcome === null) tOutcome = performance.now(); });
    let tDom = null;
    const done = () => $('lab-verdict') || $('lab-not-executed');
    const mo = new MutationObserver(() => { if (tDom === null && wasRunning && done()) tDom = performance.now(); });
    mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    const btn = $('lab-run');
    const t0 = performance.now();
    let first = null; let firstRunning = null;
    requestAnimationFrame(() => { first = performance.now() - t0; firstRunning = Boolean($('lab-running')) && btn.disabled; });
    btn.click();
    const syncClick = performance.now() - t0;
    const runningAfterClick = Boolean($('lab-running'));
    await new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('timeout esperando resultado')), 240000);
      const poll = () => { if (tDom === null && tOutcome !== null && done()) tDom = performance.now(); if (tDom !== null) { clearTimeout(to); resolve(); } else setTimeout(poll, 5); };
      poll();
    });
    await frame();
    const tShown = performance.now();
    unsub(); mo.disconnect();
    out.clic_sync_ms = R(syncClick);
    out.ejecutando_en_dom_tras_clic = runningAfterClick ? 1 : 0;
    out.ejecutando_visible_primer_fotograma = firstRunning ? 1 : 0;
    out.primer_fotograma_ms = R(first ?? -1);
    out.resultado_en_almacen_ms = R((tOutcome ?? tDom) - t0);
    out.fase_calculo_ms = R((tOutcome ?? tDom) - first - t0); // del primer fotograma al resultado en el almacén (cede hilo + estimación + labExecute + oráculo)
    out.render_react_ms = R(tDom - (tOutcome ?? tDom)); // del almacén al DOM actualizado
    out.estilo_y_pintado_ms = R(tShown - tDom); // del DOM al pintado (estilos, composición, dos fotogramas)
    out.total_ejecucion_ms = R(tShown - t0);
    await sleep(60);
    const d = lt.map((e) => e.duration);
    out.lt_n = ltOk ? d.length : null; out.lt_max_ms = ltOk ? R(Math.max(0, ...d)) : null; out.lt_suma_ms = ltOk ? R(d.reduce((a, b) => a + b, 0)) : null;
    const verdict = $('lab-verdict')?.getAttribute('data-verdict') ?? null;
    out.ejecutado = $('lab-verdict') ? 1 : 0;
    out.oraculo_equivalente = verdict === 'equivalent' ? 1 : verdict === 'divergent' ? 0 : -1; // -1 = no evaluable / no ejecutado
    out.hipotesis_evaluada = $('lab-hyp-outcome') ? 1 : 0;
    out.dom_resultado = nodes();
    out.filas_tr = document.getElementsByTagName('tr').length;
    out.pasos_reproduccion = w.playback.getSnapshot().max;
    globalThis.gc?.(); await sleep(20); globalThis.gc?.();
    out.heap_mb = performance.memory ? R(performance.memory.usedJSHeapSize / 1048576) : null;
    out.heap_delta_mb = performance.memory && heap0 !== null ? R((performance.memory.usedJSHeapSize - heap0) / 1048576) : null;

    st().resetLab(); await frame();
    po?.disconnect();
    return out;
  }, { n, files, profile, seed });
}

// ---- capítulos: una iteración por capítulo ----------------------------------------------------------------------
async function chapterIteration(page, c) {
  return page.evaluate(async (c) => {
    const { store, playback, modes } = window.__dvl_wll;
    const s = () => store.getState();
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const R = (x) => Math.round(x * 10) / 10;
    const out = {};
    let lt = []; let po = null; let ltOk = false;
    try { po = new PerformanceObserver((l) => { lt.push(...l.getEntries()); }); po.observe({ entryTypes: ['longtask'] }); ltOk = (PerformanceObserver.supportedEntryTypes ?? []).includes('longtask'); } catch { po = null; }
    const ltMax = () => (ltOk ? R(Math.max(0, ...lt.map((e) => e.duration))) : null);
    const timed = async (name, fn) => {
      lt = [];
      const t = performance.now(); fn(); const sync = performance.now() - t; await frame();
      out[`${name}_pintado_ms`] = R(performance.now() - t); out[`${name}_sync_ms`] = R(sync);
      await sleep(40);
      out[`${name}_lt_max_ms`] = ltMax();
    };
    modes.setMode('exploration');
    s().set({ teacher: false, sideTab: 'explain', showSide: true, showMetrics: true });
    // Parte siempre de otro capítulo para que «cambiar capítulo» cambie de verdad.
    s().setChapter(c === 2 ? 3 : 2); await frame(); await sleep(30);
    let okChapter = true;
    await timed('cambiar_capitulo', () => { okChapter = s().setChapter(c); });
    if (!okChapter) throw new Error(`el capítulo ${c} no está disponible`);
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
    out.paso_lt_max_ms = ltMax();
    po?.disconnect();
    return out;
  }, c);
}

// ---- ejecución ---------------------------------------------------------------------------------------------------
const errors = []; const warnings = [];
const resultados = {};

async function runBrowser(name) {
  const browser = await LAUNCHERS[name].launch({ args: LAUNCH_ARGS[name] });
  const version = browser.version();
  const notas = [];
  const newPage = async (tag, viewport) => {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${name} ${tag}: ${e}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name} ${tag}: ${m.text()}`); else if (m.type() === 'warning') warnings.push(`${name} ${tag}: ${m.text()}`); });
    await page.goto(`${URL}#/sim/${MODULE}`);
    await page.waitForFunction(() => Boolean(window.__dvl_wll));
    await page.locator(`[data-module="${MODULE}"][data-ready="true"]`).waitFor();
    return { ctx, page };
  };
  try {
    // Capacidades del navegador (anotadas en el JSON).
    {
      const { ctx, page } = await newPage('capacidades', { width: 1920, height: 1080 });
      const cap = await page.evaluate(() => ({ memory: Boolean(performance.memory), longtask: (PerformanceObserver.supportedEntryTypes ?? []).includes('longtask'), gc: typeof globalThis.gc === 'function' }));
      await ctx.close();
      if (!cap.memory) notas.push('sin performance.memory: heap_mb y heap_delta_mb quedan en null');
      if (!cap.longtask) notas.push('sin PerformanceObserver de longtask: lt_* quedan en null');
      if (!cap.gc) notas.push('sin gc() expuesto: el heap no se mide tras una recolección forzada');
      resultados[name] = { version, capacidades: cap, notas };
    }

    const lab = [];
    for (const n of SIZES) {
      for (const [perfil, def] of Object.entries(PROFILES)) {
        const files = filesOf(n);
        const { ctx, page } = await newPage(`lab ${n} ${perfil}`, { width: 1920, height: 1080 });
        const warm = []; const runs = []; let rechazado = null;
        try {
          for (let i = 0; i < WARMUP + REPS; i++) {
            // Semilla distinta por iteración: state/lab.ts cachea por parámetros y repetir la misma semilla mediría aciertos de caché.
            const r = await labIteration(page, n, files, def, 7 + i);
            if (r.rechazado) { rechazado = r; break; }
            (i < WARMUP ? warm : runs).push(r);
          }
        } catch (e) { errors.push(`${name} lab ${n} ${perfil}: ${e}`); }
        await ctx.close();
        if (rechazado) {
          lab.push({ registros: n, archivos: files, perfil, parametros: def, estado: 'rechazado por el estimador', estimacion_ms: rechazado.estimacion_ms, limite_rechazo_ms: 3000, motivo: rechazado.motivo });
          console.log(`${name} ${String(n).padStart(6)} ${perfil.slice(0, 14).padEnd(14)} RECHAZADO por el estimador (estimación ${rechazado.estimacion_ms} ms > 3000 ms)`);
          continue;
        }
        if (runs.length === 0) { lab.push({ registros: n, archivos: files, perfil, estado: 'error', error: 'sin mediciones' }); continue; }
        const resumen = summarize(runs);
        lab.push({ registros: n, archivos: files, perfil, parametros: def, estado: 'ejecutado', repeticiones: REPS, calentamiento: WARMUP, resumen, crudos: runs, calentamiento_crudos: warm });
        const g = (k) => resumen[k];
        console.log(`${name} ${String(n).padStart(6)} ${perfil.slice(0, 14).padEnd(14)} total ${g('total_ejecucion_ms').mediana}/${g('total_ejecucion_ms').max} ms | estimado ${g('estimacion_ms').mediana} | cálculo ${g('fase_calculo_ms').mediana} | react ${g('render_react_ms').mediana} | pintado ${g('estilo_y_pintado_ms').mediana} | 1.º fotograma ${g('primer_fotograma_ms').mediana} (ejecutando visible ${g('ejecutando_visible_primer_fotograma').min}) | oráculo equiv. ${g('oraculo_equivalente').min} | lt max ${g('lt_max_ms')?.max ?? 'n/d'} ms | dom ${g('dom_resultado').mediana} | heap ${g('heap_mb')?.mediana ?? 'n/d'} MB`);
      }
    }
    resultados[name].laboratorio = lab;

    for (const vp of [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }]) {
      const key = `capitulos_${vp.width}x${vp.height}`;
      const chapters = [];
      const { ctx, page } = await newPage(`capítulos ${vp.width}x${vp.height}`, vp);
      for (const c of CHAPTERS) {
        const warm = []; const runs = []; let error = null;
        try {
          for (let i = 0; i < WARMUP + REPS; i++) { const r = await chapterIteration(page, c); (i < WARMUP ? warm : runs).push(r); }
        } catch (e) { error = String(e); errors.push(`${name} ${vp.width}x${vp.height} capítulo ${c}: ${e}`); }
        if (runs.length === 0) { chapters.push({ capitulo: c, error: error ?? 'sin mediciones' }); continue; }
        const resumen = summarize(runs);
        chapters.push({ capitulo: c, repeticiones: REPS, calentamiento: WARMUP, resumen, crudos: runs, calentamiento_crudos: warm });
        const g = (k) => resumen[k]?.mediana;
        console.log(`${name} ${vp.width}x${vp.height} cap ${String(c).padStart(2)} cambiar ${g('cambiar_capitulo_pintado_ms')} | variante ${g('cambiar_variante_pintado_ms') ?? 'n/a'} | final ${g('saltar_al_final_pintado_ms')} | paso p95 ${g('paso_p95_ms')} (max ${resumen.paso_max_ms.max}) | pasos ${g('pasos')} | lt max ${Math.max(0, ...['cambiar_capitulo', 'cambiar_variante', 'saltar_al_final', 'paso'].map((k) => resumen[`${k}_lt_max_ms`]?.max ?? 0))} ms`);
      }
      await ctx.close();
      resultados[name][key] = chapters;
    }
  } finally {
    await browser.close();
  }
}

try {
  for (const b of BROWSERS) {
    if (!LAUNCHERS[b]) { errors.push(`navegador desconocido: ${b}`); continue; }
    try { await runBrowser(b); } catch (e) { errors.push(`${b}: ${e}`); resultados[b] = { ...(resultados[b] ?? {}), error: String(e) }; }
  }
} finally {
  // Paquete (solo informativo): chunk(s) JS que contienen el módulo wll (cadena distintiva del laboratorio).
  let paquete = null;
  if (built && existsSync(`${OUT_DIR}/assets`)) {
    const all = readdirSync(`${OUT_DIR}/assets`).filter((f) => f.endsWith('.js')).map((f) => { const buf = readFileSync(`${OUT_DIR}/assets/${f}`); const txt = buf.toString('utf8'); return { archivo: f, bytes: buf.length, gzip_bytes: gzipSync(buf).length, contiene_modulo_wll: txt.includes('wll-lab-capacity') || txt.includes('E16-lab') }; });
    paquete = { chunks_con_modulo_wll: all.filter((a) => a.contiene_modulo_wll), total_js_bytes: all.reduce((a, b) => a + b.bytes, 0), n_chunks_js: all.length, cadena_distintiva: 'wll-lab-capacity | E16-lab' };
  }
  const dirty = sh('git status --porcelain');
  mkdirSync('bench-results', { recursive: true });
  writeFileSync(`bench-results/${label}.json`, JSON.stringify({
    entorno: {
      fecha: new Date().toISOString(), url: URL, compilacion: 'producción con gancho (VITE_DVL_BENCH=1), directorio temporal',
      commit: sh('git rev-parse HEAD'), arbol_con_cambios: dirty === null ? null : dirty.length > 0,
      viewport: '1920x1080 (laboratorio y capítulos) y 1280x720 (capítulos)',
      equipo: { cpu: cpus()[0]?.model, hilos: cpus().length, memoria_gb: Math.round((totalmem() / 2 ** 30) * 10) / 10, so: `${platform()} ${release()}`, node: process.version },
      metodo: {
        navegadores: BROWSERS, indicadores: LAUNCH_ARGS, calentamiento: WARMUP, repeticiones: REPS, capitulos: CHAPTERS, tamanos_laboratorio: SIZES,
        parametro_de_volumen: 'records (domain/lab.ts: mín. 1, máx. LAB_MAX_RECORDS = 10 000); archivos = max(6, registros/100); semilla 7',
        capacidad_laboratorio: { oficial: 5000, experimental: 10000, nota: 'LAB_CAPACITY (domain/lab.ts); el formulario solo acota a 10 000 y no tiene interruptor experimental' },
        estimador: { aviso_ms: 1000, rechazo_ms: 3000, nota: 'un tamaño rechazado se registra como «rechazado por el estimador» (no se ejecuta ni se cuenta como error)' },
        perfiles: PROFILES, paso_a_paso: 'hasta 40 pasos consecutivos por repetición', estadistica: 'mediana, p95 y máximo sobre las repeticiones (n pequeño: p95 solo indicativo)',
        oraculo: 'oraculo_equivalente: 1 = «equivalente al oráculo», 0 = «DIVERGENTE», -1 = no evaluable o no ejecutado (data-verdict de lab-verdict)',
      },
    },
    navegadores: resultados,
    paquete,
    errores_consola: errors,
    advertencias_consola: warnings,
  }, null, 2));
  console.log('errores de consola:', errors.length, errors.slice(0, 5));
  cleanup();
}
