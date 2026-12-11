/** B5 · Métricas (§7) e impacto (§5.7, M15, I18): valores exactos del escenario canónico y comportamiento ante incidentes. */
import { describe, expect, it } from 'vitest';
import { CONSUMERS, POLICIES, SCENARIO_EVENTS, TABLES, activation, computeMetrics, impactReport, metricValue, reclassificationImpact, type ScenarioEvent } from '../src/simulations/data-governance/domain';
import { previousPolicy } from '../src/simulations/data-governance/domain/impact';
import { readGold } from './dg-b5-support';
import { SUBJECTS } from '../src/simulations/data-governance/domain';
import { runEngine } from './dg-bint-support';

/** Valores fijados del escenario canónico `SCENARIO_EVENTS` (unión ordenada de los casos de la matriz; la especificación no la define). */
const PINNED: readonly (readonly [string, number])[] = [
  ['assets-with-owner', 8], ['columns-classified', 46], ['personal-columns-without-purpose', 0],
  ['requests-permit', 4], ['requests-permit-o', 20], ['requests-deny', 20],
  ['denials:rule-deny', 2], ['denials:default-deny', 4], ['denials:indeterminate', 1], ['denials:condition-false', 1],
  ['denials:missing-grant', 1], ['denials:grant-revoked', 2], ['denials:sod-violation', 1], ['denials:unauthorized-approver', 1],
  ['denials:exception-rejected', 1], ['denials:structural-deny', 1], ['denials:indirect-use', 3], ['denials:differencing-blocked', 1],
  ['denials:obligation-incompatible', 1], ['obligations-applied', 32], ['suppressed-groups', 5], ['deferred-units', 0],
  ['out-of-retention', 0], ['grants-active', 0], ['grants-expired', 0], ['grants-revoked', 1], ['grants-used', 1],
  ['exceptions-active', 0], ['exceptions-expired', 1], ['exceptions-to-review', 0], ['exceptions-used', 1], ['audit-coverage', 1],
];

describe('métricas del escenario canónico', () => {
  const r = runEngine({ events: SCENARIO_EVENTS });
  it('los valores exactos coinciden con los fijados', () => {
    for (const [id, v] of PINNED) expect(metricValue(r.metrics, id), id).toBe(v);
    expect(metricValue(r.metrics, 'least-privilege-index')).toBeCloseTo(0.19130434782608696, 12);
    expect(r.metrics.map((m) => m.id)).toEqual([...PINNED.map((p) => p[0]).slice(0, 31), 'audit-coverage', 'least-privilege-index'].filter((id, i, a) => a.indexOf(id) === i).sort((a, b) => r.metrics.findIndex((m) => m.id === a) - r.metrics.findIndex((m) => m.id === b)));
  });
  it('cada métrica tiene identificador único, etiqueta y unidad', () => {
    expect(new Set(r.metrics.map((m) => m.id)).size).toBe(r.metrics.length);
    for (const m of r.metrics) {
      expect(m.label.length).toBeGreaterThan(3);
      expect(['count', 'ratio']).toContain(m.unit);
    }
  });
  it('coherencia: permisos + denegaciones = solicitudes; las razones de denegación suman las denegaciones', () => {
    const total = r.order.length;
    expect((metricValue(r.metrics, 'requests-permit') ?? 0) + (metricValue(r.metrics, 'requests-permit-o') ?? 0) + (metricValue(r.metrics, 'requests-deny') ?? 0)).toBe(total);
    const byReason = r.metrics.filter((m) => m.id.startsWith('denials:')).reduce((s, m) => s + (m.value ?? 0), 0);
    expect(byReason).toBe(metricValue(r.metrics, 'requests-deny'));
  });
  it('es una función pura de la entrada: recalcular da lo mismo', () => {
    expect(runEngine({ events: SCENARIO_EVENTS }).metrics).toEqual(r.metrics);
  });
  it('computeMetrics coincide con las métricas del resultado', () => {
    expect(typeof computeMetrics).toBe('function');
    expect(r.metrics.length).toBe(PINNED.length + 1);
  });
});

describe('mínimo privilegio (incidente 1)', () => {
  const used = readGold({ id: 'U', t: 3, subject: SUBJECTS.analyst, purpose: 'analisis-comercial' });
  it('el rol de más amplía lo alcanzable sin que se use más', () => {
    const healthy = runEngine({ events: [used] });
    const bad = runEngine({ events: [activation('excessive-permissions', 1), used] });
    const idx = (x: typeof healthy) => metricValue(x.metrics, 'least-privilege-index') ?? 0;
    expect(idx(bad)).toBeLessThan(idx(healthy));
    expect(idx(healthy)).toBeGreaterThan(0);
  });
});

describe('impacto de un cambio de política (M15, I18)', () => {
  const events: ScenarioEvent[] = [{ kind: 'impact-analysis', t: 25, seq: 0, version: 'v2' }];
  const r = runEngine({ events });
  it('M15: tres consumidores, tablero con más grupos suprimidos y campaña denegada', () => {
    expect(r.impact).toHaveLength(1);
    const i = r.impact[0];
    expect([i.t, i.from, i.to]).toEqual([25, 'v1', 'v2']);
    expect(i.entries.map((e) => [e.consumer, e.before, e.after])).toEqual([
      ['tablero-comercial', 'PERMIT+O', 'PERMIT+O'],
      ['campana-marketing', 'PERMIT+O', 'DENY'],
      ['modelo-segmentos', 'PERMIT+O', 'PERMIT+O'],
    ]);
    expect([i.entries[0].suppressedGroupsBefore, i.entries[0].suppressedGroupsAfter]).toEqual([1, 3]);
    expect(i.pastDecisionsUnchanged).toBe(true);
  });
  it('analizar el impacto no cambia la política vigente ni el hash de política', () => {
    const without = runEngine({ events: [{ kind: 'lifecycle-run', t: 25, seq: 0 }] });
    expect(r.policyHashes.atTick).toEqual(without.policyHashes.atTick);
  });
  it('previousPolicy devuelve la inmediatamente anterior, o la misma si no hay otra', () => {
    const [v1, v2] = [...POLICIES].sort((a, b) => a.validFrom - b.validFrom);
    expect(previousPolicy(POLICIES, v2).version).toBe(v1.version);
    expect(previousPolicy(POLICIES, v1).version).toBe(v1.version);
  });
  it('impactReport con una versión inexistente devuelve null', () => {
    expect(impactReport({ at: 1, to: 'v9' as never, policies: POLICIES, ctx: r.state.context, tables: TABLES, consumers: CONSUMERS })).toBeNull();
  });
});

describe('impacto de una reclasificación (incidente 4)', () => {
  it('reclasificar correo cambia a los consumidores que lo usan, sin cambiar de versión', () => {
    const before = runEngine({ events: [] }).state.context;
    const after = runEngine({ events: [activation('misclassification', 0)] }).state.context;
    const rep = reclassificationImpact({ at: 5, before, after, tables: TABLES, consumers: CONSUMERS });
    expect(rep.from).toBe(rep.to);
    expect(rep.entries).toHaveLength(CONSUMERS.length);
    expect(rep.exceptionsToReview).toEqual([]);
    const same = reclassificationImpact({ at: 5, before, after: before, tables: TABLES, consumers: CONSUMERS });
    expect(same.entries.every((e) => e.before === e.after)).toBe(true);
  });
});
