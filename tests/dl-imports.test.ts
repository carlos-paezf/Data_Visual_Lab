/**
 * Importaciones y determinismo estático de Data Lineage (patrón de wll-b1-imports; I10, I11).
 *
 * - Ningún archivo de `src/simulations/data-lineage` importa de otro simulador ni del resto de la plataforma
 *   (solo `src/shared`, y de `src/platform` únicamente `contracts`).
 * - `domain/` es puro: sin React, sin interfaz, sin `Date`, `Math.random` ni `performance`; de `shared` solo
 *   `random` y `numeric`.
 * - `domain/reference.ts` (cuando exista) solo tiene `import type` de `./contract` y `./types`.
 * - `domain/query/` no importa el motor (`ctx.rerun` se inyecta) y el motor no importa grafo ni consultas.
 * Tolera que reference.ts y los subdirectorios aún no existan (las líneas B1–B3 los añaden después).
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '../src');
const SIM = join(SRC, 'simulations', 'data-lineage');
const DOMAIN = join(SIM, 'domain');
const SHARED = join(SRC, 'shared');
const PLATFORM_CONTRACTS = join(SRC, 'platform', 'contracts');

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(p) ? [p] : [];
  });
}

/** Quita comentarios de bloque y de línea (suficiente para el dominio, que no usa `//` dentro de cadenas). */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

function specifiers(file: string): string[] {
  const src = stripComments(readFileSync(file, 'utf8'));
  const out: string[] = [];
  for (const m of src.matchAll(/(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]/g)) out.push(m[1]);
  for (const m of src.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1]);
  for (const m of src.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm)) out.push(m[1]);
  return out;
}

const inside = (target: string, dir: string): boolean => target === dir || target.startsWith(dir + sep);

const ALL = walk(SIM);
const DOMAIN_FILES = walk(DOMAIN);

describe('importaciones de data-lineage', () => {
  it('hay archivos que revisar (B0: contrato, tipos, ids, límites y utilidades)', () => {
    expect(DOMAIN_FILES.length).toBeGreaterThanOrEqual(8);
    for (const f of ['contract.ts', 'types.ts', 'ids.ts', 'limits.ts', 'index.ts', 'util/canonical.ts', 'util/hash.ts', 'util/freeze.ts']) {
      expect(existsSync(join(DOMAIN, f)), f).toBe(true);
    }
  });

  it('ningún archivo del simulador importa otro simulador ni la plataforma (salvo `platform/contracts`)', () => {
    for (const f of ALL) {
      for (const s of specifiers(f)) {
        const where = `${relative(SIM, f)} → ${s}`;
        expect(s, where).not.toMatch(/simulations\/(?!data-lineage)/);
        if (!s.startsWith('.')) continue;
        const target = resolve(dirname(f), s);
        const ok = inside(target, SIM) || inside(target, SHARED) || target === PLATFORM_CONTRACTS;
        expect(ok, `${where}: solo se permite el propio simulador, src/shared y platform/contracts`).toBe(true);
      }
    }
  });

  it('domain/ no importa React, componentes, estado, contenido ni paquetes externos', () => {
    for (const f of DOMAIN_FILES) {
      for (const s of specifiers(f)) {
        const where = `${relative(DOMAIN, f)} → ${s}`;
        expect(s.startsWith('.'), `${where}: el dominio solo importa rutas relativas`).toBe(true);
        expect(s, where).not.toMatch(/react|components|content\/|state\/|app\/|integration\//);
        const target = resolve(dirname(f), s);
        const sharedOk = inside(target, join(SHARED, 'random')) || inside(target, join(SHARED, 'numeric'));
        expect(inside(target, DOMAIN) || sharedOk, `${where}: del exterior solo se permite shared/random y shared/numeric`).toBe(true);
      }
    }
  });

  it('determinismo (I11): sin Date, Math.random ni performance en domain/', () => {
    for (const f of DOMAIN_FILES) {
      const code = stripComments(readFileSync(f, 'utf8'));
      expect(code, relative(DOMAIN, f)).not.toMatch(/\bDate\b|Math\.random|\bperformance\b/);
    }
  });

  it('domain/reference.ts (si existe) solo tiene `import type` de ./contract y ./types', () => {
    const file = join(DOMAIN, 'reference.ts');
    if (!existsSync(file)) return; // B3 todavía no lo ha entregado
    const specs = specifiers(file);
    expect(specs.length).toBeGreaterThan(0);
    for (const s of specs) expect(['./contract', './types'], s).toContain(s);
    const src = stripComments(readFileSync(file, 'utf8'));
    for (const line of src.split('\n').filter((l) => /^\s*(import|export)\b.*\bfrom\b/.test(l))) expect(line).toMatch(/^\s*(import|export) type\b/);
    expect(src).not.toMatch(/\bimport\s+(?!type\b)[^'"]*from/);
  });

  it('types.ts solo importa tipos de ./contract y contract.ts no importa de types (sin ciclos)', () => {
    const types = readFileSync(join(DOMAIN, 'types.ts'), 'utf8');
    for (const line of stripComments(types).split('\n').filter((l) => /^\s*import\b/.test(l))) expect(line).toMatch(/^\s*import type\b/);
    expect(specifiers(join(DOMAIN, 'types.ts')).every((s) => s === './contract')).toBe(true);
    expect(specifiers(join(DOMAIN, 'contract.ts')).every((s) => s === './util/freeze')).toBe(true);
    for (const f of walk(join(DOMAIN, 'util'))) expect(specifiers(f), relative(DOMAIN, f)).toEqual([]);
  });

  it('el módulo de consultas no importa el motor, y el motor no importa grafo ni consultas (A5)', () => {
    const rules: [string, RegExp][] = [
      ['query', /(^|\/)engine(\/|$)/],
      ['graph', /(^|\/)engine(\/|$)/],
      ['engine', /(^|\/)(graph|query)(\/|$)/],
    ];
    for (const [dirName, forbidden] of rules) {
      for (const f of walk(join(DOMAIN, dirName))) {
        for (const s of specifiers(f)) {
          if (!s.startsWith('.')) continue;
          const rel = relative(DOMAIN, resolve(dirname(f), s)).split(sep).join('/');
          expect(rel, `${relative(DOMAIN, f)} → ${s}`).not.toMatch(forbidden);
        }
      }
    }
  });

  it('autoprueba del filtro de comentarios: lo comentado no cuenta y el código sí', () => {
    expect(stripComments('// new Date()\nconst a = 1;')).not.toMatch(/\bDate\b/);
    expect(stripComments('const d = new Date(0);')).toMatch(/\bDate\b/);
    expect(stripComments('/* Math.random */ const b = 2;')).not.toMatch(/Math\.random/);
  });
});
