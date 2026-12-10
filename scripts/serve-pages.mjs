#!/usr/bin/env node
// Servidor estático que imita GitHub Pages para probar el build de producción (docs/github-pages.md):
// sirve `dist/` SOLO bajo /Data_Visual_Lab/ (como https://<usuario>.github.io/Data_Visual_Lab/), responde 404 fuera
// de ese prefijo y añade `Access-Control-Allow-Origin: *`, la cabecera que GitHub Pages envía. Sin dependencias.
//
// Uso: node scripts/serve-pages.mjs [--port 4180] [--dir dist] [--base /Data_Visual_Lab/]
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIR = resolve(ROOT, arg('dir', 'dist'));
const BASE = arg('base', '/Data_Visual_Lab/');
const PORT = Number(arg('port', '4180'));

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.woff': 'font/woff', '.woff2': 'font/woff2',
};

const server = createServer((req, res) => {
  const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
  let path;
  try { path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname); } catch { res.writeHead(400, headers); res.end('400'); return; }
  if (path === BASE.slice(0, -1)) { res.writeHead(301, { ...headers, Location: BASE }); res.end(); return; }
  if (!path.startsWith(BASE)) { res.writeHead(404, headers); res.end('404'); return; }
  let rel = path.slice(BASE.length) || 'index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  const file = normalize(join(DIR, rel));
  if (!file.startsWith(DIR + sep) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404, headers); res.end('404'); return; }
  res.writeHead(200, { ...headers, 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => console.log(`serve-pages: ${DIR} en http://127.0.0.1:${PORT}${BASE}`));
