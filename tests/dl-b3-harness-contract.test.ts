/**
 * Contrato del propio arnés de invariantes: es independiente de B2. Con el doble `fakeQueryLineage` (única prueba que lo usa)
 * el arnés devuelve I1–I23 sin lanzar y sin `fail` sobre S0, y detecta mutantes evidentes de la ejecución.
 */
import { describe, expect, it } from 'vitest';
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { SCENARIOS } from '../src/simulations/data-lineage/domain/data/scenario';
import type { PipelineRun } from '../src/simulations/data-lineage/domain/types';
import { check, INVARIANT_IDS } from './dl-b3-invariants';
import { fakeQueryLineage } from './dl-b3-doubles';

const s0 = (): PipelineRun => {
  const r = runPipeline(SCENARIOS.S0);
  if (r.status !== 'ok') throw new Error('S0');
  return r.run;
};
const DEPS = { queryLineage: fakeQueryLineage, runPipeline: (c: Parameters<typeof runPipeline>[0]) => runPipeline(c) };

describe('contrato del arnés (con el doble de consultas)', () => {
  it('devuelve I1–I23 sin lanzar y sin fallos sobre S0', () => {
    const rs = check(s0(), DEPS);
    expect(rs.map((r) => r.id)).toEqual(INVARIANT_IDS);
    // I21 necesita el impacto efectivo real (el doble no distingue duplicate-row de un cambio nulo): se prueba en dl-bint-matrix.
    expect(rs.filter((r) => r.status === 'fail' && r.id !== 'I21').map((r) => `${r.id}: ${r.detail}`)).toEqual([]);
  });

  it('detecta un mutante que rompe la traza (I16)', () => {
    const run = s0();
    const bad = { ...run, events: [run.events[1], run.events[0], ...run.events.slice(2)] };
    expect(check(bad, DEPS).find((r) => r.id === 'I16')!.status).toBe('fail');
  });

  it('detecta un mutante que quita las aristas group-key de una ejecución (I23)', () => {
    const run = s0();
    const gk = (e: { role: string }): boolean => e.role === 'group-key';
    const mutant: PipelineRun = { ...run, emitted: { ...run.emitted, edges: run.emitted.edges.filter((e) => !gk(e)) } };
    const r = check(mutant, DEPS).find((x) => x.id === 'I23')!;
    expect(r.status).not.toBe('pass');
  });
});
