/** B3b: cómputo (cola FIFO, escalado, ceil, sobrecarga), costos (fórmula única, enteros, ganadores A13) y cargas. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COMPUTE, burst, scaleTo, simulateQueue, simulatedLatencyMs, slotsOf, validateComputeConfig,
} from '../src/simulations/warehouse-lake-lakehouse/domain/compute';
import type { ComputeConfig } from '../src/simulations/warehouse-lake-lakehouse/domain/compute';
import {
  COST_FORMULA, COST_PARAMS, COST_PARAM_IDS, DEFAULT_COST_MODEL, evaluateComponent, evaluateWorkload, profileDemand, withPrice,
} from '../src/simulations/warehouse-lake-lakehouse/domain/cost';
import { PROFILES } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import { WORKLOADS, workloadById } from '../src/simulations/warehouse-lake-lakehouse/domain/workloads';
import { runIncident } from '../src/simulations/warehouse-lake-lakehouse/domain/incidents';

const cfg: ComputeConfig = { units: 1, slotsPerUnit: 2, fixedMs: 10, openMs: 3, bandwidthBytesPerMs: 8, queueLimit: null };

describe('cómputo simulado (D.11)', () => {
  it('latencia = fijo + archivos × apertura + ceil(bytes / ancho de banda), entera', () => {
    const l = (files: number, bytes: number) => simulatedLatencyMs({ filesOpened: files, bytesSimulated: bytes }, cfg);
    expect(l(2, 128)).toEqual({ ok: true, ms: 10 + 6 + 16 });
    expect(l(0, 1)).toEqual({ ok: true, ms: 11 }); // ceil(1/8) = 1
    expect(l(0, 9)).toEqual({ ok: true, ms: 12 }); // ceil(9/8) = 2
    expect(l(1, 0)).toEqual({ ok: true, ms: 13 });
    const bad = l(Number.MAX_SAFE_INTEGER, 1);
    expect(bad.ok).toBe(false); // desborde: motivo, no un número engañoso
    expect(l(-1, 5).ok).toBe(false);
    expect(l(1.5, 5).ok).toBe(false);
  });

  it('cola FIFO: respeta el orden de llegada y la concurrencia', () => {
    const jobs = [0, 0, 0, 0].map((a, i) => ({ id: `j${i + 1}`, arrivalMs: a, filesOpened: 0, bytesSimulated: 80 })); // servicio 10+10=20
    const r = simulateQueue(jobs, cfg);
    expect(r.slots).toBe(2);
    const o = r.outcomes;
    expect(o.map((x) => x.startMs)).toEqual([0, 0, 20, 20]);
    expect(o.map((x) => x.waitMs)).toEqual([0, 0, 20, 20]);
    expect(r.makespanMs).toBe(40);
    expect(r.maxQueueDepth).toBe(1); // esperando al llegar la cuarta
    // llegadas desordenadas se atienden por llegada, empate por posición
    const r2 = simulateQueue([{ id: 'tarde', arrivalMs: 5, filesOpened: 0, bytesSimulated: 0 }, { id: 'pronto', arrivalMs: 0, filesOpened: 0, bytesSimulated: 0 }], { ...cfg, slotsPerUnit: 1 });
    expect(r2.outcomes.find((x) => x.id === 'pronto')?.startMs).toBe(0);
    expect(r2.outcomes.find((x) => x.id === 'tarde')?.startMs).toBe(10);
  });

  it('el escalado 1/2/4 añade plazas y reduce la espera; otros valores se rechazan', () => {
    const jobs = burst(16, { filesOpened: 1, bytesSimulated: 64 });
    const spans = ([1, 2, 4] as const).map((u) => simulateQueue(jobs, { ...cfg, units: u }).makespanMs as number);
    expect(spans[0]).toBeGreaterThan(spans[1] as number);
    expect(spans[1]).toBeGreaterThan(spans[2] as number);
    expect(slotsOf({ ...cfg, units: 4 })).toBe(8);
    expect(scaleTo(cfg, 3).ok).toBe(false);
    expect(scaleTo(cfg, 4)).toMatchObject({ ok: true });
    expect(validateComputeConfig({ ...cfg, units: 8 }).ok).toBe(false);
    expect(validateComputeConfig(null).ok).toBe(false);
    expect(validateComputeConfig({ ...DEFAULT_COMPUTE, fixedMs: Number.NaN }).ok).toBe(false);
    expect(validateComputeConfig(DEFAULT_COMPUTE).ok).toBe(true);
  });

  it('la sobrecarga es observable: cola, rechazos con motivo y recuperación al escalar', () => {
    const limited = { ...cfg, slotsPerUnit: 2, queueLimit: 3 };
    const r = simulateQueue(burst(10, { filesOpened: 0, bytesSimulated: 80 }), limited);
    expect(r.rejected).toBe(5);
    expect(r.completed).toBe(5);
    expect(r.overloaded).toBe(true);
    const rejected = r.outcomes.filter((o) => o.status === 'rejected');
    expect(rejected.every((o) => o.startMs === null && o.responseMs === null && (o.reason ?? '').includes('sobrecarga'))).toBe(true);
    expect(r.overloadReason).toContain('5 consulta(s) rechazadas');
    expect(simulateQueue(burst(10, { filesOpened: 0, bytesSimulated: 80 }), { ...limited, units: 4 }).rejected).toBe(0);
    const inc = runIncident(18);
    expect(inc.status === 'ok' && inc.consistent).toBe(true);
  });
});

describe('costos ilustrativos', () => {
  it('cada parámetro tiene unidad, valor, alcance, supuesto y fórmula; son enteros', () => {
    expect(COST_PARAMS.map((p) => p.id).sort()).toEqual(['compaction', 'compute', 'filesOpened', 'metadata', 'queryFixed', 'read', 'retention', 'storage', 'transfer', 'write'].sort());
    for (const p of COST_PARAMS) {
      expect(p.unit.length, p.id).toBeGreaterThan(5);
      expect(p.scope.length, p.id).toBeGreaterThan(5);
      expect(p.assumption.length, p.id).toBeGreaterThan(10);
      expect(p.formula.length, p.id).toBeGreaterThan(5);
      expect(p.unit).toContain('milli-uc');
      for (const pr of PROFILES) expect(Number.isSafeInteger(p.values[pr]) && p.values[pr] >= 0, `${p.id}/${pr}`).toBe(true);
    }
    expect(COST_FORMULA).toContain('Σ');
  });

  it('una sola fórmula: las mismas líneas y el mismo cálculo para los tres perfiles', () => {
    const comp = (workloadById('W-BI') as NonNullable<ReturnType<typeof workloadById>>).components[0]!;
    for (const pr of PROFILES) {
      const c = evaluateComponent(comp, pr);
      expect(c.lines.map((l) => l.id)).toEqual(COST_PARAM_IDS);
      expect(c.lines.every((l) => Number.isSafeInteger(l.milli) && l.milli === l.quantity * l.priceMilli)).toBe(true);
      expect(c.totalMilli).toBe(c.lines.reduce((a, l) => a + l.milli, 0));
    }
    // igualar los precios iguala los costos de almacenamiento: nada específico de un perfil en la fórmula
    let m = DEFAULT_COST_MODEL;
    for (const p of COST_PARAM_IDS) m = withPrice(m, p, null, 7);
    const t = PROFILES.map((pr) => evaluateComponent({ ...comp, peakClients: 1, sloMs: null }, pr, m).lines.find((l) => l.id === 'storage')!.milli);
    expect(new Set(t).size).toBe(1);
  });

  it('la demanda por consulta viene del motor (cifras de S2, A1/D.3)', () => {
    expect(profileDemand('lakehouse', 'selective')).toMatchObject({ filesOpened: 2, bytesSimulated: 128 });
    expect(profileDemand('warehouse', 'selective')).toMatchObject({ filesOpened: 2, bytesSimulated: 128 });
    expect(profileDemand('lake', 'selective')).toMatchObject({ filesOpened: 3, bytesSimulated: 160 });
    expect(profileDemand('lake', 'scan')).toMatchObject({ filesOpened: 6, bytesSimulated: 816 });
  });

  it('el ganador emerge de la fórmula con los parámetros por defecto (A13)', () => {
    const win = Object.fromEntries(WORKLOADS.map((w) => [w.id, evaluateWorkload(w).winner]));
    expect(win).toEqual({ 'W-BI': 'warehouse', 'W-ARCH': 'lake', 'W-MIX': 'lakehouse', 'W-HYB': 'hybrid', 'W-NONE': 'none' });
    for (const w of WORKLOADS) expect(evaluateWorkload(w).winner).toBe(w.expected);
    const none = evaluateWorkload(workloadById('W-NONE')!);
    expect(none.options.every((o) => !o.feasible && o.blockers.length > 0)).toBe(true);
    expect(none.reason).toContain('ninguna opción cumple');
    const hyb = evaluateWorkload(workloadById('W-HYB')!);
    expect(hyb.options.find((o) => o.option === 'hybrid')?.assignment).toEqual({ brutos: 'lake', servida: 'warehouse' });
    expect(hyb.options.filter((o) => o.option !== 'hybrid').every((o) => !o.feasible)).toBe(true);
  });

  it('cambiar un supuesto declarado cambia el ganador de al menos una carga', () => {
    const base = Object.fromEntries(WORKLOADS.map((w) => [w.id, evaluateWorkload(w).winner]));
    const alt = (m: typeof DEFAULT_COST_MODEL) => Object.fromEntries(WORKLOADS.map((w) => [w.id, evaluateWorkload(w, m).winner]));
    const pricey = alt(withPrice(DEFAULT_COST_MODEL, 'storage', 'warehouse', 200));
    expect(pricey['W-BI']).toBe('lakehouse');
    expect(pricey['W-BI']).not.toBe(base['W-BI']);
    // el mismo cambio no altera lo que no depende de él
    expect(pricey['W-ARCH']).toBe(base['W-ARCH']);
  });

  it('enteros seguros y desbordes con motivo (nunca 0)', () => {
    const w = workloadById('W-BI')!;
    const huge = { ...w, components: [{ ...w.components[0]!, storedKB: Number.MAX_SAFE_INTEGER }] };
    const c = evaluateComponent(huge.components[0]!, 'warehouse');
    expect(c.totalMilli).toBeNull();
    expect(c.totalReason).toContain('producto');
    expect(c.feasible).toBe(false);
    const e = evaluateWorkload(huge);
    expect(e.options.every((o) => o.totalMilli === null || Number.isSafeInteger(o.totalMilli))).toBe(true);
  });

  it('ningún nombre de proveedor ni precio real en costos, cargas ni parámetros', () => {
    const files = ['cost.ts', 'workloads.ts', 'compute.ts'].map((f) => readFileSync(resolve(__dirname, '../src/simulations/warehouse-lake-lakehouse/domain', f), 'utf8'));
    const all = (files.join('\n') + JSON.stringify(COST_PARAMS) + JSON.stringify(WORKLOADS)).toLowerCase();
    for (const bad of ['aws', 'amazon', 'azure', 'google', 'snowflake', 'bigquery', 'redshift', 'databricks', 'synapse', 'athena', 'usd', 'dólar', 'dolar', 'cop/', '$']) {
      expect(all.includes(bad) && bad !== '$' ? bad : '').toBe('');
    }
    expect(all.match(/\$\d/)).toBeNull();
  });
});
