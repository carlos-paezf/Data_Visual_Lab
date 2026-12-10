/** Repetición (A10, I9): `stateAt` por prefijo equivale al pliegue de `applyEvent`; el guion cubre todos los eventos. */
import { describe, expect, it } from 'vitest';
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { SCENARIO_IDS, SCENARIOS } from '../src/simulations/data-lineage/domain/data/scenario';
import { applyEvent, EMPTY_REPLAY, replayAll, stateAt, statesEqual, stepCount, traceProblems, visibleEdgeIds } from '../src/simulations/data-lineage/domain/replay';
import { buildSteps } from '../src/simulations/data-lineage/domain/steps';
import type { PipelineRun } from '../src/simulations/data-lineage/domain/types';
import { miniRun } from './dl-helpers';

const real = (id: (typeof SCENARIO_IDS)[number]): PipelineRun => {
  const r = runPipeline(SCENARIOS[id]);
  if (r.status !== 'ok') throw new Error(id);
  return r.run;
};

describe('repetición de la traza', () => {
  for (const id of SCENARIO_IDS) {
    it(`${id}: saltar al paso k equivale a reproducir hasta k, para todo k`, () => {
      const run = real(id);
      const fold = replayAll(run);
      expect(fold).toHaveLength(stepCount(run) + 1);
      for (let k = 0; k <= stepCount(run); k++) expect(statesEqual(stateAt(run, k), fold[k]), `${id} k=${k}`).toBe(true);
      expect(traceProblems(run)).toEqual([]);
    });
  }

  it('retroceder, reiniciar y repetir no cambian el resultado (orden arbitrario de saltos)', () => {
    const run = real('E7');
    const n = stepCount(run);
    const order = [n, 0, Math.floor(n / 2), 3, n, 1, Math.floor(n / 2)];
    const first = order.map((k) => JSON.stringify(stateAt(run, k)));
    const second = order.map((k) => JSON.stringify(stateAt(run, k)));
    expect(second).toEqual(first);
    expect(JSON.stringify(stateAt(run, n))).toBe(JSON.stringify(replayAll(run)[n]));
  });

  it('acota k fuera de rango y rechaza valores no finitos', () => {
    const run = miniRun();
    expect(stateAt(run, -5)).toBe(EMPTY_REPLAY);
    expect(stateAt(run, Number.NaN)).toBe(EMPTY_REPLAY);
    expect(statesEqual(stateAt(run, 10 ** 9), replayAll(run)[run.events.length])).toBe(true);
  });

  it('applyEvent es pura', () => {
    const run = real('S0');
    const s0 = JSON.stringify(EMPTY_REPLAY);
    const s1 = applyEvent(EMPTY_REPLAY, run.events[0]);
    expect(JSON.stringify(EMPTY_REPLAY)).toBe(s0);
    expect(s1.seq).toBe(1);
    expect(s1.activeRun).not.toBeNull();
  });

  it('las aristas visibles crecen de forma monótona y al final son todas las emitidas', () => {
    const run = real('S0');
    let prev = 0;
    for (let k = 0; k <= stepCount(run); k++) {
      const n = visibleEdgeIds(run, k).length;
      expect(n).toBeGreaterThanOrEqual(prev);
      prev = n;
    }
    expect(prev).toBe(run.emitted.edges.length);
  });

  it('un mutante que reordena eventos o rompe la secuencia se detecta', () => {
    const run = real('S0');
    const bad = { ...run, events: [run.events[1], run.events[0], ...run.events.slice(2)] };
    expect(traceProblems(bad).length).toBeGreaterThan(0);
    const swapped = { ...run, events: run.events.map((e, i) => (i === 3 ? { ...e, at: -1 } : e)) };
    expect(traceProblems(swapped).length).toBeGreaterThan(0);
  });
});

describe('guion paso a paso', () => {
  it('hay un paso por evento, en orden, con texto en español y sin valores restringidos (I13)', () => {
    const run = real('E5');
    const steps = buildSteps(run);
    expect(steps).toHaveLength(run.events.length);
    expect(steps.map((s) => s.seq)).toEqual(run.events.map((e) => e.seq));
    for (const s of steps) {
      expect(s.title.length).toBeGreaterThan(3);
      expect(s.detail).not.toMatch(/9001000\d\d/);
    }
    expect(steps.some((s) => /Falla/.test(s.detail))).toBe(true);
  });

  it('es determinista y se vacía sin eventos', () => {
    const run = real('S0');
    expect(JSON.stringify(buildSteps(run))).toBe(JSON.stringify(buildSteps(run)));
    expect(buildSteps({ events: [], runs: [] })).toEqual([]);
  });
});
