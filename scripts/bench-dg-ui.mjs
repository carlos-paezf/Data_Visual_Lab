// Benchmark de la INTERFAZ del simulador data-governance (capítulos, modos y lote sintético del laboratorio, cap. 16) sobre una compilación de producción con gancho.
// Uso:  node scripts/bench-dg-ui.mjs [etiqueta]            (etiqueta por defecto: dg-ui-produccion)
// Autónomo: compila con VITE_DVL_BENCH=1 en un directorio temporal (nunca en dist), sirve con `vite preview` en un puerto libre y borra el
// directorio al terminar. Con BENCH_URL usa un servidor ya activo y no compila.
// Variables: BENCH_REPS=3, BENCH_CHAPTERS="1,…,16", BENCH_STEPS=30, BENCH_BROWSERS="chromium,webkit", BENCH_KEEP=1,
//            BENCH_LAB_SIZES="50x100,100x150,100x300,150x300,200x500,300x500" (titulares x solicitudes del lote; opcional tercer factor = reglas, por omisión 24, y sufijo «d» = control de diferenciación: p. ej. 200x300x50d).
// Mide el tiempo REAL de la aplicación (performance.now). «…_pintado» incluye dos requestAnimationFrame: su suelo es ≈ 33 ms a 60 Hz.
// Gancho: window.__dvl_dg ({store, playback, modes}); solo existe en DEV o con VITE_DVL_BENCH=1.
// Lote del laboratorio: se rellenan los campos reales del formulario y se pulsa «Ejecutar lote». Se registra el tiempo hasta el pintado, el
// tiempo del motor y del oráculo que informa la propia interfaz y el costo estimado. Si el estimador rechaza el lote, el botón queda
// deshabilitado y se anota como «rechazado» (no como error). Estas cifras fijan la capacidad que ofrece el formulario (LAB_UI_CAPACITY).
import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { cpus, totalmem, platform, release } from 'node:os';
import { resolve } from 'node:path';
import { chromium, webkit } from '@playwright/test';

const label = process.argv[2] ?? 'dg-ui-produccion';
const list = (v, d) => (v ?? d).split(',').map((s) => s.trim()).filter(Boolean).map(Number);
const CHAPTERS = list(process.env.BENCH_CHAPTERS, '1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16');
// Cada tamaño es [titulares, solicitudes, reglas, diferenciación]: 200x300x50d; sin tercer factor son 24 reglas y sin diferenciación.
const DEFAULT_SIZES = '50x100,100x300,100x500,200x300,200x500,300x250,400x150,200x300x50,400x150x50,200x300x24d,200x300x50d,100x500x24d,300x300';
const SIZES = (process.env.BENCH_LAB_SIZES ?? DEFAULT_SIZES).split(',').map((s) => {
  const m = /^(\d+)x(\d+)(?:x(\d+))?(d)?$/.exec(s.trim());
  if (!m) throw new Error(`tamaño de lote no válido: ${s} (use SxR, SxRxU o SxRxUd)`);
  return [Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : 24, Boolean(m[4])];
});
const sizeLabel = ([s, r, u, d]) => `${s}x${r}x${u}${d ? 'd' : ''}`;
const STEPS = Number(process.env.BENCH_STEPS ?? 30);
const REPS = Number(process.env.BENCH_REPS ?? 3);
const BROWSERS = (process.env.BENCH_BROWSERS ?? 'chromium,webkit').split(',').map((s) => s.trim()).filter(Boolean);
const WARMUP = 1;
const OUT_DIR = 'dist-bench-dg-tmp';
const MODULE = 'data-governance';
const READY = '.app[data-module="data-governance"][data-ready="true"]';
const LAUNCHERS = { chromium, webkit };

const freePort = () => new Promise((res, rej) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); s.on('error', rej); });
const vite = resolve('node_modules/vite/bin/vite.js');
const round = (x) => (x === null || x === undefined ? null : Math.round(x * 10) / 10);
function stats(values) {
  const v = values.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const q = (p) => v[Math.min(v.length - 1, Math.max(0, Math.ceil(p * v.length) - 1))];
  const med = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  return { n: v.length, mediana: round(med), p95: round(q(0.95)), min: round(v[0]), max: round(v[v.length - 1]) };
}
const summarize = (runs) => Object.fromEntries([...new Set(runs.flatMap((r) => Object.keys(r)))].filter((k) => runs.some((r) => typeof r[k] === 'number')).map((k) => [k, stats(runs.map((r) => r[k]))]));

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

async function chapterIteration(page, c, nSteps) {
  return page.evaluate(async ({ c, nSteps }) => {
    const { store, playback, modes } = window.__dvl_dg;
    const s = () => store.getState();
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const R = (x) => Math.round(x * 10) / 10;
    const out = {};
    const timed = async (name, fn) => { const t = performance.now(); fn(); const sync = performance.now() - t; await frame(); out[`${name}_pintado_ms`] = R(performance.now() - t); out[`${name}_sync_ms`] = R(sync); await sleep(30); };
    modes.setMode('exploration');
    s().setChapter(c === 1 ? 2 : 1); await frame(); await sleep(30);
    let ok = true;
    await timed('cambiar_capitulo', () => { ok = s().setChapter(c); });
    if (ok === false) throw new Error(`el capítulo ${c} no está disponible`);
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
    playback.seek(0); await frame(); await sleep(20);
    const steps = []; const n = Math.min(nSteps, max);
    for (let i = 0; i < n; i++) { const t = performance.now(); playback.step(1); await frame(); steps.push(performance.now() - t); }
    steps.sort((a, b) => a - b);
    out.paso_n = n; out.paso_mediana_ms = R(steps[Math.floor(steps.length / 2)] ?? 0); out.paso_max_ms = R(steps[steps.length - 1] ?? 0);
    return out;
  }, { c, nSteps });
}

async function modeIteration(page, c) {
  return page.evaluate(async (c) => {
    const { store, modes } = window.__dvl_dg;
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const R = (x) => Math.round(x * 10) / 10;
    const out = {};
    modes.setMode('exploration');
    store.getState().setChapter(c === 1 ? 2 : 1); await frame();
    store.getState().setChapter(c); await frame(); await sleep(30);
    for (const [name, mode, code] of [['presentacion', 'presentation'], ['evaluacion', 'evaluation', 'clave-7'], ['exploracion', 'exploration', 'clave-7']]) {
      const t = performance.now(); const ok = modes.setMode(mode, code); await frame();
      out[`modo_${name}_aceptado`] = ok ? 1 : 0; out[`modo_${name}_pintado_ms`] = R(performance.now() - t); await sleep(30);
    }
    modes.setMode('exploration', 'clave-7');
    return out;
  }, c);
}

let seedCounter = 0;
// Lote del laboratorio: rellena titulares, solicitudes, reglas y diferenciación y pulsa «Ejecutar lote».
async function batchIteration(page, [subjects, requests, rules, differencing]) {
  const setNum = async (id, v) => { await page.locator(`[data-testid="${id}"]`).fill(String(v)); };
  await setNum('lab-dataSubjects', subjects); await setNum('lab-requests', requests); await setNum('lab-rules', rules);
  await page.locator('[data-testid="lab-differencing"]').setChecked(differencing);
  await setNum('lab-seed', 1000 + (seedCounter += 1)); // una semilla nueva por repetición: sin aciertos de memoria y el resultado anterior se descarta
  const btn = page.locator('[data-testid="lab-batch-run"]');
  const level = await page.locator('[data-testid="lab-cost"]').getAttribute('data-level');
  const estimate = await page.locator('[data-testid="lab-cost"]').innerText();
  if (await btn.isDisabled()) return { rechazado: 1, nivel: level, estimado_texto: estimate };
  return page.evaluate(async () => {
    const $ = (id) => document.querySelector(`[data-testid="${id}"]`);
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const R = (x) => Math.round(x * 10) / 10;
    const t0 = performance.now();
    $('lab-batch-run').click();
    while (!document.querySelector('[data-testid="lab-timing"]')) { await sleep(5); if (performance.now() - t0 > 120000) throw new Error('timeout esperando el lote'); }
    await frame();
    const total = performance.now() - t0;
    const txt = $('lab-timing').textContent ?? '';
    const m = /motor (\d+) ms, oráculo (\d+) ms \(estimado (\d+) ms\)/.exec(txt);
    return { rechazado: 0, total_hasta_pintado_ms: R(total), motor_ms: m ? Number(m[1]) : null, oraculo_ms: m ? Number(m[2]) : null, estimado_ms: m ? Number(m[3]) : null, diferencias: Number($('lab-batch-contrast')?.getAttribute('data-diff') ?? -1) };
  });
}

const errors = []; const warnings = [];
const resultados = {};

async function runBrowser(name) {
  const browser = await LAUNCHERS[name].launch({ args: name === 'chromium' ? ['--enable-precise-memory-info'] : [] });
  resultados[name] = { version: browser.version() };
  const newPage = async (tag, viewport) => {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${name} ${tag}: ${e}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name} ${tag}: ${m.text()}`); else if (m.type() === 'warning') warnings.push(`${name} ${tag}: ${m.text()}`); });
    await page.goto(`${URL}#/sim/${MODULE}`);
    await page.waitForFunction(() => Boolean(window.__dvl_dg));
    await page.locator(READY).waitFor();
    return { ctx, page };
  };
  try {
    // ---- lote del laboratorio
    {
      const { ctx, page } = await newPage('lote', { width: 1920, height: 1080 });
      await page.evaluate(() => { const { store, modes } = window.__dvl_dg; modes.setMode('exploration'); store.getState().setChapter(16); });
      await page.locator('[data-testid="lab-view"]').waitFor();
      await page.locator('[data-testid="lab-tab-lote"]').click();
      await page.locator('[data-testid="lab-batch"]').waitFor();
      const filas = [];
      for (const size of SIZES) {
        const runs = [];
        let rechazado = null;
        for (let rep = 0; rep < (rechazado ? 1 : WARMUP + REPS); rep++) {
          try {
            const r = await batchIteration(page, size);
            if (r.rechazado) { rechazado = r; break; }
            if (rep >= WARMUP) runs.push(r);
          } catch (e) { errors.push(`${name} lote ${size.join('x')}: ${e}`); break; }
        }
        const fila = { titulares: size[0], solicitudes: size[1], reglas: size[2], diferenciacion: size[3], rechazado: rechazado !== null, resumen: runs.length ? summarize(runs) : null, rechazo: rechazado };
        filas.push(fila);
        const s = fila.resumen;
        console.log(`${name} lote ${String(size[0]).padStart(4)} titulares x ${String(size[1]).padStart(4)} solicitudes, ${size[2]} reglas${size[3] ? ", diferenciación" : ""}: ${rechazado ? `rechazado por el estimador (${rechazado.nivel})` : s ? `hasta pintado ${s.total_hasta_pintado_ms.mediana} ms (p95 ${s.total_hasta_pintado_ms.p95}) | motor ${s.motor_ms.mediana} | oráculo ${s.oraculo_ms.mediana} | estimado ${s.estimado_ms.mediana} | dif. ${s.diferencias.max}` : 'sin datos'}`);
      }
      resultados[name].lote_laboratorio = filas;
      await ctx.close();
    }
    // ---- capítulos y modos
    {
      const chapters = []; const modos = [];
      const { ctx, page } = await newPage('capítulos', { width: 1920, height: 1080 });
      const available = await page.evaluate(() => [...document.querySelectorAll('#chapter-select option')].map((o) => Number(o.value)));
      for (const c of CHAPTERS.filter((x) => available.includes(x))) {
        const runs = []; let error = null;
        try { for (let i = 0; i < WARMUP + REPS; i++) { const r = await chapterIteration(page, c, STEPS); if (i >= WARMUP) runs.push(r); } } catch (e) { error = String(e); errors.push(`${name} capítulo ${c}: ${e}`); }
        if (runs.length === 0) { chapters.push({ capitulo: c, error: error ?? 'sin mediciones' }); continue; }
        const resumen = summarize(runs);
        chapters.push({ capitulo: c, resumen, crudos: runs });
        console.log(`${name} cap ${String(c).padStart(2)} cambiar ${resumen.cambiar_capitulo_pintado_ms.mediana} | variante ${resumen.cambiar_variante_pintado_ms?.mediana ?? 'n/a'} | final ${resumen.saltar_al_final_pintado_ms.mediana} | paso mediana ${resumen.paso_mediana_ms.mediana} (max ${resumen.paso_max_ms.max})`);
      }
      for (const c of [1, 16].filter((x) => available.includes(x))) {
        const runs = [];
        try { for (let i = 0; i < WARMUP + REPS; i++) { const r = await modeIteration(page, c); if (i >= WARMUP) runs.push(r); } } catch (e) { errors.push(`${name} modos capítulo ${c}: ${e}`); }
        if (runs.length) { modos.push({ capitulo: c, resumen: summarize(runs) }); }
      }
      resultados[name].capitulos = chapters; resultados[name].modos = modos;
      await ctx.close();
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
  mkdirSync('bench-results', { recursive: true });
  writeFileSync(`bench-results/${label}.json`, JSON.stringify({
    entorno: {
      fecha: new Date().toISOString(), url: URL, compilacion: 'producción con gancho (VITE_DVL_BENCH=1), directorio temporal', viewport: '1920x1080',
      equipo: { cpu: cpus()[0]?.model, hilos: cpus().length, memoria_gb: Math.round((totalmem() / 2 ** 30) * 10) / 10, so: `${platform()} ${release()}`, node: process.version },
      metodo: { navegadores: BROWSERS, calentamiento: WARMUP, repeticiones: REPS, capitulos: CHAPTERS, tamanos_lote: SIZES.map(sizeLabel), nota: 'La interfaz del laboratorio solo ofrece lotes que el estimador acepta; los tamaños oficial y experimental se miden en Node (bench/dg-engine.bench.ts).' },
    },
    navegadores: resultados, errores_consola: errors, advertencias_consola: warnings,
  }, null, 2));
  console.log('errores de consola:', errors.length, errors.slice(0, 5));
  cleanup();
}
