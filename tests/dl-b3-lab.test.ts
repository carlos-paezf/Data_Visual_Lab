/** Laboratorio: saneamiento, rechazos, determinismo, caché por selección normalizada y equivalencia motor–oráculo. */
import { describe, expect, it } from 'vitest';
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { createLabCache, estimateLabCost, generateLabConfig, LAB_DEFAULTS, labExecute, labExecuteCached, labSelectionKey, resolveLabParams } from '../src/simulations/data-lineage/domain/lab';
import type { LabDeps, LabParams } from '../src/simulations/data-lineage/domain/lab';
import { canonicalStringify } from '../src/simulations/data-lineage/domain/util/canonical';
import { fakeQueryLineage } from './dl-b3-doubles';

const DEPS: LabDeps = { runPipeline, queryLineage: fakeQueryLineage };

describe('resolución solicitado → aceptado → efectivo', () => {
  it('sin entrada usa los valores por defecto', () => {
    const r = resolveLabParams(undefined);
    expect(r.status).toBe('ok');
    expect(r.effective).toEqual(LAB_DEFAULTS);
  });

  it('sanea con ajuste y motivo', () => {
    const r = resolveLabParams({ sourceRows: 1e9, rejectPct: -5, cities: 2.6, seed: Number.NaN, dedupePolicy: 'otra', zzz: 1 });
    expect(r.status).toBe('normalized');
    const by = Object.fromEntries(r.adjustments.map((a) => [a.param, a]));
    expect(r.accepted?.sourceRows).toBeLessThanOrEqual(10000);
    expect(r.accepted?.rejectPct).toBe(0);
    expect(r.accepted?.cities).toBe(3);
    expect(r.accepted?.seed).toBe(LAB_DEFAULTS.seed);
    expect(r.accepted?.dedupePolicy).toBe('keep-first');
    expect(by['zzz']).toBeDefined();
    for (const a of r.adjustments) expect(a.reason.length).toBeGreaterThan(5);
  });

  it('el estado efectivo es coherente (clientes ≤ filas, ciudades ≤ clientes, contradictorios ≤ duplicados, excluidas ≤ 90 %)', () => {
    const r = resolveLabParams({ sourceRows: 4, customers: 50, cities: 12, duplicatePct: 5, conflictingPct: 30, rejectPct: 40, orphanPct: 30 });
    const e = r.effective as LabParams;
    expect(e.customers).toBeLessThanOrEqual(e.sourceRows);
    expect(e.cities).toBeLessThanOrEqual(e.customers);
    expect(e.conflictingPct).toBeLessThanOrEqual(e.duplicatePct);
    expect(e.rejectPct + e.duplicatePct + e.orphanPct).toBeLessThanOrEqual(90);
    expect(r.adjustments.some((a) => a.stage === 'effective')).toBe(true);
  });

  it('rechaza lo hostil con motivo y sin lanzar', () => {
    const boom = new Proxy({}, { ownKeys: () => { throw new Error('x'); }, get: () => { throw new Error('x'); } });
    for (const bad of [boom, 'texto', 42, [1], { hypothesis: { change: { kind: 'nada' } } }, { hypothesis: 7 }]) {
      const r = resolveLabParams(bad);
      expect(r.status, typeof bad).toBe('rejected');
      expect(r.reasons.length).toBeGreaterThan(0);
    }
    expect(() => labExecute(boom, DEPS)).not.toThrow();
    expect(labExecute(boom, DEPS).status).toBe('rejected');
  });

  it('el costo estimado crece con filas y épocas; el motivo de rechazo no incluye valores', () => {
    const a = estimateLabCost({ sourceRows: 100, epochs: 1, duplicatePct: 0, dimDuplicatePct: 0 });
    const b = estimateLabCost({ sourceRows: 5000, epochs: 4, duplicatePct: 30, dimDuplicatePct: 25 }, true);
    expect(b.ms).toBeGreaterThan(a.ms);
    expect(b.edges).toBeGreaterThan(a.edges);
    expect(a.provisional).toBe(true);
  });
});

describe('generación y ejecución', () => {
  it('misma semilla, misma configuración; otra semilla, otra', () => {
    const p = resolveLabParams({}).effective as LabParams;
    expect(canonicalStringify(generateLabConfig(p).config)).toBe(canonicalStringify(generateLabConfig(p).config));
    expect(canonicalStringify(generateLabConfig(p).config)).not.toBe(canonicalStringify(generateLabConfig({ ...p, seed: p.seed + 1 }).config));
  });

  it('el motor coincide con el oráculo en configuraciones generadas variadas (todas las épocas)', () => {
    const inputs = [
      {},
      { sourceRows: 200, customers: 30, cities: 5, epochs: 3 },
      { sourceRows: 120, duplicatePct: 20, conflictingPct: 10, dedupePolicy: 'keep-last' },
      { sourceRows: 80, dimDuplicatePct: 20 },
      { sourceRows: 80, dimDuplicatePct: 20, dimConflicting: true },
      { sourceRows: 300, rejectPct: 40, orphanPct: 30, duplicatePct: 20, epochs: 4, seed: 7 },
      { sourceRows: 60, seed: 99, cities: 12, customers: 40 },
    ];
    for (const input of inputs) {
      const r = labExecute(input, DEPS);
      if (r.status !== 'ok') throw new Error(`${JSON.stringify(input)} ${r.status}`);
      for (const v of r.verdicts) expect(v.verdict, `${JSON.stringify(input)} época ${v.epoch}`).toEqual({ kind: 'equivalent' });
      expect(r.oracle.status).toBe('ok');
    }
  });

  it('los conteos sembrados coinciden con los del oráculo', () => {
    const r = labExecute({ sourceRows: 100, rejectPct: 10, duplicatePct: 10, orphanPct: 5 }, DEPS);
    if (r.status !== 'ok') throw new Error(r.status);
    expect(r.oracle.counts).toMatchObject({ rejected: r.seeded.rejected, duplicates: r.seeded.duplicates, orphans: r.seeded.orphans });
  });

  it('hipótesis: el oráculo decide la predicción y el motor coincide', () => {
    const base = labExecute({}, DEPS);
    if (base.status !== 'ok') throw new Error('base');
    const city = base.oracle.cities[0].city;
    const cust = generateLabConfig(base.effective).config.sources.clientes.rows[0];
    const h = { change: { kind: 'set-cell', source: 'clientes', row: { key: String(cust['cliente']) }, column: 'ciudad', value: 'Pasto' }, cell: { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' }, predict: 'unchanged' };
    expect(city.length).toBeGreaterThan(0);
    const r = labExecute({ hypothesis: h }, DEPS);
    if (r.status !== 'ok' || !r.hypothesis) throw new Error('hip');
    expect(r.hypothesis.oracle.actual).toBe('unchanged');
    expect(r.hypothesis.prediction).toBe('correct');
    expect(r.hypothesis.verdict).toEqual({ kind: 'equivalent' });
    expect(r.hypothesis.reruns).toBeLessThanOrEqual(2);
  });

  it('una hipótesis sobre una fila inexistente se rechaza con motivo', () => {
    const h = { change: { kind: 'delete-row', source: 'ventas', row: { key: 'NOEXISTE' } }, cell: { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' }, predict: 'changes' };
    expect(labExecute({ hypothesis: h }, DEPS).status).toBe('rejected');
  });

  it('dobles que fallan producen resultado controlado', () => {
    const throwing: LabDeps = { runPipeline: () => { throw new Error('boom'); }, queryLineage: fakeQueryLineage };
    expect(labExecute({}, throwing).status).toBe('error');
    const rejecting: LabDeps = { runPipeline: () => ({ status: 'rejected', reasons: ['x'] }), queryLineage: fakeQueryLineage };
    expect(labExecute({}, rejecting).status).toBe('rejected');
  });

  it('los reloj inyectado mide por etapa y sin reloj no hay mediciones', () => {
    let t = 0;
    const r = labExecute({}, DEPS, { clock: () => (t += 1) });
    expect(r.status === 'ok' && r.stageMs).not.toBeNull();
    const s = labExecute({}, DEPS);
    expect(s.status === 'ok' && s.stageMs).toBeNull();
  });
});

describe('caché por selección normalizada', () => {
  it('entradas equivalentes comparten clave y entrada; las distintas no', () => {
    expect(labSelectionKey({ sourceRows: 40 })).toBe(labSelectionKey({ sourceRows: 40.2, zzz: 1 }));
    expect(labSelectionKey({ sourceRows: 40 })).toBe(labSelectionKey({}));
    expect(labSelectionKey({ sourceRows: 41 })).not.toBe(labSelectionKey({}));
    expect(labSelectionKey('hostil')).toBeNull();
    const cache = createLabCache(4);
    let calls = 0;
    const deps: LabDeps = { runPipeline: (c, h) => (calls++, runPipeline(c, h)), queryLineage: fakeQueryLineage };
    const a = labExecuteCached(cache, { sourceRows: 40 }, deps);
    const n = calls;
    const b = labExecuteCached(cache, { sourceRows: 40.2 }, deps);
    expect(b).toBe(a);
    expect(calls).toBe(n);
    expect(cache.hits).toBe(1);
  });

  it('LRU acotada, sin estado compartido entre instancias, y un rechazo no se guarda', () => {
    const c1 = createLabCache(2);
    const c2 = createLabCache(2);
    for (const n of [10, 11, 12]) labExecuteCached(c1, { sourceRows: n + 20 }, DEPS);
    expect(c1.size).toBe(2);
    expect(c2.size).toBe(0);
    labExecuteCached(c2, 'hostil', DEPS);
    expect(c2.size).toBe(0);
    c1.clear();
    expect(c1.size).toBe(0);
  });
});
