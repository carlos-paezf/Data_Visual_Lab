import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CATALOG, availableModule, findModule } from '../src/platform/catalog';
import { metaOf } from '../src/platform/contracts';
import { LIBRARY_HREF, parseRoute, simulationHref } from '../src/platform/router';
import { fixtureEntry, fixtureModule, queueHistory, simulateQueue } from './fixtures/minimal-module';

const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx|css)$/.test(name) ? [path] : [];
});
const importsOf = (path: string) => [...readFileSync(path, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);

describe('extensibilidad: un segundo módulo solo necesita el contrato de la plataforma', () => {
  it('el módulo de prueba cumple el contrato y no es visible en la biblioteca', () => {
    expect(metaOf(fixtureEntry).id).toMatch(/^[a-z0-9-]+$/);
    expect(CATALOG.some((e) => metaOf(e).id === fixtureModule.meta.id)).toBe(false);
    expect(availableModule(fixtureModule.meta.id)).toBeUndefined();
  });

  it('un catálogo con varios módulos resuelve cada uno por su ruta, sin interferencias', () => {
    const catalog = [...CATALOG, fixtureEntry];
    expect(findModule(catalog, 'fixture-cola')).toBe(fixtureModule);
    expect(findModule(catalog, 'batch-vs-streaming')?.meta.id).toBe('batch-vs-streaming');
    expect(findModule(catalog, 'etl-vs-elt')?.meta.id).toBe('etl-vs-elt');
    expect(findModule(catalog, 'data-quality')?.meta.id).toBe('data-quality');
    expect(findModule(catalog, 'integration-vs-federation')?.meta.id).toBe('integration-vs-federation');
    expect(findModule(catalog, 'medallion')?.meta.id).toBe('medallion');
    expect(findModule(catalog, 'change-data-capture')?.meta.id).toBe('change-data-capture');
    expect(findModule(catalog, 'cdc')).toBeUndefined();
    expect(parseRoute(simulationHref('fixture-cola'))).toEqual({ name: 'simulation', id: 'fixture-cola', params: {}, rejected: [] });
  });

  it('la carga diferida entrega un componente que se dibuja con las propiedades del shell', async () => {
    const { default: View } = await fixtureModule.load();
    const html = renderToStaticMarkup(createElement(View, { libraryHref: LIBRARY_HREF, meta: fixtureModule.meta }));
    expect(html).toContain(`href="${LIBRARY_HREF}"`);
    expect(html).toContain('Atendidos: 0, 1, 2');
    expect(html).toContain(fixtureModule.meta.title);
  });

  it('el núcleo y el historial compartidos sirven a un modelo distinto del de Batch vs. Stream', () => {
    const ops = simulateQueue([0, 100, 200], 150);
    expect(ops.map((o) => `${o.t}:${o.kind}${o.id}`)).toEqual(['0:arrive0', '100:arrive1', '150:serve0', '200:arrive2', '300:serve1', '450:serve2']);
    const h = queueHistory(ops);
    expect(h.seek(3)).toEqual({ waiting: [1, 2], served: [0] });
    expect(h.seek(1)).toEqual({ waiting: [0, 1], served: [] }); // retroceso
    expect(h.seek(Infinity)).toEqual({ waiting: [], served: [0, 1, 2] });
    expect(simulateQueue([0, 100, 200], 150)).toEqual(ops); // determinismo
  });
});

describe('límites entre capas', () => {
  it('shared/ no importa de platform/ ni de simulations/', () => {
    for (const f of files('src/shared')) {
      for (const i of importsOf(f)) expect(i, f).not.toMatch(/platform\/|simulations\//);
    }
  });

  it('ningún simulador importa de otro simulador (ARQ4-02)', () => {
    const ids = ['batch-vs-streaming', 'etl-vs-elt', 'data-quality', 'integration-vs-federation', 'medallion', 'change-data-capture', 'warehouse-lake-lakehouse', 'data-lineage', 'data-governance'];
    for (const id of ids) {
      const others = ids.filter((x) => x !== id);
      for (const f of files(`src/simulations/${id}`)) {
        for (const i of importsOf(f)) for (const o of others) expect(i, f).not.toContain(o);
      }
    }
  });

  it('platform/ solo conoce los módulos a través del catálogo', () => {
    for (const f of files('src/platform')) {
      if (f.endsWith('catalog.ts')) continue;
      for (const i of importsOf(f)) expect(i, f).not.toMatch(/simulations\//);
    }
  });

  it('el módulo de prueba no depende de Batch vs. Stream', () => {
    for (const i of importsOf('tests/fixtures/minimal-module.ts')) expect(i).not.toMatch(/simulations\//);
  });

  it('los estilos compartidos no contienen reglas del módulo y los del módulo están bajo su clase raíz', () => {
    for (const f of files('src/simulations/batch-vs-streaming/styles')) {
      const css = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      // Fuera de `.bvs { … }` solo puede haber @keyframes con prefijo del módulo.
      const outside = css.replace(/@keyframes\s+bvs-[\w-]+\s*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '').trim();
      expect(outside.startsWith('.bvs {'), f).toBe(true);
      // Un único bloque: la llave que abre `.bvs` se cierra al final del archivo, sin reglas sueltas después.
      let depth = 0; let closedAt = -1;
      for (let i = 0; i < outside.length; i++) {
        if (outside[i] === '{') depth++;
        else if (outside[i] === '}' && --depth === 0) { closedAt = i; break; }
      }
      expect(closedAt, f).toBe(outside.length - 1);
    }
    for (const f of ['src/styles/tokens.css', 'src/shared/ui/ui.css', 'src/shared/ui/sim-shell.css', 'src/shared/simulation-shell/shell-panels.css', 'src/platform/platform.css']) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/\.bvs\b|\.lane-(batch|micro|stream)|\.pkt\b|\.stage-svg|\.etl\b|\.lane-(etl|elt)\b|\.chip\b/);
    }
  });

  it('cada simulador mantiene todas sus reglas bajo su clase raíz (ARQ-F3-06)', () => {
    const ROOT: Record<string, string> = { 'batch-vs-streaming': 'bvs', 'etl-vs-elt': 'etl', 'data-quality': 'dq', 'integration-vs-federation': 'ivf', medallion: 'med', 'change-data-capture': 'cdc', 'warehouse-lake-lakehouse': 'wll', 'data-lineage': 'dl', 'data-governance': 'dg' };
    const modules = readdirSync('src/simulations', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    // Un simulador nuevo debe declarar aquí su clase raíz: la guarda no se salta en silencio.
    expect(modules.sort()).toEqual(Object.keys(ROOT).sort());
    for (const id of modules) {
      const root = ROOT[id];
      for (const f of files(`src/simulations/${id}`).filter((x) => x.endsWith('.css'))) {
        const css = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        // Bloques de primer nivel: solo `.raíz { … }` o `@keyframes raíz-…`.
        let depth = 0; let start = 0;
        const heads: string[] = [];
        for (let i = 0; i < css.length; i++) {
          if (css[i] === '{') { if (depth === 0) heads.push(css.slice(start, i).trim()); depth++; }
          else if (css[i] === '}') { depth--; if (depth === 0) start = i + 1; }
        }
        expect(heads.length, f).toBeGreaterThan(0);
        for (const head of heads) expect(head === `.${root}` || new RegExp(`^@keyframes ${root}-[\\w-]+$`).test(head), `${f}: «${head}»`).toBe(true);
      }
    }
  });
});
