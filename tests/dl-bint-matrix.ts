/**
 * Matriz escenarios × invariantes de B-int: 112 ejecuciones del motor REAL (S0, E1–E8, las tres variantes del incidente 4,
 * cada incidente solo, las parejas combinables y 30 configuraciones generadas del laboratorio) evaluadas con I1–I23 usando
 * el `queryLineage` REAL. Cada celda debe ser `pass` o `not-evaluable` con motivo; nunca `fail`.
 */
import { createRng } from '../src/shared/random/rng';
import { SCENARIOS, SCENARIO_IDS, INCIDENT4_CONFLICTING, INCIDENT4_JOIN_DUPLICATION, INCIDENT4_RECOVERED } from '../src/simulations/data-lineage/domain/data/scenario';
import { INCIDENTS, comboProblem } from '../src/simulations/data-lineage/domain/incidents';
import { labExecute } from '../src/simulations/data-lineage/domain/lab';
import type { PipelineConfig } from '../src/simulations/data-lineage/domain/contract';
import type { PipelineRun } from '../src/simulations/data-lineage/domain/types';
import { check, INVARIANT_IDS } from './dl-b3-invariants';
import type { InvariantResult } from './dl-b3-invariants';
import { REAL_DEPS, runReal } from './dl-bint-deps';

export interface MatrixRow {
  readonly id: string;
  readonly group: 'escenario' | 'incidente-4' | 'incidente' | 'pareja' | 'laboratorio';
  readonly run: PipelineRun;
}

/** Configuración tras activar, en orden de id, los incidentes dados (como `runIncidentCombo`). */
export function activated(ids: readonly number[]): PipelineConfig {
  let config = SCENARIOS.S0;
  let probe = runReal(config);
  for (const id of [...ids].sort((a, b) => a - b)) {
    const d = INCIDENTS.find((x) => x.id === id);
    if (!d) throw new Error(`incidente ${id}`);
    config = d.activation.apply(config, probe);
    probe = runReal(config);
  }
  return config;
}

/** Parejas combinables (las 58 que `comboProblem` admite). */
export const COMBINABLE_PAIRS: readonly (readonly [number, number])[] = (() => {
  const out: [number, number][] = [];
  for (let a = 1; a <= 12; a++) for (let b = a + 1; b <= 12; b++) if (comboProblem([a, b]) === null) out.push([a, b]);
  return out;
})();

/** 30 parámetros del laboratorio, deterministas (semilla fija) y variados: duplicados, huérfanas, dimensión repetida, pérdidas, deriva. */
export function labParamSets(count = 30): Record<string, unknown>[] {
  const rng = createRng(20261209);
  return Array.from({ length: count }, (_, i) => ({
    sourceRows: rng.int(12, 120),
    customers: rng.int(3, 20),
    cities: rng.int(1, 6),
    rejectPct: rng.int(0, 25),
    duplicatePct: rng.int(0, 20),
    orphanPct: rng.int(0, 15),
    conflictingPct: rng.int(0, 10),
    dimDuplicatePct: rng.pick([0, 0, 10, 20]),
    dimConflicting: i % 5 === 0,
    dedupePolicy: i % 3 === 0 ? 'keep-last' : 'keep-first',
    epochs: rng.int(1, 4),
    evidenceLoss: i % 6 === 1 ? ['join'] : i % 6 === 3 ? ['validate', 'aggregate'] : [],
    catalogMissing: i % 4 === 2 ? 1 : 0,
    catalogStale: i % 5 === 3 ? 1 : 0,
    inference: i % 7 === 0,
    seed: 1000 + i,
  }));
}

export function buildMatrixRows(): MatrixRow[] {
  const rows: MatrixRow[] = [];
  for (const id of SCENARIO_IDS) rows.push({ id, group: 'escenario', run: runReal(SCENARIOS[id]) });
  rows.push({ id: 'INC4·duplicada', group: 'incidente-4', run: runReal(INCIDENT4_JOIN_DUPLICATION) });
  rows.push({ id: 'INC4·recuperada', group: 'incidente-4', run: runReal(INCIDENT4_RECOVERED) });
  rows.push({ id: 'INC4·contradictoria', group: 'incidente-4', run: runReal(INCIDENT4_CONFLICTING) });
  for (const d of INCIDENTS) rows.push({ id: `#${d.id} ${d.key}`, group: 'incidente', run: runReal(activated([d.id])) });
  for (const [a, b] of COMBINABLE_PAIRS) rows.push({ id: `#${a}+#${b}`, group: 'pareja', run: runReal(activated([a, b])) });
  labParamSets().forEach((p, i) => {
    const r = labExecute(p, REAL_DEPS);
    if (r.status !== 'ok') throw new Error(`laboratorio ${i}: ${r.status}`);
    rows.push({ id: `lab-${String(i + 1).padStart(2, '0')}`, group: 'laboratorio', run: r.run });
  });
  return rows;
}

export interface MatrixCell {
  readonly row: string;
  readonly group: MatrixRow['group'];
  readonly result: InvariantResult;
}

export function evaluateMatrix(rows: readonly MatrixRow[]): MatrixCell[] {
  const out: MatrixCell[] = [];
  for (const r of rows) for (const result of check(r.run, REAL_DEPS)) out.push({ row: r.id, group: r.group, result });
  return out;
}

/** Resumen por invariante: cuántas celdas pasan y cuántas no son evaluables (con la lista de motivos distintos). */
export function summarize(cells: readonly MatrixCell[]): { id: string; pass: number; notEvaluable: number; fail: number; reasons: string[] }[] {
  return INVARIANT_IDS.map((id) => {
    const mine = cells.filter((c) => c.result.id === id);
    const reasons = [...new Set(mine.filter((c) => c.result.status === 'not-evaluable').map((c) => c.result.detail))].sort();
    return { id, pass: mine.filter((c) => c.result.status === 'pass').length, notEvaluable: mine.filter((c) => c.result.status === 'not-evaluable').length, fail: mine.filter((c) => c.result.status === 'fail').length, reasons };
  });
}
