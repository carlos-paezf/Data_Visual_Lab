import { describe, expect, it } from 'vitest';
import { COST_DEFAULTS, costOf, sanitizeCost } from '../src/simulations/etl-vs-elt/domain/cost';
import { aggregate, applyLoad, clampStep, compare, opAt, planOf, runPipeline, stateAt, tally } from '../src/simulations/etl-vs-elt/domain/engine';
import { CHANGES, DAY2, extractSecondRun } from '../src/simulations/etl-vs-elt/domain/extraction';
import { join, joinInputs, type JoinRow } from '../src/simulations/etl-vs-elt/domain/joins';
import { contributorsOf, lineageOf } from '../src/simulations/etl-vs-elt/domain/lineage';
import { metricById, metricsOf } from '../src/simulations/etl-vs-elt/domain/metrics';
import { cop, normalizeCity, parseAmountCOP, parseDateStrict, RULES } from '../src/simulations/etl-vs-elt/domain/rules';
import {
  baseScenario, checkScenario, DEFAULT_OPTIONS, generateScenario, INCIDENT_IDS, introScenario, LAB_DEFAULTS, MAX_RECORDS, sanitizeLab,
  sanitizeOptions, withIncidents,
} from '../src/simulations/etl-vs-elt/domain/scenario';
import { tableOf, tablesOf } from '../src/simulations/etl-vs-elt/domain/tables';
import type { PipelineState, Scenario, Strategy, Trace } from '../src/simulations/etl-vs-elt/domain/types';

const STRATEGIES: Strategy[] = ['etl', 'elt'];
const final = (t: Trace): PipelineState => t.states[t.states.length - 1];
const rec = (s: PipelineState, rid: string) => { const r = s.records.find((x) => x.rid === rid); if (!r) throw new Error(rid); return r; };
const published = (s: PipelineState) => s.target.map((t) => t.transaction_id).sort();
const run = (scenario: Scenario, strategy: Strategy = 'etl') => runPipeline(scenario, strategy);
const options = (patch: Partial<typeof DEFAULT_OPTIONS>) => baseScenario(patch);

describe('reglas puras', () => {
  it('convierte importes con separador de miles colombiano y rechaza lo que no lo es', () => {
    expect(parseAmountCOP('100.000')).toBe(100000);
    expect(parseAmountCOP('-5.000')).toBe(-5000);
    expect(parseAmountCOP('1.250.000')).toBe(1250000);
    expect(parseAmountCOP('750')).toBe(750);
    expect(parseAmountCOP(80000)).toBe(80000);
    for (const bad of ['', '12,5 mil', '1.00', '10.0000', 'abc', '1 000', '1e5', null, undefined, 1.5, Number.NaN]) expect(parseAmountCOP(bad as never), String(bad)).toBeNull();
  });

  it('valida las fechas contra el calendario', () => {
    expect(parseDateStrict('01/12/2026')).toBe('2026-12-01');
    expect(parseDateStrict('29/02/2028')).toBe('2028-02-29');
    for (const bad of ['31/11/2026', '30/02/2026', '29/02/2026', '00/01/2026', '01/13/2026', '2026-12-01', '1/12/2026', '', null, 20261201]) expect(parseDateStrict(bad as never), String(bad)).toBeNull();
  });

  it('normaliza ciudades sin perder tildes y versiona la regla', () => {
    expect(normalizeCity(' bogotá ')).toBe('Bogotá');
    expect(normalizeCity('MEDELLÍN')).toBe('Medellín');
    expect(normalizeCity('Cali')).toBe('Cali');
    expect(normalizeCity('  santa   marta ')).toBe('Santa Marta');
    expect(normalizeCity(' bogotá ', 2)).toBe('Bogotá, D. C.');
    expect(normalizeCity('Cali', 2)).toBe('Cali');
  });

  it('cada regla tiene identificador único, enunciado y estrategia de corrección', () => {
    expect(new Set(RULES.map((r) => r.id)).size).toBe(RULES.length);
    for (const r of RULES) { expect(r.statement.length).toBeGreaterThan(10); expect(r.remedy.length).toBeGreaterThan(3); }
    expect(cop(280000)).toBe('$280.000');
  });
});

describe('escenario base determinístico', () => {
  const scenario = baseScenario();
  const c = compare(scenario);

  for (const strategy of STRATEGIES) {
    const t = c[strategy];
    const end = final(t);

    it(`${strategy}: 1. adquiere ocho registros y 2. conserva su identidad`, () => {
      expect(t.states[1].records.map((r) => r.rid)).toEqual(['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07', 'R08']);
      for (const s of t.states.slice(1)) expect(s.records.map((r) => r.rid)).toEqual(t.states[1].records.map((r) => r.rid));
      expect(rec(end, 'R01')).toMatchObject({ sourceId: 'web', batchId: 'B-WEB-01', runId: 'RUN-1' });
      expect(rec(end, 'R04')).toMatchObject({ sourceId: 'pos', batchId: 'B-POS-01' });
    });

    it(`${strategy}: 3. detecta el importe negativo y 4. la fecha inexistente`, () => {
      expect(rec(end, 'R05')).toMatchObject({ status: 'quarantined', issue: { kind: 'invalid', ruleId: 'AMOUNT_NON_NEGATIVE', field: 'amount', found: -5000 } });
      expect(rec(end, 'R06')).toMatchObject({ status: 'quarantined', issue: { kind: 'invalid', ruleId: 'DATE_VALID', field: 'date', found: '31/11/2026' } });
    });

    it(`${strategy}: 5. identifica el duplicado T002 y 6. prevalece R02`, () => {
      expect(rec(end, 'R03')).toMatchObject({ status: 'duplicate', issue: { kind: 'duplicate', ruleId: 'DEDUP_EXACT', related: ['R02'] } });
      expect(rec(end, 'R02').status).toBe('published');
      expect(end.target.find((x) => x.transaction_id === 'T002')?.rid).toBe('R02');
    });

    it(`${strategy}: 7. detecta C99 como cliente inexistente, sin descartarlo en silencio`, () => {
      expect(rec(end, 'R07')).toMatchObject({ status: 'quarantined', issue: { kind: 'pending-review', ruleId: 'FK_CUSTOMER', found: 'C99' } });
      expect(tally(end).dropped).toBe(0);
    });

    it(`${strategy}: 8. publica cuatro transacciones; 9. total $280.000; 10. promedio $70.000; 11. agregados por ciudad`, () => {
      expect(published(end)).toEqual(['T001', 'T002', 'T003', 'T007']);
      expect(end.aggregates).toMatchObject({ count: 4, total: 280000, average: 70000 });
      const cities = Object.fromEntries((end.aggregates?.byCity ?? []).map((x) => [x.city, [x.count, x.total]]));
      expect(cities).toEqual({ Bogotá: [2, 175000], Medellín: [1, 50000], Cali: [1, 55000] });
    });

    it(`${strategy}: conservación en el punto final: 8 = 4 publicados + 3 rechazados + 1 duplicado`, () => {
      expect(tally(end)).toEqual({ acquired: 8, active: 0, published: 4, quarantined: 3, duplicate: 1, dropped: 0 });
    });

    it(`${strategy}: conservación en todo instante: ningún registro desaparece`, () => {
      for (const s of t.states) {
        const k = tally(s);
        expect(k.active + k.published + k.quarantined + k.duplicate + k.dropped).toBe(k.acquired);
      }
    });

    it(`${strategy}: 14. las transformaciones no pierden trazabilidad`, () => {
      const r01 = rec(end, 'R01');
      expect(r01.native).toEqual(scenario.batches[0].records[0].native);
      expect(r01.changes.map((x) => [x.field, x.before, x.after, x.ruleId, x.category])).toEqual([
        ['amount', '100.000', 100000, 'AMOUNT_FORMAT', 'tipo'],
        ['date', '01/12/2026', '2026-12-01', 'DATE_VALID', 'formato'],
        ['city', null, 'Bogotá', 'ENRICH_CITY', 'contenido'],
      ]);
      expect(r01.types).toMatchObject({ amount: 'entero', date: 'fecha' });
      // Cada cambio remite a la operación que lo produjo y esa operación lo lista.
      for (const r of end.records) for (const ch of r.changes) expect(t.ops[ch.opIndex].changes).toContainEqual(ch);
      const catalog = end.catalog.find((x) => x.key === 'K01');
      expect(catalog).toMatchObject({ original: ' bogotá ', city: 'Bogotá' });
      expect(end.target.every((x) => end.records.some((r) => r.rid === x.rid && r.targetIds.includes(x.targetId)))).toBe(true);
    });

    it(`${strategy}: 17. los registros rechazados permanecen inspeccionables, con su evidencia`, () => {
      const q = tableOf(scenario, strategy, end, 'quarantine');
      expect(q.rows.map((r) => r.id)).toEqual(['R05', 'R06', 'R07']);
      for (const rid of ['R05', 'R06', 'R07']) {
        const issue = rec(end, rid).issue;
        expect(issue?.expected.length).toBeGreaterThan(3);
        expect(issue?.remedy.length).toBeGreaterThan(3);
        expect(t.ops[issue?.opIndex ?? -1].issues.some((x) => x.rid === rid)).toBe(true);
      }
      expect(tableOf(scenario, strategy, end, 'duplicates').rows.map((r) => r.id)).toEqual(['R03']);
    });
  }

  it('12. ETL y ELT producen resultados equivalentes', () => {
    const [a, b] = [final(c.etl), final(c.elt)];
    expect(a.target.map(({ loadedAt: _l, ...row }) => row)).toEqual(b.target.map(({ loadedAt: _l, ...row }) => row));
    expect(a.aggregates).toEqual(b.aggregates);
    expect(a.records.map((r) => [r.rid, r.status, r.issue?.ruleId])).toEqual(b.records.map((r) => [r.rid, r.status, r.issue?.ruleId]));
    expect(c.etl.ops.map((o) => o.kind)).toEqual(c.elt.ops.map((o) => o.kind));
  });

  it('la diferencia entre ETL y ELT es dónde se transforma y cuándo se carga', () => {
    const where = (t: Trace, kind: string) => t.ops.find((o) => o.kind === kind)?.inDestination;
    expect(where(c.etl, 'cast-amount')).toBe(false);
    expect(where(c.elt, 'cast-amount')).toBe(true);
    expect(c.etl.ops[1]).toMatchObject({ kind: 'land', phase: 'E', inDestination: false });
    expect(c.elt.ops[1]).toMatchObject({ kind: 'land', phase: 'L', inDestination: true });
    // ELT lleva al destino los ocho originales; ETL, solo las cuatro filas válidas.
    expect(final(c.elt).transferred.toDestination).toBe(8);
    expect(final(c.etl).transferred.toDestination).toBe(4);
    expect(final(c.elt).landing).toMatchObject({ zone: 'raw', rows: 8, persistent: true });
    expect(final(c.etl).landing).toMatchObject({ zone: 'staging', rows: 0, persistent: false });
  });

  it('la zona Raw conserva los ocho originales y la tabla analítica tiene cuatro filas', () => {
    const end = final(c.elt);
    expect(tableOf(scenario, 'elt', end, 'landing').rows).toHaveLength(8);
    expect(tableOf(scenario, 'elt', end, 'analytics').rows).toHaveLength(4);
    expect(tableOf(scenario, 'elt', end, 'landing').rows[0].cells['order.total']).toBe('100.000');
  });

  it('ETL también puede conservar los datos originales (staging persistente)', () => {
    const end = final(run(options({ staging: 'persistent' })));
    expect(end.landing).toMatchObject({ zone: 'staging', rows: 8, persistent: true });
    const none = run(options({ staging: 'none' }));
    expect(none.ops[1].status).toBe('skipped');
    expect(final(none).landing.zone).toBe('none');
    expect(published(final(none))).toEqual(['T001', 'T002', 'T003', 'T007']);
  });

  it('13. los datos originales permanecen inmutables', () => {
    const fresh = baseScenario();
    const snapshot = JSON.stringify(fresh);
    Object.freeze(fresh.batches);
    compare(fresh);
    expect(JSON.stringify(fresh)).toBe(snapshot);
    const t = run(fresh);
    for (const s of t.states.slice(1)) for (const r of s.records) expect(r.native).toBe(fresh.batches.flatMap((b) => b.records).find((x) => x.rid === r.rid)?.native);
  });

  it('determinismo: la misma configuración produce la misma traza', () => {
    expect(JSON.stringify(compare(baseScenario()))).toBe(JSON.stringify(compare(baseScenario())));
  });

  it('el estado en una posición no depende de cómo se llegó a ella', () => {
    for (let k = 0; k < c.positions.length; k++) {
      expect(stateAt(c, 'etl', k)).toBe(c.etl.states[c.positions[k].etl]);
      expect(stateAt(c, 'elt', k)).toBe(c.elt.states[c.positions[k].elt]);
    }
    expect(opAt(c, 'etl', 0)).toBeNull();
    expect(opAt(c, 'elt', 3)?.kind).toBe('standardize');
    expect(clampStep(c, -5)).toBe(0);
    expect(clampStep(c, 999)).toBe(c.positions.length - 1);
    expect(clampStep(c, Number.NaN)).toBe(0);
    expect(c.positions[c.positions.length - 1]).toEqual({ etl: c.etl.ops.length, elt: c.elt.ops.length });
  });

  it('el escenario mínimo de introducción publica dos transacciones y rechaza una', () => {
    for (const strategy of STRATEGIES) {
      const end = final(run(introScenario(), strategy));
      expect(tally(end)).toMatchObject({ acquired: 3, published: 2, quarantined: 1, duplicate: 0 });
      expect(end.aggregates?.total).toBe(150000);
    }
  });
});

describe('joins', () => {
  const L: JoinRow[] = [{ id: 'a', key: 'C01', label: 'a', amount: 100 }, { id: 'b', key: 'C02', label: 'b', amount: 50 }, { id: 'c', key: 'C99', label: 'c', amount: 80 }, { id: 'n', key: null, label: 'n', amount: 5 }];
  const R: JoinRow[] = [{ id: 'k1', key: 'C01', label: 'k1' }, { id: 'k2', key: 'C02', label: 'k2' }, { id: 'k3', key: 'C03', label: 'k3' }];

  it('15. cada tipo de JOIN respeta su cardinalidad', () => {
    expect(join(L, R, 'inner').pairs).toHaveLength(2);
    expect(join(L, R, 'left').pairs).toHaveLength(4);
    expect(join(L, R, 'right').pairs).toHaveLength(3);
    expect(join(L, R, 'full').pairs).toHaveLength(5);
    const full = join(L, R, 'full');
    expect(full.leftOnly).toEqual(['c', 'n']);
    expect(full.rightOnly).toEqual(['k3']);
    expect(full.cardinality).toBe('1:1');
    expect(join(L, R, 'inner').sum).toBe(150);
    expect(join(L, R, 'left').sum).toBe(235);
    expect(join([], R, 'full').pairs).toHaveLength(3);
    expect(join(L, [], 'inner').pairs).toHaveLength(0);
  });

  it('16. una clave duplicada en el catálogo multiplica filas e infla el indicador', () => {
    const dup = [...R, { id: 'k9', key: 'C01', label: 'k9' }];
    const res = join(L, dup, 'inner');
    expect(res.pairs).toHaveLength(3);
    expect(res.multiplied).toBe(1);
    expect(res.cardinality).toBe('1:N');
    expect(res.sum).toBe(250);
    expect(res.sumBefore).toBe(235);
    const many = join([...L, { id: 'a2', key: 'C01', label: 'a2', amount: 1 }], dup, 'inner');
    expect(many.cardinality).toBe('N:M');
    expect(join([...L, { id: 'a2', key: 'C01', label: 'a2', amount: 1 }], R, 'inner').cardinality).toBe('N:1');
  });

  it('las tablas del JOIN salen del estado del pipeline e incluyen el registro sin correspondencia', () => {
    const t = run(baseScenario());
    const { left, right } = joinInputs(final(t));
    expect(left.map((x) => x.id)).toEqual(['R01', 'R02', 'R04', 'R07', 'R08']);
    expect(right).toHaveLength(3);
    expect(join(left, right, 'inner').leftOnly).toEqual(['R07']);
    expect(join(left, right, 'inner').sum).toBe(280000);
    expect(join(left, right, 'left').sum).toBe(360000);
  });

  it('en el pipeline: un INNER JOIN sin validación pierde C99 y la conciliación lo detecta', () => {
    const blocked = final(run(options({ joinMode: 'inner' })));
    expect(rec(blocked, 'R07').status).toBe('dropped');
    expect(blocked.halted?.kind).toBe('gate');
    expect(blocked.target).toHaveLength(0);
    const open = final(run(options({ joinMode: 'inner', outputGate: false })));
    expect(open.aggregates?.total).toBe(280000);
    expect(tally(open)).toMatchObject({ published: 4, quarantined: 2, duplicate: 1, dropped: 1 });
    const left = final(run(options({ joinMode: 'left' })));
    expect(left.aggregates?.total).toBe(360000);
    expect(left.target.find((x) => x.rid === 'R07')?.city).toBeNull();
  });

  it('en el pipeline: catálogo con clave duplicada → ambiguos a cuarentena; sin validación, filas multiplicadas', () => {
    const scenario = withIncidents(baseScenario(), ['catalog-duplicate']);
    const safe = final(run(scenario));
    expect(rec(safe, 'R01').issue).toMatchObject({ kind: 'ambiguous', ruleId: 'CATALOG_UNIQUE', related: ['K01', 'K91'] });
    expect(published(safe)).toEqual(['T002', 'T007']);
    const naive = withIncidents(baseScenario({ joinMode: 'left', outputGate: false, loadStrategy: 'append' }), ['catalog-duplicate']);
    const end = final(run(naive));
    expect(end.target).toHaveLength(7);
    expect(end.aggregates?.total).toBe(280000 + 80000 + 100000 + 75000);
    const gated = final(run(withIncidents(baseScenario({ joinMode: 'left' }), ['catalog-duplicate'])));
    expect(gated.halted?.kind).toBe('gate');
  });
});

describe('carga, idempotencia y fallos', () => {
  it('18. reejecutar una carga idempotente no altera el resultado; las no idempotentes duplican o fallan', () => {
    const second = (loadStrategy: typeof DEFAULT_OPTIONS.loadStrategy) => final(run(options({ loadStrategy, runs: 2 })));
    for (const s of ['merge', 'overwrite'] as const) {
      const end = second(s);
      expect(end.target, s).toHaveLength(4);
      expect(end.aggregates?.total, s).toBe(280000);
      expect(end.runs).toBe(2);
      expect(tally(end), s).toMatchObject({ published: 4, quarantined: 3, duplicate: 1 });
    }
    const appended = second('append');
    expect(appended.target).toHaveLength(8);
    expect(appended.aggregates?.total).toBe(560000);
    expect(metricById(metricsOf(baseScenario(), appended, run(options({ loadStrategy: 'append', runs: 2 })).ops), 'target-duplicates')?.value).toBe(4);
    const inserted = second('insert');
    expect(inserted.target).toHaveLength(4);
    expect(inserted.halted?.kind).toBe('failure');
    expect(inserted.aggregates?.total).toBe(280000);
    // MERGE conserva el identificador de la fila de destino.
    expect(second('merge').target.map((x) => x.targetId)).toEqual(['V-0001', 'V-0002', 'V-0003', 'V-0004']);
  });

  it('applyLoad: estrategias sobre una tabla existente', () => {
    const row = (tx: string, amount = 1) => ({ transaction_id: tx, customer_id: 'C01', amount, date: '2026-12-01', city: 'Cali', segment: null, rid: `r${tx}`, catalogKey: null, runId: 'RUN-1', loadedAt: 0 });
    const t0 = applyLoad([], [row('A'), row('B')], 'insert');
    expect(t0.target.map((x) => x.targetId)).toEqual(['V-0001', 'V-0002']);
    expect(applyLoad(t0.target, [row('B'), row('C')], 'insert')).toMatchObject({ inserted: 0, error: expect.stringContaining('B') });
    expect(applyLoad(t0.target, [row('B', 9), row('C')], 'merge')).toMatchObject({ inserted: 1, updated: 1, error: null });
    expect(applyLoad(t0.target, [row('B', 9)], 'merge').target[1]).toMatchObject({ targetId: 'V-0002', amount: 9 });
    expect(applyLoad(t0.target, [row('C')], 'overwrite').target.map((x) => x.transaction_id)).toEqual(['C']);
    expect(applyLoad(t0.target, [row('A')], 'append').target).toHaveLength(3);
    expect(applyLoad([], [row('A'), row('A')], 'insert').error).not.toBeNull();
    expect(aggregate([])).toEqual({ count: 0, total: 0, average: 0, byCity: [] });
  });

  it('20. una interrupción de la carga con transacción no deja efectos persistidos; sin transacción queda una publicación parcial visible', () => {
    const fail = (atomic: boolean, retry: boolean, loadStrategy: typeof DEFAULT_OPTIONS.loadStrategy = 'merge') => run(options({ loadStrategy, failure: { stage: 'load', atomic, retry } }));
    const atomic = fail(true, false);
    const failed = atomic.ops.findIndex((o) => o.kind === 'load');
    expect(atomic.ops[failed].status).toBe('failed');
    expect(atomic.states[failed + 1].target).toHaveLength(0);
    expect(final(atomic).halted?.kind).toBe('failure');
    expect(final(atomic).aggregates).toMatchObject({ count: 0, total: 0, average: 0 });
    expect(tally(final(atomic))).toMatchObject({ active: 4, published: 0 });

    const partial = fail(false, false);
    expect(final(partial).target).toHaveLength(2);
    expect(final(partial).aggregates?.total).toBe(150000);
    expect(tally(final(partial))).toMatchObject({ active: 2, published: 2 });

    // Reintento: MERGE recupera el resultado correcto; APPEND duplica lo que ya se había escrito.
    const merged = final(fail(false, true, 'merge'));
    expect(merged.target).toHaveLength(4);
    expect(merged.aggregates?.total).toBe(280000);
    expect(merged.retries).toBe(1);
    expect(merged.halted).toBeNull();
    const appended = final(fail(false, true, 'append'));
    expect(appended.target).toHaveLength(6);
    expect(appended.aggregates?.total).toBe(430000);
    expect(final(fail(true, true, 'append')).target).toHaveLength(4);
    expect(final(fail(false, true, 'insert')).halted?.kind).toBe('failure');
    for (const t of [atomic, partial, fail(false, true, 'append')]) for (const s of t.states) {
      const k = tally(s);
      expect(k.active + k.published + k.quarantined + k.duplicate + k.dropped).toBe(k.acquired);
    }
  });

  it('fallo de extracción: sin reintento el pipeline se detiene; con reintento no se adquiere nada dos veces', () => {
    const halted = run(options({ failure: { stage: 'extract', atomic: true, retry: false } }));
    expect(halted.ops[0].status).toBe('failed');
    expect(halted.states[1].records).toHaveLength(4);
    expect(halted.ops.slice(1, -1).every((o) => o.status === 'skipped')).toBe(true);
    expect(final(halted).target).toHaveLength(0);
    const retried = run(options({ failure: { stage: 'extract', atomic: true, retry: true } }));
    expect(retried.ops[1]).toMatchObject({ kind: 'retry', of: 'extract', status: 'ok' });
    expect(retried.states[2].records.map((r) => r.rid)).toEqual(['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07', 'R08']);
    expect(final(retried).aggregates?.total).toBe(280000);
  });

  it('fallo de transformación: ELT reinicia desde Raw; ETL sin staging debe volver a extraer', () => {
    const f = { stage: 'transform', atomic: true, retry: true } as const;
    const elt = run(options({ failure: f }), 'elt');
    const etlNone = run(options({ failure: f, staging: 'none' }), 'etl');
    const etlStg = run(options({ failure: f, staging: 'transient' }), 'etl');
    const failedOp = (t: Trace) => t.ops.find((o) => o.status === 'failed');
    expect(String(failedOp(elt)?.facts.reinicio)).toContain('Raw');
    expect(String(failedOp(etlNone)?.facts.reinicio)).toContain('volver a extraer');
    expect(String(failedOp(etlStg)?.facts.reinicio)).toContain('staging');
    expect(final(etlNone).transferred.toEngine).toBe(16);
    expect(final(etlStg).transferred.toEngine).toBe(8);
    for (const t of [elt, etlNone, etlStg]) { expect(final(t).aggregates?.total).toBe(280000); expect(final(t).retries).toBe(1); }
    expect(planOf(options({ failure: f }).options)).toHaveLength(15);
  });
});

describe('incidentes', () => {
  it('cada incidente tiene un efecto real y los invariantes se mantienen, también combinados', () => {
    const base = final(run(baseScenario()));
    for (const strategy of STRATEGIES) {
      for (const ids of [...INCIDENT_IDS.map((id) => [id]), [...INCIDENT_IDS], ['null-value', 'exact-duplicate', 'conflict-duplicate', 'unknown-customer']]) {
        const scenario = withIncidents(baseScenario(), ids);
        expect(checkScenario(scenario), ids.join()).toEqual([]);
        const t = run(scenario, strategy);
        for (const s of t.states) {
          const k = tally(s);
          expect(k.active + k.published + k.quarantined + k.duplicate + k.dropped, ids.join()).toBe(k.acquired);
          expect(JSON.stringify(s.aggregates ?? {})).not.toMatch(/NaN|Infinity|null/);
        }
        if (ids.length === 1) {
          const end = final(t);
          const same = JSON.stringify([end.target.map((x) => [x.transaction_id, x.amount, x.city]), end.records.map((r) => [r.rid, r.status]), end.landing, t.ops.map((o) => [o.kind, o.status])])
            === JSON.stringify([base.target.map((x) => [x.transaction_id, x.amount, x.city]), base.records.map((r) => [r.rid, r.status]), base.landing, run(baseScenario(), strategy).ops.map((o) => [o.kind, o.status])]);
          expect(same, `${ids[0]} no cambia nada`).toBe(false);
        }
      }
    }
  });

  it('efectos esperados de los incidentes de datos', () => {
    const end = (id: string, patch: Partial<typeof DEFAULT_OPTIONS> = {}) => final(run(withIncidents(baseScenario(patch), [id])));
    expect(rec(end('missing-field'), 'R91').issue).toMatchObject({ kind: 'incomplete', ruleId: 'REQUIRED', field: 'customer_id', found: undefined });
    expect(rec(end('null-value'), 'R92').issue).toMatchObject({ kind: 'incomplete', ruleId: 'REQUIRED', field: 'amount', found: null });
    expect(rec(end('invalid-date'), 'R93').issue).toMatchObject({ ruleId: 'DATE_VALID' });
    expect(rec(end('invalid-amount'), 'R94').issue).toMatchObject({ kind: 'invalid', ruleId: 'AMOUNT_FORMAT', found: '12,5 mil' });
    expect(rec(end('exact-duplicate'), 'R95').issue).toMatchObject({ kind: 'duplicate', related: ['R01'] });
    expect(rec(end('unknown-customer'), 'R97').issue).toMatchObject({ kind: 'pending-review', found: 'C98' });
    for (const id of ['missing-field', 'null-value', 'invalid-date', 'invalid-amount', 'exact-duplicate', 'unknown-customer']) expect(end(id).aggregates?.total, id).toBe(280000);
  });

  it('un duplicado contradictorio no se resuelve sin política', () => {
    const scenario = withIncidents(baseScenario(), ['conflict-duplicate']);
    const end = final(run(scenario));
    expect(rec(end, 'R01').issue).toMatchObject({ kind: 'ambiguous', ruleId: 'DEDUP_CONFLICT', related: ['R96'] });
    expect(rec(end, 'R96').issue).toMatchObject({ kind: 'ambiguous', related: ['R01'] });
    expect(published(end)).toEqual(['T002', 'T003', 'T007']);
    const latest = final(run({ ...scenario, options: { ...scenario.options, conflictPolicy: 'latest' } }));
    expect(rec(latest, 'R01')).toMatchObject({ status: 'duplicate', issue: { ruleId: 'DEDUP_CONFLICT' } });
    expect(latest.target.find((x) => x.transaction_id === 'T001')).toMatchObject({ rid: 'R96', amount: 120000 });
    const off = final(run(withIncidents(baseScenario({ dedupe: false, outputGate: false, loadStrategy: 'append' }), [])));
    expect(off.target).toHaveLength(5);
    expect(off.aggregates?.total).toBe(330000);
  });

  it('valores nulos: cuarentena, imputación o exclusión producen indicadores distintos', () => {
    const end = (nullPolicy: typeof DEFAULT_OPTIONS.nullPolicy) => final(run(withIncidents(baseScenario({ nullPolicy }), ['null-value'])));
    expect(end('quarantine').aggregates).toMatchObject({ count: 4, average: 70000 });
    const imputed = end('impute-zero');
    expect(imputed.aggregates).toMatchObject({ count: 5, total: 280000, average: 56000 });
    expect(rec(imputed, 'R92').changes[0]).toMatchObject({ ruleId: 'IMPUTE_ZERO', before: null, after: '0', category: 'contenido' });
    expect(rec(end('exclude'), 'R92').issue?.decision).toBe('exclude');
    // El segmento nulo de C03 no es un error: el registro se publica.
    expect(end('quarantine').target.find((x) => x.rid === 'R08')).toMatchObject({ segment: null, city: 'Cali' });
  });

  it('cambio de esquema: rechazar, adaptar o aceptar', () => {
    const end = (id: string, schemaPolicy: typeof DEFAULT_OPTIONS.schemaPolicy) => final(run(withIncidents(baseScenario({ schemaPolicy }), [id])));
    const rejected = end('column-rename', 'reject');
    expect(rec(rejected, 'R04').issue).toMatchObject({ kind: 'incomplete', ruleId: 'SCHEMA_FIELDS', field: 'valor' });
    expect(published(rejected)).toEqual(['T001', 'T002']);
    expect(published(end('column-rename', 'adapt'))).toEqual(['T001', 'T002', 'T003', 'T007']);
    expect(rec(end('column-rename', 'accept'), 'R04').issue).toMatchObject({ ruleId: 'REQUIRED', field: 'amount', found: undefined });
    expect(rec(end('type-change', 'reject'), 'R01').issue).toMatchObject({ ruleId: 'SCHEMA_FIELDS', field: 'amount', found: 100000 });
    expect(end('type-change', 'adapt').aggregates?.total).toBe(280000);
  });

  it('archivo incompleto: el lote que no cuadra con su total de control se aparta completo', () => {
    const scenario = withIncidents(baseScenario(), ['incomplete-file']);
    const t = run(scenario);
    expect(t.ops[0].status).toBe('warning');
    expect(final(t).records).toHaveLength(6);
    expect(rec(final(t), 'R04').issue).toMatchObject({ kind: 'incomplete', ruleId: 'CTRL_COUNT', found: 2 });
    expect(published(final(t))).toEqual(['T001', 'T002']);
    const m = metricsOf(scenario, final(t), t.ops);
    expect(metricById(m, 'available')?.value).toBe(8);
    expect(metricById(m, 'extracted')?.value).toBe(6);
  });

  it('cambio de regla: la versión queda registrada y cambia el indicador por ciudad', () => {
    const end = final(run(withIncidents(baseScenario(), ['rule-change'])));
    expect(end.aggregates?.byCity[0]).toMatchObject({ city: 'Bogotá, D. C.', total: 175000 });
    expect(end.catalog[0]).toMatchObject({ original: ' bogotá ', city: 'Bogotá, D. C.' });
    expect(rec(end, 'R01').changes.find((x) => x.field === 'city')?.ruleVersion).toBe(2);
  });

  it('atributo sensible: depende del control en la ingestión, no de la estrategia', () => {
    const pii = (strategy: Strategy, patch: Partial<typeof DEFAULT_OPTIONS>) => final(run(baseScenario(patch), strategy)).landing.pii;
    expect(pii('elt', { piiControl: 'none' })).toBe('clear');
    expect(pii('elt', { piiControl: 'mask' })).toBe('masked');
    expect(pii('elt', { piiControl: 'drop' })).toBe('absent');
    expect(pii('etl', { piiControl: 'none', staging: 'persistent' })).toBe('clear');
    expect(pii('etl', { piiControl: 'none', staging: 'none' })).toBe('absent');
    expect(final(run(baseScenario({ piiControl: 'mask' }), 'elt')).catalog[0].email).toBe('a***@ejemplo.test');
    expect(final(run(withIncidents(baseScenario(), ['pii-exposure']), 'elt')).landing.pii).toBe('clear');
    expect(final(run(baseScenario(), 'elt')).target.every((t) => !('email' in t))).toBe(true);
  });

  it('el orden de inyección no cambia el escenario', () => {
    const a = withIncidents(baseScenario(), ['rerun', 'null-value', 'catalog-duplicate']);
    const b = withIncidents(baseScenario(), ['catalog-duplicate', 'rerun', 'null-value', 'null-value', 'no-existe']);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.incidents).toEqual(['null-value', 'catalog-duplicate', 'rerun']);
  });
});

describe('cuarentena: correcciones y decisiones con trazabilidad', () => {
  it('una corrección manual queda registrada y el valor original se conserva', () => {
    const scenario: Scenario = { ...baseScenario(), corrections: [{ rid: 'R06', field: 'date', value: '30/11/2026', note: 'Confirmado con la tienda' }] };
    const end = final(run(scenario));
    const r = rec(end, 'R06');
    expect(r.status).toBe('published');
    expect(r.native.fecha).toBe('31/11/2026');
    expect(r.changes[0]).toMatchObject({ ruleId: 'MANUAL_FIX', before: '31/11/2026', after: '30/11/2026', category: 'contenido' });
    expect(end.aggregates).toMatchObject({ count: 5, total: 320000 });
    expect(metricById(metricsOf(scenario, end, run(scenario).ops), 'corrected')?.value).toBe(1);
  });

  it('una excepción documentada solo aplica a la regla que la admite', () => {
    const scenario: Scenario = { ...baseScenario(), decisions: [{ rid: 'R07', action: 'exception', note: 'Cliente en alta' }, { rid: 'R05', action: 'exception', note: 'no aplica' }, { rid: 'R06', action: 'exclude', note: 'no publicar' }] };
    const end = final(run(scenario));
    expect(rec(end, 'R07').status).toBe('published');
    expect(end.target.find((x) => x.rid === 'R07')?.city).toBeNull();
    expect(rec(end, 'R05').status).toBe('quarantined');
    expect(rec(end, 'R06').issue?.decision).toBe('exclude');
    expect(end.aggregates?.byCity.find((x) => x.city === '(sin ciudad)')?.total).toBe(80000);
  });
});

describe('validación de la configuración', () => {
  it('19. una configuración inválida se rechaza o se acota de forma controlada', () => {
    expect(sanitizeOptions(null)).toEqual(DEFAULT_OPTIONS);
    expect(sanitizeOptions({ loadStrategy: 'DROP TABLE', runs: 99, staging: 7, failure: { stage: 'x', atomic: 'sí' }, joinMode: {}, ruleVersion: Number.NaN }))
      .toEqual(DEFAULT_OPTIONS);
    for (const bad of [[], {}, { stage: 'bogus' }, 'load', 3]) expect(sanitizeOptions({ failure: bad }).failure).toBeNull();
    expect(sanitizeOptions({ failure: { stage: 'load', atomic: 'sí' } }).failure).toEqual({ stage: 'load', atomic: false, retry: true });
    expect(checkScenario({ ...baseScenario(), corrections: [{ rid: 'R01', field: 'nope' as never, value: 'x', note: '' }] })).toHaveLength(1);
    expect(sanitizeLab({ records: 1e9, pNull: -3, pDuplicate: Number.POSITIVE_INFINITY, seed: 'x', sources: 12 }))
      .toEqual({ ...LAB_DEFAULTS, records: MAX_RECORDS, pNull: 0 });
    expect(sanitizeLab({ records: 0 }).records).toBe(4);
    expect(sanitizeLab(undefined)).toEqual(LAB_DEFAULTS);
    const base = baseScenario();
    expect(checkScenario(base)).toEqual([]);
    expect(checkScenario({ ...base, batches: [] })).toHaveLength(1);
    expect(checkScenario({ ...base, batches: [base.batches[0], base.batches[0]] }).length).toBeGreaterThan(0);
    expect(checkScenario({ ...base, corrections: [{ rid: 'R99', field: 'date', value: 'x', note: '' }] })).toHaveLength(1);
    expect(checkScenario({ ...base, corrections: [{ rid: 'R01', field: 'date', value: 'x'.repeat(80), note: '' }] })).toHaveLength(1);
    expect(sanitizeCost({ volume: -1, transfer: 'x', storage: 1e9 })).toMatchObject({ volume: 1000, transfer: COST_DEFAULTS.transfer, storage: 20 });
  });

  it('el generador del laboratorio es determinístico y respeta los límites', () => {
    const a = generateScenario({ ...LAB_DEFAULTS, records: 200, seed: 42 });
    expect(JSON.stringify(a)).toBe(JSON.stringify(generateScenario({ ...LAB_DEFAULTS, records: 200, seed: 42 })));
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(generateScenario({ ...LAB_DEFAULTS, records: 200, seed: 43 })));
    expect(checkScenario(a)).toEqual([]);
    const clean = generateScenario({ records: 50, sources: 2, pNull: 0, pDuplicate: 0, pBadAmount: 0, pBadDate: 0, pOrphan: 0, seed: 3 });
    expect(clean.batches).toHaveLength(1);
    expect(tally(final(run(clean)))).toMatchObject({ acquired: 50, published: 50, quarantined: 0, duplicate: 0 });
    const dirty = generateScenario({ records: MAX_RECORDS, sources: 4, pNull: 0.5, pDuplicate: 0.5, pBadAmount: 0.5, pBadDate: 0.5, pOrphan: 0.5, seed: 9 });
    expect(dirty.batches.reduce((n, b) => n + b.records.length, 0)).toBeLessThanOrEqual(MAX_RECORDS);
    for (const strategy of STRATEGIES) {
      const end = final(run(dirty, strategy));
      const k = tally(end);
      expect(k.published + k.quarantined + k.duplicate).toBe(k.acquired);
      expect(new Set(end.target.map((x) => x.transaction_id)).size).toBe(end.target.length);
    }
    expect(final(run(dirty, 'etl')).aggregates).toEqual(final(run(dirty, 'elt')).aggregates);
  });
});

describe('métricas, linaje, tablas, extracción y costos', () => {
  const scenario = baseScenario();
  const t = run(scenario, 'elt');
  const end = final(t);

  it('las métricas de calidad declaran numerador y denominador y coinciden con un cálculo independiente', () => {
    const m = metricsOf(scenario, end, t.ops);
    const v = (id: string) => { const x = metricById(m, id); return [x?.value, x?.num, x?.den]; };
    expect(v('completeness')).toEqual([100, 32, 32]);
    expect(v('validity')).toEqual([75, 6, 8]);
    expect(v('uniqueness')).toEqual([83.3, 5, 6]);
    expect(v('consistency')).toEqual([100, 5, 5]);
    expect(v('referential')).toEqual([80, 4, 5]);
    expect(metricById(m, 'rejected')?.value).toBe(3);
    expect(metricById(m, 'duplicates')?.value).toBe(1);
    expect(metricById(m, 'unmatched')?.value).toBe(1);
    expect(metricById(m, 'matches')?.value).toBe(4);
    expect(metricById(m, 'total')?.value).toBe(280000);
    expect(metricById(m, 'average')).toMatchObject({ value: 70000, num: 280000, den: 4 });
    expect(metricById(m, 'fields')?.value).toBe(end.records.reduce((n, r) => n + r.changes.length, 0) + 2);
    expect(metricById(m, 'accuracy')).toBeUndefined();
    for (const g of m) for (const x of g.metrics) { expect(x.formula.length).toBeGreaterThan(5); expect(Number.isNaN(x.value)).toBe(false); }
  });

  it('una métrica no se adelanta a la operación que la evalúa', () => {
    const at = (k: number) => metricsOf(scenario, t.states[k], t.ops.slice(0, k));
    expect(metricById(at(0), 'completeness')?.value).toBeNull();
    expect(metricById(at(2), 'validity')?.value).toBeNull();
    expect(metricById(at(7), 'validity')?.value).toBe(75);
    expect(metricById(at(7), 'uniqueness')?.value).toBeNull();
    expect(metricById(at(13), 'total')?.value).toBeNull();
    expect(metricById(at(1), 'extracted')?.value).toBe(8);
  });

  it('linaje de un indicador: registros contribuyentes, fuentes, reglas y versión del catálogo', () => {
    const g = lineageOf(scenario, t, t.ops.length, { type: 'indicator', id: 'city:Bogotá' });
    expect(g.contributors).toEqual(['R01', 'R04']);
    expect(contributorsOf(end, 'city:Bogotá')).toEqual(['R01', 'R04']);
    expect(contributorsOf(end, 'total')).toEqual(['R01', 'R02', 'R04', 'R08']);
    expect(g.layers[0].map((n) => n.id).sort()).toEqual(['src:crm', 'src:pos', 'src:web']);
    expect(g.layers[1].map((n) => n.id)).toEqual(['cat:K01', 'rec:R01', 'rec:R04']);
    expect(g.layers[4].map((n) => n.id).sort()).toEqual(['ind:city:Bogotá', 'ind:total']);
    expect(g.rules).toContainEqual({ id: 'CITY_NORMALIZE', label: 'Normalización de ciudad', version: 1 });
    for (const e of g.edges) for (const id of [e.from, e.to]) expect(g.layers.flat().some((n) => n.id === id)).toBe(true);
  });

  it('linaje de registro: muchos a uno (duplicado) y registros sin destino publicado', () => {
    const r02 = lineageOf(scenario, t, t.ops.length, { type: 'record', rid: 'R02' });
    expect(r02.layers[1].map((n) => n.id)).toEqual(['cat:K02', 'rec:R02', 'rec:R03']);
    expect(r02.layers[3].map((n) => n.label)).toEqual(['V-0002']);
    const r07 = lineageOf(scenario, t, t.ops.length, { type: 'record', rid: 'R07' });
    expect(r07.layers[3][0]).toMatchObject({ label: 'Cuarentena', detail: 'Integridad referencial' });
    expect(lineageOf(scenario, t, t.ops.length, { type: 'record', rid: 'R03' }).layers[3][0].label).toBe('Duplicado de R02');
    expect(lineageOf(scenario, t, t.ops.length, { type: 'rule', ruleId: 'DATE_VALID' }).contributors).toEqual(['R01', 'R02', 'R03', 'R04', 'R06', 'R07', 'R08']);
    expect(lineageOf(scenario, t, t.ops.length, { type: 'column', column: 'amount' }).layers[2].map((n) => n.label)).toEqual(['Estandarizar la estructura', 'Convertir el importe', 'Validar el importe']);
    expect(lineageOf(scenario, t, t.ops.length, { type: 'table', table: 'quarantine' }).contributors).toEqual(['R05', 'R06', 'R07']);
    expect(lineageOf(scenario, t, 0, { type: 'indicator', id: 'total' }).contributors).toEqual([]);
    // Uno a muchos: una fila multiplicada conserva el vínculo con su registro de origen.
    const fan = run(withIncidents(baseScenario({ joinMode: 'left', outputGate: false, loadStrategy: 'append' }), ['catalog-duplicate']));
    expect(lineageOf(fan.states[0] && withIncidents(baseScenario(), ['catalog-duplicate']), fan, fan.ops.length, { type: 'record', rid: 'R01' }).layers[3]).toHaveLength(2);
  });

  it('el explorador tabular expone esquema, tipos, claves, nulos y estados', () => {
    expect(tablesOf(scenario, 'elt', end).map((x) => [x.id, x.count])).toEqual([
      ['source.web', 4], ['source.pos', 4], ['source.crm', 3], ['source.api', 2], ['landing', 8], ['work', 8], ['quarantine', 3], ['duplicates', 1], ['analytics', 4],
    ]);
    const work = tableOf(scenario, 'elt', end, 'work');
    expect(work.columns.find((c) => c.name === 'amount')).toMatchObject({ type: 'entero', required: true });
    expect(work.columns.find((c) => c.name === 'customer_id')?.fk).toBe('clientes.customer_id');
    expect(work.columns.find((c) => c.name === 'segment')?.nulls).toBe(1);
    expect(work.rows.map((r) => r.status)).toEqual(['published', 'published', 'duplicate', 'published', 'quarantined', 'quarantined', 'quarantined', 'published']);
    const before = tableOf(scenario, 'elt', t.states[4], 'work');
    expect(before.columns.find((c) => c.name === 'amount')?.type).toBe('texto');
    expect(tableOf(scenario, 'etl', run(scenario).states[0], 'landing').rows).toHaveLength(0);
    expect(tableOf(scenario, 'elt', end, 'analytics').columns.find((c) => c.pk)?.name).toBe('venta_id');
    expect(tableOf(scenario, 'elt', end, 'source.crm').columns.map((c) => c.name)).toEqual(['customer_id', 'city', 'email']);
  });

  it('extracción: la incremental por marca temporal no captura eliminaciones ni confirmaciones tardías', () => {
    const full = extractSecondRun('full');
    const inc = extractSecondRun('incremental');
    const cdc = extractSecondRun('cdc');
    expect(full.drift).toEqual([]);
    expect(full.read).toBe(DAY2.length);
    expect(inc.read).toBe(2);
    expect(inc.missed.map((c) => `${c.kind}:${c.id}`)).toEqual(['update:T001', 'delete:T003']);
    expect(inc.drift.map((d) => d.id).sort()).toEqual(['T001', 'T003']);
    expect(cdc.read).toBe(CHANGES.length);
    expect(cdc.missed).toEqual([]);
    expect(cdc.drift).toEqual([]);
    expect(cdc.target).toEqual(full.target);
  });

  it('costos: todo se deriva de los parámetros; hay escenarios favorables a ETL y a ELT', () => {
    const etl = run(baseScenario({ staging: 'none' }), 'etl');
    const elt = run(baseScenario(), 'elt');
    const cost = (tr: Trace, p: Partial<typeof COST_DEFAULTS>) => costOf(tr, { ...COST_DEFAULTS, ...p });
    const zero = { transfer: 0, engineCompute: 0, destinationCompute: 0, storage: 0, reprocessings: 0 };
    expect(cost(etl, zero).total).toBe(0);
    expect(cost(elt, zero).total).toBe(0);
    // Cómputo del destino caro y reglas estables: ETL resulta favorable.
    const pricey = { destinationCompute: 8, engineCompute: 1, reprocessings: 0 };
    expect(cost(etl, pricey).total).toBeLessThan(cost(elt, pricey).total);
    // Reglas que cambian a menudo y extracción costosa: ELT resulta favorable.
    const churn = { transfer: 10, engineCompute: 2, destinationCompute: 1, reprocessings: 8 };
    expect(cost(elt, churn).total).toBeLessThan(cost(etl, churn).total);
    expect(cost(etl, {}).ratios).toMatchObject({ toEngine: 1, toDestination: 0.5, destinationOps: 0, reExtract: true });
    expect(cost(elt, {}).ratios).toMatchObject({ toEngine: 0, toDestination: 1, engineOps: 0, reExtract: false });
    expect(cost(elt, { volume: 200000 }).total).toBeCloseTo(cost(elt, {}).total * 2, 1);
    for (const x of Object.values(cost(elt, {}))) if (typeof x === 'number') expect(Number.isFinite(x)).toBe(true);
  });
});

describe('correcciones de la revisión de Data Engineering (Fase 3)', () => {
  const end = (s: ReturnType<typeof baseScenario>, strategy: 'etl' | 'elt') => { const c = compare(s); return stateAt(c, strategy, c.positions.length - 1); };

  it('DE-01: una segunda ejecución tras un fallo de extracción o transformación sin reintento no publica nada', () => {
    for (const stage of ['extract', 'transform'] as const) {
      for (const strategy of ['etl', 'elt'] as const) {
        const scenario = baseScenario({ failure: { stage, atomic: true, retry: false }, runs: 2 });
        const state = end(scenario, strategy);
        expect(state.target, `${stage}/${strategy}`).toEqual([]);
        expect(state.halted?.kind).toBe('failure');
        const rerun = runPipeline(scenario, strategy).ops.find((o) => o.kind === 'rerun');
        expect(rerun?.status).toBe('skipped');
      }
    }
  });

  it('DE-01: tras un fallo de carga sin reintento, la segunda ejecución sí completa la publicación', () => {
    const state = end(baseScenario({ failure: { stage: 'load', atomic: false, retry: false }, runs: 2, loadStrategy: 'merge' }), 'etl');
    expect(state.target.map((t) => t.transaction_id).sort()).toEqual(['T001', 'T002', 'T003', 'T007']);
    expect(state.aggregates?.total).toBe(280000);
  });

  it('DE-02: MERGE rechaza un lote con la clave repetida y deja el destino intacto', () => {
    const row = (id: string, amount = 1) => ({ transaction_id: id, customer_id: 'C01', amount, date: '2026-12-01', segment: null, rid: `R-${id}-${amount}`, runId: 'RUN-1', loadedAt: 0, city: 'Bogotá', catalogKey: 'K01' });
    const t0 = applyLoad([], [row('A')], 'merge');
    const out = applyLoad(t0.target, [row('B', 1), row('B', 2)], 'merge');
    expect(out.error).toContain('B');
    expect(out.target).toEqual(t0.target);
    expect(applyLoad(t0.target, [row('A', 5), row('C')], 'merge')).toMatchObject({ inserted: 1, updated: 1, error: null });
  });

  it('DE-02: catálogo duplicado sin validaciones y con MERGE detiene la carga en lugar de sobrescribir', () => {
    const scenario = withIncidents(baseScenario({ joinMode: 'left', outputGate: false, loadStrategy: 'merge' }), ['catalog-duplicate']);
    const state = end(scenario, 'elt');
    expect(state.target).toEqual([]);
    expect(state.halted).toMatchObject({ kind: 'failure', stage: 'load' });
  });

  it('DE-03: cambiar una probabilidad del laboratorio solo altera el atributo que gobierna', () => {
    const cells = (s: ReturnType<typeof generateScenario>) => new Map(s.batches.flatMap((b) => b.records.map((r) => [r.rid, Object.values(r.native)] as const)));
    const base = { ...LAB_DEFAULTS, records: 200, pDuplicate: 0, seed: 7 };
    const a = cells(generateScenario(base));
    const b = cells(generateScenario({ ...base, pOrphan: 0.3 }));
    expect(b.size).toBe(a.size);
    let changed = 0;
    for (const [rid, va] of a) {
      const vb = b.get(rid) as readonly unknown[];
      const diff = va.filter((v, i) => v !== vb[i]);
      if (diff.length) { changed++; expect(diff).toHaveLength(1); expect(vb).toContain('C99'); }
    }
    expect(changed).toBeGreaterThan(20);
  });
});

describe('correcciones de QA adversarial (Fase 3)', () => {
  const end = (s: ReturnType<typeof baseScenario>, strategy: 'etl' | 'elt') => { const c = compare(s); return stateAt(c, strategy, c.positions.length - 1); };

  it('QA-01: un reintento de carga no se salta la puerta de salida bloqueada', () => {
    for (const atomic of [true, false]) {
      for (const strategy of ['etl', 'elt'] as const) {
        const state = end(baseScenario({ joinMode: 'inner', failure: { stage: 'load', atomic, retry: true } }), strategy);
        expect(state.halted?.kind).toBe('gate');
        expect(state.target).toEqual([]);
      }
    }
    const dup = withIncidents(baseScenario({ joinMode: 'left' }), ['catalog-duplicate', 'load-failure']);
    expect(end(dup, 'elt').target).toEqual([]);
  });

  it('QA-05: con «adaptar», una columna renombrada no reduce la completitud; con «rechazar», sí', () => {
    const value = (policy: 'adapt' | 'reject') => {
      const scenario = withIncidents(baseScenario({ schemaPolicy: policy }), ['column-rename']);
      const c = compare(scenario);
      return metricById(metricsOf(scenario, stateAt(c, 'elt', c.positions.length - 1), c.elt.ops), 'completeness')?.value;
    };
    expect(value('adapt')).toBe(metricById(metricsOf(baseScenario(), end(baseScenario(), 'elt'), compare(baseScenario()).elt.ops), 'completeness')?.value);
    expect(value('reject')).toBeLessThan(value('adapt') as number);
  });

  it('QA-06: el control del dato personal se aplica igual en ETL sin staging y en ELT', () => {
    for (const piiControl of ['mask', 'drop'] as const) {
      const scenario = baseScenario({ staging: 'none', piiControl });
      expect(end(scenario, 'etl').catalog.map((c) => c.email)).toEqual(end(scenario, 'elt').catalog.map((c) => c.email));
    }
  });
});
