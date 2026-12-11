#!/usr/bin/env node
// Genera `dist/catalog.json` (docs/github-pages.md) desde las fuentes canónicas: `src/platform/catalog.ts` y el
// manifiesto de enlaces de cada módulo (derivado de sus capítulos). Lo ejecuta `npm run build` después de
// `vite build`. Valida el resultado con el mismo validador que usan las pruebas y `pages-check`; si no es válido,
// sale con código 1 sin escribir el archivo.
//
// Identificación del build: versión de package.json y commit (GITHUB_SHA en Actions; si no, `git rev-parse HEAD`;
// null si no hay repositorio). No incluye fecha: el archivo es reproducible para un mismo commit.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = resolve(ROOT, process.argv[2] ?? 'dist');

if (!existsSync(join(OUT, 'index.html'))) {
  console.error(`build-catalog: no existe ${join(OUT, 'index.html')}; ejecute antes vite build`);
  process.exit(1);
}

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
let commit = process.env.GITHUB_SHA ?? null;
if (!commit) {
  try { commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { commit = null; }
}
if (commit && !/^[0-9a-f]{40}$/.test(commit)) commit = null;

const server = await createServer({
  root: ROOT, logLevel: 'error', configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] },
});
try {
  const { CATALOG } = await server.ssrLoadModule('/src/platform/catalog.ts');
  const { buildPublicCatalog, validatePublicCatalog } = await server.ssrLoadModule('/src/platform/public-catalog.ts');
  const catalog = await buildPublicCatalog(CATALOG, { name: 'Data Visual Lab', version: pkg.version, commit });
  const errors = validatePublicCatalog(catalog);
  if (errors.length) {
    console.error(`build-catalog: catalog.json inválido (${errors.length} problema(s))`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exitCode = 1;
  } else {
    writeFileSync(join(OUT, 'catalog.json'), `${JSON.stringify(catalog, null, 2)}\n`);
    const available = catalog.simulations.filter((s) => s.status === 'available');
    const chapters = available.reduce((n, s) => n + s.chapters.length, 0);
    console.log(`build-catalog: ${join(OUT, 'catalog.json')} · ${available.length} disponibles, ${catalog.simulations.length - available.length} planificadas, ${chapters} capítulos · commit ${commit ? commit.slice(0, 7) : 'desconocido'}`);
  }
} finally {
  await server.close();
}
