// Benchmark de la INTERFAZ del simulador data-lineage (16 capítulos, modos y laboratorio del cap. 16) sobre una compilación de producción con gancho.
// Uso:  node scripts/bench-dl-ui.mjs [etiqueta]            (etiqueta por defecto: dl-ui-produccion)
// El script es autónomo: compila con VITE_DVL_BENCH=1 en un directorio temporal (nunca en dist), sirve con `vite preview` en un puerto
// libre (distinto de 5173) y borra el directorio temporal al terminar. Con BENCH_URL usa un servidor ya activo y no compila.
// Variables: BENCH_REPS=3, BENCH_CHAPTERS="1,…,16", BENCH_CHAPTERS_SMALL="1,4,9,12,16" (viewport 1280x720), BENCH_MODE_CHAPTERS="1,9,16",
//            BENCH_STEPS=30 (pasos consecutivos por repetición), BENCH_BROWSERS="chromium,webkit", BENCH_KEEP=1 (conserva el directorio temporal).
// Mide el tiempo REAL de la aplicación (performance.now). «…_pintado» incluye dos requestAnimationFrame: su suelo es ≈ 33 ms a 60 Hz.
// Gancho: window.__dvl_dl ({store, playback, modes}); solo existe en DEV o con VITE_DVL_BENCH=1 (store es un hook de zustand: store.getState()).
// Laboratorio (cap. 16): LA INTERFAZ NO EXPONE el volumen (filas de origen) ni las versiones: el «experimento de predicción» reejecuta el motor con
// los valores por defecto de domain/lab.ts (LAB_DEFAULTS: 40 filas, 1 época) y 3 cambios predefinidos × 4 predicciones; el resultado se memoriza por
// (cambio|predicción) en state/lab.ts. Por eso se mide: (a) clic en «Comprobar» EN FRÍO (primera vez de cada combinación en la página: cómputo real),
// (b) el mismo clic memorizado, y (c) el envío del diagnóstico (14 casos). El estimador (LAB_WARN_MS 1000, LAB_REJECT_MS 3000, MAX_SOURCE_ROWS_EXPERIMENTAL 10 000)
// no interviene en la interfaz: si un resultado llegase como «rechazado» (data-prediction = not-evaluable) se registra como tal, no como error.
// La capacidad por volumen (1 000 – 10 000 filas, 1–4 versiones) solo se mide en el dominio (Node): docs/benchmarks.md, sección Data Lineage.
// En WebKit no hay performance.memory ni (según versión) PerformanceObserver de longtask: esos campos quedan en null y se anota en el JSON.
import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { cpus, totalmem, platform, release } from 'node:os';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium, webkit } from '@playwright/test';

const label = process.argv[2] ?? 'dl-ui-produccion';
const list = (v, d) => (v ?? d).split(',').map((s) => s.trim()).filter(Boolean).map(Number);
const CHAPTERS = list(process.env.BENCH_CHAPTERS, '1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16');
const CHAPTERS_SMALL = list(process.env.BENCH_CHAPTERS_SMALL, '1,4,9,12,16');
const MODE_CHAPTERS = list(process.env.BENCH_MODE_CHAPTERS, '1,9,16');
const STEPS = Number(process.env.BENCH_STEPS ?? 30);
const REPS = Number(process.env.BENCH_REPS ?? 3);
const BROWSERS = (process.env.BENCH_BROWSERS ?? 'chromium,webkit').split(',').map((s) => s.trim()).filter(Boolean);
const WARMUP = 1;
const OUT_DIR = 'dist-bench-dl-tmp';
const MODULE = 'data-lineage';
const READY = '.app[data-module="data-lineage"][data-ready="true"]';
const LAUNCHERS = { chromium, webkit };
const LAUNCH_ARGS = { chromium: ['--enable-precise-memory-info', '--js-flags=--expose-gc'], webkit: [] };
const PRESETS = ['borrar', 'ciudad-total', 'ciudad-bogota'];
const PREDICTIONS = ['changes', 'unchanged', 'disappears', 'blocked'];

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
  const keys = [...new Set(runs.flatMap((r) => Object.keys(r)))].filter((k) => runs.some((r) => typeof r[k] === 'number'));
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

// ---- capítulos: una iteración por capítulo ----------------------------------------------------------------------
async function chapterIteration(page, c, nSteps) {
  return page.evaluate(async ({ c, nSteps }) => {
    const { store, playback, modes } = window.__dvl_dl;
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
    s().set({ teacher: false, sideTab: 'explain', showSide: true });
    // Parte siempre de otro capítulo para que «cambiar capítulo» cambie de verdad.
    s().setChapter(c === 2 ? 3 : 2); await frame(); await sleep(30);
    let okChapter = true;
    await timed('cambiar_capitulo', () => { okChapter = s().setChapter(c); });
    if (!okChapter) throw new Error(`el capítulo ${c} no está disponible`);
    out.dom_capitulo = document.getElementsByTagName('*').length;
    const variants = [...document.querySelectorAll('#variant-select option')].map((o) => o.value);
    out.variantes = variants.length;
    if (variants.length > 1) {
      const other = variants.find((v) => v !== s().variantId) ?? variants[1];
      await timed('cambiar_variante', () => { s().setVariant(other); });
      s().setVariant(variants[0]); await frame();
    }
    const max = playback.getSnapshot().max;
    out.pasos = max;
    await timed('saltar_a_mitad', () => { playback.seek(Math.floor(max / 2)); });
    await timed('saltar_al_final', () => { playback.seek(max); });
    out.dom_final = document.getElementsByTagName('*').length;
    playback.seek(0); await frame(); await sleep(30);
    // Avance paso a paso: hasta `nSteps` pasos consecutivos desde el inicio.
    const steps = []; const n = Math.min(nSteps, max); lt = [];
    for (let i = 0; i < n; i++) { const t = performance.now(); playback.step(1); await frame(); steps.push(performance.now() - t); }
    await sleep(40);
    steps.sort((a, b) => a - b);
    const q = (p) => steps[Math.min(steps.length - 1, Math.max(0, Math.ceil(p * steps.length) - 1))];
    out.paso_n = n; out.paso_mediana_ms = R(steps[Math.floor(steps.length / 2)] ?? 0); out.paso_p95_ms = R(q(0.95) ?? 0); out.paso_max_ms = R(steps[steps.length - 1] ?? 0);
    out.paso_lt_max_ms = ltMax();
    po?.disconnect();
    return out;
  }, { c, nSteps });
}

// ---- modos: presentación / exploración / evaluación ---------------------------------------------------------------
async function modeIteration(page, c) {
  return page.evaluate(async (c) => {
    const { store, modes } = window.__dvl_dl;
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const R = (x) => Math.round(x * 10) / 10;
    const out = {};
    let lt = []; let po = null; let ltOk = false;
    try { po = new PerformanceObserver((l) => { lt.push(...l.getEntries()); }); po.observe({ entryTypes: ['longtask'] }); ltOk = (PerformanceObserver.supportedEntryTypes ?? []).includes('longtask'); } catch { po = null; }
    modes.setMode('exploration');
    store.getState().setChapter(c === 2 ? 3 : 2); await frame(); await sleep(30);
    store.getState().setChapter(c); await frame(); await sleep(30);
    for (const [name, mode, code] of [['presentacion', 'presentation'], ['evaluacion', 'evaluation', 'clave-7'], ['exploracion', 'exploration', 'clave-7']]) {
      lt = [];
      const t = performance.now(); const ok = modes.setMode(mode, code); const sync = performance.now() - t; await frame();
      out[`modo_${name}_aceptado`] = ok ? 1 : 0;
      out[`modo_${name}_pintado_ms`] = R(performance.now() - t); out[`modo_${name}_sync_ms`] = R(sync);
      await sleep(40);
      out[`modo_${name}_lt_max_ms`] = ltOk ? R(Math.max(0, ...lt.map((e) => e.duration))) : null;
    }
    modes.setMode('exploration', 'clave-7');
    po?.disconnect();
    return out;
  }, c);
}

// ---- laboratorio, parte A: «Comprobar» (experimento de predicción) -------------------------------------------------
// Antes de llamar: el cambio (preset) ya está elegido en el <select> real; aquí se elige la predicción (radio real) y se pulsa «Comprobar».
async function checkIteration(page, predict) {
  return page.evaluate(async (predict) => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const R = (x) => Math.round(x * 10) / 10;
    const $ = (id) => document.querySelector(`[data-testid="${id}"]`);
    let lt = []; let po = null; let ltOk = false;
    try { po = new PerformanceObserver((l) => { lt.push(...l.getEntries()); }); po.observe({ entryTypes: ['longtask'] }); ltOk = (PerformanceObserver.supportedEntryTypes ?? []).includes('longtask'); } catch { po = null; }
    const radio = $(`lab-predict-${predict}`); const btn = $('lab-check');
    if (!radio || !btn) throw new Error('no se montó el experimento (lab-predict / lab-check)');
    radio.click(); await frame(); await sleep(20);
    if ($('lab-outcome')) throw new Error('el resultado anterior sigue visible tras cambiar la predicción');
    lt = [];
    const t0 = performance.now();
    btn.click();
    const sync = performance.now() - t0;
    let tDom = $('lab-outcome') ? performance.now() : null;
    while (tDom === null) { await sleep(2); if ($('lab-outcome')) tDom = performance.now(); if (performance.now() - t0 > 60000) throw new Error('timeout esperando lab-outcome'); }
    await frame();
    const tShown = performance.now();
    await sleep(40);
    const o = $('lab-outcome');
    const d = lt.map((e) => e.duration);
    po?.disconnect();
    return {
      clic_sync_ms: R(sync), resultado_en_dom_ms: R(tDom - t0), total_hasta_pintado_ms: R(tShown - t0),
      lt_max_ms: ltOk ? R(Math.max(0, ...d)) : null, lt_n: ltOk ? d.length : null,
      evaluable: o?.getAttribute('data-prediction') === 'not-evaluable' ? 0 : 1, rechazado: o?.getAttribute('data-prediction') === 'not-evaluable' ? 1 : 0,
      prediccion_correcta: o?.getAttribute('data-prediction') === 'correct' ? 1 : o?.getAttribute('data-prediction') === 'incorrect' ? 0 : -1,
      coincide_con_oraculo: /coinciden/.test(o?.textContent ?? '') ? 1 : /divergen/.test(o?.textContent ?? '') ? 0 : -1,
    };
  }, predict);
}

// ---- laboratorio, parte B: enviar el diagnóstico de un caso ------------------------------------------------------------
async function diagnosisIteration(page) {
  return page.evaluate(async () => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const R = (x) => Math.round(x * 10) / 10;
    const $ = (id) => document.querySelector(`[data-testid="${id}"]`);
    let lt = []; let po = null; let ltOk = false;
    try { po = new PerformanceObserver((l) => { lt.push(...l.getEntries()); }); po.observe({ entryTypes: ['longtask'] }); ltOk = (PerformanceObserver.supportedEntryTypes ?? []).includes('longtask'); } catch { po = null; }
    const choice = $('lab-choice-9'); const submit = $('lab-submit');
    if (!choice || !submit) throw new Error('no se montó el diagnóstico (lab-choice-9 / lab-submit)');
    if (!choice.checked) choice.click();
    await frame(); await sleep(20);
    lt = [];
    const t0 = performance.now();
    submit.click();
    let tDom = $('lab-result') ? performance.now() : null;
    while (tDom === null) { await sleep(2); if ($('lab-result')) tDom = performance.now(); if (performance.now() - t0 > 60000) throw new Error('timeout esperando lab-result'); }
    await frame();
    const tShown = performance.now();
    await sleep(40);
    const d = lt.map((e) => e.duration);
    po?.disconnect();
    return { resultado_en_dom_ms: R(tDom - t0), total_hasta_pintado_ms: R(tShown - t0), lt_max_ms: ltOk ? R(Math.max(0, ...d)) : null, dom: document.getElementsByTagName('*').length };
  });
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
    await page.waitForFunction(() => Boolean(window.__dvl_dl));
    await page.locator(READY).waitFor();
    return { ctx, page };
  };
  try {
    {
      const { ctx, page } = await newPage('capacidades', { width: 1920, height: 1080 });
      const cap = await page.evaluate(() => ({ memory: Boolean(performance.memory), longtask: (PerformanceObserver.supportedEntryTypes ?? []).includes('longtask'), gc: typeof globalThis.gc === 'function', capitulos: [...document.querySelectorAll('#chapter-select option')].length }));
      await ctx.close();
      if (!cap.longtask) notas.push('sin PerformanceObserver de longtask: lt_* quedan en null (no es «sin tareas largas»)');
      if (!cap.memory) notas.push('sin performance.memory');
      resultados[name] = { version, capacidades: cap, notas };
    }

    // ---- laboratorio (cap. 16): una página nueva por repetición; el primer cargue es el calentamiento
    {
      const frio = {}; const memo = {}; const primerClic = []; const envio = []; const warmFrio = [];
      for (const p of PRESETS) { frio[p] = []; memo[p] = []; }
      for (let rep = 0; rep < WARMUP + REPS; rep++) {
        const { ctx, page } = await newPage(`lab rep ${rep}`, { width: 1920, height: 1080 });
        try {
          await page.evaluate(() => { const { store, modes } = window.__dvl_dl; modes.setMode('exploration'); store.getState().set({ teacher: false, sideTab: 'explain', showSide: true }); store.getState().setChapter(15); });
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
          await page.evaluate(() => window.__dvl_dl.store.getState().setChapter(16));
          await page.locator('[data-testid="lab-experiment"]').waitFor();
          await page.waitForTimeout(100);
          // (a) en frío: primera pulsación de cada combinación (cambio × predicción) en esta página.
          let first = true;
          for (const preset of PRESETS) {
            await page.selectOption('[data-testid="lab-preset"]', preset);
            for (const pr of PREDICTIONS) {
              const r = await checkIteration(page, pr);
              if (first) { if (rep >= WARMUP) primerClic.push(r); first = false; }
              (rep < WARMUP ? warmFrio : frio[preset]).push(r);
            }
          }
          // (b) memorizado: las mismas combinaciones otra vez.
          for (const preset of PRESETS) {
            await page.selectOption('[data-testid="lab-preset"]', preset);
            for (const pr of PREDICTIONS) { const r = await checkIteration(page, pr); if (rep >= WARMUP) memo[preset].push(r); }
          }
          // (c) diagnóstico: un envío por caso (variante) del capítulo 16.
          const variants = await page.locator('#variant-select option').evaluateAll((os) => os.map((o) => o.value));
          for (const v of variants) {
            await page.selectOption('#variant-select', v);
            await page.locator('[data-testid="lab-choice-9"]').waitFor();
            await page.waitForTimeout(30);
            const r = await diagnosisIteration(page);
            if (rep >= WARMUP) envio.push(r);
          }
          if (rep === 0) resultados[name].casos_diagnostico = variants.length;
        } catch (e) { errors.push(`${name} laboratorio rep ${rep}: ${e}`); }
        await ctx.close();
      }
      const sum = (rs) => (rs.length ? summarize(rs) : null);
      resultados[name].laboratorio = {
        parametros_efectivos: 'LAB_DEFAULTS de domain/lab.ts: 40 filas de origen, 1 época (la interfaz no permite cambiarlos)',
        repeticiones: REPS, calentamiento: WARMUP,
        comprobar_en_frio: Object.fromEntries(PRESETS.map((p) => [p, { muestras: frio[p].length, resumen: sum(frio[p]) }])),
        comprobar_primer_clic_de_la_pagina: { muestras: primerClic.length, resumen: sum(primerClic) },
        comprobar_memorizado: Object.fromEntries(PRESETS.map((p) => [p, { muestras: memo[p].length, resumen: sum(memo[p]) }])),
        enviar_diagnostico: { muestras: envio.length, resumen: sum(envio) },
        crudos: { frio, memorizado: memo, primer_clic: primerClic, envio },
        calentamiento_crudos: warmFrio,
      };
      const f = resultados[name].laboratorio;
      for (const p of PRESETS) { const s = f.comprobar_en_frio[p].resumen; const m = f.comprobar_memorizado[p].resumen; if (s) console.log(`${name} lab «comprobar» ${p.padEnd(13)} frío ${s.total_hasta_pintado_ms.mediana}/${s.total_hasta_pintado_ms.p95} ms (med/p95, n=${s.total_hasta_pintado_ms.n}) | memorizado ${m?.total_hasta_pintado_ms.mediana}/${m?.total_hasta_pintado_ms.p95} | rechazado ${s.rechazado.max} | lt max ${s.lt_max_ms?.max ?? 'n/d'}`); }
      const e = f.enviar_diagnostico.resumen; if (e) console.log(`${name} lab «enviar diagnóstico» ${e.total_hasta_pintado_ms.mediana}/${e.total_hasta_pintado_ms.p95} ms (n=${e.total_hasta_pintado_ms.n})`);
    }

    // ---- capítulos y modos
    for (const [vp, chs] of [[{ width: 1920, height: 1080 }, CHAPTERS], [{ width: 1280, height: 720 }, CHAPTERS_SMALL]]) {
      const key = `capitulos_${vp.width}x${vp.height}`;
      const chapters = [];
      const { ctx, page } = await newPage(`capítulos ${vp.width}x${vp.height}`, vp);
      for (const c of chs) {
        const warm = []; const runs = []; let error = null;
        try {
          for (let i = 0; i < WARMUP + REPS; i++) { const r = await chapterIteration(page, c, STEPS); (i < WARMUP ? warm : runs).push(r); }
        } catch (e) { error = String(e); errors.push(`${name} ${vp.width}x${vp.height} capítulo ${c}: ${e}`); }
        if (runs.length === 0) { chapters.push({ capitulo: c, error: error ?? 'sin mediciones' }); continue; }
        const resumen = summarize(runs);
        chapters.push({ capitulo: c, repeticiones: REPS, calentamiento: WARMUP, resumen, crudos: runs, calentamiento_crudos: warm });
        const g = (k) => resumen[k]?.mediana;
        console.log(`${name} ${vp.width}x${vp.height} cap ${String(c).padStart(2)} cambiar ${g('cambiar_capitulo_pintado_ms')} | variante ${g('cambiar_variante_pintado_ms') ?? 'n/a'} | mitad ${g('saltar_a_mitad_pintado_ms')} | final ${g('saltar_al_final_pintado_ms')} | paso p95 ${g('paso_p95_ms')} (max ${resumen.paso_max_ms.max}) | pasos ${g('pasos')} | lt max ${Math.max(0, ...['cambiar_capitulo', 'cambiar_variante', 'saltar_a_mitad', 'saltar_al_final', 'paso'].map((k) => resumen[`${k}_lt_max_ms`]?.max ?? 0))} ms`);
      }
      if (vp.width === 1920) {
        const modos = [];
        for (const c of MODE_CHAPTERS) {
          const warm = []; const runs = []; let error = null;
          try { for (let i = 0; i < WARMUP + REPS; i++) { const r = await modeIteration(page, c); (i < WARMUP ? warm : runs).push(r); } } catch (e) { error = String(e); errors.push(`${name} modos capítulo ${c}: ${e}`); }
          if (runs.length === 0) { modos.push({ capitulo: c, error: error ?? 'sin mediciones' }); continue; }
          const resumen = summarize(runs);
          modos.push({ capitulo: c, repeticiones: REPS, calentamiento: WARMUP, resumen, crudos: runs, calentamiento_crudos: warm });
          console.log(`${name} modos cap ${String(c).padStart(2)} presentación ${resumen.modo_presentacion_pintado_ms.mediana} | evaluación ${resumen.modo_evaluacion_pintado_ms.mediana} (aceptado ${resumen.modo_evaluacion_aceptado.min}) | exploración ${resumen.modo_exploracion_pintado_ms.mediana} (aceptado ${resumen.modo_exploracion_aceptado.min})`);
        }
        resultados[name].modos = modos;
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
  // Paquete: chunks JS que contienen el módulo data-lineage (cadenas distintivas del laboratorio y de la vista de linaje).
  let paquete = null;
  if (built && existsSync(`${OUT_DIR}/assets`)) {
    const marks = ['lab-experiment', 'lab-diagnosis'];
    const all = readdirSync(`${OUT_DIR}/assets`).filter((f) => f.endsWith('.js')).map((f) => { const buf = readFileSync(`${OUT_DIR}/assets/${f}`); const txt = buf.toString('utf8'); return { archivo: f, bytes: buf.length, gzip_bytes: gzipSync(buf).length, contiene_modulo_dl: marks.every((m) => txt.includes(m)) }; });
    paquete = { chunks_con_modulo_dl: all.filter((a) => a.contiene_modulo_dl), total_js_bytes: all.reduce((a, b) => a + b.bytes, 0), total_js_gzip_bytes: all.reduce((a, b) => a + b.gzip_bytes, 0), n_chunks_js: all.length, cadenas_distintivas: marks };
  }
  const dirty = sh('git status --porcelain');
  mkdirSync('bench-results', { recursive: true });
  writeFileSync(`bench-results/${label}.json`, JSON.stringify({
    entorno: {
      fecha: new Date().toISOString(), url: URL, compilacion: 'producción con gancho (VITE_DVL_BENCH=1), directorio temporal',
      commit: sh('git rev-parse HEAD'), arbol_con_cambios: dirty === null ? null : dirty.length > 0,
      viewport: '1920x1080 (laboratorio, modos y 16 capítulos) y 1280x720 (muestra de capítulos)',
      equipo: { cpu: cpus()[0]?.model, hilos: cpus().length, memoria_gb: Math.round((totalmem() / 2 ** 30) * 10) / 10, so: `${platform()} ${release()}`, node: process.version },
      metodo: {
        navegadores: BROWSERS, indicadores: LAUNCH_ARGS, calentamiento: WARMUP, repeticiones: REPS, capitulos: CHAPTERS, capitulos_1280x720: CHAPTERS_SMALL, capitulos_modos: MODE_CHAPTERS, pasos_consecutivos: STEPS,
        laboratorio: 'La interfaz no expone filas de origen ni versiones (LAB_DEFAULTS: 40 filas, 1 época). Se mide «Comprobar» en frío (primera vez por combinación cambio×predicción en la página) y memorizado, y el envío del diagnóstico en los casos del capítulo 16. Una página nueva por repetición.',
        capacidad_por_volumen: { oficial_marcador: 1000, experimental: 10000, nota: 'solo medible en el dominio (Node); véase docs/benchmarks.md, sección Data Lineage. LAB_WARN_MS = 1000 y LAB_REJECT_MS = 3000 no intervienen en la interfaz.' },
        estadistica: 'mediana, p95 y extremos sobre las muestras (n pequeño: p95 solo indicativo)',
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
