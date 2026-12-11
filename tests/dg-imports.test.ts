/**
 * Importaciones y determinismo estático de Data Governance (patrón de dl-imports; I10, I11).
 *
 * - Ningún archivo de `src/simulations/data-governance` importa otro simulador ni la plataforma (salvo `platform/contracts`).
 * - `domain/` es puro: sin React, interfaz, `Date`, `Math.random` ni `performance`; de `shared` solo `random` y `numeric`.
 * - `domain/reference.ts` (oráculo, B3) solo tiene `import type` de `./types` y `./contract` y no usa valores de `contract`.
 * - El PDP (`policy/`) no importa el PEP (`enforce/`) ni las consultas, y viceversa: las dependencias se inyectan (A.11).
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '../src');
const SIM = join(SRC, 'simulations', 'data-governance');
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

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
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

describe('importaciones de data-governance', () => {
  it('B0 entregó contrato, tipos, ids, límites, utilidades y datos', () => {
    for (const f of ['contract.ts', 'types.ts', 'ids.ts', 'limits.ts', 'index.ts', 'util/canonical.ts', 'util/hash.ts', 'util/freeze.ts', 'data/scenario.ts', 'data/policies.ts', 'data/matrix.ts']) {
      expect(existsSync(join(DOMAIN, f)), f).toBe(true);
    }
  });

  it('ningún archivo importa otro simulador ni la plataforma (salvo `platform/contracts`)', () => {
    for (const f of ALL) {
      for (const s of specifiers(f)) {
        const where = `${relative(SIM, f)} → ${s}`;
        expect(s, where).not.toMatch(/simulations\/(?!data-governance)/);
        if (!s.startsWith('.')) continue;
        const target = resolve(dirname(f), s);
        const ok = inside(target, SIM) || inside(target, SHARED) || target === PLATFORM_CONTRACTS;
        expect(ok, `${where}: solo el propio simulador, src/shared y platform/contracts`).toBe(true);
      }
    }
  });

  it('domain/ no importa React, componentes, estado, contenido ni paquetes externos', () => {
    for (const f of DOMAIN_FILES) {
      for (const s of specifiers(f)) {
        const where = `${relative(DOMAIN, f)} → ${s}`;
        expect(s.startsWith('.'), `${where}: el dominio solo importa rutas relativas`).toBe(true);
        expect(s, where).not.toMatch(/react|components|content\/|state\/|app\//);
        const target = resolve(dirname(f), s);
        const sharedOk = inside(target, join(SHARED, 'random')) || inside(target, join(SHARED, 'numeric'));
        expect(inside(target, DOMAIN) || sharedOk, `${where}: del exterior solo shared/random y shared/numeric`).toBe(true);
      }
    }
  });

  it('determinismo (I11): sin Date, Math.random ni performance en domain/', () => {
    for (const f of DOMAIN_FILES) {
      const code = stripComments(readFileSync(f, 'utf8'));
      expect(code, relative(DOMAIN, f)).not.toMatch(/\bDate\b|Math\.random|\bperformance\b/);
    }
  });

  it('types.ts solo importa tipos de ./contract; contract.ts solo importa util/freeze; util/ no importa nada', () => {
    const types = stripComments(readFileSync(join(DOMAIN, 'types.ts'), 'utf8'));
    for (const line of types.split('\n').filter((l) => /^\s*import\b/.test(l))) expect(line).toMatch(/^\s*import type\b/);
    expect(specifiers(join(DOMAIN, 'types.ts')).every((s) => s === './contract')).toBe(true);
    expect(specifiers(join(DOMAIN, 'contract.ts'))).toEqual(['./util/freeze']);
    for (const f of walk(join(DOMAIN, 'util'))) expect(specifiers(f), relative(DOMAIN, f)).toEqual([]);
  });

  it('oráculo (I10, A.6): domain/reference.ts EXISTE y solo importa TIPOS de ./types y ./contract', () => {
    const file = join(DOMAIN, 'reference.ts');
    // R1-11: antes la prueba pasaba en silencio si el archivo faltaba; ahora su ausencia la hace fallar.
    expect(existsSync(file), 'falta domain/reference.ts (el oráculo independiente, I10)').toBe(true);
    const src = stripComments(readFileSync(file, 'utf8'));
    for (const s of specifiers(file)) expect(['./types', './contract'], s).toContain(s);
    for (const line of src.split('\n').filter((l) => /^\s*(import|export)\b.*\bfrom\s*['"]/.test(l))) expect(line).toMatch(/^\s*(import|export) type\b/);
  });

  it('PDP, PEP y consultas no se importan entre sí (dependencias inyectadas)', () => {
    const rules: [string, RegExp][] = [
      ['policy', /(^|\/)(enforce|query)(\/|$)/],
      ['enforce', /(^|\/)policy(\/|$)/],
      ['query', /(^|\/)(policy|enforce)(\/|$)/],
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
});
