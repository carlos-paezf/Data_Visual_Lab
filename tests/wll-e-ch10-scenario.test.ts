import { describe, expect, it } from 'vitest';
import { buildAnyScenario } from '../src/simulations/warehouse-lake-lakehouse/integration';
import { buildE10, E10_VARIANTS } from '../src/simulations/warehouse-lake-lakehouse/integration/scenarios-e10';
import { storageObjects } from '../src/simulations/warehouse-lake-lakehouse/state/models-d';
import { txModel } from '../src/simulations/warehouse-lake-lakehouse/state/models-e-tx';
import { queriesOf, resultOf, stateOf, verdictOf } from '../src/simulations/warehouse-lake-lakehouse/state/runs';

const VARIANTS = Object.keys(E10_VARIANTS);
const run = (variantId: string) => {
  const r = buildE10({ profile: 'lakehouse', variantId });
  if (r.status !== 'ok') throw new Error(r.reason);
  return r.run;
};
const total = (q: ReturnType<typeof queriesOf>[number]): number | null => {
  const rows = resultOf(q)?.rows ?? [];
  const v = rows.length === 1 ? Object.values(rows[0]).find((x) => typeof x === 'number') : undefined;
  return typeof v === 'number' ? v : null;
};
const end = (r: ReturnType<typeof run>) => stateOf(r, r.steps.length);
const orphans = (r: ReturnType<typeof run>, pos = r.steps.length) => storageObjects(stateOf(r, pos), { includeRaw: true }).filter((o) => o.status === 'orphan').length;
const tx = (r: ReturnType<typeof run>) => txModel(end(r));

describe('Incremento E · capítulo 10 · escenario E10-transactions', () => {
  it('se registra y se construye en las cuatro variantes', () => {
    for (const v of VARIANTS) expect(buildAnyScenario('E10-transactions', { profile: 'lakehouse', variantId: v }).status, v).toBe('ok');
    expect(VARIANTS).toEqual(['commit-atomico', 'fallo-antes-del-cas', 'lector-concurrente', 'esquema-incompatible']);
  });
  it('rechaza opciones inválidas con motivo y nunca lanza', () => {
    expect(buildE10({ profile: 'lake', variantId: 'commit-atomico' }).status).toBe('rejected');
    expect(buildE10({ profile: 'lakehouse', variantId: 'inexistente' }).status).toBe('rejected');
    expect(buildE10(null as never).status).toBe('rejected');
  });
  it('es determinista', () => {
    for (const v of VARIANTS) expect(JSON.stringify(run(v))).toBe(JSON.stringify(run(v)));
  });
  it('toda consulta coincide con el oráculo independiente', () => {
    for (const v of VARIANTS) {
      const qs = queriesOf(run(v));
      expect(qs.length, v).toBeGreaterThan(0);
      for (const q of qs) expect(verdictOf(q)?.kind, `${v} · ${q.label}`).toBe('equivalent');
    }
  });
  it('commit atómico: el lector no ve la escritura hasta el CAS y el CAS es la fase que publica', () => {
    const r = run('commit-atomico');
    const [before, during, after] = queriesOf(r).map(total);
    expect(during).toBe(before);
    expect(after).toBe((before as number) + 20000);
    const a = tx(r).actors.find((x) => x.id === 'A')!;
    expect(a.result).toBe('committed');
    expect(a.reached).toBe(4);
    const mid = queriesOf(r)[1];
    const candidates = storageObjects(stateOf(r, mid.last + 1), { includeRaw: true }).filter((o) => o.status === 'candidate');
    expect(candidates.length).toBeGreaterThan(0);
    expect(tx(r).current).toBe(2);
  });
  it('fallo antes del CAS: current intacto, huérfanos y el reintento publica sin limpiarlos', () => {
    const r = run('fallo-antes-del-cas');
    const qs = queriesOf(r);
    const a = tx(r).actors.find((x) => x.id === 'A')!;
    expect(a.result).toBe('aborted');
    expect(a.outcome?.reason).toBe('failure-before-cas');
    expect(a.failedStep).toBe(4);
    expect(total(qs[1])).toBe(total(qs[0]));
    expect(orphans(r, qs[1].last + 1)).toBeGreaterThan(0);
    expect(orphans(r)).toBe(orphans(r, qs[1].last + 1));
    expect(total(qs[2])).toBe((total(qs[0]) as number) + 20000);
    expect(tx(r).actors.find((x) => x.id === 'A2')?.result).toBe('committed');
    expect(Number(end(r).counters['aborts'])).toBe(1);
  });
  it('lector concurrente: el snapshot fijo no cambia y un lector nuevo ve la versión publicada', () => {
    const r = run('lector-concurrente');
    const qs = queriesOf(r);
    expect(total(qs[0])).toBe(total(qs[1]));
    expect(total(qs[2])).toBe((total(qs[0]) as number) + 20000);
    expect(tx(r).actors.find((x) => x.id === 'R')?.base).toBe(1);
    expect(tx(r).actors.find((x) => x.id === 'R2')?.base).toBe(2);
  });
  it('esquema incompatible: rechazado antes de escribir (sin huérfanos ni abortos del CAS); el compatible publica', () => {
    const r = run('esquema-incompatible');
    const a = tx(r).actors.find((x) => x.id === 'A')!;
    expect(a.result).toBe('rejected');
    expect(a.outcome?.reason).toBe('schema-incompatible');
    expect(a.failedStep).toBe(1);
    expect(orphans(r)).toBe(0);
    expect(Number(end(r).counters['aborts'] ?? 0)).toBe(0);
    expect(tx(r).actors.find((x) => x.id === 'B')?.result).toBe('committed');
    expect(r.steps.some((s) => s.kind === 'schema-reject')).toBe(true);
  });
});
