import { describe, expect, it } from 'vitest';
import { CATALOG } from '../src/platform/catalog';
import { metaOf } from '../src/platform/contracts';
import { buildPublicCatalog, validatePublicCatalog, type PublicAvailableSimulation } from '../src/platform/public-catalog';
import { parseRoute } from '../src/platform/router';

/** catalog.json (docs/github-pages.md §5): derivado de las fuentes canónicas y validado. */
const APP = { name: 'Data Visual Lab', version: '1.0.0', commit: '0123456789abcdef0123456789abcdef01234567' };

describe('catálogo público', () => {
  it('se genera desde CATALOG y los manifiestos, y es válido', async () => {
    const cat = await buildPublicCatalog(CATALOG, APP);
    expect(validatePublicCatalog(cat)).toEqual([]);
    expect(cat.simulations.map((s) => s.id)).toEqual(CATALOG.map((e) => metaOf(e).id));
    for (const e of CATALOG) {
      const pub = cat.simulations.find((s) => s.id === metaOf(e).id)!;
      expect(pub.status).toBe(e.status);
      if (e.status === 'planned') { expect(pub).not.toHaveProperty('href'); expect(pub).not.toHaveProperty('chapters'); continue; }
      const manifest = await e.module.manifest!();
      expect((pub as PublicAvailableSimulation).chapters.map((c) => c.id)).toEqual(manifest.chapters.map((c) => c.id));
    }
  }, 60_000); // primera importación (en frío) de los manifiestos de los siete módulos

  it('cada href es una ruta que el router interpreta como su simulación, capítulo y variante', async () => {
    const cat = await buildPublicCatalog(CATALOG, APP);
    for (const s of cat.simulations) {
      if (s.status !== 'available') continue;
      expect(parseRoute(s.href.slice(2))).toMatchObject({ name: 'simulation', id: s.id, params: {}, rejected: [] });
      for (const c of s.chapters) {
        expect(parseRoute(c.href.slice(2))).toMatchObject({ id: s.id, params: { chapter: c.id }, rejected: [] });
        for (const v of c.variants) expect(parseRoute(v.href.slice(2))).toMatchObject({ id: s.id, params: { chapter: c.id, variant: v.id }, rejected: [] });
      }
    }
  });

  it('el validador detecta duplicados, rutas que no corresponden, claves de evaluación y planificadas con enlace', async () => {
    const base = await buildPublicCatalog(CATALOG, APP);
    const clone = () => structuredClone(base) as unknown as { simulations: Record<string, unknown>[] } & Record<string, unknown>;
    const firstAvailable = (c: ReturnType<typeof clone>) => c.simulations.find((s) => s.status === 'available') as unknown as PublicAvailableSimulation;

    const dup = clone(); dup.simulations.push(structuredClone(dup.simulations[0]));
    expect(validatePublicCatalog(dup).join()).toMatch(/repetido/);

    const badHref = clone(); firstAvailable(badHref).chapters[1].href = firstAvailable(badHref).chapters[0].href;
    expect(validatePublicCatalog(badHref).join()).toMatch(/no corresponde al capítulo/);

    const leak = clone(); (firstAvailable(leak).chapters[0] as unknown as Record<string, unknown>).answer = 'x';
    expect(validatePublicCatalog(leak).join()).toMatch(/clave prohibida/);

    const planned = clone(); (planned.simulations.find((s) => s.status === 'planned')!).href = './#/sim/x';
    expect(validatePublicCatalog(planned).join()).toMatch(/planificada/);

    const version = clone(); version.schemaVersion = 2;
    expect(validatePublicCatalog(version).join()).toMatch(/schemaVersion/);
  });
});
