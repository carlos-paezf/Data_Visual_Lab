/**
 * B1 · mutación focalizada del LADO MOTOR (spec §19): cada gancho de `EngineHooks` rompe una garantía y al menos una
 * comprobación de las pruebas del motor debe detectarlo. La línea base (sin ganchos) no debe fallar ninguna.
 * Las comprobaciones son las mismas afirmaciones de las suites (cifras de S0, I2/I12 por procedencia y presencia de
 * aristas `filter`), expresadas como predicados para saber CUÁLES fallan con cada mutación.
 */
import { describe, expect, it } from 'vitest';
import { ENGINE_MUTATIONS } from '../src/simulations/data-lineage/domain/testing/mutations';
import { ROW_ROLE } from '../src/simulations/data-lineage/domain';
import type { EngineHooks, PipelineRun } from '../src/simulations/data-lineage/domain';
import { SCENARIOS } from '../src/simulations/data-lineage/domain/data/scenario';
import { ok, goldCities, totalOf } from './dl-b1-util';

type Check = (hooks: EngineHooks | undefined) => boolean;

const prov = (run: PipelineRun, name: string) => run.provenance.find((p) => p.opId.endsWith(`/${name}`));

const CHECKS: Readonly<Record<string, Check>> = {
  'S0: Bogotá 175000 y total 280000': (h) => {
    const run = ok(SCENARIOS.S0, h);
    return goldCities(run).Bogotá === 175000 && totalOf(run) === 280000;
  },
  'S0: la duplicada tiene destino `duplicate` (A2)': (h) => {
    const d = prov(ok(SCENARIOS.S0, h), 'dedupe')?.dispositions[0][3];
    return d?.kind === 'duplicate' && d.ofOrdinal === 1;
  },
  'S0: la conservación de dedupe declara 1 duplicada (I12)': (h) => {
    const o = ok(SCENARIOS.S0, h).runs.find((r) => r.processId === 'dedupe')?.ops[0];
    return o?.inputRows === 6 && o.outputRows === 5 && o.duplicates === 1;
  },
  'E8: total 775000': (h) => totalOf(ok(SCENARIOS.E8, h)) === 775000,
  'S0: existen aristas `filter` de columna (I6)': (h) => ok(SCENARIOS.S0, h).emitted.edges.some((e) => e.kind === 'filter' && e.level === 'column'),
  'S0: la validación emite el bit FILTER en su procedencia': (h) => {
    const p = prov(ok(SCENARIOS.S0, h), 'validate');
    return p !== undefined && p.roleMasks.every((m) => (m & ROW_ROLE.FILTER) !== 0);
  },
};

const failing = (hooks: EngineHooks | undefined): string[] =>
  Object.entries(CHECKS)
    .filter(([, check]) => !check(hooks))
    .map(([name]) => name);

describe('mutación focalizada del lado motor', () => {
  it('línea base: sin ganchos ninguna comprobación falla', () => {
    expect(failing(undefined)).toEqual([]);
    expect(failing({})).toEqual([]);
    expect(failing({ skipDedupe: false, dropFilterEdges: false })).toEqual([]);
  });
  it('el catálogo de mutaciones cubre todos los ganchos de EngineHooks', () => {
    expect(ENGINE_MUTATIONS.map((m) => m.id).sort()).toEqual(['dropFilterEdges', 'skipDedupe']);
    for (const m of ENGINE_MUTATIONS) expect(m.hooks[m.id]).toBe(true);
  });
  it.each(ENGINE_MUTATIONS.map((m) => [m.id, m] as const))('%s: al menos una comprobación lo detecta', (_id, m) => {
    const failed = failing(m.hooks);
    expect(failed.length, `${m.id} sobrevivió (rompe: ${m.breaks})`).toBeGreaterThan(0);
  });
  it('skipDedupe infla Bogotá a 275000 (el reenvío de T001 contribuye dos veces) y rompe la disposición única', () => {
    const run = ok(SCENARIOS.S0, { skipDedupe: true });
    expect(goldCities(run).Bogotá).toBe(275000);
    expect(totalOf(run)).toBe(380000);
    expect(prov(run, 'dedupe')?.dispositions[0].some((d) => d.kind === 'duplicate')).toBe(false);
  });
  it('dropFilterEdges no cambia los datos pero elimina las aristas filter y el bit FILTER', () => {
    const base = ok(SCENARIOS.S0);
    const run = ok(SCENARIOS.S0, { dropFilterEdges: true });
    expect(run.tables).toEqual(base.tables);
    expect(run.emitted.edges.some((e) => e.kind === 'filter')).toBe(false);
    expect(prov(run, 'validate')?.roleMasks.every((m) => (m & ROW_ROLE.FILTER) === 0)).toBe(true);
  });
  it('las mutaciones se distinguen entre sí (cada una falla comprobaciones distintas)', () => {
    const [a, b] = ENGINE_MUTATIONS.map((m) => failing(m.hooks).join('|'));
    expect(a).not.toBe(b);
  });
});
