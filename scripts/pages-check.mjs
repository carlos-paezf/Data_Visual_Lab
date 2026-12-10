#!/usr/bin/env node
// Verificación del build publicado en GitHub Pages (docs/github-pages.md). Se ejecuta sobre `dist/` después de
// `npm run build` y falla (código 1) si el directorio contiene algo que no debe publicarse:
//
//  1. index.html: CSP de producción exacta en <meta>, sin scripts en línea, recursos con rutas relativas que existen.
//  2. Solo index.html, catalog.json y assets/ (js, css, imágenes, fuentes): sin mapas de fuente, fixtures,
//     harness de pruebas, resultados de benchmarks ni archivos de configuración.
//  3. Ningún gancho de pruebas o benchmark (`__dvl_`) ni referencia a la carpeta /src/ en el JavaScript.
//  4. Ningún patrón de credencial conocido ni correo de un proveedor de correo real.
//  5. catalog.json válido según su validador canónico (src/platform/public-catalog.ts).
//
// Uso: node scripts/pages-check.mjs [carpeta]   (por defecto dist)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIST = resolve(ROOT, process.argv[2] ?? 'dist');
const problems = [];
const fail = (msg) => problems.push(msg);

if (!existsSync(join(DIST, 'index.html'))) {
  console.error(`pages-check: no existe ${join(DIST, 'index.html')}; ejecute antes npm run build`);
  process.exit(1);
}

const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full); else files.push(relative(DIST, full).split(sep).join('/'));
  }
};
walk(DIST);

// 2. Inventario permitido.
const ALLOWED = /^(index\.html|catalog\.json|assets\/[\w.-]+\.(js|css|svg|png|jpg|webp|woff2?))$/;
for (const f of files) if (!ALLOWED.test(f)) fail(`archivo no permitido en el build publicado: ${f}`);

// 1. index.html.
const html = readFileSync(join(DIST, 'index.html'), 'utf8');
const cspMatch = /<meta http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html);
// CSP exacta de producción (vite.config.ts). Cualquier cambio, incluso uno que parezca inocuo (`data:` o `blob:` en
// script-src, nonces, 'strict-dynamic'), hace fallar la verificación hasta que se revise y se actualice aquí.
const EXPECTED_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'";
if (!cspMatch) fail('index.html no tiene la CSP de producción');
else if (cspMatch[1].replace(/&#39;/g, "'") !== EXPECTED_CSP) fail(`CSP distinta de la de producción: ${cspMatch[1].replace(/&#39;/g, "'")}`);
if ((html.match(/http-equiv="Content-Security-Policy"/g) ?? []).length !== 1) fail('index.html debe tener exactamente una CSP');
if (/<script(?![^>]*\bsrc=)[^>]*>/.test(html)) fail('index.html contiene un script en línea');
for (const [, ref] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
  if (!ref.startsWith('./')) fail(`index.html referencia un recurso no relativo: ${ref}`);
  else if (!existsSync(join(DIST, ref))) fail(`index.html referencia un recurso inexistente: ${ref}`);
}

// 3 y 4. Contenido del JavaScript y CSS.
const CREDENTIALS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'clave privada'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'token de GitHub'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'clave de acceso de AWS'],
  [/\bsk-[A-Za-z0-9_-]{20,}/, 'clave de API'],
  [/\bxox[abpr]-[A-Za-z0-9-]{10,}/, 'token de Slack'],
];
const REAL_MAIL = /[\w.+-]+@(gmail|hotmail|outlook|yahoo|live|icloud|proton(mail)?)\.[a-z.]+/i;
for (const f of files.filter((x) => /\.(js|css|json|html)$/.test(x))) {
  const text = readFileSync(join(DIST, f), 'utf8');
  if (/\.(js)$/.test(f)) {
    if (text.includes('__dvl')) fail(`${f}: contiene un gancho de pruebas o benchmark (__dvl*)`);
    if (/["'`]\/src\//.test(text)) fail(`${f}: referencia la carpeta /src/ del repositorio`);
    if (/sourceMappingURL=/.test(text)) fail(`${f}: referencia un mapa de fuente`);
  }
  for (const [re, what] of CREDENTIALS) if (re.test(text)) fail(`${f}: posible ${what}`);
  const mail = REAL_MAIL.exec(text);
  if (mail) fail(`${f}: contiene una dirección de correo de un proveedor real (${mail[0]})`);
}

// 5. catalog.json.
if (!files.includes('catalog.json')) fail('falta catalog.json');
else {
  const { createServer } = await import('vite');
  const server = await createServer({
    root: ROOT, logLevel: 'error', configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const { buildPublicCatalog, validatePublicCatalog } = await server.ssrLoadModule('/src/platform/public-catalog.ts');
    const { CATALOG } = await server.ssrLoadModule('/src/platform/catalog.ts');
    const published = JSON.parse(readFileSync(join(DIST, 'catalog.json'), 'utf8'));
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    if (published.app?.version !== pkg.version) fail(`catalog.json: app.version ${published.app?.version} distinta de package.json ${pkg.version}`);
    if (process.env.GITHUB_SHA && published.app?.commit !== process.env.GITHUB_SHA) fail(`catalog.json: app.commit no es el commit publicado (${process.env.GITHUB_SHA})`);
    for (const e of validatePublicCatalog(published)) fail(`catalog.json: ${e}`);
    // El catálogo publicado debe coincidir con el que generan las fuentes canónicas (salvo la identificación del build).
    const expected = await buildPublicCatalog(CATALOG, published.app);
    if (JSON.stringify(expected) !== JSON.stringify(published)) fail('catalog.json no coincide con el generado desde las fuentes canónicas');
  } finally {
    await server.close();
  }
}

if (problems.length) {
  console.error(`pages-check: ${problems.length} problema(s) en ${relative(ROOT, DIST) || '.'}`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`pages-check: ${files.length} archivos verificados en ${relative(ROOT, DIST) || '.'}, sin problemas`);
