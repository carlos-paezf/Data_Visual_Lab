import { describe, expect, it } from 'vitest';
import { decideGate, evaluateConditions } from '../src/simulations/medallion/domain/gate';
import { contractFor, CONTRACTS_V1 } from '../src/simulations/medallion/domain/contracts';
import { buildLineage, contributorsOf, nodeId } from '../src/simulations/medallion/domain/lineage';
import { lakeMetrics } from '../src/simulations/medallion/domain/metrics';
import { normalizeCity, parseAmount, parseCorrectionDate, parseStrictDate } from '../src/simulations/medallion/domain/rules';
import { scenarioV3, scenarioV3Retry } from '../src/simulations/medallion/domain/scenarios';
import { applyRetention, bronzeAt, diffProducts, diffSilver, goldAt, publishedOf, silverAt } from '../src/simulations/medallion/domain/versions';
import type { CheckResult } from '../src/simulations/medallion/domain/types';

describe('primitivas observables', () => {
  it('parseAmount', () => {
    expect(parseAmount('100.000')).toBe(100000);
    expect(parseAmount('-5.000')).toBe(-5000);
    expect(parseAmount(' 20.000 ')).toBe(20000);
    expect(parseAmount('0')).toBe(0);
    expect(parseAmount('1.234.567')).toBe(1234567);
    for (const bad of ['', 'abc', '1.2.3', '10,5', '12.34', '--5', '5.', '.5', '1 000', '9999999999999999999']) expect(parseAmount(bad), bad).toBeNull();
  });
  it('fecha estricta dd/mm/aaaa', () => {
    expect(parseStrictDate('01/12/2026')).toBe('2026-12-01');
    expect(parseStrictDate('29/02/2028')).toBe('2028-02-29');
    for (const bad of ['31/11/2026', '29/02/2027', '2026-12-01', '1/12/2026', '32/01/2026', '']) expect(parseStrictDate(bad), bad).toBeNull();
    expect(parseCorrectionDate('2026-11-30')).toBe('2026-11-30');
    expect(parseCorrectionDate('2026-11-31')).toBeNull();
  });
  it('normalizeCity conserva las tildes', () => {
    expect(normalizeCity(' bogotá ')).toBe('Bogotá');
    expect(normalizeCity('MEDELLÍN')).toBe('Medellín');
    expect(normalizeCity('cali')).toBe('Cali');
    expect(normalizeCity('santa marta')).toBe('Santa Marta');
    expect(normalizeCity('   ')).toBe('');
  });
});

describe('gate: decisión agregada por política', () => {
  const chk = (recordId: string | undefined, status: CheckResult['status'], severity: CheckResult['severity'], ruleId = 'R'): CheckResult =>
    ({ checkId: `${ruleId}:${recordId}`, ruleId, ruleVersion: '1', ...(recordId ? { recordId } : {}), observed: 'x', expected: 'y', severity, status });
  const checks = [chk('A', 'pass', 'error'), chk('B', 'fail', 'error'), chk('C', 'fail', 'warning'), chk('D', 'fail', 'blocking')];
  const ids = ['A', 'B', 'C', 'D'];
  it('cada política decide de forma distinta', () => {
    expect(decideGate('bronze→silver', 'reject-affected', checks, ids)).toMatchObject({ decision: 'partial', promoted: ['A'], held: ['B', 'C', 'D'] });
    expect(decideGate('bronze→silver', 'allow-warnings', checks, ids)).toMatchObject({ decision: 'partial', promoted: ['A', 'C'], held: ['B', 'D'] });
    expect(decideGate('bronze→silver', 'block-all', checks, ids)).toMatchObject({ decision: 'blocked', promoted: [] });
    expect(decideGate('bronze→silver', 'require-review', checks, ids)).toMatchObject({ decision: 'review-required', promoted: [] });
    const noGrant = decideGate('bronze→silver', 'authorized-exception', checks, ids);
    expect(noGrant).toMatchObject({ decision: 'partial', promoted: ['A'], held: ['B', 'C', 'D'], exceptions: [] });
    expect(noGrant.reasons.join(' ')).toContain('excepción sin concesión');
    const grant = (recordId: string | undefined, ruleId: string, gate = 'bronze→silver' as const) => ({ grantId: `G-${ruleId}-${recordId}`, gate, ruleId, recordId, authorizedBy: 'data-steward', reason: 'y' });
    const withGrants = decideGate('bronze→silver', 'authorized-exception', checks, ids, { grants: [grant('B', 'R'), grant('D', 'R')] });
    expect(withGrants).toMatchObject({ decision: 'partial', promoted: ['A', 'B', 'D'], held: ['C'], exceptions: ['B', 'D'] });
    expect(withGrants.checks.filter((c) => c.exceptionRef).map((c) => c.recordId)).toEqual(['B', 'D']);
    expect(withGrants.checks.find((c) => c.recordId === 'B')!.status).toBe('fail');
    expect(decideGate('bronze→silver', 'allow-warnings', [chk('A', 'pass', 'error')], ['A']).decision).toBe('authorized');
  });
  it('insufficient-evidence en una condición bloqueante de conjunto nunca cuenta como pass, con cualquier política salvo excepción', () => {
    const c = [chk(undefined, 'insufficient-evidence', 'blocking', 'COND')];
    for (const p of ['reject-affected', 'allow-warnings', 'block-all'] as const) expect(decideGate('silver→gold', p, c, ['A']).decision, p).toBe('blocked');
    expect(decideGate('silver→gold', 'require-review', c, ['A']).decision).toBe('review-required');
    expect(decideGate('silver→gold', 'authorized-exception', c, ['A']).decision).toBe('blocked');
    const g = { grantId: 'G1', gate: 'silver→gold' as const, ruleId: 'COND', authorizedBy: 'data-steward', reason: 'y' };
    expect(decideGate('silver→gold', 'authorized-exception', c, ['A'], { grants: [{ ...g, gate: 'bronze→silver' }] }).decision).toBe('blocked');
    const ex = decideGate('silver→gold', 'authorized-exception', c, ['A'], { grants: [g] });
    expect(ex.decision).toBe('authorized');
    expect(ex.checks[0]).toMatchObject({ status: 'insufficient-evidence', exceptionRef: 'G1' });
  });
  it('evaluateConditions: sin evidencia no es cumplimiento', () => {
    const cC = contractFor(CONTRACTS_V1, 'gold→consumo');
    const r = evaluateConditions(cC.publicationCondition, cC, { originals: 8, accepted: 4, rejected: 3, duplicates: 1, held: 0 });
    expect(r.map((x) => [x.ruleId, x.status])).toEqual([['GC-RECONCILIACION', 'insufficient-evidence'], ['GC-ESQUEMA', 'insufficient-evidence'], ['GC-COBERTURA', 'insufficient-evidence'], ['GC-COBERTURA-FUENTES', 'insufficient-evidence'], ['GC-CLASIFICACION', 'insufficient-evidence']]);
  });
});

describe('versiones: Time Travel, diferencias y retención', () => {
  const { state } = scenarioV3();
  it('consulta histórica de Bronze, Silver y Gold', () => {
    expect(bronzeAt(state, 1)).toHaveLength(11);
    expect(bronzeAt(state, 3)).toHaveLength(17);
    expect(bronzeAt(state, 99)).toEqual([]);
    expect(silverAt(state, 1)!.rows).toHaveLength(4);
    expect(goldAt(state, 'ventas_por_ciudad', 1)!.summary!.total).toBe(280_000);
  });
  it('diff Silver y Gold entre @1 y @2, y entre @2 y @3', () => {
    const d = diffSilver(silverAt(state, 1)!, silverAt(state, 2)!);
    expect([...d.added].sort()).toEqual(['R06', 'R07']);
    expect(d.excluded).toEqual([]);
    const g12 = diffProducts(goldAt(state, 'ventas_por_ciudad', 1)!, goldAt(state, 'ventas_por_ciudad', 2)!);
    expect([...g12.addedRecordIds].sort()).toEqual(['R06', 'R07']);
    expect(g12.rows).toEqual([
      { key: 'Barranquilla', change: 'added', from: null, to: { transactions: 1, total: 80_000 } },
      { key: 'Cali', change: 'modified', from: { transactions: 1, total: 55_000 }, to: { transactions: 2, total: 95_000 } },
    ]);
    expect(g12.indicators).toEqual([{ id: 'transacciones', from: 4, to: 6 }, { id: 'total', from: 280_000, to: 400_000 }, { id: 'promedio', from: 70_000, to: 400_000 / 6 }]);
    const g23 = diffProducts(goldAt(state, 'ventas_por_ciudad', 2)!, goldAt(state, 'ventas_por_ciudad', 3)!);
    expect(g23.addedRecordIds).toEqual(['R09']);
    const dd = diffProducts(goldAt(state, 'ventas_detalle', 1)!, goldAt(state, 'ventas_detalle', 2)!);
    expect(dd.modifiedRecords).toEqual([]);
  });
  it('un registro modificado entre versiones aparece como modified', () => {
    const a = silverAt(state, 3)!;
    const b = { ...a, rows: a.rows.map((r) => (r.recordId === 'R01' ? { ...r, city: 'Cali', amountCop: 1 } : r)) };
    expect(diffSilver(a, b).modified).toEqual([{ recordId: 'R01', changes: [{ field: 'amountCop', from: 100_000, to: 1 }, { field: 'city', from: 'Bogotá', to: 'Cali' }] }]);
  });
  it('retención keepLast: purga lo antiguo salvo la publicación vigente; el manifiesto se conserva y el linaje queda sin confirmar', () => {
    const r = applyRetention(state, 1);
    expect(r.retention).toEqual({ keepLast: 1 });
    expect(silverAt(r, 1)!.purged).toBe(true);
    expect(silverAt(r, 1)!.rows).toEqual([]);
    expect(silverAt(r, 3)!.purged).toBe(false);
    const g1 = goldAt(r, 'ventas_por_ciudad', 1)!;
    expect(g1.purged).toBe(true);
    expect(g1.manifest).toEqual(goldAt(state, 'ventas_por_ciudad', 1)!.manifest);
    expect(g1.indicators.every((i) => i.value === null && i.reason)).toBe(true);
    expect(publishedOf(r, 'ventas_por_ciudad')!.purged).toBe(false);
    expect(state.silverVersions[0].purged).toBe(false); // el estado original no cambia
    const g = buildLineage(r);
    const unconfirmed = g.edges.filter((e) => !e.confirmed);
    expect(unconfirmed.length).toBeGreaterThan(0);
    expect(contributorsOf(g, nodeId.goldVersion('ventas_por_ciudad', 1), { confirmedOnly: true }).some((n) => n.kind === 'bronze-record')).toBe(false);
    expect(contributorsOf(g, nodeId.goldVersion('ventas_por_ciudad', 1)).filter((n) => n.kind === 'bronze-record').length).toBe(4);
    expect(applyRetention(state, null).silverVersions).toEqual(state.silverVersions);
  });
  it('métricas del lago', () => {
    const m = lakeMetrics(scenarioV3Retry().state);
    expect(m).toMatchObject({ bronzeRows: 17, receipts: 10, duplicateDeliveries: 1, versions: { bronze: 3, silver: 3, gold: 6 }, publishedProducts: 2, failedRuns: 0, retries: 1 });
    expect(m.lineageAvailable.value).toBe(1);
    expect(m.publicationAgeMinutes.reason).toContain('Estimación');
  });
});
