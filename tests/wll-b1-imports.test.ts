/** Pruebas de importaciones y determinismo estático del dominio B1 (A15, K1, K5). */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const DOMAIN = resolve(__dirname, '../src/simulations/warehouse-lake-lakehouse/domain');
const SRC = resolve(__dirname, '../src');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
  });
}
/** Archivos del dominio de la línea B1 (excluye `table/`, de la línea B2). */
const B1_FILES = walk(DOMAIN).filter((p) => !relative(DOMAIN, p).startsWith(`table${sep}`));
/** Núcleo de B1: almacenamiento, formatos, consultas, reglas, escenarios, catálogo, numérico y oráculo. */
const isB1Core = (p: string): boolean => {
  const r = relative(DOMAIN, p);
  return r.startsWith(`query${sep}`) || r.startsWith(`storage${sep}`) || ['rules.ts', 'scenario.ts', 'catalog.ts', 'numeric.ts', 'reference.ts', 'types.ts', 'util.ts'].includes(r);
};

function specifiers(file: string): string[] {
  const src = readFileSync(file, 'utf8');
  const out: string[] = [];
  for (const m of src.matchAll(/(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]/g)) out.push(m[1]);
  for (const m of src.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1]);
  for (const m of src.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm)) out.push(m[1]);
  return out;
}

describe('importaciones del dominio B1', () => {
  it('hay archivos que revisar', () => {
    expect(B1_FILES.length).toBeGreaterThanOrEqual(18);
  });

  it('reference.ts solo importa tipos de ./contract y ./types (no query/, storage/, rules, numeric, catalog, scenario ni table/)', () => {
    const file = join(DOMAIN, 'reference.ts');
    const specs = specifiers(file);
    expect(specs.length).toBeGreaterThan(0);
    for (const s of specs) expect(['./contract', './types']).toContain(s);
    const src = readFileSync(file, 'utf8');
    for (const line of src.split('\n').filter((l) => /^\s*import\b/.test(l))) expect(line).toMatch(/^import type\b/);
    expect(specs.join(' ')).not.toMatch(/query\/|storage\/|rules|table\/|numeric|catalog|scenario|util/);
  });

  it('ningún archivo importa de otros simuladores, de React, de componentes ni de la línea B2 (table/)', () => {
    for (const f of B1_FILES) {
      for (const s of specifiers(f)) {
        const where = `${relative(DOMAIN, f)} → ${s}`;
        expect(s, where).not.toMatch(/react|components|content\/|state\/|app\//);
        if (s.startsWith('.')) {
          const target = resolve(dirname(f), s);
          const inDomain = target === DOMAIN || target.startsWith(DOMAIN + sep);
          const inShared = target.startsWith(join(SRC, 'shared') + sep);
          expect(inDomain || inShared, `${where}: solo se permite el propio dominio o src/shared`).toBe(true);
          // Decisión de Opus (Incremento B3): solo el NÚCLEO de B1 es independiente de table/; los archivos de
          // integración del dominio (incidentes, laboratorio, cómputo, costos, gobernanza, reproducción) sí pueden
          // usar B1 y B2 a la vez.
          if (isB1Core(f)) expect(target.startsWith(join(DOMAIN, 'table')), `${where}: el núcleo de B1 no importa de table/`).toBe(false);
        } else {
          expect(s, where).toMatch(/^node:/);
        }
      }
    }
  });

  it('determinismo (K1): sin Date.now, new Date ni Math.random en el dominio B1', () => {
    for (const f of B1_FILES) {
      const code = readFileSync(f, 'utf8')
        .split('\n')
        .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
        .join('\n');
      expect(code, relative(DOMAIN, f)).not.toMatch(/Date\.now|new Date\(|Math\.random|performance\.now/);
    }
  });

  it('B2 no importa de B1 (solo del contrato), si ya existe table/', () => {
    const tableDir = join(DOMAIN, 'table');
    let files: string[] = [];
    try {
      files = walk(tableDir);
    } catch {
      return;
    }
    for (const f of files) {
      for (const s of specifiers(f)) {
        if (!s.startsWith('.')) continue;
        const target = resolve(dirname(f), s);
        const ok = target.startsWith(tableDir + sep) || target === tableDir || target === join(DOMAIN, 'contract') || target.startsWith(join(SRC, 'shared') + sep);
        expect(ok, `${relative(DOMAIN, f)} → ${s}`).toBe(true);
      }
    }
  });
});
