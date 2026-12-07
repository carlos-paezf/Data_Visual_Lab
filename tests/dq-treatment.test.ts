import { describe, expect, it } from 'vitest';
import { baseDataset } from '../src/simulations/data-quality/domain/dataset';
import { cellOf, evaluate } from '../src/simulations/data-quality/domain/evaluate';
import { indicators, pct, summary } from '../src/simulations/data-quality/domain/metrics';
import { fitness, PURPOSES, qualityIndex, sanitizeIndexConfig } from '../src/simulations/data-quality/domain/qindex';
import { apply, initialSnapshot, PLANS, runPlan } from '../src/simulations/data-quality/domain/remediation';
import { BASE_RULE_IDS, rulesById } from '../src/simulations/data-quality/domain/rules';

const rules = rulesById(BASE_RULE_IDS);
const base = () => evaluate(baseDataset(), rules);

describe('Data Quality · índice ponderado', () => {
  it('renormalización autorizada: exactitud sin cobertura suficiente se excluye y se declara (índice parcial)', () => {
    const r = qualityIndex(base());
    expect(r.status).toBe('partial-renormalized');
    expect(r.value).toBeCloseTo((0.9 * 5 + 8 / 9) / 6, 12);
    expect(r.terms.find((t) => t.dimension === 'accuracy')).toMatchObject({ evidence: 'cobertura insuficiente', used: null, effectiveWeight: 0 });
    expect(r.weightWithEvidence).toBeCloseTo(6 / 7, 12);
    expect(r.reasons.join(' ')).toMatch(/Exactitud: cobertura insuficiente/);
  });

  it('bloquear: sin evidencia no se calcula; contar como 0: penaliza; con cobertura mínima 50 %: completo', () => {
    // Un FAIL bloqueante decide aunque el índice no se calcule; sin bloqueantes, «no calculable».
    expect(qualityIndex(base(), { missing: 'block' })).toMatchObject({ status: 'not-calculable', value: null, verdict: 'no apto' });
    expect(qualityIndex(base(), { missing: 'block', useBlocking: false })).toMatchObject({ status: 'not-calculable', verdict: 'no calculable' });
    expect(qualityIndex(base(), { missing: 'zero' }).value).toBeCloseTo((0.9 * 5 + 8 / 9) / 7, 12);
    const full = qualityIndex(base(), { minCoverage: 0.5 });
    expect(full.status).toBe('complete');
    expect(full.value).toBeCloseTo((0.9 * 5 + 0.8 + 8 / 9) / 7, 12);
  });

  it('un índice favorable no impide el «no apto» si hay reglas bloqueantes incumplidas', () => {
    const r = qualityIndex(base(), { minCoverage: 0.5 });
    expect(r.value).toBeGreaterThan(0.85);
    expect(r.verdict).toBe('no apto');
    expect(r.blockedBy.map((b) => b.ruleId)).toEqual(['VAL-01', 'UNQ-01', 'ACC-01']);
    expect(qualityIndex(base(), { minCoverage: 0.5, useBlocking: false }).verdict).toBe('apto');
  });

  it('umbral por dimensión y pesos: una dimensión bajo su umbral impide el apto; sin pesos no hay índice', () => {
    const r = qualityIndex(base(), { minCoverage: 0.5, useBlocking: false, thresholds: { consistency: 0.95 } });
    expect(r.verdict).toBe('no apto');
    expect(r.terms.find((t) => t.dimension === 'consistency')?.meetsThreshold).toBe(false);
    const zeroW = qualityIndex(base(), { weights: { completeness: 0, validity: 0, accuracy: 0, uniqueness: 0, consistency: 0, timeliness: 0, integrity: 0 } });
    expect(zeroW.status).toBe('not-calculable');
    const heavy = qualityIndex(base(), { minCoverage: 0.5, weights: { completeness: 1, validity: 1, accuracy: 10, uniqueness: 1, consistency: 1, timeliness: 1, integrity: 1 } });
    expect(heavy.value).toBeCloseTo((0.9 * 5 + 10 * 0.8 + 8 / 9) / 16, 12);
  });

  it('configuraciones inválidas se sanean sin NaN', () => {
    const c = sanitizeIndexConfig({ weights: { validity: Number.NaN, accuracy: -3, uniqueness: 1e9 }, minCoverage: 5, globalThreshold: Number.POSITIVE_INFINITY, missing: 'otra' as never });
    expect(c.weights.validity).toBe(1);
    expect(c.weights.accuracy).toBe(0);
    expect(c.weights.uniqueness).toBe(100);
    expect(c.minCoverage).toBe(1);
    expect(c.globalThreshold).toBe(0.85);
    expect(c.missing).toBe('renormalize');
    expect(Number.isFinite(qualityIndex(base(), c).value ?? 0)).toBe(true);
  });

  it('adecuación al propósito: el mismo dataset es apto para unos usos y no para otros', () => {
    const got = Object.fromEntries(PURPOSES.map((p) => [p.id, fitness(base(), p).verdict]));
    expect(got).toEqual({ finance: 'no apto', sales: 'apto con reservas', segmentation: 'apto', churn: 'no apto', anomaly: 'apto' });
    expect(fitness(base(), PURPOSES[0]).reasons.join(' ')).toMatch(/ACC-01: cobertura 50 %/);
  });

  // Subconjunto limpio (R01, R02, R09, R10): sin incumplimientos en ninguna regla base.
  const clean = () => {
    const ds = baseDataset();
    const main = ds.tables[ds.main]!;
    return { ...ds, tables: { ...ds.tables, [ds.main]: { ...main, rows: main.rows.filter((r) => ['R01', 'R02', 'R09', 'R10'].includes(String(r.record_id))) } } };
  };

  it('DQ-01: una regla bloqueante en ERROR no permite «apto» (índice ni propósito)', () => {
    const broken = rules.map((r) => (r.id === 'VAL-01' ? { ...r, columns: ['nope'], check: { ...r.check, column: 'nope' } as typeof r.check } : r));
    const ev = evaluate(clean(), broken);
    expect(ev.cells.filter((c) => c.ruleId === 'VAL-01').every((c) => c.state === 'ERROR')).toBe(true);
    const idx = qualityIndex(ev, { minCoverage: 0 });
    expect(idx.verdict).not.toBe('apto');
    expect(idx.inconclusive.map((x) => x.ruleId)).toContain('VAL-01');
    const fin = fitness(ev, PURPOSES.find((p) => p.id === 'finance')!);
    expect(fin.verdict).toBe('no concluyente');
    expect(fin.reasons.join(' ')).toMatch(/VAL-01 \(bloqueante\): \d+ celdas en ERROR/);
  });

  it('DQ-02: una regla del propósito que no se evaluó se declara; una bloqueante ausente impide «apto»', () => {
    const ev = evaluate(clean(), rulesById(['CMP-01', 'INT-01']));
    const fin = fitness(ev, PURPOSES.find((p) => p.id === 'finance')!);
    expect(fin.verdict).toBe('no concluyente');
    for (const id of ['VAL-01', 'ACC-01', 'UNQ-01']) expect(fin.reasons.join(' ')).toContain(`${id} (bloqueante): no está en la evaluación`);
    const sales = fitness(ev, PURPOSES.find((p) => p.id === 'sales')!);
    expect(sales.verdict).toBe('apto con reservas');
    expect(sales.reasons.join(' ')).toMatch(/UNQ-01: no está en la evaluación/);
  });

  it('DQ-03 y DQ-13: un índice parcial no es «apto» y una dimensión con peso 0 se declara', () => {
    const r = qualityIndex(base(), { useBlocking: false });
    expect(r.status).toBe('partial-renormalized');
    expect(r.verdict).toBe('apto con reservas');
    const z = qualityIndex(base(), { weights: { timeliness: 0 } });
    expect(z.zeroWeight).toEqual(['timeliness']);
    expect(z.reasons.join(' ')).toMatch(/Oportunidad: peso 0/);
    const none = qualityIndex(base(), { weights: { completeness: 0, validity: 0, accuracy: 0, uniqueness: 0, consistency: 0, timeliness: 0, integrity: 0 } });
    expect(none.formula).toBe('No calculable: todos los pesos son 0.');
  });

  it('QA-05: configuración nula se sanea', () => {
    expect(() => qualityIndex(base(), null as never)).not.toThrow();
  });
});

describe('Data Quality · remediación trazable', () => {
  it('el plan responsable conserva el original, registra cada acción y separa tratamiento de resultado técnico', () => {
    const ds = baseDataset();
    const before = JSON.stringify(ds);
    const states = runPlan(ds, rules, PLANS.responsible.actions);
    expect(JSON.stringify(ds)).toBe(before);
    const last = states[states.length - 1];
    expect(last.log.map((l) => [l.recordId, l.strategy, l.treatment, l.rejected])).toEqual([
      ['R06', 'evidence-correction', 'REMEDIATED', null], ['R04', 'deduplicate', 'REMEDIATED', null], ['R05', 'quarantine', 'QUARANTINED', null],
      ['R08', 'request-source', 'UNDER_REVIEW', null], ['R07', 'exception', 'ACCEPTED_EXCEPTION', null], ['R03', 'request-source', 'UNDER_REVIEW', null],
      ['R03', 'quarantine', 'QUARANTINED', null],
    ]);
    // Corrección con evidencia: valor confirmado, revalidado de FAIL a PASS.
    expect(last.log[0]).toMatchObject({ original: 150000, result: 105000, provenance: 'confirmado', before: 'FAIL', after: 'PASS', ruleVersion: 1 });
    // Excepción: el incumplimiento técnico se mantiene.
    expect(last.log[4]).toMatchObject({ before: 'FAIL', after: 'FAIL', approver: 'business' });
    expect(cellOf(last.evaluation, 'R07', 'TIM-01')?.state).toBe('FAIL');
    expect(last.excluded).toEqual(['R04']);
    expect(last.quarantined).toEqual(['R05', 'R03']);
    expect(last.published.records).toBe(7);
  });

  it('una excepción la aprueba solo el Data Owner o el negocio, y nunca sobre una regla bloqueante', () => {
    const s0 = initialSnapshot(baseDataset(), rules);
    const byEngineer = apply(s0, { strategy: 'exception', recordId: 'R07', ruleId: 'TIM-01', reason: 'x', actor: 'engineer', approver: 'engineer' }, rules);
    expect(byEngineer.log[0].rejected).toMatch(/Data Owner/);
    expect(byEngineer.treatments['R07|TIM-01']).toBe('OPEN');
    expect(byEngineer.dataset).toBe(s0.dataset);
    const blocking = apply(s0, { strategy: 'exception', recordId: 'R03', ruleId: 'VAL-01', reason: 'x', actor: 'steward', approver: 'owner' }, rules);
    expect(blocking.log[0].rejected).toMatch(/bloqueante/);
  });

  it('imputar mejora completitud y validez sin demostrar exactitud; el valor queda como supuesto o estimado', () => {
    const states = runPlan(baseDataset(), rules, PLANS.impute.actions);
    const last = states[states.length - 1];
    expect(last.log[0]).toMatchObject({ provenance: 'supuesto', after: 'PASS' });
    expect(last.log[1]).toMatchObject({ provenance: 'estimado', original: -45000, result: 95000, after: 'PASS' });
    expect(cellOf(last.evaluation, 'R03', 'ACC-01')?.state).toBe('UNKNOWN');
    const ind = Object.fromEntries(indicators(last.evaluation).map((x) => [x.ruleId, pct(x.value)]));
    expect(ind['CMP-01']).toBe('100 %');
    expect(ind['VAL-01']).toBe('100 %');
  });

  it('excluir todo lo afectado da 100 % en cada control pero pierde el 60 % de las ventas', () => {
    const states = runPlan(baseDataset(), rules, PLANS['exclude-all'].actions);
    const last = states[states.length - 1];
    expect(summary(last.evaluation)).toMatchObject({ records: 4, incidents: 0 });
    expect(indicators(last.evaluation).filter((x) => x.value !== null).every((x) => x.value === 1)).toBe(true);
    expect(last.published).toEqual({ records: 4, amount: 85000 + 120000 + 40000 + 110000 });
    expect(states[0].published.records).toBe(10);
    expect(indicators(last.evaluation).find((x) => x.ruleId === 'ACC-01')?.denominator).toBe(4);
  });

  it('una corrección sin evidencia o sobre un registro ya retirado se rechaza sin cambiar nada', () => {
    const s0 = initialSnapshot(baseDataset(), rules);
    const noRef = apply(s0, { strategy: 'evidence-correction', recordId: 'R03', ruleId: 'ACC-01', reason: 'x', actor: 'steward' }, rules);
    expect(noRef.log[0].rejected).toMatch(/no tiene incidencia/);
    const s1 = apply(s0, { strategy: 'exclude', recordId: 'R08', ruleId: 'CON-01', reason: 'x', actor: 'engineer' }, rules);
    // DQ-10: excluir cierra la incidencia sin remediarla.
    expect(s1.treatments['R08|CON-01']).toBe('CLOSED');
    const again = apply(s1, { strategy: 'exclude', recordId: 'R08', ruleId: 'CON-01', reason: 'x', actor: 'engineer' }, rules);
    expect(again.log[1].rejected).toMatch(/ya está CLOSED/);
    expect(again.dataset).toBe(s1.dataset);
    const notDup = apply(s0, { strategy: 'deduplicate', recordId: 'R02', ruleId: 'UNQ-01', reason: 'x', actor: 'engineer' }, rules);
    expect(notDup.log[0].rejected).toMatch(/no tiene incidencia/);
  });

  it('DQ-09, QA-06/07/08: actor, motivo, estrategia, objetivo y valores se validan antes de actuar', () => {
    const s0 = initialSnapshot(baseDataset(), rules);
    const rej = (a: Partial<Parameters<typeof apply>[1]>) =>
      apply(s0, { strategy: 'quarantine', recordId: 'R03', ruleId: 'VAL-01', reason: 'motivo', actor: 'steward', ...a } as Parameters<typeof apply>[1], rules).log[0].rejected;
    expect(rej({ actor: 'auditor' })).toMatch(/auditor no puede/);
    expect(rej({ actor: 'hacker' as never })).toMatch(/Rol desconocido/);
    expect(rej({ reason: '  ' })).toMatch(/motivo/);
    expect(rej({ strategy: 'zzz' as never })).toMatch(/Estrategia desconocida/);
    expect(rej({ recordId: 'R01', ruleId: 'CMP-01' })).toMatch(/no tiene incidencia/);
    expect(rej({ strategy: 'exception', recordId: 'R01', ruleId: 'TIM-01', approver: 'business' })).toMatch(/no tiene incidencia/);
    expect(rej({ strategy: 'impute', method: 'constant', column: 'zzz', value: 1 })).toMatch(/no existe/);
    expect(rej({ strategy: 'impute', method: 'constant', column: 'record_id', value: 'R01' })).toMatch(/identificador/);
    expect(rej({ strategy: 'source-fix', column: 'amount', value: Infinity })).toMatch(/no es un número/);
    expect(rej({ strategy: 'impute', method: 'constant', column: 'amount', value: 'mucho' })).toMatch(/no es un número/);
    expect(rej({})).toBeNull();
  });

  it('verificación independiente: imputar null no remedia; reglas estructuralmente rotas dan ERROR sin lanzar', () => {
    const s0 = initialSnapshot(baseDataset(), rules);
    const s1 = apply(s0, { strategy: 'impute', recordId: 'R03', ruleId: 'VAL-01', column: 'amount', method: 'constant', value: null, reason: 'r', actor: 'engineer' }, rules);
    expect(s1.log[0]).toMatchObject({ after: 'UNKNOWN', treatment: 'OPEN', rejected: null });
    const base0 = rules[0];
    const hostile = [
      { ...base0, id: 'XXX-01', check: { op: 'exists', column: 'customer_id' } },
      { ...base0, id: 'XXX-02', check: { op: 'unique', precedence: 'first-ingested', orderColumn: 'ingest_seq' } },
      { ...base0, id: 'XXX-03', when: { column: 'email', is: 'bogus' } },
      null,
    ] as never[];
    let ev!: ReturnType<typeof evaluate>;
    expect(() => { ev = evaluate(baseDataset(), hostile); }).not.toThrow();
    expect(Object.keys(ev.ruleErrors).sort()).toEqual(['XXX-01', 'XXX-02', 'XXX-03']);
    expect(ev.cells.every((c) => c.state === 'ERROR')).toBe(true);
  });

  it('DQ-11: en una inconsistencia no hay evidencia para corregir; «confirmado» exige revalidación', () => {
    const s0 = initialSnapshot(baseDataset(), rules);
    expect(apply(s0, { strategy: 'evidence-correction', recordId: 'R08', ruleId: 'CON-01', reason: 'x', actor: 'steward' }, rules).log[0].rejected).toMatch(/qué fuente es correcta/);
    const fixed = apply(s0, { strategy: 'evidence-correction', recordId: 'R06', ruleId: 'ACC-01', reason: 'F-505', actor: 'steward' }, rules);
    expect(fixed.log[0]).toMatchObject({ provenance: 'confirmado', after: 'PASS' });
    expect(apply(fixed, { strategy: 'evidence-correction', recordId: 'R06', ruleId: 'ACC-01', reason: 'otra vez', actor: 'steward' }, rules).log[1].rejected).toMatch(/ya está REMEDIATED/);
  });

  it('determinismo de los planes', () => {
    expect(JSON.stringify(runPlan(baseDataset(), rules, PLANS.responsible.actions))).toBe(JSON.stringify(runPlan(baseDataset(), rules, PLANS.responsible.actions)));
  });
});
