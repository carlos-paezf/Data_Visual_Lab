import { describe, expect, it } from 'vitest';
import { baseDataset, BASE_SALES } from '../src/simulations/data-quality/domain/dataset';
import { cellOf, checkpoints, evaluate } from '../src/simulations/data-quality/domain/evaluate';
import { dimensionScores, indicators, pct, summary } from '../src/simulations/data-quality/domain/metrics';
import { BASE_RULE_IDS, RULES, rulesById, validateRule } from '../src/simulations/data-quality/domain/rules';
import type { Dataset, RuleDef } from '../src/simulations/data-quality/domain/types';

const base = () => evaluate(baseDataset(), rulesById(BASE_RULE_IDS));

describe('Data Quality · escenario base', () => {
  it('10 registros, 7 incidencias, 6 afectados, 4 sin incumplimientos, 60 % afectados', () => {
    const ev = base();
    const s = summary(ev);
    expect(ev.records).toEqual(['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07', 'R08', 'R09', 'R10']);
    expect(s.incidents).toBe(7);
    expect(ev.incidents).toHaveLength(7);
    expect(s.affected).toBe(6);
    expect(s.clean).toBe(4);
    expect(s.affectedShare).toBeCloseTo(0.6, 12);
    expect(pct(s.affectedShare)).toBe('60 %');
    expect(s.multiple).toEqual(['R03']);
    expect(ev.incidents.filter((i) => i.recordId === 'R03').map((i) => i.ruleId)).toEqual(['CMP-01', 'VAL-01']);
    expect([...new Set(ev.incidents.map((i) => i.recordId))].sort()).toEqual(['R03', 'R04', 'R05', 'R06', 'R07', 'R08']);
    expect(Object.keys(ev.ruleErrors)).toEqual([]);
  });

  it('cada incidencia está en el registro y la regla previstos', () => {
    const pairs = base().incidents.map((i) => `${i.recordId}:${i.ruleId}`);
    expect(pairs).toEqual(['R03:CMP-01', 'R03:VAL-01', 'R04:UNQ-01', 'R05:INT-01', 'R06:ACC-01', 'R07:TIM-01', 'R08:CON-01']);
  });

  it('indicadores esperados con numerador, denominador y resultado', () => {
    const got = Object.fromEntries(indicators(base()).map((x) => [x.ruleId, [x.numerator, x.denominator, pct(x.value)]]));
    expect(got).toEqual({
      'CMP-01': [9, 10, '90 %'], 'VAL-01': [9, 10, '90 %'], 'UNQ-01': [9, 10, '90 %'], 'INT-01': [9, 10, '90 %'],
      'ACC-01': [4, 5, '80 %'], 'TIM-01': [9, 10, '90 %'], 'CON-01': [8, 9, '88,89 %'],
    });
  });

  it('exactitud: 5 evaluables (R01, R02, R06, R09, R10), cobertura 50 %, el resto desconocido', () => {
    const ev = base();
    const acc = indicators(ev).find((x) => x.ruleId === 'ACC-01');
    expect(acc?.coverage).toBe(0.5);
    expect(acc?.counts.UNKNOWN).toBe(5);
    const evaluable = ev.records.filter((r) => ['PASS', 'FAIL'].includes(cellOf(ev, r, 'ACC-01')?.state ?? ''));
    expect(evaluable).toEqual(['R01', 'R02', 'R06', 'R09', 'R10']);
  });

  it('consistencia: 9 evaluables; R05 desconocido por falta de referencia y no cuenta como cumplimiento', () => {
    const ev = base();
    const con = indicators(ev).find((x) => x.ruleId === 'CON-01');
    expect(con?.denominator).toBe(9);
    expect(con?.numerator).toBe(8);
    expect(cellOf(ev, 'R05', 'CON-01')?.state).toBe('UNKNOWN');
    expect(con?.value).toBeCloseTo(8 / 9, 12);
  });

  it('unicidad: 1 duplicado excedente (R04), 2 registros en el grupo, sobrevive R02 por llegar primero', () => {
    const ev = base();
    const u = indicators(ev).find((x) => x.ruleId === 'UNQ-01');
    expect(u?.duplicates).toEqual({ groups: 1, inGroups: 2, excess: 1 });
    expect(ev.groups['UNQ-01']).toEqual([expect.objectContaining({ members: ['R02', 'R04'], survivor: 'R02', excess: ['R04'] })]);
    expect(cellOf(ev, 'R02', 'UNQ-01')?.state).toBe('PASS');
    expect(cellOf(ev, 'R04', 'UNQ-01')?.state).toBe('FAIL');
  });

  it('la precedencia decide el superviviente y es independiente del orden de las filas', () => {
    const ds = baseDataset();
    const reversed: Dataset = { ...ds, tables: { ...ds.tables, ventas: { ...ds.tables.ventas, rows: [...BASE_SALES].reverse() } } };
    expect(evaluate(reversed, rulesById(['UNQ-01'])).groups['UNQ-01'][0].survivor).toBe('R02');
  });

  it('R09 no incumple por un teléfono opcional nulo: la regla condicional no aplica', () => {
    const ev = evaluate(baseDataset(), rulesById([...BASE_RULE_IDS, 'FMT-02']));
    expect(ev.incidents.some((i) => i.recordId === 'R09')).toBe(false);
    expect(cellOf(ev, 'R09', 'FMT-02')?.state).toBe('NOT_APPLICABLE');
  });

  it('las reglas adicionales del catálogo no añaden incumplimientos al escenario base', () => {
    const extra = RULES.filter((r) => !(BASE_RULE_IDS as readonly string[]).includes(r.id)).map((r) => r.id);
    const ev = evaluate(baseDataset(), rulesById(extra));
    expect(ev.incidents).toEqual([]);
    expect(cellOf(ev, 'R03', 'FMT-01')?.state).toBe('NOT_APPLICABLE');
  });

  it('UNKNOWN y NOT_APPLICABLE no equivalen a PASS ni entran en el denominador', () => {
    const ev = evaluate(baseDataset(), rulesById(['ACC-01', 'FMT-02']));
    for (const x of indicators(ev)) {
      expect(x.numerator).toBe(x.counts.PASS);
      expect(x.denominator).toBe(x.counts.PASS + x.counts.FAIL);
      expect(x.counts.PASS + x.counts.FAIL + x.counts.UNKNOWN + x.counts.NOT_APPLICABLE + x.counts.ERROR + x.counts.NOT_EVALUATED).toBe(10);
    }
    const phone = indicators(ev).find((x) => x.ruleId === 'FMT-02');
    expect(phone?.counts.NOT_APPLICABLE).toBe(1);
    expect(phone?.denominator).toBe(9);
  });

  it('denominador cero: resultado no calculable, sin NaN', () => {
    const ds = baseDataset();
    const noInvoices: Dataset = { ...ds, tables: { ...ds.tables, facturacion: { ...ds.tables.facturacion, rows: [] } } };
    const acc = indicators(evaluate(noInvoices, rulesById(['ACC-01'])))[0];
    expect(acc.denominator).toBe(0);
    expect(acc.value).toBeNull();
    expect(acc.meetsThreshold).toBeNull();
    expect(pct(acc.value)).toBe('no calculable');
    const empty: Dataset = { ...ds, tables: { ...ds.tables, ventas: { ...ds.tables.ventas, rows: [] } } };
    const s = summary(evaluate(empty, rulesById(BASE_RULE_IDS)));
    expect(s.affectedShare).toBeNull();
    expect(indicators(evaluate(empty, rulesById(BASE_RULE_IDS))).every((x) => x.value === null && x.coverage === null)).toBe(true);
  });

  it('una regla mal configurada da ERROR (fallo de la regla, no de los datos) y no genera incidencias', () => {
    const broken: RuleDef = { ...(rulesById(['ACC-01'])[0]), id: 'ACC-09', check: { op: 'matchesReference', column: 'amount', key: 'order_id', ref: { table: 'facturas_2025', key: 'order_id', column: 'amount_billed' }, tolerance: 0 } };
    const ev = evaluate(baseDataset(), [broken]);
    expect(ev.cells.every((c) => c.state === 'ERROR')).toBe(true);
    expect(ev.incidents).toEqual([]);
    expect(ev.ruleErrors['ACC-09']).toMatch(/no está disponible/);
    expect(indicators(ev)[0].value).toBeNull();
  });

  it('validateRule rechaza configuraciones inválidas con mensajes concretos', () => {
    const ds = baseDataset();
    const rule = rulesById(['VAL-01'])[0];
    expect(validateRule(rule, ds)).toEqual([]);
    expect(validateRule({ ...rule, check: { op: 'range', column: 'amount', min: 5, max: 1 } }, ds)).toContain('El mínimo supera al máximo.');
    expect(validateRule({ ...rule, check: { op: 'range', column: 'amount', min: Number.NaN } }, ds).join(' ')).toMatch(/finitos/);
    expect(validateRule({ ...rule, check: { op: 'range', column: 'importe', min: 0 } }, ds).join(' ')).toMatch(/no existe/);
    expect(validateRule({ ...rule, threshold: 2 }, ds).join(' ')).toMatch(/umbral/);
    expect(validateRule({ ...rule, id: 'x' }, ds).join(' ')).toMatch(/Identificador/);
    expect(validateRule({ ...rule, check: { op: 'pattern', column: 'email', pattern: 'regex-libre' as never } }, ds).join(' ')).toMatch(/Patrón desconocido/);
  });

  it('los datos de entrada no se modifican al evaluar', () => {
    const ds = baseDataset();
    const before = JSON.stringify(ds);
    evaluate(ds, RULES);
    expect(JSON.stringify(ds)).toBe(before);
  });

  it('determinismo: dos evaluaciones iguales; los puntos de parada recorren la matriz por regla o por celda', () => {
    expect(JSON.stringify(base())).toBe(JSON.stringify(base()));
    const ev = base();
    expect(checkpoints(ev, 'rule')).toEqual([0, 10, 20, 30, 40, 50, 60, 70]);
    expect(checkpoints(ev, 'cell')).toHaveLength(71);
  });

  it('evaluación progresiva: sin evaluar no cuenta; el estado parcial coincide con evaluar solo las primeras reglas', () => {
    const ev = base();
    for (let k = 0; k <= BASE_RULE_IDS.length; k++) {
      const partial = evaluate(baseDataset(), rulesById(BASE_RULE_IDS.slice(0, k)));
      const s = summary(ev, k * 10);
      expect(s.incidents).toBe(partial.incidents.length);
      expect(s.affected).toBe(summary(partial).affected);
      expect(s.byState.NOT_EVALUATED).toBe(70 - k * 10);
      expect(indicators(ev, k * 10).slice(0, k)).toEqual(indicators(partial));
    }
    const atStart = indicators(ev, 0);
    expect(atStart.every((x) => x.value === null && x.counts.NOT_EVALUATED === 10)).toBe(true);
  });

  it('dimensiones: agregación por suma de numeradores y denominadores', () => {
    const dims = Object.fromEntries(dimensionScores(base()).map((d) => [d.dimension, [d.numerator, d.denominator, d.coverage]]));
    expect(dims).toEqual({
      completeness: [9, 10, 1], validity: [9, 10, 1], accuracy: [4, 5, 0.5], uniqueness: [9, 10, 1],
      consistency: [8, 9, 0.9], timeliness: [9, 10, 1], integrity: [9, 10, 1],
    });
  });
});
