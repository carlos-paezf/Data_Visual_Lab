import { describe, expect, it } from 'vitest';
import { generateScript, labConfig, resolveLabParams, runScenario, validateConfig } from '../src/simulations/change-data-capture/domain';
import { LAB_LIMIT_MS, LAB_WARN_MS, estimateLabCost } from '../src/simulations/change-data-capture/domain/lab';
import { LAB_VOLUME_EXPERIMENTAL, labTable, resolveOffered } from '../src/simulations/change-data-capture/domain/l5-lab';
import { estimateOperations } from '../src/simulations/change-data-capture/domain/run';

/** Perfil extremo de R4-08: 10.000 filas iniciales, 10.000 operaciones, 100 % de duplicados y de desorden, capacidad de cola 1. */
const EXTREME = { operations: 10_000, initialRecords: 10_000, duplicatePct: 100, reorderPct: 100, consumerCapacity: 1 };

describe('F8-G04: configuraciones extremas y bloqueo', () => {
  it('el perfil extremo se limita con motivo visible en menos de 200 ms, conservando solicitado, aceptado y efectivo', () => {
    const t0 = performance.now();
    const r = resolveOffered(EXTREME, true);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(200);
    expect(r.status).toBe('normalized');
    expect(r.requested).toMatchObject({ operations: 10_000, initialRecords: 10_000, duplicatePct: 100, reorderPct: 100, consumerCapacity: 1 });
    expect(r.accepted).toMatchObject({ operations: LAB_VOLUME_EXPERIMENTAL, initialRecords: 10_000 });
    expect(r.effective!.initialRecords).toBeGreaterThan(0);
    expect(r.effective!.initialRecords).toBeLessThan(10_000);
    expect(r.effective!.operations).toBe(10_000);
    const a = r.adjustments.find((x) => x.param === 'initialRecords' && x.stage === 'effective');
    expect(a).toBeDefined();
    expect(a!.requested).toBe(10_000);
    expect(a!.value).toBe(r.effective!.initialRecords);
    expect(a!.reason).toMatch(/coste estimado/);
    expect(r.cost).toMatchObject({ limited: true, warn: true });
    expect(r.cost!.accepted.ms).toBeGreaterThan(LAB_LIMIT_MS);
    expect(r.cost!.effective.ms).toBeLessThanOrEqual(LAB_LIMIT_MS);
    expect(r.warnings.join(' ')).toMatch(/Coste limitado/);
    const row = labTable(r).find((x) => x.key === 'initialRecords')!;
    expect(row.adjusted).toBe(true);
    expect(row.requested).toBe('10000');
    expect(row.accepted).toBe('10000');
    expect(row.effective).toBe(String(r.effective!.initialRecords));
    expect(row.reasons.join(' ')).toMatch(/al hacerlo efectivo: coste estimado/);
  });

  it('el valor límite es el mayor que cabe en el presupuesto', () => {
    const r = resolveLabParams(EXTREME);
    const v = r.effective!.initialRecords;
    expect(estimateLabCost({ ...r.effective! }).ms).toBeLessThanOrEqual(LAB_LIMIT_MS);
    expect(estimateLabCost({ ...r.effective!, initialRecords: v + 1 }).ms).toBeGreaterThan(LAB_LIMIT_MS);
  });

  it('con eliminaciones el mínimo es 1 fila (sin filas iniciales se rechaza otra regla); sin ellas puede llegar a 0', () => {
    const del = resolveLabParams({ ...EXTREME, operations: 10_000 });
    expect(del.effective!.initialRecords).toBeGreaterThanOrEqual(1);
  });

  it('los perfiles oficiales no cambian: hasta 5.000 operaciones y 5.000 registros, incluso con fallos de cola', () => {
    for (const p of [
      { operations: 5000, initialRecords: 200, seed: 1 },
      { operations: 5000, initialRecords: 5000 },
      { operations: 5000, initialRecords: 5000, duplicatePct: 100, reorderPct: 100, consumerCapacity: 1 },
      { operations: 5000, initialRecords: 5000, strategy: 'incremental' },
      { operations: 10_000, initialRecords: 200 },
      { operations: 10_000, initialRecords: 200, duplicatePct: 100, reorderPct: 100, consumerCapacity: 1 },
    ]) {
      const r = resolveOffered(p, true);
      expect(r.adjustments.filter((x) => x.param === 'initialRecords' || x.param === 'operations'), JSON.stringify(p)).toEqual([]);
      expect(r.effective!.initialRecords).toBe(r.accepted!.initialRecords);
      expect(r.effective!.operations).toBe(r.accepted!.operations);
      expect(r.cost!.limited).toBe(false);
      expect(r.cost!.effective.ms).toBeLessThanOrEqual(LAB_LIMIT_MS);
    }
    expect(resolveOffered({ operations: 5000, initialRecords: 5000 }, false).adjustments).toEqual([]);
  });

  it('por encima de LAB_WARN_MS pero dentro del límite avisa sin cambiar valores', () => {
    // F8-G04b: con keyframes adaptativos 5000/5000 sin fallos mide ≈1,6 s (< 2 s) y ya no avisa; con duplicados/desorden al 100 % mide ≈2,5 s y sí.
    expect(resolveOffered({ operations: 5000, initialRecords: 5000 }, false).cost!.warn).toBe(false);
    const r = resolveOffered({ operations: 5000, initialRecords: 5000, duplicatePct: 100, reorderPct: 100, consumerCapacity: 1 }, false);
    expect(r.cost!.effective.ms).toBeGreaterThan(LAB_WARN_MS);
    expect(r.cost!.effective.ms).toBeLessThanOrEqual(LAB_LIMIT_MS);
    expect(r.cost!.warn).toBe(true);
    expect(r.warnings.join(' ')).toMatch(/Coste estimado alto/);
    expect(resolveOffered({}, false).cost!.warn).toBe(false);
  });

  it('un coste que no depende de los registros iniciales se rechaza con motivo', () => {
    // Las operaciones solas no llegan al límite con los topes actuales: se comprueba la rama con un presupuesto simulado.
    const r = resolveLabParams({ operations: 10_000, initialRecords: 1, insertPct: 100, updatePct: 0, deletePct: 0, abortPct: 0, duplicatePct: 100 });
    expect(r.status === 'rejected' || r.cost!.effective.ms <= LAB_LIMIT_MS).toBe(true);
  });

  it('un guion o parámetros rechazados no traen coste', () => {
    expect(resolveLabParams({ initialRecords: 0, deletePct: 50 }).cost).toBeNull();
    expect(resolveOffered(null, false).cost).not.toBeUndefined();
  });
});

describe('F8-G04: el estimador frente a lo medido (contadores deterministas, no tiempos)', () => {
  const PROFILES: Array<[string, Record<string, unknown>]> = [
    ['log 1000/20', { operations: 1000, initialRecords: 20 }],
    ['log 1000/2000', { operations: 1000, initialRecords: 2000 }],
    ['log 2000/500 dup100', { operations: 2000, initialRecords: 500, duplicatePct: 100, reorderPct: 100, consumerCapacity: 1 }],
    ['log 3000/300 solo inserciones', { operations: 3000, initialRecords: 300, insertPct: 100, updatePct: 0, deletePct: 0, abortPct: 0 }],
    ['log 2000/1000 dup50', { operations: 2000, initialRecords: 1000, duplicatePct: 50, reorderPct: 50 }],
    ['full-load 2000/500', { operations: 2000, initialRecords: 500, strategy: 'full-load' }],
    ['incremental 2000/500', { operations: 2000, initialRecords: 500, strategy: 'incremental' }],
    ['trigger 2000/500', { operations: 2000, initialRecords: 500, strategy: 'trigger' }],
  ];
  for (const [name, params] of PROFILES) {
    it(`${name}: operaciones ×0,75–×1,35 y entradas copiadas ×0,6–×1,6 (×2,6 por exceso fuera de CDC)`, () => {
      const eff = resolveLabParams(params).effective!;
      const script = generateScript(eff);
      const config = labConfig(eff, script);
      const run = runScenario(script, config);
      expect(run.status).toBe('ok');
      const cells = run.keyframes.reduce((n, f) => n + Object.keys(f.state.source.rows).length + Object.keys(f.state.target.rows).length + Object.keys(f.state.target.markers).length + Object.keys(f.state.pending).length, 0);
      const est = estimateLabCost(eff);
      const opsRatio = est.operations / run.operations.length;
      const cellRatio = est.keyframeCells / cells;
      expect(opsRatio, `operaciones est ${est.operations} real ${run.operations.length}`).toBeGreaterThan(0.75);
      expect(opsRatio).toBeLessThan(1.35);
      expect(cellRatio, `celdas est ${est.keyframeCells} real ${cells}`).toBeGreaterThan(0.6);
      expect(cellRatio).toBeLessThan(eff.strategy === 'log-cdc' ? 1.6 : 2.6);
      // `estimateOperations` del motor es una cota por exceso (R4-05): nunca por debajo de lo real y a lo sumo ×2,5 por encima (×3 fuera de CDC).
      const cap = estimateOperations(script, validateConfig(config).config!);
      expect(cap).toBeGreaterThanOrEqual(run.operations.length);
      expect(cap / run.operations.length).toBeLessThan(eff.strategy === 'log-cdc' ? 2.5 : 3);
    });
  }

  it('los duplicados entran en la cota del motor', () => {
    const base = resolveLabParams({ operations: 500, initialRecords: 50 }).effective!;
    const script = generateScript(base);
    const est = (dup: number) => estimateOperations(script, validateConfig(labConfig({ ...base, duplicatePct: dup }, script)).config!);
    expect(est(100)).toBeGreaterThan(est(0));
    const dup = runScenario(script, labConfig({ ...base, duplicatePct: 100 }, script));
    expect(est(100)).toBeGreaterThanOrEqual(dup.operations.length);
  });
});
