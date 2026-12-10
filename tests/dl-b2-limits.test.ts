/** Cierre E (R2): cotas de salida del motor y de las consultas. */
import { describe, expect, it } from 'vitest';
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { scenarioConfig } from '../src/simulations/data-lineage/domain/data/scenario';
import { compareWithOracle } from '../src/simulations/data-lineage/domain/reference';
import { estimateLabCost, resolveLabParams } from '../src/simulations/data-lineage/domain/lab';
import { DEFAULT_QUERY_LIMITS, LAB_REJECT_MS, LAB_WARN_MS, ENGINE_QUERY_LIMITS, MAX_DEPTH, MAX_DERIVED_ROWS, resolveQueryLimits } from '../src/simulations/data-lineage/domain/limits';
import type { PipelineConfig, SourceRow } from '../src/simulations/data-lineage/domain/contract';

describe('R2-8 · el join tiene cota de salida (fan-out-limit)', () => {
  const big = (dimRows: number): PipelineConfig => {
    const base = scenarioConfig('S0');
    const ventas: SourceRow[] = Array.from({ length: 10_000 }, (_, i) => ({ txn: `T${i}`, cliente: 'C01', importe_cop: 1, fecha: '2026-11-02' }));
    const clientes: SourceRow[] = Array.from({ length: dimRows }, () => ({ cliente: 'C01', nombre: 'x', ciudad: 'Bogotá', segmento: 'pyme', documento: '9' }));
    return { ...base, sources: { ventas: { ...base.sources.ventas, rows: ventas }, clientes: { ...base.sources.clientes, rows: clientes } } };
  };
  it('Σ coincidencias > MAX_DERIVED_ROWS: la operación falla con motivo y no materializa nada', () => {
    expect(MAX_DERIVED_ROWS).toBe(200_000);
    const res = runPipeline(big(21)); // 10 000 × 21 = 210 000 > 200 000
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    const join = res.run.runs.flatMap((r) => r.ops).find((o) => o.op === 'join');
    expect(join).toMatchObject({ status: 'failed', reason: 'fan-out-limit' });
    expect(res.run.versions.some((v) => v.dataset === 'silver.ventas')).toBe(false);
    expect(compareWithOracle(res.run, 0)).toEqual({ kind: 'equivalent' });
  });
});

describe('R2-9 · resolveQueryLimits recorta por arriba', () => {
  it('un valor por encima de la cota del motor o de MAX_DEPTH se recorta; los inválidos se ignoran', () => {
    const r = resolveQueryLimits({ maxNodes: 10 ** 9, maxEdges: 10 ** 9, maxPaths: 10 ** 6, maxCycleReports: 10 ** 6, maxDepth: 10 ** 6 });
    expect(r.maxDepth).toBe(MAX_DEPTH);
    expect(r.maxNodes).toBe(ENGINE_QUERY_LIMITS.maxNodes);
    expect(r.maxEdges).toBe(ENGINE_QUERY_LIMITS.maxEdges);
    expect(r.maxPaths).toBe(ENGINE_QUERY_LIMITS.maxPaths);
    expect(r.maxCycleReports).toBe(ENGINE_QUERY_LIMITS.maxCycleReports);
    expect(resolveQueryLimits({ maxNodes: 5, maxDepth: 2 })).toMatchObject({ maxNodes: 5, maxDepth: 2 });
    expect(resolveQueryLimits({ maxNodes: 0, maxDepth: 1.5 } as never)).toEqual({ ...DEFAULT_QUERY_LIMITS });
  });
});

describe('R2-9 · el estimador del laboratorio está calibrado y LAB_REJECT_MS se aplica', () => {
  const hypothesis = { change: { kind: 'set-cell', source: 'clientes', row: { key: 'C0001' }, column: 'ciudad', value: 'Pasto' }, cell: { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' }, predict: 'unchanged' };
  it('el peor caso con hipótesis (10 000 filas, 4 versiones) supera el rechazo; sin hipótesis, no', () => {
    const p = { sourceRows: 10_000, epochs: 4, duplicatePct: 10, dimDuplicatePct: 0 };
    expect(estimateLabCost(p, true).ms).toBeGreaterThan(LAB_REJECT_MS);
    expect(estimateLabCost(p, false).ms).toBeLessThan(LAB_REJECT_MS);
  });
  it('con una hipótesis cuesta bastante más que sin ella (la reejecución, el diff y el oráculo)', () => {
    const p = { sourceRows: 5000, epochs: 1, duplicatePct: 10, dimDuplicatePct: 0 };
    expect(estimateLabCost(p, true).ms).toBeGreaterThan(3 * estimateLabCost(p, false).ms);
  });
  it('resolveLabParams rechaza con motivo lo que supera LAB_REJECT_MS y deja pasar lo barato', () => {
    const heavy = resolveLabParams({ sourceRows: 10_000, epochs: 4, hypothesis });
    expect(heavy.status).toBe('rejected');
    expect(heavy.reasons.join(' ')).toContain(String(LAB_REJECT_MS));
    const light = resolveLabParams({ sourceRows: 1000, epochs: 1, hypothesis });
    expect(light.status).not.toBe('rejected');
    expect(light.cost?.effective.ms).toBeLessThan(LAB_WARN_MS);
  });
});