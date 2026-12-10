/**
 * B1 · determinismo byte a byte (I11), pureza (I19: la ejecución queda congelada y la configuración no se muta),
 * monotonía de versiones y tiempo (I16) y valores seguros (I14) sobre escenarios y configuraciones generadas.
 */
import { describe, expect, it } from 'vitest';
import { canonicalJson, runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { INCIDENT4_JOIN_DUPLICATION, SCENARIOS, SCENARIO_IDS } from '../src/simulations/data-lineage/domain/data/scenario';
import { canonicalStringify, deepFreeze, fingerprintOf, isDeepFrozen } from '../src/simulations/data-lineage/domain';
import type { PipelineConfig, PipelineRun } from '../src/simulations/data-lineage/domain';
import { genConfig } from './dl-b1-gen';
import { ok, runOf } from './dl-b1-util';

function permuteKeys<T>(value: T, flip: boolean): T {
  if (Array.isArray(value)) return value.map((x) => permuteKeys(x, flip)) as unknown as T;
  if (typeof value === 'object' && value !== null) {
    const keys = Object.keys(value as object);
    if (flip) keys.reverse();
    return Object.fromEntries(keys.map((k) => [k, permuteKeys((value as Record<string, unknown>)[k], flip)])) as T;
  }
  return value;
}

describe('I11 · determinismo', () => {
  it('la misma configuración produce la misma serialización canónica y la misma huella (todos los escenarios)', () => {
    for (const id of SCENARIO_IDS) {
      const a = runOf(id);
      const b = runOf(id);
      expect(canonicalJson(a), id).toBe(canonicalJson(b));
      expect(a.fingerprint, id).toBe(b.fingerprint);
    }
  });
  it('la huella es fingerprintOf(canonicalStringify(run sin fingerprint)) y canonicalJson incluye la huella', () => {
    const run = runOf('E7');
    const { fingerprint, ...rest } = run;
    expect(fingerprint).toBe(fingerprintOf(canonicalStringify(rest)));
    expect(canonicalJson(run)).toBe(canonicalStringify(run));
    expect(canonicalJson(run)).toContain(`"fingerprint":"${fingerprint}"`);
  });
  it('no depende del orden de las claves de la entrada ni de que la entrada esté congelada o sea una copia', () => {
    const base = runOf('E4');
    const flipped = ok(permuteKeys(structuredClone(SCENARIOS.E4), true) as PipelineConfig);
    expect(flipped.fingerprint).toBe(base.fingerprint);
    expect(canonicalJson(flipped)).toBe(canonicalJson(base));
    expect(runOf('E4').fingerprint).toBe(base.fingerprint);
  });
  it('configuraciones distintas dan huellas distintas (los escenarios son todos diferentes)', () => {
    const prints = new Set(SCENARIO_IDS.map((id) => runOf(id).fingerprint));
    expect(prints.size).toBe(SCENARIO_IDS.length);
    expect(new Set([runOf('S0').fingerprint, ok(INCIDENT4_JOIN_DUPLICATION).fingerprint]).size).toBe(2);
  });
  it('propiedad: 40 configuraciones generadas ejecutadas dos veces coinciden byte a byte', () => {
    for (let i = 0; i < 40; i++) {
      const cfg = genConfig(7 + i * 131, { sales: 10 + (i % 6) * 15, epochs: i % 3, withLoss: i % 5 === 0, dimDuplicatePct: i % 4 === 0 ? 30 : 0 });
      expect(canonicalJson(ok(cfg)), `seed ${7 + i * 131}`).toBe(canonicalJson(ok(structuredClone(cfg))));
    }
  });
  it('sin Date ni azar: dos ejecuciones separadas por trabajo intermedio coinciden', () => {
    const a = canonicalJson(runOf('E8'));
    for (let i = 0; i < 5; i++) ok(genConfig(i));
    expect(canonicalJson(runOf('E8'))).toBe(a);
  });
});

describe('I19 · pureza', () => {
  it('la ejecución devuelta está congelada en profundidad y no se puede mutar', () => {
    const run = runOf('S0');
    expect(isDeepFrozen(run)).toBe(true);
    expect(() => (run.runs as unknown as unknown[]).push(1)).toThrow(TypeError);
    expect(() => {
      (run.tables['gold.ventas_ciudad@1'][0] as unknown as unknown[])[1] = 0;
    }).toThrow(TypeError);
  });
  it('la configuración de entrada (aunque esté congelada) no se muta ni se comparte con la ejecución', () => {
    const cfg = deepFreeze(structuredClone(SCENARIOS.E5)) as PipelineConfig;
    const before = canonicalStringify(cfg);
    const run = ok(cfg);
    expect(canonicalStringify(cfg)).toBe(before);
    expect(run.config).toEqual(cfg);
    expect(run.config).not.toBe(cfg);
    expect(run.config.sources.ventas.rows).not.toBe(cfg.sources.ventas.rows);
  });
  it('ejecutar sobre una entrada mutable no deja efectos: mutarla después no altera la ejecución', () => {
    const cfg = structuredClone(SCENARIOS.S0) as unknown as { sources: { ventas: { rows: Record<string, unknown>[] } } };
    const run = ok(cfg as unknown as PipelineConfig);
    const before = canonicalJson(run);
    cfg.sources.ventas.rows[0].importe_cop = 1;
    expect(canonicalJson(run)).toBe(before);
  });
  it('los ganchos no se mutan y `undefined` equivale a sin ganchos', () => {
    const hooks = Object.freeze({ skipDedupe: false });
    expect(runPipeline(SCENARIOS.S0, hooks).status).toBe('ok');
    expect(canonicalJson(ok(SCENARIOS.S0, hooks))).toBe(canonicalJson(ok(SCENARIOS.S0, undefined)));
  });
});

describe('I16 / I14 · monotonía y valores seguros', () => {
  const collect = (run: PipelineRun): unknown[] => [run.versions, run.runs, run.events, run.provenance, run.emitted, run.catalog, run.tables];
  it('versiones, tiempos y eventos son monótonos en 40 configuraciones generadas', () => {
    for (let i = 0; i < 40; i++) {
      const run = ok(genConfig(500 + i * 17, { sales: 15 + (i % 5) * 10, epochs: 1 + (i % 3), policy: i % 2 ? 'keep-last' : 'keep-first' }));
      const last = new Map<string, number>();
      for (const v of run.versions) {
        expect(v.version).toBe((last.get(v.dataset) ?? v.version - 1) + 1);
        last.set(v.dataset, v.version);
      }
      let t = -1;
      for (const r of run.runs) {
        expect(r.startedAt).toBeGreaterThan(t);
        expect(r.finishedAt).toBeGreaterThanOrEqual(r.startedAt);
        t = r.finishedAt;
      }
      run.events.forEach((e, k) => expect(e.seq).toBe(k + 1));
    }
  });
  it('toda la ejecución es serializable de forma canónica: solo enteros seguros, sin NaN ni Infinity (I14)', () => {
    for (const id of SCENARIO_IDS) expect(() => canonicalStringify(collect(runOf(id))), id).not.toThrow();
    for (let i = 0; i < 15; i++) expect(() => canonicalStringify(collect(ok(genConfig(i, { sales: 60 })))), `seed ${i}`).not.toThrow();
  });
  it('sumas grandes siguen en el rango seguro: importes máximos × muchas filas', () => {
    const cfg = structuredClone(SCENARIOS.S0) as unknown as { sources: { ventas: { rows: Record<string, unknown>[] } } };
    cfg.sources.ventas.rows = Array.from({ length: 2000 }, (_, i) => ({ txn: `T${i}`, cliente: 'C01', importe_cop: 1_000_000_000, fecha: '2026-11-02' }));
    const run = ok(cfg as unknown as PipelineConfig);
    expect(run.tables['ind.total_ventas@1'][0][0]).toBe(2_000_000_000_000);
    expect(Number.isSafeInteger(run.tables['ind.total_ventas@1'][0][0])).toBe(true);
  });
});
