// Benchmark de la INTERFAZ de Medallion (laboratorio, capítulo 16) en navegador, sobre una compilación de producción con gancho.
// Uso:  node scripts/bench-med-ui.mjs [etiqueta]            (etiqueta por defecto: med-ui-produccion)
// Requiere el servidor (BENCH_URL; por defecto http://localhost:4177/):
//   VITE_DVL_BENCH=1 npx vite build --outDir dist-bench && npx vite preview --outDir dist-bench --port 4177
// Variables: BENCH_SIZES="100,500" (subconjunto), BENCH_REPS=3 (fuerza las repeticiones; solo para pruebas del script).
// Mide el tiempo REAL de la aplicación (performance.now), nunca el tiempo simulado del pipeline que muestre la interfaz.
// «…_pintado» incluye dos requestAnimationFrame de espera: su suelo es ≈ 33 ms a 60 Hz.
// Cada punto (tamaño × perfil) usa una página nueva; se descartan WARMUP iteraciones y luego se miden REPS.
import { execSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { cpus, totalmem, platform, release } from 'node:os';
import { gzipSync } from 'node:zlib';
import { chromium } from '@playwright/test';

const label = process.argv[2] ?? 'med-ui-produccion';
const URL = process.env.BENCH_URL ?? 'http://localhost:4177/';
const WARMUP = 2;
const SIZES = (process.env.BENCH_SIZES ?? '100,500,2000,5000,10000').split(',').map(Number);
// Repeticiones por tamaño: baratas -> 20 (p95 por rango más próximo con n≥20); caras -> 7 (p95 solo indicativo).
const REPS_BY_SIZE = { 100: 20, 500: 20, 2000: 10, 5000: 7, 10000: 7 };
const repsOf = (n) => (process.env.BENCH_REPS ? Number(process.env.BENCH_REPS) : REPS_BY_SIZE[n] ?? 7);
// Parámetros reales del laboratorio (claves de LAB_PARAMS): el resto queda en LAB_DEFAULTS.
const PROFILES = {
  'un lote, merge': { batches: 1, writeMode: 'merge' },
  'cuatro lotes, append': { batches: 4, writeMode: 'append' },
};

const sh = (c) => { try { return execSync(c, { encoding: 'utf8' }).trim(); } catch { return null; } };
const commit = sh('git rev-parse HEAD');
const dirty = sh('git status --short');
const dirtyFiles = dirty ? dirty.split('\n').length : 0;

// ---- estadística ---------------------------------------------------------------------------------------------
const round = (x) => (x === null || x === undefined ? null : Math.round(x * 10) / 10);
function stats(values) {
  const v = values.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const q = (p) => v[Math.min(v.length - 1, Math.max(0, Math.ceil(p * v.length) - 1))];
  const med = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  return { n: v.length, mediana: round(med), p95: round(q(0.95)), p95_robusto: v.length >= 20, min: round(v[0]), max: round(v[v.length - 1]) };
}

// ---- una iteración, dentro de la página --------------------------------------------------------------------------
async function iteration(page, n, params) {
  return page.evaluate(async ({ n, params }) => {
    const med = window.__dvl_med; const lab = window.__dvl_lab.store;
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const R = (x) => Math.round(x * 10) / 10;
    const $ = (id) => document.querySelector(`[data-testid="${id}"]`);
    const nodes = () => document.getElementsByTagName('*').length;
    const out = {};
    
    // El navegador entrega las entradas de longtask con retraso: se acumulan por callback y cada fase espera 40 ms antes de leerlas.
    let lt = [];
    const po = new PerformanceObserver((l) => { lt.push(...l.getEntries()); });
    po.observe({ entryTypes: ['longtask'] });
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const phase = async (name) => {
      await sleep(40);
      const d = lt.map((e) => e.duration); lt = [];
      out[`lt_${name}_n`] = d.length; out[`lt_${name}_max_ms`] = R(Math.max(0, ...d));
    };
    const timed = async (name, fn) => {
      lt = [];
      const t = performance.now(); await fn(); const sync = performance.now() - t; await frame();
      out[`${name}_pintado_ms`] = R(performance.now() - t); out[`${name}_sync_ms`] = R(sync);
      await phase(name);
    };
    const waitFor = (cond, ms = 180000) => new Promise((resolve, reject) => {
      if (cond()) return resolve();
      const mo = new MutationObserver(() => { if (cond()) { mo.disconnect(); clearTimeout(to); resolve(); } });
      const to = setTimeout(() => { mo.disconnect(); reject(new Error('timeout esperando resultado')); }, ms);
      mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    });

    // Estado inicial: laboratorio vacío, modo exploración, panel lateral «Explicación», sin cajón docente.
    lab.getState().reset();
    med.modes.setMode('exploration');
    med.store.getState().set({ teacher: false, sideTab: 'explain', showSide: true, showMetrics: true });
    if (med.store.getState().chapterId !== 16) med.store.getState().setChapter(16);
    await frame();
    if (!$('lab-view')) throw new Error('no se montó la vista del laboratorio');
    await new Promise((r) => setTimeout(r, 50));
    globalThis.gc?.(); await new Promise((r) => setTimeout(r, 20)); globalThis.gc?.();
    const heap0 = performance.memory ? performance.memory.usedJSHeapSize : null;
    out.dom_inicial = nodes();

    // 1. Parámetros (lote de cambios del estado) y un cambio por el DOM (escritura en un campo numérico).
    await timed('parametros', () => { for (const [k, v] of Object.entries({ records: n, ...params })) lab.getState().setParam(k, v); });
    out.registros_aceptados = lab.getState().draft.records;
    await timed('cambio_parametro_dom', () => {
      const el = $('lab-param-seed');
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      set.call(el, '7'); el.dispatchEvent(new Event('input', { bubbles: true }));
    });

    // 2. Hipótesis (valores válidos cualesquiera: no se evalúa el acierto, solo el rendimiento).
    await timed('registrar', () => { lab.getState().registerHypothesis({ accepted: 1, total: null, gate: 'authorized' }); });

    // 3. Ejecución. motor_ms: del clic a que el motor deja su resultado en el store (incluye el cede de hilo de setTimeout 0).
    lt = [];
    let tEng = null;
    const unsub = lab.subscribe((s) => { if (s.execution && tEng === null) tEng = performance.now(); });
    const t0 = performance.now();
    // Latencia percibida del clic: instante del primer fotograma tras él (con el hilo bloqueado, llega al terminar el cálculo).
    let first = null; requestAnimationFrame(() => { first = performance.now() - t0; });
    $('lab-run').click();
    const syncClick = performance.now() - t0;
    await waitFor(() => $('lab-status')?.textContent === 'Experimento ejecutado' && $('lab-silver-accepted') !== null);
    const tDom = performance.now();
    await frame();
    const tShown = performance.now();
    unsub();
    out.ejecutar_clic_sync_ms = R(syncClick);
    out.ejecutar_primer_pintado_ms = R(first ?? performance.now() - t0);
    out.motor_ms = R((tEng ?? tDom) - t0);
    out.render_resultado_ms = R(tShown - (tEng ?? tDom));
    out.resultado_en_pantalla_ms = R(tShown - t0);
    await phase('ejecutar');
    out.referencia_coincide = ($('lab-reference')?.textContent ?? '').includes('coinciden');

    // 4. Memoria y DOM con el resultado visible.
    out.dom_resultado = nodes();
    out.filas_tr = document.getElementsByTagName('tr').length;
    globalThis.gc?.(); await new Promise((r) => setTimeout(r, 20)); globalThis.gc?.();
    out.heap_mb = performance.memory ? R(performance.memory.usedJSHeapSize / 1048576) : null;
    out.heap_delta_mb = performance.memory && heap0 !== null ? R((performance.memory.usedJSHeapSize - heap0) / 1048576) : null;

    // 5. Inspectores (panel lateral y cajón docente): clic y siguiente pintado.
    for (const tab of ['code', 'record', 'history', 'explain']) await timed(`inspector_${tab}`, () => { $(`side-${tab}`)?.click(); });
    await timed('cajon_docente_abrir', () => { med.store.getState().set({ teacher: true }); });
    await timed('cajon_docente_cerrar', () => { med.store.getState().set({ teacher: false }); });

    // 6. Comparar estrategias (vuelve a ejecutar el motor dos veces).
    lt = [];
    const c0 = performance.now();
    let cFirst = null; requestAnimationFrame(() => { cFirst = performance.now() - c0; });
    $('lab-compare').click();
    await waitFor(() => $('lab-strategy-table') !== null);
    await frame();
    out.comparar_estrategias_ms = R(performance.now() - c0);
    out.comparar_primer_pintado_ms = R(cFirst ?? performance.now() - c0);
    await phase('comparar');

    // 7. Desplazamiento de la zona con más filas (tr + li) entre las desplazables.
    let best = null; let bestRows = -1;
    for (const el of document.querySelectorAll('*')) {
      const oy = getComputedStyle(el).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 20) {
        const rows = el.querySelectorAll('tr, li').length;
        if (rows > bestRows) { bestRows = rows; best = el; }
      }
    }
    out.zona_scroll_filas = bestRows; out.zona_scroll_alto = best ? best.scrollHeight : null;
    if (best) {
      lt = [];
      const max = best.scrollHeight - best.clientHeight; const steps = 12; const frames = [];
      for (let i = 1; i <= steps; i++) { const t = performance.now(); best.scrollTop = (max * i) / steps; await frame(); frames.push(performance.now() - t); }
      for (let i = steps - 1; i >= 0; i--) { const t = performance.now(); best.scrollTop = (max * i) / steps; await frame(); frames.push(performance.now() - t); }
      frames.sort((a, b) => a - b);
      out.scroll_mediana_ms = R(frames[Math.floor(frames.length / 2)]); out.scroll_max_ms = R(frames[frames.length - 1]);
      await phase('scroll');
    }

    // 8. Nuevo experimento: limpiar los resultados.
    await timed('nuevo_experimento', () => { $('lab-reset').click(); });
    po.disconnect();
    return out;
  }, { n, params });
}

// ---- ejecución ---------------------------------------------------------------------------------------------------
const browser = await chromium.launch({ args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const browserVersion = browser.version();
const errors = [];
const results = [];

for (const n of SIZES) {
  for (const [profile, params] of Object.entries(PROFILES)) {
    const reps = repsOf(n);
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${n}/${profile}: ${e}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${n}/${profile}: ${m.text()}`); });
    await page.goto(`${URL}#/sim/medallion`);
    await page.waitForFunction(() => Boolean(window.__dvl_med && window.__dvl_lab));
    await page.locator('.app[data-module="medallion"][data-ready="true"]').waitFor();
    const warm = []; const runs = [];
    for (let i = 0; i < WARMUP + reps; i++) {
      const r = await iteration(page, n, params);
      (i < WARMUP ? warm : runs).push(r);
    }
    await ctx.close();
    const keys = Object.keys(runs[0]).filter((k) => typeof runs[0][k] === 'number');
    const resumen = Object.fromEntries(keys.map((k) => [k, stats(runs.map((r) => r[k]))]));
    results.push({ registros: n, perfil: profile, parametros: params, repeticiones: reps, calentamiento: WARMUP, resumen, crudos: runs, calentamiento_crudos: warm });
    const g = (k) => resumen[k]?.mediana;
    console.log(`${String(n).padStart(6)} ${profile.padEnd(22)} motor ${g('motor_ms')} ms | pantalla ${g('resultado_en_pantalla_ms')} ms | render ${g('render_resultado_ms')} ms | dom ${g('dom_resultado')} | lt_ejecutar max ${resumen.lt_ejecutar_max_ms?.max} ms`);
  }
}
await browser.close();

// ---- tamaño del paquete (dist-bench/assets) ---------------------------------------------------------------------------
const assetsDir = 'dist-bench/assets';
const assets = readdirSync(assetsDir).map((f) => {
  const buf = readFileSync(`${assetsDir}/${f}`); const text = f.endsWith('.js') || f.endsWith('.css') ? buf.toString('utf8') : '';
  return { archivo: f, bytes: statSync(`${assetsDir}/${f}`).size, gzip_bytes: gzipSync(buf).length, medallion_js: text.includes('lab-hyp-register'), medallion_css: text.includes('.lab-table') };
});
const medJs = assets.filter((a) => a.medallion_js); const medCss = assets.filter((a) => a.medallion_css);

mkdirSync('bench-results', { recursive: true });
writeFileSync(`bench-results/${label}.json`, JSON.stringify({
  entorno: {
    fecha: new Date().toISOString(), url: URL, compilacion: 'producción con gancho (VITE_DVL_BENCH=1)',
    commit, cambios_locales: dirtyFiles > 0, archivos_con_cambios_locales: dirtyFiles, git_status_short: dirty,
    navegador: `chromium ${browserVersion} (Playwright, headless)`, viewport: '1920x1080',
    indicadores_chromium: ['--enable-precise-memory-info', '--js-flags=--expose-gc'],
    equipo: { cpu: cpus()[0]?.model, hilos: cpus().length, memoria_gb: Math.round((totalmem() / 2 ** 30) * 10) / 10, so: `${platform()} ${release()}`, node: process.version },
    metodo: { calentamiento: WARMUP, repeticiones_por_tamano: Object.fromEntries(SIZES.map((n) => [n, repsOf(n)])), p95: 'rango más próximo; solo robusto con n≥20, si no es indicativo' },
  },
  puntos: results,
  paquete: { archivos: assets, medallion_js: medJs, medallion_css: medCss },
  errores_consola: errors,
}, null, 2));
console.log('errores de consola:', errors.length);
console.log('paquete Medallion (js):', medJs.map((a) => `${a.archivo} ${a.bytes} B / gzip ${a.gzip_bytes} B`).join(', '));
