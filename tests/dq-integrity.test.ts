import { describe, expect, it } from 'vitest';
import { baseDataset } from '../src/simulations/data-quality/domain/dataset';
import { evaluate } from '../src/simulations/data-quality/domain/evaluate';
import { can, lifecycle, ROLES, STAGES } from '../src/simulations/data-quality/domain/governance';
import { detect, OPS, runIntegrity, START_SALES } from '../src/simulations/data-quality/domain/integrity';
import { propagate, traceIncident } from '../src/simulations/data-quality/domain/propagation';
import { EXCEPTION_APPROVERS, initialSnapshot, PLANS, runPlan } from '../src/simulations/data-quality/domain/remediation';
import { RULES } from '../src/simulations/data-quality/domain/rules';
import { BASE_CUSTOMERS } from '../src/simulations/data-quality/domain/dataset';

const base = RULES.filter((r) => ['CMP-01', 'VAL-01', 'UNQ-01', 'INT-01', 'ACC-01', 'TIM-01', 'CON-01'].includes(r.id));

describe('integridad: restricción frente a detección', () => {
  it('el estado inicial es válido', () => {
    expect(detect(START_SALES, BASE_CUSTOMERS)).toEqual([]);
  });

  it('con restricciones y RESTRICT se rechazan las seis escrituras y los datos no cambian', () => {
    const s = runIntegrity('constraint', 'restrict');
    expect(s).toHaveLength(OPS.length + 1);
    const last = s[s.length - 1];
    expect(last.outcomes.map((o) => o.rejectedBy?.id)).toEqual(['pk_ventas', 'pk_ventas', 'ck_amount', 'fk_customer', 'ck_dates', 'fk_customer']);
    expect(last.sales).toBe(START_SALES);
    expect(last.violations).toEqual([]);
    expect(last.outcomes.every((o) => o.affected.length === 0)).toBe(true);
  });

  it('CASCADE borra la venta dependiente; SET NULL la deja sin cliente', () => {
    const c = runIntegrity('constraint', 'cascade').at(-1)!;
    expect(c.outcomes[5].accepted).toBe(true);
    expect(c.outcomes[5].affected).toEqual(['R02']);
    expect(c.sales.map((r) => r.record_id)).not.toContain('R02');
    expect(c.customers.some((r) => r.customer_id === 'C02')).toBe(false);
    const n = runIntegrity('constraint', 'set-null').at(-1)!;
    expect(n.sales.find((r) => r.record_id === 'R02')?.customer_id).toBeNull();
    expect(n.sales).toHaveLength(START_SALES.length);
  });

  it('sin restricciones todo se acepta y la detección posterior encuentra cada violación', () => {
    const s = runIntegrity('detection', 'restrict');
    expect(s[0].violations).toEqual([]);
    const last = s.at(-1)!;
    expect(last.outcomes.every((o) => o.accepted)).toBe(true);
    expect(last.violations.map((v) => `${v.constraint}:${v.recordId}`).sort()).toEqual(
      ['ck_amount:R01', 'ck_dates:R02', 'fk_customer:R02', 'fk_customer:R11', 'pk_ventas:(sin id)', 'pk_ventas:R10'].sort(),
    );
    // La detección es acumulativa: cada paso conserva lo anterior.
    for (let i = 1; i < s.length; i++) expect(s[i].violations.length).toBeGreaterThanOrEqual(s[i - 1].violations.length);
  });
});

describe('causa raíz y propagación', () => {
  const p = propagate();
  it('las cifras se calculan sobre los datos', () => {
    expect(p.sales).toHaveLength(9);
    expect(p.joined).toHaveLength(9); // +1 por C02 duplicado, −1 por el huérfano R05
    expect(p.city).toEqual({ name: 'Medellín', expected: 160000, reported: 280000 });
    expect(p.total).toEqual({ expected: 685000, reported: 745000, droppedByInner: 60000, inflatedByJoin: 120000 });
  });
  it('distingue síntoma, causas e hipótesis; la hipótesis no se presenta como confirmada', () => {
    const roles = Object.fromEntries(p.nodes.map((n) => [n.id, n]));
    expect(roles.kpi.role).toBe('síntoma');
    expect(roles.join.role).toBe('causa inmediata');
    expect(roles.crm.role).toBe('causa raíz');
    expect(roles.migration.evidence).toBe('hipótesis');
    expect(roles.decision.evidence).toBe('hipótesis');
    for (const n of p.nodes) { expect(n.owner).toBeTruthy(); expect(n.mitigation).toBeTruthy(); }
    const ids = new Set(p.nodes.map((n) => n.id));
    for (const [a, b] of p.edges) { expect(ids.has(a)).toBe(true); expect(ids.has(b)).toBe(true); }
    expect(new Set(p.steps)).toEqual(ids);
  });
  it('rastrea una incidencia del escenario base hasta fuente, indicadores y responsables', () => {
    const ev = evaluate(baseDataset(), base);
    const inc = ev.incidents.find((i) => i.recordId === 'R06' && i.ruleId === 'ACC-01')!;
    const t = traceIncident(ev, inc);
    expect(t.source).toBe('Tiendas físicas');
    expect(t.columns).toBe('amount');
    expect(t.indicators).toMatch(/Ingresos/);
    expect(t.mitigation).not.toBe('—');
  });
});

describe('gobernanza', () => {
  it('auditoría no modifica datos; quien aprueba excepciones tiene ese permiso', () => {
    expect(can('auditor', 'correct-data')).toBe(false);
    expect(can('auditor', 'audit')).toBe(true);
    for (const r of EXCEPTION_APPROVERS) expect(can(r, 'approve-exception')).toBe(true);
    for (const r of ROLES) if (!EXCEPTION_APPROVERS.includes(r.id)) expect(can(r.id, 'approve-exception')).toBe(false);
  });
  it('una incidencia sin tratar se detiene en el análisis de causa', () => {
    const snap = initialSnapshot(baseDataset(), base);
    const lc = lifecycle(snap, 'R06', 'ACC-01')!;
    expect(lc.stages).toHaveLength(STAGES.length);
    expect(lc.current).toBe(6);
    expect(lc.stages[9].done).toBe(false);
    expect(lifecycle(snap, 'R01', 'CMP-01')).toBeNull();
  });
  it('tras el plan responsable, R06 recorre las diez etapas', () => {
    const snaps = runPlan(baseDataset(), base, PLANS.responsible.actions);
    const lc = lifecycle(snaps.at(-1)!, 'R06', 'ACC-01')!;
    expect(lc.treatment).toBe('REMEDIATED');
    expect(lc.stages.every((s) => s.done)).toBe(true);
  });
});
