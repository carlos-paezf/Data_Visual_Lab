import { describe, expect, it } from 'vitest';
import { buildAnyScenario } from '../src/simulations/warehouse-lake-lakehouse/integration';
import { buildE11, E11_VARIANTS } from '../src/simulations/warehouse-lake-lakehouse/integration/scenarios-e11';
import { storageObjects } from '../src/simulations/warehouse-lake-lakehouse/state/models-d';
import { txModel } from '../src/simulations/warehouse-lake-lakehouse/state/models-e-tx';
import { queriesOf, resultOf, stateOf, verdictOf } from '../src/simulations/warehouse-lake-lakehouse/state/runs';

const VARIANTS = Object.keys(E11_VARIANTS);
const run = (variantId: string) => {
  const r = buildE11({ profile: 'lakehouse', variantId });
  if (r.status !== 'ok') throw new Error(r.reason);
  return r.run;
};
const total = (q: ReturnType<typeof queriesOf>[number]): number | null => {
  const rows = resultOf(q)?.rows ?? [];
  const v = rows.length === 1 ? Object.values(rows[0]).find((x) => typeof x === 'number') : undefined;
  return typeof v === 'number' ? v : null;
};
const tx = (r: ReturnType<typeof run>) => txModel(stateOf(r, r.steps.length));
const B = (v: string) => tx(run(v)).actors.find((a) => a.id === 'B')!;
const finalTotal = (v: string) => { const qs = queriesOf(run(v)); return total(qs[qs.length - 1]); };

describe('Incremento E · capítulo 11 · escenario E11-concurrency', () => {
  it('se registra y se construye en las seis variantes', () => {
    for (const v of VARIANTS) expect(buildAnyScenario('E11-concurrency', { profile: 'lakehouse', variantId: v }).status, v).toBe('ok');
    expect(VARIANTS).toHaveLength(6);
  });
  it('rechaza opciones inválidas y es determinista', () => {
    expect(buildE11({ profile: 'warehouse', variantId: 'abort-disjuntas' }).status).toBe('rejected');
    expect(buildE11({ profile: 'lakehouse', variantId: 'x' }).status).toBe('rejected');
    for (const v of VARIANTS) expect(JSON.stringify(run(v))).toBe(JSON.stringify(run(v)));
  });
  it('el resultado final y toda lectura coinciden con el oráculo en todas las variantes', () => {
    for (const v of VARIANTS) for (const q of queriesOf(run(v))) expect(verdictOf(q)?.kind, `${v} · ${q.label}`).toBe('equivalent');
  });
  it('el lector con snapshot fijo no cambia en ninguna variante', () => {
    for (const v of VARIANTS) {
      const qs = queriesOf(run(v));
      expect(total(qs[0]), v).toBe(total(qs[1]));
    }
  });
  it('claves disjuntas: abort y fail-on-any pierden a B; retry publica tras un reintento', () => {
    expect(B('abort-disjuntas')).toMatchObject({ result: 'aborted' });
    expect(B('abort-disjuntas').outcome?.conflictKeys).toEqual([]);
    expect(B('fail-on-any-disjuntas').result).toBe('aborted');
    expect(B('retry-disjuntas').result).toBe('committed');
    expect(B('retry-disjuntas').outcome?.retries).toBe(1);
    expect(finalTotal('retry-disjuntas')).toBe(280000 + 10000 + 5000);
    expect(finalTotal('abort-disjuntas')).toBe(280000 + 10000);
    expect(tx(run('retry-disjuntas')).current).toBe(3);
    expect(tx(run('abort-disjuntas')).current).toBe(2);
  });
  it('misma clave: conflicto por clave y archivo; mismo archivo: conflicto solo por archivo', () => {
    const k = B('retry-misma-clave').outcome!;
    expect(B('retry-misma-clave').result).toBe('aborted');
    expect(k.conflictKeys.some((c) => c.startsWith('clave'))).toBe(true);
    expect(k.conflictKeys.some((c) => c.startsWith('archivo'))).toBe(true);
    const f = B('retry-mismo-archivo').outcome!;
    expect(B('retry-mismo-archivo').result).toBe('aborted');
    expect(f.conflictKeys.length).toBe(1);
    expect(f.conflictKeys[0].startsWith('archivo')).toBe(true);
  });
  it('appends de la misma clave: B aborta por invariante tras reintentar y el total refleja solo A', () => {
    const b = B('retry-appends-misma-clave');
    expect(b.result).toBe('aborted');
    expect(finalTotal('retry-appends-misma-clave')).toBe(300000);
  });
  it('los abortos de B dejan archivos huérfanos y los commits salen del contador del motor', () => {
    for (const v of ['abort-disjuntas', 'retry-misma-clave']) {
      const r = run(v);
      const orphans = storageObjects(stateOf(r, r.steps.length), { includeRaw: true }).filter((o) => o.status === 'orphan').length;
      expect(orphans, v).toBeGreaterThan(0);
      expect(Number(stateOf(r, r.steps.length).counters['aborts']), v).toBe(1);
    }
  });
});
