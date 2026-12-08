import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cityRowsOf, indicatorsOf } from '../src/simulations/medallion/domain/gold';
import { emptyLake } from '../src/simulations/medallion/domain/ingest';
import { runPipeline, stateAt } from '../src/simulations/medallion/domain/pipeline';
import { reference, referenceScenario } from '../src/simulations/medallion/domain/reference';
import type { OracleOutput } from '../src/simulations/medallion/domain/reference';
import { EVENTS_V1 } from '../src/simulations/medallion/domain/scenario';
import { GRANT_GR_001, scenarioException, scenarioV1, scenarioV2, scenarioV3, scenarioV3Retry } from '../src/simulations/medallion/domain/scenarios';
import { conservation, silverTotal } from '../src/simulations/medallion/domain/silver';
import { goldAt, silverAt } from '../src/simulations/medallion/domain/versions';
import type { Delivery, LakeState, PipelineRun, PromotionPolicy, SourceRecord } from '../src/simulations/medallion/domain/types';

const POLICIES: PromotionPolicy[] = ['reject-affected', 'block-all', 'allow-warnings', 'require-review', 'authorized-exception'];

/** Resumen del motor en el mismo formato que el oráculo. */
function engineSummary(state: LakeState, run: PipelineRun): Omit<OracleOutput, 'published'> & { published: boolean } {
  const sv = silverAt(state, run.silverVersion!)!;
  const gold = goldAt(state, 'ventas_por_ciudad', run.goldVersions.ventas_por_ciudad!)!;
  const published = gold.publication === 'published' || gold.publication === 'superseded';
  return {
    decision: sv.gate.decision, accepted: sv.rows.map((r) => r.recordId).sort(), rejected: sv.quarantine.filter((q) => q.category === 'rejected').map((q) => q.recordId).sort(),
    duplicates: sv.quarantine.filter((q) => q.category === 'duplicate-excess').map((q) => q.recordId).sort(),
    byCity: Object.fromEntries(cityRowsOf(gold).map((r) => [r.city, { n: r.transactions, total: r.total }])), published,
    transactions: gold.summary?.transactions ?? null, total: gold.summary?.total ?? null, average: gold.summary?.average ?? null,
  };
}
const sorted = (o: OracleOutput): OracleOutput => ({ ...o, accepted: [...o.accepted].sort(), rejected: [...o.rejected].sort(), duplicates: [...o.duplicates].sort() });

describe('33: motor y oráculo equivalentes', () => {
  for (const policy of POLICIES) {
    it(`v1, v2 y v3 con la política ${policy}`, () => {
      const a = scenarioV1({ policy }); const b = scenarioV2({ policy }); const c = scenarioV3({ policy });
      expect(engineSummary(a.state, a.run), 'v1').toEqual(sorted(referenceScenario('v1', policy)));
      expect(engineSummary(b.state, b.run), 'v2').toEqual(sorted(referenceScenario('v2', policy)));
      expect(engineSummary(c.state, c.run), 'v3').toEqual(sorted(referenceScenario('v3', policy)));
    });
  }
  it('los valores normativos coinciden con el oráculo (280.000, 400.000, 420.000)', () => {
    expect(referenceScenario('v1').total).toBe(280_000);
    expect(referenceScenario('v2').total).toBe(400_000);
    expect(referenceScenario('v3').total).toBe(420_000);
    expect(referenceScenario('v1', 'block-all').published).toBe(false);
    expect(referenceScenario('v1', 'block-all').total).toBeNull();
  });
  it('con concesiones (GR-001 y variantes) motor y oráculo coinciden', () => {
    const g = (ruleId: string, recordId?: string) => ({ grantId: `G-${ruleId}-${recordId}`, gate: 'bronze→silver' as const, ruleId, recordId, authorizedBy: 'data-steward', reason: 'y' });
    const sets = [[], [GRANT_GR_001], [g('R-FECHA-ESTRICTA', 'R06'), g('R-REFERENCIAL-CLIENTE', 'R07')], [g('R-IMPORTE-NO-NEGATIVO', 'R05')], [g('R-REFERENCIAL-CLIENTE', 'R07')]];
    for (const grants of sets) {
      const e = scenarioException(grants as never);
      expect(engineSummary(e.state, e.run), JSON.stringify(grants)).toEqual(sorted(referenceScenario('v1', 'authorized-exception', grants)));
    }
    expect(referenceScenario('v1', 'authorized-exception', [GRANT_GR_001]).total).toBe(320_000);
  });
  it('el reintento con idempotencia coincide con el oráculo de v3', () => {
    const r = scenarioV3Retry();
    expect(engineSummary(r.state, r.run).total).toBe(referenceScenario('v3').total);
  });
  it('el oráculo no importa el motor: solo types (tipos) y scenario (datos)', () => {
    const src = readFileSync('src/simulations/medallion/domain/reference.ts', 'utf8');
    const imports = [...src.matchAll(/^\s*import\s[^;]*?from\s*['"]([^'"]+)['"]/gms)].map((m) => m[1]);
    expect(imports.sort()).toEqual(['./scenario', './types']);
    expect(src).toMatch(/import type \{[^}]*\} from '\.\/types'/);
    expect(src).not.toMatch(/require\(|import\(/);
  });
});

// PRNG local de la prueba (no es el de shared): mulberry32.
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

describe('propiedades: motor = oráculo e invariantes con datos aleatorios', () => {
  const AMOUNTS = ['10.000', '-1.000', 'abc', '1.2.3', '25.500', '0', '1.000.000', '10,5', '12.34'];
  const DATES = ['01/12/2026', '31/11/2026', '29/02/2028', '29/02/2027', '2026-12-01', '00/12/2026', '1/12/2026'];
  it('200 casos aleatorios: mismas decisiones, conservación y suma de Gold', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed); const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
      const n = 1 + Math.floor(r() * 9);
      const sales: SourceRecord[] = Array.from({ length: n }, (_, i) => ({
        recordId: `X${String(Math.floor(r() * 90) + 10)}-${i}`, sourceId: pick(['ecommerce', 'stores'] as const), format: 'CSV' as const,
        payload: { txn: pick(['T1', 'T2', 'T3', 'T4']), cliente: pick(['C01', 'C02', 'C03', 'C99']), importe: pick(AMOUNTS), fecha: pick(DATES) },
      }));
      const catalogRows = r() < 0.1 ? [] : [['C01', ' bogotá '], ['C02', 'MEDELLÍN'], ['C03', 'cali  norte']].filter(() => r() < 0.9);
      const policy = pick(POLICIES);
      const deliveries: Delivery[] = [
        // D3-b: la ingestión rechaza la fila cuyo sourceId no coincide con el de su entrega: un evento por fuente.
        ...[...new Set(sales.map((s) => s.sourceId))].map((src, i): Delivery => ({ eventId: i === 0 ? 'EV-A' : `EV-A-${src}`, sourceId: src, batchId: 'B', dataset: 'bronze.ventas_raw', receivedAt: 1, records: sales.filter((s) => s.sourceId === src) })),
        ...(catalogRows.length ? [{ eventId: 'EV-C', sourceId: 'crm' as const, batchId: 'K', dataset: 'bronze.clientes_raw' as const, receivedAt: 2, records: catalogRows.map(([c, t]) => ({ recordId: `K-${c}`, sourceId: 'crm' as const, format: 'SQL' as const, payload: { customerId: c, cityRaw: t, catalogVersion: 'cat-x' } })) }] : []),
      ];
      const { state, run } = runPipeline(emptyLake(), { kind: 'initial', deliveries, policy, expectedSources: [...new Set(sales.map((s) => s.sourceId))] }); // R2-01: lo esperado son las fuentes que este generador entrega (un evento por fuente, D3-b); el oráculo no modela la cobertura de fuentes
      const e = engineSummary(state, run);
      const o = sorted(reference({ sales, catalog: catalogRows.map(([customerId, cityRaw]) => ({ customerId, cityRaw })), corrections: [], policy }));
      expect(e, `semilla ${seed}`).toEqual(o);
      const sv = silverAt(state, run.silverVersion!)!;
      expect(conservation(sv).ok, `conservación ${seed}`).toBe(true);
      expect(sv.originals).toBe(n);
      const gold = goldAt(state, 'ventas_por_ciudad', run.goldVersions.ventas_por_ciudad!)!;
      if (gold.summary) expect(gold.summary.total).toBe(silverTotal(sv.rows));
      expect(Object.values(gold.indicators).every((i) => i.value === null || Number.isFinite(i.value))).toBe(true);
      // unión de contribuyentes = aceptados
      expect(new Set(cityRowsOf(gold).flatMap((c) => c.contributingRecordIds))).toEqual(new Set(gold.summary ? sv.rows.map((x) => x.recordId) : []));
    }
  });
});

describe('28–29: determinismo y retroceso', () => {
  it('mismas entradas → misma salida (estado y ejecución idénticos)', () => {
    expect(scenarioV3Retry()).toEqual(scenarioV3Retry());
    expect(JSON.stringify(scenarioV3().state)).toBe(JSON.stringify(scenarioV3().state));
  });
  it('stateAt(run, k) reconstruye el mismo estado al ir y volver', () => {
    const { run } = scenarioV2();
    const n = run.operations.length;
    expect(n).toBeGreaterThan(20);
    const forward = Array.from({ length: n + 1 }, (_, k) => stateAt(run, k));
    const backward = Array.from({ length: n + 1 }, (_, i) => stateAt(run, n - i)).reverse();
    expect(backward).toEqual(forward);
    expect(stateAt(run, 0)).toMatchObject({ position: 0, lastOperation: null, counters: { accepted: 0, rejected: 0 } });
    expect(stateAt(run, -3).position).toBe(0);
    expect(stateAt(run, 9999).position).toBe(n);
    // pliegue incremental = reconstrucción directa
    let acc = stateAt(run, 0);
    for (let k = 1; k <= n; k++) { acc = stateAt(run, k); expect(acc.lastOperation).toBe(run.operations[k - 1]); }
  });
  it('la vista final de v1 refleja 8 recibidos, 4 aceptados, 3 rechazados, 1 duplicado y 3 filas Gold', () => {
    const { run } = scenarioV1();
    const v = stateAt(run, run.operations.length);
    expect(v.counters).toMatchObject({ received: 8, persisted: 8, accepted: 4, rejected: 3, duplicates: 1, goldRows: 3, published: 2 });
    expect(Object.fromEntries(Object.entries(v.locations).filter(([id]) => id.startsWith('R')))).toEqual({
      R01: 'gold', R02: 'gold', R03: 'quarantine', R04: 'gold', R05: 'quarantine', R06: 'quarantine', R07: 'quarantine', R08: 'gold',
    });
    expect(run.operations.map((o) => o.opId)).toEqual(run.operations.map((_, i) => `RUN-001-OP${String(i + 1).padStart(3, '0')}`));
    expect(Object.isFrozen(run.operations[0])).toBe(true);
    for (const o of run.operations) { expect(o.evidence).toBeTruthy(); expect(o.result).toBeTruthy(); expect(o.lineage).toBeDefined(); }
  });
});

describe('casos límite', () => {
  const sale = (recordId: string, sourceId: 'ecommerce' | 'stores', txn: string, cliente: string, importe: string, fecha = '01/12/2026'): SourceRecord =>
    ({ recordId, sourceId, format: 'JSON', payload: { txn, cliente, importe, fecha } });
  const del = (sales: SourceRecord[], id = 'EV-1', sourceId: 'ecommerce' | 'stores' = 'ecommerce'): Delivery => ({ eventId: id, sourceId, batchId: 'B', dataset: 'bronze.ventas_raw', receivedAt: 5, records: sales });
  const catalog = EVENTS_V1.find((d) => d.dataset === 'bronze.clientes_raw')!;
  const go = (deliveries: Delivery[], extra = {}) => runPipeline(emptyLake(), { kind: 'initial', deliveries, ...extra });

  it('catálogo vacío: nada se promueve, Gold bloqueado con indicadores null y motivo', () => {
    const r = go([del([sale('R1', 'ecommerce', 'T1', 'C01', '10.000')])]);
    expect(r.run.outcome).toBe('blocked');
    const g = goldAt(r.state, 'ventas_por_ciudad', 1)!;
    expect(g.indicators.every((i) => i.value === null && !!i.reason)).toBe(true);
  });
  it('ventas vacías: sin filas ni NaN ni 0; el contrato por defecto bloquea (min-rows)', () => {
    const r = go([catalog]);
    expect(r.run.outcome).toBe('blocked');
    expect(silverAt(r.state, 1)!.originals).toBe(0);
    expect(silverAt(r.state, 1)!.checks.find((c) => c.ruleId === 'SG-FILAS')).toBeUndefined();
    const g = goldAt(r.state, 'ventas_por_ciudad', 1)!;
    expect(g.rows).toEqual([]);
    expect(g.indicators.map((i) => i.value)).toEqual([null, null, null]);
  });
  it('todo rechazado: Gold sin filas, indicadores null con motivo, promedio no calculable, nunca NaN ni 0', () => {
    const r = go([catalog, del([sale('R1', 'ecommerce', 'T1', 'C01', '-1.000')]), del([sale('R2', 'stores', 'T2', 'C02', 'abc')], 'EV-2', 'stores')]);
    expect(r.run.outcome).toBe('blocked');
    expect(silverAt(r.state, 1)!.rows).toEqual([]);
    expect(conservation(silverAt(r.state, 1)!)).toMatchObject({ originals: 2, accepted: 0, rejected: 2, ok: true });
    const g = goldAt(r.state, 'ventas_por_ciudad', 1)!;
    for (const i of g.indicators) { expect(i.value).toBeNull(); expect(i.reason).toBeTruthy(); }
    // si el contrato admite Gold vacío (minRows 0) se publica sin filas, igualmente con indicadores null
    const relaxed = [...scenarioContracts()].map((c) => (c.gate === 'silver→gold' ? { ...c, thresholds: { ...c.thresholds, minRows: 0 } } : c));
    const p = go([catalog, del([sale('R1', 'ecommerce', 'T1', 'C01', '-1.000')])], { contracts: relaxed, policy: 'allow-warnings' });
    expect(p.run.outcome).toBe('blocked'); // la política parcial deja 0 promovidos con candidatos → blocked en bronze→silver
    expect(indicatorsOf([]).map((i) => i.value)).toEqual([null, null, null]);
    expect(indicatorsOf([]).find((i) => i.id === 'promedio')!.reason).toContain('no calculable');
    const empty = go([catalog], { contracts: relaxed });
    expect(empty.run.outcome).toBe('published');
    const eg = goldAt(empty.state, 'ventas_por_ciudad', 1)!;
    expect(eg.rows).toEqual([]); expect(eg.summary).toBeNull();
    expect(eg.indicators.every((i) => i.value === null && i.reason)).toBe(true);
  });
  it('importes con formato inválido se rechazan con la regla de formato', () => {
    const bad = ['abc', '1.2.3', '10,5', '12.34', '1.00', '--5', '.5', '5.', '1 000'];
    const r = go([catalog, del(bad.map((v, i) => sale(`R${i}`, 'ecommerce', `T${i}`, 'C01', v)))]);
    const sv = silverAt(r.state, 1)!;
    expect(sv.rows).toEqual([]);
    expect(sv.quarantine.filter((q) => q.ruleId === 'R-IMPORTE-FORMATO')).toHaveLength(bad.length);
  });
  it('duplicados triples: gana ecommerce con el menor recordId; los otros dos son excedentes', () => {
    const r = go([catalog, del([sale('R30', 'stores', 'T9', 'C01', '10.000')], 'EV-1', 'stores'), del([sale('R20', 'ecommerce', 'T9', 'C01', '10.000'), sale('R10', 'ecommerce', 'T9', 'C01', '10.000')], 'EV-2')]);
    const sv = silverAt(r.state, 1)!;
    expect(sv.rows.map((x) => x.recordId)).toEqual(['R10']);
    expect(sv.quarantine.filter((q) => q.category === 'duplicate-excess').map((q) => [q.recordId, q.duplicateOf]).sort()).toEqual([['R20', 'R10'], ['R30', 'R10']]);
    expect(conservation(sv)).toMatchObject({ originals: 3, accepted: 1, duplicates: 2, ok: true });
    expect([...reference({ sales: [sale('R30', 'stores', 'T9', 'C01', '10.000'), sale('R20', 'ecommerce', 'T9', 'C01', '10.000'), sale('R10', 'ecommerce', 'T9', 'C01', '10.000')], catalog: [{ customerId: 'C01', cityRaw: 'x' }], corrections: [], policy: 'reject-affected' }).duplicates].sort()).toEqual(['R20', 'R30']);
  });
  it('campo obligatorio vacío: rechazado por R-OBLIGATORIOS y no promovible ni por excepción', () => {
    const blank = sale('R1', 'ecommerce', 'T1', 'C01', '');
    for (const policy of ['reject-affected', 'authorized-exception'] as const) {
      const r = go([catalog, del([blank, sale('R2', 'ecommerce', 'T2', 'C01', '5.000')])], { policy });
      expect(silverAt(r.state, 1)!.rows.map((x) => x.recordId)).toEqual(['R2']);
    }
  });
  it('fechas: bisiesto válido, inexistentes y formatos no estrictos rechazados', () => {
    const dates: [string, boolean][] = [['29/02/2028', true], ['29/02/2027', false], ['31/04/2026', false], ['00/12/2026', false], ['1/12/2026', false], ['2026-12-01', false], ['31/12/2026', true]];
    const r = go([catalog, del(dates.map(([d], i) => sale(`R${i}`, 'ecommerce', `T${i}`, 'C01', '1.000', d)))]);
    expect(silverAt(r.state, 1)!.rows.map((x) => x.saleDate)).toEqual(['2028-02-29', '2026-12-31']);
  });
  it('un catálogo pedido que no existe falla de forma controlada', () => {
    const r = go([catalog, del([sale('R1', 'ecommerce', 'T1', 'C01', '1.000')])], { catalogVersion: 'cat-zzz' });
    expect(r.run.outcome).toBe('failed');
    expect(r.run.incidents[0].code).toBe('unknown-catalog');
  });
  it('transporte fallido y entrega repetida quedan en el registro de recepciones', () => {
    const d = del([sale('R1', 'ecommerce', 'T1', 'C01', '1.000')]);
    const r = go([{ ...d, failure: 'transport-error' }, d, d]);
    expect(r.state.receipts.map((e) => [e.attempt, e.outcome])).toEqual([[1, 'transport-error'], [2, 'persisted'], [3, 'duplicate-delivery']]);
    expect(r.run.incidents.map((i) => i.code)).toEqual(['ingest-transport-error']);
  });
});

import { CONTRACTS_V1 } from '../src/simulations/medallion/domain/contracts';
const scenarioContracts = () => CONTRACTS_V1;
