/**
 * Pruebas directas del oráculo (I10, línea B3): las cifras de §4.3/A2 se comprueban SIN motor, contra el oráculo
 * independiente. Las cifras salen de la especificación (S0 280 000; E1 295 000; E2 225 000 con Medellín ausente; E3 205 000;
 * E4 175 000 con T006 rechazada; E8 775 000; incidente 4 380 000) y se contrastan con el fixture de B0 (`miniRun`).
 */
import { describe, expect, it } from 'vitest';
import {
  cellKey,
  compareWithOracle,
  consumersOf,
  diffCells,
  oracleApply,
  oracleApplyChecked,
  oracleApplyRule,
  oracleCell,
  oracleCells,
  oracleEffectiveImpact,
  oracleStateAt,
  oracleSummary,
} from '../src/simulations/data-lineage/domain/reference';
import type { OracleOptions, OracleSummary } from '../src/simulations/data-lineage/domain/reference';
import { deepFreeze } from '../src/simulations/data-lineage/domain/util/freeze';
import type { Change, PipelineConfig, RuleSpec } from '../src/simulations/data-lineage/domain/contract';
import { buildMiniRun, miniRun, S0_EXPECTED, s0Config } from './dl-helpers';

const OPTS: OracleOptions = { dedupePolicy: 'keep-first', dimensionDedupe: false };

function run(changes: readonly Change[], opts: OracleOptions = OPTS): OracleSummary {
  const base = s0Config();
  let sources = base.sources;
  let rule: RuleSpec = base.rule;
  for (const c of changes) {
    sources = oracleApply(sources, c);
    rule = oracleApplyRule(rule, c);
  }
  return oracleSummary(sources, rule, opts);
}
function ok(s: OracleSummary): Extract<OracleSummary, { status: 'ok' }> {
  if (s.status !== 'ok') throw new Error(`se esperaba ok y fue ${s.status}`);
  return s;
}
const cityMap = (s: OracleSummary): Record<string, number> => Object.fromEntries(ok(s).cities.map((c) => [c.city, c.total]));
const ids = (list: readonly { txn: string; occurrence: number }[]): string[] => list.map((c) => `${c.txn}#${c.occurrence}`);

const setCell = (source: 'ventas' | 'clientes', key: string, column: string, value: string | number, occurrence = 1): Change => ({ kind: 'set-cell', source, row: { key, occurrence }, column, value });
const RULE_GE_60K: Change = { kind: 'set-rule', rule: { id: 'importe-positivo', version: 2, column: 'importe_cop', min: 60000, inclusive: true } };

describe('oráculo: S0 y escenarios de §4.3 (cifras de la especificación)', () => {
  it('S0: Bogotá 175 000, Medellín 50 000, Cali 55 000 y total 280 000', () => {
    const s = ok(run([]));
    expect(cityMap(s)).toEqual({ ...S0_EXPECTED.cities });
    expect(s.total).toBe(S0_EXPECTED.total);
    expect(s.total).toBe(280000);
  });

  it('S0: contribuyentes al total, disposiciones y conservación 7 = 4 + 1 + 1 + 1 (I2, I12)', () => {
    const s = ok(run([]));
    expect(ids(s.totalContributors)).toEqual([...S0_EXPECTED.contributors]);
    expect(s.totalContributors.every((c) => c.multiplicity === 1)).toBe(true);
    expect(s.dispositions['T004#1']).toBe('rejected');
    expect(s.dispositions['T001#2']).toBe('duplicate');
    expect(s.dispositions['T006#1']).toBe('orphan');
    expect(Object.values(s.dispositions).filter((d) => d === 'passed')).toHaveLength(4);
    expect(s.counts).toMatchObject({ ...S0_EXPECTED.conservation, conflictingDuplicates: 0, fanOutExtra: 0, silverRows: 4 });
    const c = s.counts;
    expect(c.rowsIn).toBe(c.passed + c.rejected + c.duplicates + c.orphans);
    // I2: las rechazadas, duplicadas y huérfanas nunca son contribuyentes.
    const contributors = new Set(ids(s.totalContributors));
    for (const k of ['T004#1', 'T001#2', 'T006#1']) expect(contributors.has(k)).toBe(false);
  });

  it('S0: Bogotá reconstruye con T001 y T003; el reenvío de T001 es duplicado exacto del original', () => {
    const s = ok(run([]));
    const bogota = s.cities.find((c) => c.city === 'Bogotá');
    expect(ids(bogota?.contributors ?? [])).toEqual(['T001#1', 'T003#1']);
    expect(bogota?.count).toBe(2);
    const dup = s.fates.find((f) => f.txn === 'T001' && f.occurrence === 2);
    expect(dup).toMatchObject({ disposition: 'duplicate', ofOrdinal: 1, exact: true });
  });

  it('E1: T002 → 65 000 da 295 000 y los mismos contribuyentes', () => {
    const s = ok(run([setCell('ventas', 'T002', 'importe_cop', 65000)]));
    expect(cityMap(s)).toEqual({ Bogotá: 175000, Medellín: 65000, Cali: 55000 });
    expect(s.total).toBe(295000);
    expect(ids(s.totalContributors)).toEqual([...S0_EXPECTED.contributors]);
  });

  it('E2: C02 → Bogotá da 225 000, Medellín AUSENTE (no 0), Cali 55 000 y total 280 000', () => {
    const s = ok(run([setCell('clientes', 'C02', 'ciudad', 'Bogotá')]));
    expect(cityMap(s)).toEqual({ Bogotá: 225000, Cali: 55000 });
    expect(s.cities.find((c) => c.city === 'Medellín')).toBeUndefined();
    expect(oracleCell(s, { dataset: 'gold.ventas_ciudad', rowKey: 'Medellín', column: 'total_cop' })).toEqual({ kind: 'absent', reason: 'no-group-rows' });
    expect(oracleCell(s, { dataset: 'ind.ventas_por_ciudad', rowKey: 'Medellín', column: 'total_cop' }).kind).toBe('absent');
    expect(s.total).toBe(280000);
    expect(ids(s.totalContributors)).toEqual([...S0_EXPECTED.contributors]);
    // T002 pasa al grupo Bogotá.
    expect(ids(s.cities.find((c) => c.city === 'Bogotá')?.contributors ?? [])).toEqual(['T001#1', 'T002#1', 'T003#1']);
  });

  it('E3: eliminar T003 da 205 000 (Bogotá 100 000) y T001, T002, T007 contribuyen', () => {
    const s = ok(run([{ kind: 'delete-row', source: 'ventas', row: { key: 'T003' } }]));
    expect(cityMap(s)).toEqual({ Bogotá: 100000, Medellín: 50000, Cali: 55000 });
    expect(s.total).toBe(205000);
    expect(ids(s.totalContributors)).toEqual(['T001#1', 'T002#1', 'T007#1']);
    expect(s.counts.rowsIn).toBe(6);
  });

  it('E4: regla importe ≥ 60 000 da 175 000; T002 y T007 se rechazan; T006 es RECHAZADA por la regla y no huérfana (A2)', () => {
    const s = ok(run([RULE_GE_60K]));
    expect(cityMap(s)).toEqual({ Bogotá: 175000 });
    expect(s.total).toBe(175000);
    expect(ids(s.totalContributors)).toEqual(['T001#1', 'T003#1']);
    for (const k of ['T002#1', 'T004#1', 'T006#1', 'T007#1']) expect(s.dispositions[k], k).toBe('rejected');
    expect(s.dispositions['T001#2']).toBe('duplicate');
    expect(s.counts).toMatchObject({ rowsIn: 7, passed: 2, rejected: 4, duplicates: 1, orphans: 0 });
    expect(7).toBe(2 + 4 + 1 + 0);
    // Medellín y Cali quedan ausentes, nunca 0.
    for (const city of ['Medellín', 'Cali']) expect(oracleCell(s, { dataset: 'ind.ventas_por_ciudad', rowKey: city, column: 'total_cop' }).kind).toBe('absent');
  });

  it('E5: renombrar importe_cop → monto_cop hace fallar la VALIDACIÓN con column-not-found (A2); no se adivina el renombre', () => {
    const s = run([{ kind: 'rename-column', source: 'ventas', from: 'importe_cop', to: 'monto_cop' }]);
    expect(s).toEqual({ status: 'failed', failedAt: 'validate', reason: 'column-not-found', column: 'importe_cop' });
    expect(oracleCell(s, { dataset: 'gold.ventas_ciudad', rowKey: 'Bogotá', column: 'total_cop' }).kind).toBe('unavailable');
  });

  it('E8: T007 = 550 000 da Cali 550 000 y total 775 000', () => {
    const s = ok(run([setCell('ventas', 'T007', 'importe_cop', 550000)]));
    expect(cityMap(s)).toEqual({ Bogotá: 175000, Medellín: 50000, Cali: 550000 });
    expect(s.total).toBe(775000);
    expect(775000 - 280000).toBe(495000);
  });

  it('E6 (pérdida de evidencia) no cambia los valores: el oráculo da lo mismo que S0', () => {
    expect(ok(run([])).total).toBe(280000);
  });

  it('E7: la época 1 (T002 = 65 000) da 295 000 y la época 0 conserva 280 000', () => {
    const cfg: PipelineConfig = { ...s0Config(), epochs: [{ label: 'E7', at: 5000, reprocess: true, changes: [setCell('ventas', 'T002', 'importe_cop', 65000)] }] };
    const at = (e: number): OracleSummary => {
      const st = oracleStateAt(cfg, e);
      if (!st) throw new Error('época inexistente');
      return oracleSummary(st.sources, st.rule, OPTS);
    };
    expect(ok(at(0)).total).toBe(280000);
    expect(ok(at(1)).total).toBe(295000);
    expect(oracleStateAt(cfg, 2)).toBeNull();
    expect(oracleStateAt(cfg, -1)).toBeNull();
    expect(oracleStateAt(cfg, 0.5)).toBeNull();
  });
});

describe('oráculo: join con fan-out e incidente 4', () => {
  const dupC01: Change = { kind: 'duplicate-row', source: 'clientes', row: { key: 'C01' } };

  it('C01 duplicado en CRM: Bogotá 275 000, Total 380 000 y T001 contribuye DOS veces (multiplicity 2)', () => {
    const s = ok(run([dupC01]));
    expect(cityMap(s)).toEqual({ Bogotá: 275000, Medellín: 50000, Cali: 55000 });
    expect(s.total).toBe(380000);
    expect(s.counts).toMatchObject({ rowsIn: 7, passed: 4, rejected: 1, duplicates: 1, orphans: 1, fanOutExtra: 1, silverRows: 5 });
    const t001 = s.totalContributors.find((c) => c.txn === 'T001');
    expect(t001).toMatchObject({ multiplicity: 2, amount: 100000, contribution: 200000 });
    // 4 contribuyentes distintos, 5 aportes: la interfaz debe mostrar las dos cifras.
    expect(s.totalContributors).toHaveLength(4);
    expect(s.totalContributors.reduce((a, c) => a + c.multiplicity, 0)).toBe(5);
    expect(s.totalContributors.reduce((a, c) => a + c.contribution, 0)).toBe(380000);
  });

  it('recuperación: deduplicar la dimensión vuelve a 280 000', () => {
    const s = ok(run([dupC01], { ...OPTS, dimensionDedupe: true }));
    expect(s.total).toBe(280000);
    expect(cityMap(s)).toEqual({ ...S0_EXPECTED.cities });
    expect(s.counts.fanOutExtra).toBe(0);
  });

  it('dimensión contradictoria (C01 repetido con otra ciudad): el total es 380 000 y T001 aporta a Bogotá Y a Medellín', () => {
    const s = ok(run([{ kind: 'duplicate-row', source: 'clientes', row: { key: 'C01' }, override: { ciudad: 'Medellín' } }]));
    expect(cityMap(s)).toEqual({ Bogotá: 175000, Medellín: 150000, Cali: 55000 });
    expect(s.total).toBe(380000);
    const inCity = (city: string): string[] => ids(s.cities.find((c) => c.city === city)?.contributors ?? []);
    expect(inCity('Bogotá')).toContain('T001#1');
    expect(inCity('Medellín')).toContain('T001#1');
    expect(s.totalContributors.find((c) => c.txn === 'T001')?.multiplicity).toBe(2);
    // Con deduplicación de la dimensión se conserva la PRIMERA fila (keep-first): Bogotá.
    expect(ok(run([{ kind: 'duplicate-row', source: 'clientes', row: { key: 'C01' }, override: { ciudad: 'Medellín' } }], { ...OPTS, dimensionDedupe: true })).total).toBe(280000);
  });
});

describe('oráculo: duplicados contradictorios y disposición única (A2)', () => {
  const conflicting: Change = { kind: 'duplicate-row', source: 'ventas', row: { key: 'T001' }, override: { importe_cop: 90000 } };

  it('keep-first: sobrevive el original, el reenvío exacto y el contradictorio son duplicados y solo uno contribuye', () => {
    const s = ok(run([conflicting]));
    expect(s.total).toBe(280000);
    expect(s.fates.filter((f) => f.txn === 'T001').map((f) => [f.occurrence, f.disposition, f.exact ?? null])).toEqual([
      [1, 'passed', null],
      [2, 'duplicate', true],
      [3, 'duplicate', false],
    ]);
    expect(s.counts).toMatchObject({ duplicates: 2, conflictingDuplicates: 1, rowsIn: 8 });
    expect(s.counts.rowsIn).toBe(s.counts.passed + s.counts.rejected + s.counts.duplicates + s.counts.orphans);
  });

  it('keep-last: sobrevive el último (90 000), nunca se descarta en silencio y la suma cambia', () => {
    const s = ok(run([conflicting], { ...OPTS, dedupePolicy: 'keep-last' }));
    expect(cityMap(s)).toEqual({ Bogotá: 165000, Medellín: 50000, Cali: 55000 });
    expect(s.total).toBe(270000);
    expect(s.dispositions['T001#3']).toBe('passed');
    expect(s.fates.find((f) => f.txn === 'T001' && f.occurrence === 1)).toMatchObject({ disposition: 'duplicate', ofOrdinal: 8, exact: false });
    expect(s.counts.conflictingDuplicates).toBe(2);
  });

  it('un duplicado exacto no cambia el agregado con ninguna política', () => {
    expect(ok(run([], { ...OPTS, dedupePolicy: 'keep-last' })).total).toBe(280000);
  });

  it('disposición única: una copia con importe negativo es rechazada (no duplicada) y la válida sobrevive', () => {
    const s = ok(run([setCell('ventas', 'T001', 'importe_cop', -5)]));
    expect(s.dispositions['T001#1']).toBe('rejected');
    expect(s.dispositions['T001#2']).toBe('passed');
    expect(s.total).toBe(280000);
    // Los contribuyentes salen por ordinal de origen: T001#2 es la fila 5.
    expect(ids(s.totalContributors)).toEqual(['T002#1', 'T003#1', 'T001#2', 'T007#1']);
    expect(s.counts).toMatchObject({ rejected: 2, duplicates: 0, orphans: 1, passed: 4 });
  });

  it('borrar el ORIGINAL de un duplicado no cambia ningún valor: el reenvío lo sustituye', () => {
    const base = ok(run([]));
    const s = ok(run([{ kind: 'delete-row', source: 'ventas', row: { key: 'T001', occurrence: 1 } }]));
    expect(s.total).toBe(base.total);
    expect(cityMap(s)).toEqual(cityMap(base));
    expect(ids(s.totalContributors).sort()).toEqual(ids(base.totalContributors).sort());
    expect(s.counts.duplicates).toBe(0);
  });
});

describe('oráculo: cambios (oracleApply) y estados no evaluables', () => {
  it('no muta la entrada (congelada) y un cambio inaplicable devuelve las fuentes intactas', () => {
    const cfg = deepFreeze(s0Config());
    const next = oracleApply(cfg.sources, setCell('ventas', 'T002', 'importe_cop', 1));
    expect(next).not.toBe(cfg.sources);
    expect(cfg.sources.ventas.rows[1]['importe_cop']).toBe(50000);
    expect(oracleApply(cfg.sources, { kind: 'delete-row', source: 'ventas', row: { key: 'T999' } })).toBe(cfg.sources);
    const bad = oracleApplyChecked(cfg.sources, { kind: 'delete-row', source: 'ventas', row: { key: 'T999' } });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.reason).not.toMatch(/\d{6}/);
  });

  it('rechaza con motivo selector, columna y ocurrencia inexistentes', () => {
    const src = s0Config().sources;
    for (const c of [
      setCell('ventas', 'T002', 'no_existe', 1),
      setCell('ventas', 'T001', 'importe_cop', 1, 3),
      { kind: 'duplicate-row', source: 'ventas', row: { key: 'T001' }, override: { x: 1 } } as Change,
      { kind: 'rename-column', source: 'ventas', from: 'fecha', to: 'txn' } as Change,
      { kind: 'rename-column', source: 'ventas', from: 'nada', to: 'otra' } as Change,
      { kind: 'delete-row', source: 'clientes', row: { key: 'C01', occurrence: 0 } } as Change,
    ]) {
      const r = oracleApplyChecked(src, c);
      expect(r.ok, JSON.stringify(c)).toBe(false);
    }
  });

  it('retirar una fuente falla en la ingesta (source-unavailable)', () => {
    expect(run([{ kind: 'drop-source', source: 'ventas' }])).toMatchObject({ status: 'failed', failedAt: 'ingest', reason: 'source-unavailable' });
    expect(run([{ kind: 'drop-source', source: 'clientes' }])).toMatchObject({ status: 'failed', failedAt: 'ingest' });
  });

  it('renombrar una clave de join falla en la integración; el renombre de la clave de dedupe, en la deduplicación', () => {
    expect(run([{ kind: 'rename-column', source: 'ventas', from: 'cliente', to: 'cliente_id' }])).toMatchObject({ status: 'failed', failedAt: 'join', column: 'cliente' });
    expect(run([{ kind: 'rename-column', source: 'ventas', from: 'txn', to: 'id_txn' }])).toMatchObject({ status: 'failed', failedAt: 'dedupe', column: 'txn' });
    expect(run([{ kind: 'rename-column', source: 'clientes', from: 'ciudad', to: 'municipio' }])).toMatchObject({ status: 'failed', failedAt: 'project', column: 'ciudad' });
  });

  it('un importe no entero o la suma fuera del entero seguro dan not-evaluable, no un número aproximado (I14)', () => {
    expect(run([setCell('ventas', 'T002', 'importe_cop', 0.5)]).status).toBe('not-evaluable');
    const big = Number.MAX_SAFE_INTEGER - 10;
    const r = run([setCell('ventas', 'T001', 'importe_cop', big), setCell('ventas', 'T003', 'importe_cop', big)]);
    expect(r.status).toBe('not-evaluable');
  });

  it('sin filas contribuyentes el total está ausente (no 0)', () => {
    const s = ok(run([{ kind: 'set-rule', rule: { id: 'importe-positivo', version: 2, column: 'importe_cop', min: 1_000_000, inclusive: true } }]));
    expect(s.cities).toHaveLength(0);
    expect(s.total).toBeNull();
    expect(oracleCell(s, { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' })).toEqual({ kind: 'absent', reason: 'no-group-rows' });
  });

  it('celdas no modeladas dan unavailable con motivo', () => {
    const s = run([]);
    expect(oracleCell(s, { dataset: 'silver.ventas', rowKey: '1', column: 'importe_cop' }).kind).toBe('unavailable');
    expect(oracleCell(s, { dataset: 'ind.total_ventas', rowKey: 'x', column: 'total_cop' }).kind).toBe('unavailable');
  });

  it('es determinista y estable ante repetición', () => {
    const a = JSON.stringify(run([]));
    expect(JSON.stringify(run([]))).toBe(a);
  });
});

describe('oráculo: impacto efectivo como diff de una reejecución completa', () => {
  const cfg = s0Config();
  const effective = (change: Change) => oracleEffectiveImpact(cfg.sources, cfg.rule, OPTS, change);
  const T = cellKey('ind.total_ventas', '*', 'total_cop');

  it('E2: cambian Bogotá y desaparece Medellín, pero el TOTAL no cambia (potencial no es efectivo)', () => {
    const r = effective(setCell('clientes', 'C02', 'ciudad', 'Bogotá'));
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.diff.changed).toEqual([cellKey('gold.ventas_ciudad', 'Bogotá', 'n_ventas'), cellKey('gold.ventas_ciudad', 'Bogotá', 'total_cop'), cellKey('ind.ventas_por_ciudad', 'Bogotá', 'total_cop')]);
    expect(r.diff.removed).toEqual([cellKey('gold.ventas_ciudad', 'Medellín', 'n_ventas'), cellKey('gold.ventas_ciudad', 'Medellín', 'total_cop'), cellKey('ind.ventas_por_ciudad', 'Medellín', 'total_cop')]);
    expect(r.diff.added).toEqual([]);
    expect([...r.diff.changed, ...r.diff.removed, ...r.diff.added]).not.toContain(T);
    // Cali no cambia; el Tablero lee ventas_por_ciudad y se afecta, el Reporte lee solo el total y NO.
    expect(r.consumers).toEqual(['consumer.tablero']);
  });

  it('E1: cambian Medellín y el total; ambos consumidores', () => {
    const r = effective(setCell('ventas', 'T002', 'importe_cop', 65000));
    expect(r).toMatchObject({ status: 'ok' });
    if (r.status !== 'ok') return;
    expect(r.diff.changed).toContain(T);
    expect(r.diff.changed).toContain(cellKey('gold.ventas_ciudad', 'Medellín', 'total_cop'));
    expect(r.diff.changed).not.toContain(cellKey('gold.ventas_ciudad', 'Cali', 'total_cop'));
    expect(r.consumers).toEqual(['consumer.tablero', 'consumer.reporte']);
  });

  it('E4: la regla desaparece Medellín y Cali y cambia el total; Bogotá no cambia', () => {
    const r = effective(RULE_GE_60K);
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.diff.removed).toContain(cellKey('gold.ventas_ciudad', 'Cali', 'total_cop'));
    expect(r.diff.removed).toContain(cellKey('gold.ventas_ciudad', 'Medellín', 'total_cop'));
    expect(r.diff.changed).toContain(T);
    expect(r.diff.changed).not.toContain(cellKey('gold.ventas_ciudad', 'Bogotá', 'total_cop'));
  });

  it('E5 y fuente retirada: la reejecución falla; no hay diff de valores (salidas desactualizadas)', () => {
    expect(effective({ kind: 'rename-column', source: 'ventas', from: 'importe_cop', to: 'monto_cop' })).toEqual({ status: 'failed', failedAt: 'validate', reason: 'column-not-found' });
    expect(effective({ kind: 'drop-source', source: 'ventas' }).status).toBe('failed');
  });

  it('cambio nulo (neutralidad, I21) = diff vacío; cambiar a otra ciudad una columna sin efecto tampoco cambia nada', () => {
    const same = effective(setCell('ventas', 'T002', 'importe_cop', 50000));
    expect(same).toEqual({ status: 'ok', diff: { changed: [], removed: [], added: [] }, consumers: [] });
    const doc = effective(setCell('clientes', 'C01', 'documento', '000000000'));
    expect(doc).toEqual({ status: 'ok', diff: { changed: [], removed: [], added: [] }, consumers: [] });
  });

  it('borrar el original de un duplicado: diff vacío; borrar T003: cambian Bogotá y el total', () => {
    expect(effective({ kind: 'delete-row', source: 'ventas', row: { key: 'T001', occurrence: 1 } })).toMatchObject({ status: 'ok', diff: { changed: [], removed: [], added: [] } });
    const r = effective({ kind: 'delete-row', source: 'ventas', row: { key: 'T003' } });
    if (r.status !== 'ok') throw new Error('se esperaba ok');
    expect(r.diff.changed).toContain(T);
    expect(r.diff.changed).toContain(cellKey('gold.ventas_ciudad', 'Bogotá', 'total_cop'));
  });

  it('un selector inexistente es inválido con motivo, no un diff vacío', () => {
    const r = effective({ kind: 'delete-row', source: 'ventas', row: { key: 'T999' } });
    expect(r.status).toBe('invalid');
    if (r.status === 'invalid') expect(r.reason.length).toBeGreaterThan(5);
  });

  it('diffCells y consumersOf son coherentes con oracleCells', () => {
    const a = run([]);
    const b = run([setCell('ventas', 'T007', 'importe_cop', 550000)]);
    const d = diffCells(a, b);
    expect(d.changed).toEqual([cellKey('gold.ventas_ciudad', 'Cali', 'total_cop'), cellKey('ind.total_ventas', '*', 'total_cop'), cellKey('ind.ventas_por_ciudad', 'Cali', 'total_cop')]);
    expect(consumersOf(d)).toEqual(['consumer.tablero', 'consumer.reporte']);
    // 3 ciudades × (total_cop, n_ventas) en Gold + 3 en el mapa por ciudad + el total = 10 celdas.
    expect(Object.keys(oracleCells(a))).toHaveLength(10);
  });
});

describe('oráculo: compareWithOracle contra el fixture de B0', () => {
  it('el fixture S0 (miniRun) es equivalente al oráculo en la época 0', () => {
    expect(compareWithOracle(miniRun(), 0)).toEqual({ kind: 'equivalent' });
  });

  it('detecta un valor de Gold alterado y nombra la celda divergente', () => {
    const base = buildMiniRun();
    const tampered = { ...base, tables: { ...base.tables, 'gold.ventas_ciudad@1': [['Bogotá', 175001, 2], ['Medellín', 50000, 1], ['Cali', 55000, 1]] } };
    const v = compareWithOracle(tampered, 0);
    expect(v.kind).toBe('divergent');
    if (v.kind === 'divergent') expect(v.keys).toEqual([cellKey('gold.ventas_ciudad', 'Bogotá', 'total_cop')]);
  });

  it('detecta un grupo inventado, un total distinto y un conteo de rechazadas distinto', () => {
    const base = buildMiniRun();
    const extra = { ...base, tables: { ...base.tables, 'gold.ventas_ciudad@1': [...base.tables['gold.ventas_ciudad@1'], ['Cartagena', 1, 1]], 'ind.total_ventas@1': [[281000]] } };
    const v = compareWithOracle(extra, 0);
    expect(v.kind).toBe('divergent');
    if (v.kind === 'divergent') {
      expect(v.keys).toContain(cellKey('gold.ventas_ciudad', 'Cartagena', 'total_cop'));
      expect(v.keys).toContain(cellKey('ind.total_ventas', '*', 'total_cop'));
    }
    const ops = base.runs.map((r) => ({ ...r, ops: r.ops.map((o) => (o.op === 'validate' ? { ...o, rejected: 2 } : o)) }));
    const v2 = compareWithOracle({ ...base, runs: ops }, 0);
    expect(v2).toMatchObject({ kind: 'divergent', keys: ['ops|rejected'] });
  });

  it('detecta un Silver con una fila de más (contribuyente espurio)', () => {
    const base = buildMiniRun();
    const silver = base.tables['silver.ventas@1'];
    const v = compareWithOracle({ ...base, tables: { ...base.tables, 'silver.ventas@1': [...silver, silver[0]] } }, 0);
    expect(v).toMatchObject({ kind: 'divergent', keys: ['silver.ventas|contributors'] });
  });

  it('épocas inexistentes o sin ejecuciones son not-evaluable con motivo, nunca equivalentes', () => {
    const run0 = miniRun();
    expect(compareWithOracle(run0, 1).kind).toBe('not-evaluable');
    expect(compareWithOracle(run0, -1).kind).toBe('not-evaluable');
    expect(compareWithOracle(run0, Number.NaN).kind).toBe('not-evaluable');
    const withEpoch = { ...buildMiniRun(), config: { ...s0Config(), epochs: [{ label: 'sin reprocesar', at: 1, reprocess: false, changes: [] }] } };
    const v = compareWithOracle(withEpoch, 1);
    expect(v.kind).toBe('not-evaluable');
    if (v.kind === 'not-evaluable') expect(v.reason).toMatch(/reproces/);
  });

  it('un fallo del motor coincide con un fallo del oráculo (E5) y diverge si solo uno falla', () => {
    const base = buildMiniRun();
    const cfg: PipelineConfig = { ...s0Config(), epochs: [{ label: 'E5', at: 2000, reprocess: true, changes: [{ kind: 'rename-column', source: 'ventas', from: 'importe_cop', to: 'monto_cop' }] }] };
    const failedRuns = [
      { ...base.runs[2], runId: 'R9', epoch: 1, status: 'failed' as const, reason: 'column-not-found' as const, outputs: [], ops: [{ ...base.runs[2].ops[0], status: 'failed' as const, reason: 'column-not-found' as const }] },
      { ...base.runs[3], runId: 'R10', epoch: 1, status: 'skipped' as const, reason: 'upstream-failed' as const, outputs: [], ops: [{ ...base.runs[3].ops[0], status: 'skipped' as const, reason: 'upstream-failed' as const }] },
    ];
    const run = { ...base, config: cfg, runs: [...base.runs, ...failedRuns] };
    expect(compareWithOracle(run, 1)).toEqual({ kind: 'equivalent' });
    // El motor falla pero la configuración no lo justifica.
    const calm = { ...run, config: { ...cfg, epochs: [{ ...cfg.epochs[0], changes: [] }] } };
    expect(compareWithOracle(calm, 1)).toMatchObject({ kind: 'divergent', keys: ['fail|engine'] });
    // El oráculo falla y el motor no.
    const noFail = { ...base, config: cfg, runs: [...base.runs, ...base.runs.map((r, i) => ({ ...r, runId: `R${20 + i}`, epoch: 1 }))] };
    expect(compareWithOracle(noFail, 1)).toMatchObject({ kind: 'divergent', keys: ['fail|validate'] });
  });
});

describe('oráculo: mensajes sin valores (I13)', () => {
  it('ningún motivo de fallo o rechazo contiene valores de celda', () => {
    const cfg = s0Config();
    const results = [
      oracleApplyChecked(cfg.sources, setCell('ventas', 'T002', 'x', 'secreto-900100001')),
      oracleEffectiveImpact(cfg.sources, cfg.rule, OPTS, { kind: 'delete-row', source: 'clientes', row: { key: 'C99' } }),
      run([{ kind: 'rename-column', source: 'ventas', from: 'importe_cop', to: 'monto_cop' }]),
    ];
    const text = JSON.stringify(results);
    expect(text).not.toMatch(/900100\d{3}|secreto/);
  });
});
