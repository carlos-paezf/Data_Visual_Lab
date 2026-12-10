/** Arnés I1–I23 sobre `miniRun` (fixture B0), sobre ejecuciones reales del motor (B1) y con mutantes que deben detectarse. */
import { describe, expect, it } from 'vitest';
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { SCENARIO_IDS, SCENARIOS } from '../src/simulations/data-lineage/domain/data/scenario';
import type { PipelineRun } from '../src/simulations/data-lineage/domain/types';
import { fakeQueryLineage } from './dl-b3-doubles';
import { miniRun } from './dl-helpers';
import { check, failures, INVARIANT_IDS } from './dl-b3-invariants';

const DEPS = { queryLineage: fakeQueryLineage, runPipeline: (c: Parameters<typeof runPipeline>[0]) => runPipeline(c) };
const real = (id: (typeof SCENARIO_IDS)[number]): PipelineRun => {
  const r = runPipeline(SCENARIOS[id]);
  if (r.status !== 'ok') throw new Error(id);
  return r.run;
};
const byId = (rs: ReturnType<typeof check>, id: string) => rs.find((r) => r.id === id)!;

describe('arnés de invariantes', () => {
  it('devuelve exactamente I1–I23 en orden', () => {
    expect(check(miniRun()).map((r) => r.id)).toEqual(INVARIANT_IDS);
  });

  it('sin dependencias: lo puro pasa y el resto es not-evaluable o pending, nunca pass', () => {
    const rs = check(miniRun());
    expect(failures(rs)).toEqual([]);
    for (const id of ['I2', 'I3', 'I4', 'I10', 'I12', 'I14', 'I16', 'I17', 'I22']) expect(byId(rs, id).status, `${id} ${byId(rs, id).detail}`).toBe('pass');
    for (const id of ['I1', 'I5', 'I6', 'I7', 'I8', 'I11', 'I18', 'I19', 'I20', 'I23']) expect(byId(rs, id).status, id).toBe('not-evaluable');
    for (const id of ['I9', 'I15', 'I21']) expect(byId(rs, id).status).toBe('pending');
  });

  for (const id of SCENARIO_IDS) {
    it(`motor real, escenario ${id}: ningún invariante falla con el motor y el doble de consultas`, () => {
      const rs = check(real(id), DEPS);
      expect(failures(rs).map((f) => `${f.id}: ${f.detail}`)).toEqual([]);
    });
  }

  it('con motor y consultas inyectados, S0 cumple los invariantes evaluables', () => {
    const rs = check(real('S0'), DEPS);
    for (const id of ['I1', 'I2', 'I3', 'I4', 'I5', 'I6', 'I8', 'I10', 'I11', 'I12', 'I13', 'I14', 'I16', 'I17', 'I18', 'I19', 'I22', 'I23']) expect(byId(rs, id).status, `${id} ${byId(rs, id).detail}`).toBe('pass');
  });
});

describe('mutantes: el arnés los detecta', () => {
  const clone = (run: PipelineRun): PipelineRun => JSON.parse(JSON.stringify(run)) as PipelineRun;

  it('rompe la conservación de filas (I12)', () => {
    const m = clone(real('S0'));
    const op = m.runs.flatMap((r) => r.ops).find((o) => o.op === 'validate')!;
    (op as { rejected: number }).rejected += 1;
    expect(byId(check(m), 'I12').status).toBe('fail');
  });

  it('rompe la monotonía de versiones (I16) y la secuencia (I16)', () => {
    const m = clone(real('S0'));
    (m.versions[0] as { version: number }).version = 3;
    expect(byId(check(m), 'I16').status).toBe('fail');
    const n = clone(real('S0'));
    (n.events[2] as { seq: number }).seq = 99;
    expect(byId(check(n), 'I16').status).toBe('fail');
  });

  it('presenta como confirmada una arista sin evidencia (I4)', () => {
    const m = clone(real('S0'));
    const e = m.emitted.edges.find((x) => x.status === 'confirmed')!;
    (e as unknown as { evidence: unknown[] }).evidence = [];
    expect(byId(check(m), 'I4').status).toBe('fail');
  });

  it('introduce un valor no seguro (I14)', () => {
    const m = clone(real('S0'));
    const k = Object.keys(m.tables).find((x) => x.startsWith('raw.transacciones'))!;
    (m.tables as Record<string, unknown[][]>)[k][0][2] = 2 ** 60;
    expect(byId(check(m), 'I14').status).toBe('fail');
  });

  it('filtra un valor restringido a una traza (I13)', () => {
    const m = clone(real('S0'));
    (m.runs[0] as { reason?: string }).reason = 'fallo en 900100001' as never;
    expect(byId(check(m, DEPS), 'I13').status).toBe('fail');
  });

  it('una arista de columna sin arista de tabla (I22) y un identificador roto (I17)', () => {
    const m = clone(real('S0'));
    (m.emitted as unknown as { edges: unknown[] }).edges = m.emitted.edges.filter((e) => !(e.level === 'table' && e.to === 'tbl:silver.ventas'));
    expect(byId(check(m), 'I22').status).toBe('fail');
    const n = clone(real('S0'));
    (n.emitted.nodes[0] as { id: string }).id = 'roto';
    expect(byId(check(n), 'I17').status).toBe('fail');
  });

  it('un cambio de Gold que el oráculo no explica (I10)', () => {
    const m = clone(real('S0'));
    const key = Object.keys(m.tables).find((x) => x.startsWith('gold.ventas_ciudad'))!;
    (m.tables as Record<string, unknown[][]>)[key][0][1] = 1;
    expect(byId(check(m), 'I10').status).toBe('fail');
  });

  it('un fallo interno del arnés es un fail, no una excepción', () => {
    const m = clone(real('S0'));
    (m as { runs: unknown }).runs = null;
    expect(() => check(m)).not.toThrow();
    expect(failures(check(m)).length).toBeGreaterThan(0);
  });
});
