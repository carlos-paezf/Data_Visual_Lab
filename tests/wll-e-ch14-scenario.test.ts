import { describe, expect, it } from 'vitest';
import {
  burstWorstResponse, COST_FORMULA, COST_PARAMS, DEFAULT_COMPUTE, DEFAULT_COST_MODEL, evaluateWorkload, profileDemand, PROFILE_COMPUTE, scaleTo, stateAt, withPrice, WORKLOADS,
} from '../src/simulations/warehouse-lake-lakehouse/domain';
import type { Run } from '../src/simulations/warehouse-lake-lakehouse/domain';
import { buildAnyScenario, EXTENSION_BUILDERS } from '../src/simulations/warehouse-lake-lakehouse/integration';
import { E14_ASSUMPTION, E14_BURST_CLIENTS, E14_QUEUE_LIMIT, E14_VARIANTS } from '../src/simulations/warehouse-lake-lakehouse/integration/scenarios-e14';
import { costModel } from '../src/simulations/warehouse-lake-lakehouse/state/models-e-cost';
import { runFor, stateOf } from '../src/simulations/warehouse-lake-lakehouse/state/runs';

const run = (variantId: string): Run => runFor('E14-cost', { profile: 'lakehouse', variantId });
const end = (variantId: string) => { const r = run(variantId); return costModel(stateOf(r, r.steps.length)); };

describe('E14 · registro y validación', () => {
  it('el constructor está registrado y rechaza opciones inválidas sin lanzar', () => {
    expect(EXTENSION_BUILDERS['E14-cost']).toBeTypeOf('function');
    for (const bad of [{ profile: 'lake', variantId: 'separacion-computo' }, { profile: 'lakehouse', variantId: 'inexistente' }, { profile: 'nube' }, { profile: 'lakehouse', seed: 1.5 }]) {
      const r = buildAnyScenario('E14-cost', bad as never);
      expect(r.status).toBe('rejected');
      if (r.status === 'rejected') expect(r.reason.length).toBeGreaterThan(5);
    }
  });
  it('es determinista y la semilla se registra (I20)', () => {
    for (const v of Object.keys(E14_VARIANTS)) {
      const a = buildAnyScenario('E14-cost', { profile: 'lakehouse', variantId: v, seed: 7 });
      const b = buildAnyScenario('E14-cost', { profile: 'lakehouse', variantId: v, seed: 7 });
      expect(a.status).toBe('ok');
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      if (a.status === 'ok') expect(a.run.seed).toBe(7);
    }
  });
  it('retroceder reconstruye el estado esperado (I19) y cada paso trae explicación, limitación y código', () => {
    for (const v of Object.keys(E14_VARIANTS)) {
      const r = run(v);
      expect(r.steps.length).toBeGreaterThan(2);
      for (const s of r.steps) {
        expect(s.explanation.length).toBeGreaterThan(40);
        expect(s.limitation.length).toBeGreaterThan(40);
        expect(s.codeRef.text.length).toBeGreaterThan(5);
        expect(['compute', 'cost']).toContain(s.kind);
      }
      const forward = r.steps.map((_, i) => JSON.stringify(stateAt(r, i + 1)));
      for (let i = r.steps.length - 1; i >= 0; i--) expect(JSON.stringify(stateAt(r, i + 1))).toBe(forward[i]);
    }
  });
});

describe('E14 · separación de cómputo', () => {
  const m = end('separacion-computo');
  it('la ráfaga coincide con el motor de cola y con la demanda medida', () => {
    const d = profileDemand('lakehouse', 'selective');
    expect(m.burst?.demand.filesOpened).toBe(d.filesOpened);
    expect(m.burst?.demand.bytesSimulated).toBe(d.bytesSimulated);
    expect(m.burst?.clients).toBe(E14_BURST_CLIENTS);
    for (const u of [1, 2, 4] as const) {
      const q = m.burst!.units.find((x) => x.units === u)!;
      const ref = burstWorstResponse(E14_BURST_CLIENTS, d, { ...PROFILE_COMPUTE.lakehouse, units: u, queueLimit: E14_QUEUE_LIMIT });
      expect(q.slots).toBe(ref.report.slots);
      expect(q.rejected).toBe(ref.report.rejected);
      expect(q.maxResponseMs).toBe(ref.report.maxResponseMs);
      expect(q.jobs.length).toBe(E14_BURST_CLIENTS);
      expect(q.jobs.filter((j) => j.status === 'completed').length).toBe(q.completed);
      for (const j of q.jobs) if (j.status === 'rejected') { expect(j.responseMs).toBeNull(); expect(j.reason).toContain('sobrecarga'); }
    }
  });
  it('más unidades reducen la respuesta del peor cliente y 1 unidad se sobrecarga, sin escalabilidad ilimitada', () => {
    const [u1, u2, u4] = m.burst!.units;
    expect(u1.rejected).toBeGreaterThan(0);
    expect(u2.rejected).toBe(0);
    expect(u4.rejected).toBe(0);
    expect(u4.maxResponseMs!).toBeLessThan(u2.maxResponseMs!);
    expect(u2.maxResponseMs!).toBeLessThan(u1.maxResponseMs!);
    expect(m.scaling?.accepted).toBe(false);
    expect(m.scaling?.reason).toBe((scaleTo(DEFAULT_COMPUTE, 8) as { reason: string }).reason);
    // escalar no acelera una consulta individual: el tiempo de servicio no depende de las unidades
    expect(new Set(m.burst!.units.flatMap((u) => u.jobs.filter((j) => j.serviceMs !== null).map((j) => j.serviceMs))).size).toBe(1);
  });
  it('dos motores sobre el mismo almacenamiento con su propia configuración', () => {
    expect(m.engines.map((e) => e.profile)).toEqual(['lakehouse', 'lake']);
    const [lh, lake] = m.engines;
    expect(lh.slots).toBe(PROFILE_COMPUTE.lakehouse.slotsPerUnit);
    expect(lake.slots).toBe(PROFILE_COMPUTE.lake.slotsPerUnit);
    expect(lake.demand!.filesOpened).toBe(profileDemand('lake', 'selective').filesOpened);
    expect(lake.maxResponseMs!).toBeGreaterThan(lh.maxResponseMs!);
  });
  it('el estado avanza paso a paso (la vista no ve lo que todavía no ocurrió)', () => {
    const r = run('separacion-computo');
    expect(costModel(stateOf(r, 0)).burst).toBeNull();
    expect(costModel(stateOf(r, 2)).burst!.units.length).toBe(1);
    expect(costModel(stateOf(r, 2)).engines.length).toBe(0);
  });
});

describe('E14 · cargas y costos', () => {
  const m = end('cargas-de-trabajo');
  const win = (id: string) => m.loads.find((l) => l.id === id)!;
  it('el ganador de cada carga emerge de la fórmula única (= evaluateWorkload) y coincide con A13', () => {
    expect(m.formula).toBe(COST_FORMULA);
    expect(m.params.length).toBe(COST_PARAMS.length);
    for (const w of WORKLOADS) {
      const ev = evaluateWorkload(w);
      expect(win(w.id).winner).toBe(ev.winner);
      expect(ev.winner).toBe(w.expected);
      for (const o of ev.options) expect(win(w.id).options.find((x) => x.option === o.option)?.totalMilli).toBe(o.totalMilli);
    }
    expect(win('W-NONE').winner).toBe('none');
    expect(win('W-NONE').options.every((o) => !o.feasible)).toBe(true);
  });
  it('los costos son enteros en milli-uc y el desglose suma el total (misma fórmula para todos)', () => {
    for (const l of m.loads) for (const o of l.options) {
      expect(Number.isSafeInteger(o.totalMilli)).toBe(true);
      const sum = o.components.reduce((a, c) => a + c.lines.reduce((x, y) => x + y.milli, 0), 0) + (o.transferMilli ?? 0);
      expect(sum).toBe(o.totalMilli);
      for (const c of o.components) for (const ln of c.lines) { expect(Number.isInteger(ln.milli)).toBe(true); expect(ln.milli).toBe(ln.quantity * ln.priceMilli); }
      expect(o.components.every((c) => c.lines.length === COST_PARAMS.length)).toBe(true);
    }
  });
  it('la opción híbrida de W-HYB incluye transferencia y es la única factible', () => {
    const l = win('W-HYB');
    expect(l.options.filter((o) => o.feasible).map((o) => o.option)).toEqual(['hybrid']);
    expect(l.options.find((o) => o.option === 'hybrid')!.transferMilli!).toBeGreaterThan(0);
  });
  it('no hay precios ni proveedores reales en los textos de los parámetros', () => {
    const text = JSON.stringify(m.params).toLowerCase();
    for (const w of ['aws', 'azure', 'google', 'snowflake', 'databricks', 'bigquery', 'redshift', 'usd', 'dólar', 'cop/']) expect(text.includes(w), w).toBe(false);
  });
});

describe('E14 · sensibilidad', () => {
  const m = end('sensibilidad-supuesto');
  it('cambiar un supuesto cambia el ganador de al menos una carga, y es el que el motor calcula', () => {
    const model = withPrice(DEFAULT_COST_MODEL, E14_ASSUMPTION.id, E14_ASSUMPTION.profile, E14_ASSUMPTION.value);
    const flips = WORKLOADS.filter((w) => evaluateWorkload(w, model).winner !== evaluateWorkload(w).winner).map((w) => w.id);
    expect(flips.length).toBeGreaterThan(0);
    expect(m.changed).toEqual(flips);
    for (const w of WORKLOADS) {
      expect(m.before.find((r) => r.workloadId === w.id)?.winner).toBe(evaluateWorkload(w).winner);
      expect(m.after.find((r) => r.workloadId === w.id)?.winner).toBe(evaluateWorkload(w, model).winner);
    }
    expect(m.assumption?.from).toBe(DEFAULT_COST_MODEL.prices[E14_ASSUMPTION.id][E14_ASSUMPTION.profile]);
    expect(m.assumption?.to).toBe(E14_ASSUMPTION.value);
  });
  it('antes del cambio no hay resultados «después»', () => {
    const r = run('sensibilidad-supuesto');
    const s1 = costModel(stateOf(r, 1));
    expect(s1.before.length).toBe(WORKLOADS.length);
    expect(s1.after.length).toBe(0);
    expect(s1.assumption).toBeNull();
  });
});
