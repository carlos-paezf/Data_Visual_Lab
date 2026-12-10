/** Decisión 7: matriz escenarios × I1–I23 con el motor y las consultas REALES. Ninguna celda `fail`; toda no-pass lleva motivo. */
import { describe, expect, it } from 'vitest';
import { INVARIANT_IDS } from './dl-b3-invariants';
import { buildMatrixRows, COMBINABLE_PAIRS, evaluateMatrix, labParamSets, summarize } from './dl-bint-matrix';
import type { MatrixCell, MatrixRow } from './dl-bint-matrix';

let rows: MatrixRow[] = [];
let cells: MatrixCell[] = [];

describe('matriz escenarios × invariantes (motor y consultas reales)', () => {
  it('construye las 112 filas: 9 escenarios, 3 variantes del incidente 4, 12 incidentes, 58 parejas y 30 del laboratorio', () => {
    rows = buildMatrixRows();
    const by = (g: string): number => rows.filter((r) => r.group === g).length;
    expect(by('escenario')).toBe(9);
    expect(by('incidente-4')).toBe(3);
    expect(by('incidente')).toBe(12);
    expect(by('pareja')).toBe(COMBINABLE_PAIRS.length);
    expect(COMBINABLE_PAIRS).toHaveLength(58);
    expect(by('laboratorio')).toBe(labParamSets().length);
    expect(rows).toHaveLength(112);
    expect(new Set(rows.map((r) => r.id)).size).toBe(112);
  }, 120000);

  it('ninguna celda falla', () => {
    cells = evaluateMatrix(rows);
    expect(cells).toHaveLength(112 * INVARIANT_IDS.length);
    expect(cells.filter((c) => c.result.status === 'fail').map((c) => `${c.row} ${c.result.id}: ${c.result.detail}`)).toEqual([]);
  }, 300000);

  it('toda celda es pass o not-evaluable, y las not-evaluable declaran un motivo', () => {
    for (const c of cells) {
      expect(['pass', 'not-evaluable']).toContain(c.result.status);
      if (c.result.status === 'not-evaluable') expect(c.result.detail.length, `${c.row} ${c.result.id}`).toBeGreaterThan(10);
    }
  });

  it('el único not-evaluable que queda es I15 (parejas y laboratorio no tienen vista); I21 e I23 se evalúan también con fuente retirada y linaje incompleto', () => {
    const na = summarize(cells).filter((s) => s.notEvaluable > 0);
    expect(na.map((s) => s.id)).toEqual(['I15']);
    const s = Object.fromEntries(na.map((x) => [x.id, x]));
    // I15 se evalúa en las ejecuciones que son un escenario del simulador (las parejas y el laboratorio no tienen vista).
    expect(s['I15'].pass + s['I15'].notEvaluable).toBe(112);
    expect(s['I15'].pass).toBeGreaterThanOrEqual(24);
    // I21 solo cuando la fuente está retirada (7): la reejecución con el cambio nulo se rechaza.
    for (const c of cells.filter((x) => x.result.id === 'I21' && x.result.status === 'not-evaluable')) expect(c.row, c.row).toMatch(/#7/);
    // I23 solo con evidencia perdida (6, E6) o dependencia oculta (11), o configuraciones del laboratorio con pérdida.
    for (const c of cells.filter((x) => x.result.id === 'I23' && x.result.status === 'not-evaluable')) expect(c.row, c.row).toMatch(/E6|#6|#11|lab-/);
  });

  it('cada invariante evaluable pasa en la mayoría de filas (I1–I14, I16–I20, I22 pasan en las 112)', () => {
    for (const s of summarize(cells)) if (!['I15', 'I21', 'I23'].includes(s.id)) expect(s.pass, s.id).toBe(112);
    const i21 = summarize(cells).find((s) => s.id === 'I21')!;
    const i23 = summarize(cells).find((s) => s.id === 'I23')!;
    expect(i21.pass + i21.notEvaluable).toBe(112);
    expect(i23.pass + i23.notEvaluable).toBe(112);
    expect(i21.pass).toBeGreaterThan(90);
    expect(i23.pass).toBeGreaterThan(70);
  });
});
