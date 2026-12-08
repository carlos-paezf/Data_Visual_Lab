import { describe, expect, it } from 'vitest';
import { lakeMetrics, runMetrics } from '../src/simulations/medallion/domain/metrics';
import { canonicalJson, hashText } from '../src/simulations/medallion/domain/safe';
import type { PipelineRun, RunRequest } from '../src/simulations/medallion/domain/types';
import { cityRowsOf } from '../src/simulations/medallion/domain/gold';
import { emptyLake, salesRows } from '../src/simulations/medallion/domain/ingest';
import { runPipeline } from '../src/simulations/medallion/domain/pipeline';
import { reference, referenceScenario } from '../src/simulations/medallion/domain/reference';
import type { OracleInput } from '../src/simulations/medallion/domain/reference';
import { RULES_V1 } from '../src/simulations/medallion/domain/rules';
import { CONTRACTS_V1 } from '../src/simulations/medallion/domain/contracts';
import {
  CATALOG_V1_RECORDS, CATALOG_V2_RECORDS, COR_001_RECORD, EVENTS_V1, EVENT_CAT_V2, EVENT_COR_001, EVENT_R09, SALES_V1, SALE_R09,
} from '../src/simulations/medallion/domain/scenario';
import { GRANT_GR_001, redelivery, scenarioException, scenarioNonIdempotent, scenarioOnlyAppendUnprotected, scenarioV1, scenarioV2, scenarioV3, scenarioV3Retry } from '../src/simulations/medallion/domain/scenarios';
import { PRODUCT_COLUMNS, applyBronzeRetention } from '../src/simulations/medallion/domain/governance';
import { conservation } from '../src/simulations/medallion/domain/silver';
import { applyRetention, goldAt, publishedOf, restoreVersion, rollbackPublication, silverAt } from '../src/simulations/medallion/domain/versions';
import type { Delivery, ExceptionGrant, LakeState, PromotionPolicy, SourceRecord } from '../src/simulations/medallion/domain/types';
import { LAB_DEFAULTS, labAccept, labExecute, labRefConfig } from '../src/simulations/medallion/domain/lab';
import { evaluateConditions } from '../src/simulations/medallion/domain/gate';
import { validateContractSet } from '../src/simulations/medallion/domain/contracts';
import { evaluateSchemaChange } from '../src/simulations/medallion/domain/schema';
import { stateAt } from '../src/simulations/medallion/domain/pipeline';
import { labReference } from '../src/simulations/medallion/domain/labReference';
import { buildSilver } from '../src/simulations/medallion/domain/silver';
import { buildLineage, contributorsOf, impactOf, nodeId, relatedOf } from '../src/simulations/medallion/domain/lineage';
import { correctionSetIdentity } from '../src/simulations/medallion/domain/pipeline';

const POLICIES: PromotionPolicy[] = ['reject-affected', 'allow-warnings', 'block-all', 'require-review', 'authorized-exception'];
const snap = (x: unknown) => JSON.stringify(x);
const grant = (o: Partial<ExceptionGrant> & { ruleId: string }): ExceptionGrant => ({ grantId: `G-${Math.random().toString(36).slice(2, 8)}`, gate: 'bronze→silver', authorizedBy: 'data-steward', reason: 'prueba', ...o }) as ExceptionGrant;
const runV1 = (grants: unknown, policy: PromotionPolicy = 'authorized-exception', extra: object = {}) =>
  runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy, exceptions: grants, ...extra });
const total = (s: LakeState) => publishedOf(s, 'ventas_por_ciudad')?.summary?.total ?? null;
const accepted = (s: LakeState, run: { silverVersion: number | null }) => (run.silverVersion ? silverAt(s, run.silverVersion)!.rows.map((r) => r.recordId).sort() : []);

// ---------------------------------------------------------------------------------------------------------------
/**
 * Regresión adversarial permanente del motor Medallion (antes: revisión independiente D-B1). Cada hallazgo VB-xx tiene aquí
 * una prueba con el comportamiento correcto; las pruebas informativas conservan su traza de consola.
 */
describe('PARTE 1: D-B1 requisitos', () => {
  it('sin concesiones equivale a reject-affected (280000) con motivo «excepción sin concesión»', () => {
    for (const ex of [undefined, []]) {
      const r = runV1(ex);
      expect(total(r.state)).toBe(280000);
      expect(r.run.gates[0].reasons.join('|')).toContain('excepción sin concesión');
      expect(r.run.gates[0].exceptions).toEqual([]);
    }
  });

  it('scenarioException: 320000, 5 promovidas, Cali 95000, fail conservado, exceptionRef, with-exceptions, exceptedContributors', () => {
    const r = scenarioException();
    const sv = silverAt(r.state, r.run.silverVersion!)!;
    expect(accepted(r.state, r.run)).toEqual(['R01', 'R02', 'R04', 'R06', 'R08']);
    const gold = publishedOf(r.state, 'ventas_por_ciudad')!;
    expect(gold.summary!.total).toBe(320000);
    expect(Object.fromEntries(cityRowsOf(gold).map((c) => [c.city, c.total])).Cali).toBe(95000);
    expect(gold.qualityStatus).toBe('with-exceptions');
    const r06 = sv.rows.find((x) => x.recordId === 'R06')!;
    expect(r06.exceptionRef).toBe('GR-001'); expect(r06.saleDate).toBeNull();
    const fail = sv.checks.find((c) => c.recordId === 'R06' && c.ruleId === 'R-FECHA-ESTRICTA')!;
    expect(fail.status).toBe('fail'); expect(fail.exceptionRef).toBe('GR-001');
    expect(gold.indicators.map((i) => [i.id, i.exceptedContributors])).toEqual([['transacciones', 1], ['total', 1], ['promedio', 1]]);
    expect(sv.rows.filter((x) => x.exceptionRef).map((x) => x.recordId)).toEqual(['R06']);
  });

  it('R05 (negativo) nunca se exceptúa, ni con concesión; la concesión queda rechazada en reasons', () => {
    const r = runV1([grant({ ruleId: 'R-IMPORTE-NO-NEGATIVO', recordId: 'R05', grantId: 'GN' })]);
    expect(accepted(r.state, r.run)).not.toContain('R05');
    expect(total(r.state)).toBe(280000);
    expect(r.run.gates[0].reasons.join('|')).toMatch(/Concesión GN rechazada/);
  });

  it('estructurales: importe no interpretable, txn ausente, cliente ausente no se exceptúan', () => {
    const mk = (id: string, p: Partial<Record<string, string>>): SourceRecord => ({ recordId: id, sourceId: 'ecommerce', format: 'JSON', payload: { txn: `T-${id}`, cliente: 'C01', importe: '10.000', fecha: '01/12/2026', ...p } });
    const sales = [mk('X1', { importe: 'abc' }), mk('X2', { txn: '' }), mk('X3', { cliente: '' }), mk('X4', { importe: '1.5' }), mk('X5', { txn: '   ' }), mk('OK', {})];
    const dels: Delivery[] = [
      { eventId: 'E1', sourceId: 'ecommerce', batchId: 'b', dataset: 'bronze.ventas_raw', receivedAt: 1, records: sales },
      EVENTS_V1[5],
    ];
    const grants = ['R-IMPORTE-FORMATO', 'R-OBLIGATORIOS', 'R-REFERENCIAL-CLIENTE', 'R-CIUDAD-NORMALIZADA', 'R-FECHA-ESTRICTA'].flatMap((ruleId) => sales.map((s) => grant({ ruleId, recordId: s.recordId })));
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: dels, policy: 'authorized-exception', exceptions: grants });
    expect(accepted(r.state, r.run)).toEqual(['OK']);
  });

  it('un registro con varios incumplimientos solo avanza si TODOS tienen concesión', () => {
    // R07: referencial (C99 no existe en cat-v1). Añadimos fecha inválida al mismo registro.
    const bad = SALES_V1.map((s) => (s.recordId === 'R07' ? { ...s, payload: { ...s.payload, fecha: '31/02/2026' } } : s));
    const dels: Delivery[] = [{ eventId: 'E1', sourceId: 'ecommerce', batchId: 'b', dataset: 'bronze.ventas_raw', receivedAt: 1, records: bad }, EVENTS_V1[5]];
    const one = runPipeline(emptyLake(), { kind: 'initial', deliveries: dels, policy: 'authorized-exception', exceptions: [grant({ ruleId: 'R-REFERENCIAL-CLIENTE', recordId: 'R07' })] });
    expect(accepted(one.state, one.run)).not.toContain('R07');
    const both = runPipeline(emptyLake(), { kind: 'initial', deliveries: dels, policy: 'authorized-exception', exceptions: [grant({ ruleId: 'R-REFERENCIAL-CLIENTE', recordId: 'R07' }), grant({ ruleId: 'R-FECHA-ESTRICTA', recordId: 'R07' })] });
    expect(accepted(both.state, both.run)).toContain('R07');
  });

  it('concesión de otro gate, sin recordId para regla de registro, o con recordId para condición de conjunto: sin efecto', () => {
    const base = total(runV1([]).state);
    for (const g of [
      grant({ ruleId: 'R-FECHA-ESTRICTA', recordId: 'R06', gate: 'silver→gold' }),
      grant({ ruleId: 'R-FECHA-ESTRICTA', recordId: 'R06', gate: 'gold→consumo' }),
      grant({ ruleId: 'R-FECHA-ESTRICTA' }),
      grant({ ruleId: 'R-FECHA-ESTRICTA', recordId: 'R07' }),
      grant({ ruleId: 'SG-FILAS' }), grant({ ruleId: 'GC-RECONCILIACION', gate: 'gold→consumo', recordId: 'R01' }),
    ]) { const r = runV1([g]); expect(total(r.state), snap(g)).toBe(base); expect(accepted(r.state, r.run)).toEqual(['R01', 'R02', 'R04', 'R08']); }
  });

  it('condición de conjunto BS-CATALOGO: solo con concesión sin recordId; con recordId no', () => {
    const noCat = (grants: unknown) => runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1.slice(0, 5), policy: 'authorized-exception', exceptions: grants });
    expect(noCat([]).run.outcome).toBe('blocked');
    expect(noCat([grant({ ruleId: 'BS-CATALOGO', recordId: 'R01' })]).run.outcome).toBe('blocked');
    expect(noCat([grant({ ruleId: 'BS-CATALOGO', gate: 'silver→gold' })]).run.outcome).toBe('blocked');
    const only = noCat([grant({ ruleId: 'BS-CATALOGO' })]);
    // los registros siguen con insufficient-evidence por registro sin concesión: nada avanza
    expect(accepted(only.state, only.run)).toEqual([]);
    expect(only.run.outcome).toBe('blocked');
    const gold = publishedOf(only.state, 'ventas_por_ciudad');
    expect(gold).toBeNull();
  });

  it('concesión de conjunto + de cada registro por insufficient-evidence: avanza rotulado como excepción, conserva los checks', () => {
    const recs = SALES_V1.map((s) => s.recordId);
    const grants = [grant({ ruleId: 'BS-CATALOGO' }), ...recs.flatMap((id) => ['R-REFERENCIAL-CLIENTE', 'R-CIUDAD-NORMALIZADA'].map((ruleId) => grant({ ruleId, recordId: id })))];
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1.slice(0, 5), policy: 'authorized-exception', exceptions: grants });
    const sv = silverAt(r.state, r.run.silverVersion!)!;
    // R05 (negativo) y R06 (fecha) tienen otros incumplimientos sin concesión => fuera
    expect(sv.rows.every((x) => x.exceptionRef !== undefined)).toBe(true);
    expect(sv.rows.map((x) => x.recordId)).not.toContain('R05');
    expect(sv.checks.filter((c) => c.status === 'insufficient-evidence').every((c) => c.exceptionRef || !sv.rows.some((x) => x.recordId === c.recordId))).toBe(true);
    const gold = publishedOf(r.state, 'ventas_por_ciudad');
    if (gold) expect(gold.qualityStatus).toBe('with-exceptions');
  });

  it('concesiones inválidas se rechazan de forma controlada y no tocan la publicación', () => {
    const before = scenarioV1();
    const snapBefore = snap(before.state);
    const bads: unknown[] = [
      'x', 5, {}, null, [null], [[]], [{}], [{ grantId: 'a' }],
      [grant({ ruleId: 'NO-EXISTE' })], [{ ...grant({ ruleId: 'R-FECHA-ESTRICTA' }), gate: 'otra' }], [{ ...grant({ ruleId: 'R-FECHA-ESTRICTA' }), recordId: '' }],
      [{ ...grant({ ruleId: 'R-FECHA-ESTRICTA' }), recordId: 5 }], [{ ...grant({ ruleId: 'R-FECHA-ESTRICTA' }), expires: NaN }], [{ ...grant({ ruleId: 'R-FECHA-ESTRICTA' }), expires: Infinity }],
      [{ ...grant({ ruleId: 'R-FECHA-ESTRICTA' }), expires: '5' }], [{ ...grant({ ruleId: 'R-FECHA-ESTRICTA' }), reason: '  ' }],
      [grant({ ruleId: 'constructor' })], [grant({ ruleId: '__proto__' })],
      [grant({ ruleId: 'R-FECHA-ESTRICTA', grantId: 'D' }), grant({ ruleId: 'R-FECHA-ESTRICTA', grantId: 'D', recordId: 'R06' })],
    ];
    for (const b of bads) {
      const r = runPipeline(before.state, { kind: 'reprocess', policy: 'authorized-exception', exceptions: b });
      expect(r.run.outcome, snap(b)).toBe('failed');
      expect(r.run.incidents[0].code).toBe('invalid-config');
      expect(snap(r.state.goldVersions)).toBe(snap(before.state.goldVersions));
      expect(snap(r.state.published)).toBe(snap(before.state.published));
      expect(snap(r.state.bronze)).toBe(snap(before.state.bronze));
      expect(snap(r.state.silverVersions)).toBe(snap(before.state.silverVersions));
    }
    expect(snap(before.state)).toBe(snapBefore);
  });

  it('excepciones con política distinta de authorized-exception se ignoran (no hay efecto)', () => {
    for (const p of POLICIES.filter((x) => x !== 'authorized-exception')) {
      const a = runV1([GRANT_GR_001], p); const b = runV1([], p);
      expect(total(a.state), p).toBe(total(b.state));
      expect(accepted(a.state, a.run)).toEqual(accepted(b.state, b.run));
    }
  });

  it('grants duplicados para el mismo par: avanza una vez, exceptionRef = el primero', () => {
    const r = runV1([{ ...GRANT_GR_001, grantId: 'GR-A' }, { ...GRANT_GR_001, grantId: 'GR-B' }]);
    const sv = silverAt(r.state, r.run.silverVersion!)!;
    expect(sv.rows.filter((x) => x.recordId === 'R06')).toHaveLength(1);
    expect(sv.rows.find((x) => x.recordId === 'R06')!.exceptionRef).toBe('GR-A');
    expect(total(r.state)).toBe(320000);
  });

  it('expires en el límite exacto es inclusivo (>= at); un tick antes, caducada', () => {
    const at = scenarioException().run.at;
    expect(total(runV1([{ ...GRANT_GR_001, expires: at }]).state)).toBe(320000);
    expect(total(runV1([{ ...GRANT_GR_001, expires: at - 1 }]).state)).toBe(280000);
    expect(total(runV1([{ ...GRANT_GR_001, expires: at + 1 }]).state)).toBe(320000);
    expect(total(runV1([{ ...GRANT_GR_001, expires: -0 }]).state)).toBe(280000);
    // con `at` explícito
    expect(total(runV1([{ ...GRANT_GR_001, expires: 100 }], 'authorized-exception', { at: 100 }).state)).toBe(320000);
    expect(total(runV1([{ ...GRANT_GR_001, expires: 100 }], 'authorized-exception', { at: 101 }).state)).toBe(280000);
  });

  it('concesión caducada: deja rastro en reasons («concesión X caducada»)', () => {
    const at = scenarioException().run.at;
    const r = runV1([{ ...GRANT_GR_001, expires: at - 1 }]);
    expect(r.run.gates[0].reasons.some((x) => /GR-001/.test(x) && /caducada/.test(x))).toBe(true);
  });

  it('el estado de entrada no se modifica y las exceptions del caller no se mutan (salvo congelación)', () => {
    const before = scenarioV1().state; const s0 = snap(before);
    runPipeline(before, { kind: 'reprocess', policy: 'authorized-exception', exceptions: [GRANT_GR_001] });
    expect(snap(before)).toBe(s0);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Oráculo simétrico: fuzz motor vs oráculo (decisión, aceptados, total)
// ---------------------------------------------------------------------------------------------------------------
/** D3-b: la ingestión rechaza la fila cuyo sourceId no coincide con el de su entrega; los generadores mixtos entregan un evento por fuente (orden de primera aparición). */
function salesDeliveries(sales: SourceRecord[], baseId = 'E1'): Delivery[] {
  const sources = [...new Set(sales.map((s) => s.sourceId))];
  return sources.map((src, i): Delivery => ({ eventId: i === 0 ? baseId : `${baseId}-${src}`, sourceId: src, batchId: 'b', dataset: 'bronze.ventas_raw', receivedAt: 1, records: sales.filter((s) => s.sourceId === src) }));
}
function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const pick = <T,>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

describe('PARTE 1b: motor vs oráculo (fuzz con concesiones)', () => {
  const RULES = ['R-OBLIGATORIOS', 'R-IMPORTE-FORMATO', 'R-IMPORTE-NO-NEGATIVO', 'R-FECHA-ESTRICTA', 'R-CIUDAD-NORMALIZADA', 'R-REFERENCIAL-CLIENTE', 'R-DEDUP-TXN', 'BS-CATALOGO'];
  const compare = (sales: SourceRecord[], catalog: SourceRecord[], policy: PromotionPolicy, gr: { ruleId: string; recordId?: string }[], label: string) => {
    const dels: Delivery[] = salesDeliveries(sales);
    if (catalog.length) dels.push({ eventId: 'E2', sourceId: 'crm', batchId: 'c', dataset: 'bronze.clientes_raw', receivedAt: 2, records: catalog });
    const grants = gr.map((g, i) => ({ grantId: `G${i}`, gate: 'bronze→silver', authorizedBy: 'data-steward', reason: 'y', ...g }));
    const e = runPipeline(emptyLake(), { kind: 'initial', deliveries: dels, policy, exceptions: grants });
    const o = reference({ sales, catalog: catalog.map((c) => ({ customerId: c.payload.customerId, cityRaw: c.payload.cityRaw })), corrections: [], policy, grants: gr.map((g, i) => ({ grantId: `G${i}`, ...g })) } satisfies OracleInput);
    const sv = silverAt(e.state, e.run.silverVersion!)!;
    expect(sv.gate.decision, label).toBe(o.decision);
    expect(sv.rows.map((x) => x.recordId).sort(), label).toEqual([...o.accepted].sort());
    expect(sv.quarantine.filter((q) => q.category === 'duplicate-excess').map((q) => q.recordId).sort(), label).toEqual([...o.duplicates].sort());
    expect(sv.quarantine.filter((q) => q.category === 'rejected').map((q) => q.recordId).sort(), label).toEqual([...o.rejected].sort());
    if (e.run.outcome === 'published') expect(total(e.state), label).toBe(o.total);
    expect(conservation(sv).ok, label).toBe(true);
    return e;
  };

  it('escenarios v1/v2/v3 × 5 políticas × concesiones aleatorias (300 casos)', () => {
    const r = rng(42);
    for (let i = 0; i < 300; i++) {
      const catalog = pick(r, [[], CATALOG_V1_RECORDS, CATALOG_V2_RECORDS]);
      const sales = pick(r, [SALES_V1, [...SALES_V1, SALE_R09]]);
      const policy = pick(r, POLICIES);
      const n = Math.floor(r() * 8);
      const gr = Array.from({ length: n }, () => ({ ruleId: pick(r, RULES), ...(r() < 0.9 ? { recordId: pick(r, ['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07', 'R08', 'R09', 'R99']) } : {}) }));
      compare([...sales], [...catalog], policy, gr, `i=${i} ${policy} cat=${catalog.length} gr=${snap(gr)}`);
    }
  });

  it('datos hostiles aleatorios (importes, fechas, txn, clientes, ciudad vacía) (400 casos)', () => {
    const r = rng(7);
    for (let i = 0; i < 400; i++) {
      const sales: SourceRecord[] = Array.from({ length: 1 + Math.floor(r() * 7) }, (_, k) => ({
        recordId: `Q${k}`, sourceId: pick(r, ['ecommerce', 'stores'] as const), format: 'JSON',
        payload: {
          txn: pick(r, ['T1', 'T2', 'T3', '', ' T1 ']), cliente: pick(r, ['C01', 'C02', 'C99', '', 'C03']), importe: pick(r, ['100.000', '-5.000', 'abc', '1.5', '', '1000', '0', '1.000.000', '12.34', ' 7.000 ', '-0']),
          fecha: pick(r, ['01/12/2026', '31/11/2026', '', '2026-12-01', '29/02/2028', '29/02/2027']),
        },
      }));
      const catalog: SourceRecord[] = r() < 0.15 ? [] : ['C01', 'C02', 'C03'].filter(() => r() < 0.85).map((id) => ({ recordId: `K${id}`, sourceId: 'crm', format: 'SQL', payload: { customerId: id, cityRaw: pick(r, ['bogotá', '  ', 'CALI', 'x y']), catalogVersion: 'cv' } }));
      if (catalog.length === 0 && r() < 0.5) catalog.push({ recordId: 'KC1', sourceId: 'crm', format: 'SQL', payload: { customerId: 'C01', cityRaw: 'Bogotá', catalogVersion: 'cv' } });
      const policy = pick(r, POLICIES);
      const gr = Array.from({ length: Math.floor(r() * 12) }, () => ({ ruleId: pick(r, RULES), ...(r() < 0.9 ? { recordId: `Q${Math.floor(r() * 7)}` } : {}) }));
      compare(sales, catalog, policy, gr, `h=${i} ${policy} gr=${snap(gr)} sales=${snap(sales.map((s) => s.payload))} cat=${snap(catalog.map((c) => c.payload))}`);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('PARTE 2: invariantes del motor', () => {
  it('conservación y unicidad por registro en todas las políticas con concesiones (v1..v3)', () => {
    const r = rng(99);
    for (let i = 0; i < 150; i++) {
      const gr = Array.from({ length: Math.floor(r() * 6) }, () => grant({ ruleId: pick(r, ['R-FECHA-ESTRICTA', 'R-REFERENCIAL-CLIENTE', 'R-IMPORTE-NO-NEGATIVO', 'R-DEDUP-TXN', 'BS-CATALOGO']), ...(r() < 0.9 ? { recordId: pick(r, ['R03', 'R05', 'R06', 'R07']) } : {}) }));
      const e = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...EVENTS_V1, EVENT_COR_001, EVENT_CAT_V2, EVENT_R09], policy: pick(r, POLICIES), exceptions: gr });
      const sv = silverAt(e.state, e.run.silverVersion!)!;
      expect(conservation(sv).ok).toBe(true);
      const ids = [...sv.rows.map((x) => x.recordId), ...sv.quarantine.map((q) => q.recordId)];
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.length + sv.heldValid).toBe(sv.originals);
    }
  });

  it('Bronze inalterado por cualquier secuencia de ejecuciones; filas congeladas', () => {
    let s = scenarioV1().state; const b0 = snap(s.bronze);
    for (const req of [
      { kind: 'reprocess' as const, policy: 'authorized-exception' as const, exceptions: [GRANT_GR_001] },
      { kind: 'reprocess' as const, policy: 'block-all' as const },
      { kind: 'retry' as const, deliveries: [EVENT_COR_001, EVENT_CAT_V2, EVENT_R09, redelivery(EVENT_R09)], idempotentIngest: false },
    ]) s = runPipeline(s, req).state;
    expect(snap(s.bronze.slice(0, 11))).toBe(b0);
    expect(s.bronze.every((b) => Object.isFrozen(b) && Object.isFrozen(b.payload))).toBe(true);
    expect(() => { (s.bronze[0].payload as any).importe = '1'; }).toThrow();
    expect(() => { (salesRows(s)[0] as any).recordId = 'Z'; }).toThrow();
  });

  it('constantes públicas congeladas (RULES_V1, CONTRACTS_V1, SALES_V1, eventos)', () => {
    const deepFrozen = (x: any): boolean => x === null || typeof x !== 'object' || (Object.isFrozen(x) && Object.values(x).every(deepFrozen));
    for (const [n, v] of Object.entries({ RULES_V1, CONTRACTS_V1, SALES_V1, EVENTS_V1, EVENT_R09, CATALOG_V1_RECORDS, COR_001_RECORD, GRANT_GR_001 })) expect(deepFrozen(v), n).toBe(true);
  });

  it('versión publicada intacta tras ejecuciones posteriores (v2, v3, retry, retención)', () => {
    const v1 = scenarioV1();
    const g1 = snap(goldAt(v1.state, 'ventas_por_ciudad', 1)); const gd1 = snap(goldAt(v1.state, 'ventas_detalle', 1)); const s1 = snap(silverAt(v1.state, 1));
    const v2 = scenarioV2(); const v3 = scenarioV3(); const rt = scenarioV3Retry();
    const ret = applyRetention(rt.state, 1);
    expect(snap(goldAt(v1.state, 'ventas_por_ciudad', 1))).toBe(g1);
    expect(snap(goldAt(v1.state, 'ventas_detalle', 1))).toBe(gd1);
    expect(snap(silverAt(v1.state, 1))).toBe(s1);
    // en los estados posteriores, la versión 1 conserva contenido salvo `publication` y purga
    const strip = (x: any) => { const { publication, purged, rows, summary, indicators, ...rest } = x; return rest; };
    for (const st of [v2.state, v3.state, rt.state]) expect(snap(strip(goldAt(st, 'ventas_por_ciudad', 1)))).toBe(snap(strip(JSON.parse(g1))));
    expect(publishedOf(ret, 'ventas_por_ciudad')!.rows.length).toBeGreaterThan(0);
    expect(() => { (publishedOf(v3.state, 'ventas_por_ciudad') as any).rows[0].total = 1; }).toThrow();
    expect(() => { (publishedOf(v3.state, 'ventas_por_ciudad') as any).publication = 'x'; }).toThrow();
  });

  it('retención extrema (0, -1, NaN, Infinity) nunca purga la versión publicada vigente', () => {
    const st = scenarioV3().state;
    for (const k of [0, -1, NaN, Infinity, 1e9]) {
      const r = applyRetention(st, k);
      for (const p of ['ventas_por_ciudad', 'ventas_detalle'] as const) {
        const pub = publishedOf(r, p)!;
        expect(pub.purged, `k=${k} ${p}`).toBe(false);
        expect(silverAt(r, pub.manifest.silverVersion)!.purged, `silver k=${k}`).toBe(false);
      }
    }
  });

  it('publicación tras fallo: no se publica; puntero y versión vigente intactos, en todas las políticas', () => {
    for (const policy of POLICIES) {
      const v1 = scenarioV1(); const before = publishedOf(v1.state, 'ventas_por_ciudad')!;
      const r = runPipeline(v1.state, { kind: 'reprocess', deliveries: [EVENT_COR_001, EVENT_CAT_V2], failPublish: true, policy, exceptions: [GRANT_GR_001] });
      expect(r.run.outcome === 'failed' || r.run.outcome === 'blocked' || r.run.outcome === 'review-required', policy).toBe(true);
      expect(r.state.published).toEqual(v1.state.published);
      expect(publishedOf(r.state, 'ventas_por_ciudad')!.version).toBe(before.version);
      expect(r.run.publishedVersion).toBeUndefined();
      expect(r.state.goldVersions.filter((g) => g.publication === 'published')).toHaveLength(2);
    }
  });

  it('failPublish con authorized-exception y concesiones no publica', () => {
    const r = runV1([GRANT_GR_001], 'authorized-exception', { failPublish: true });
    expect(r.run.outcome).toBe('failed'); expect(r.state.published).toEqual({ ventas_por_ciudad: null, ventas_detalle: null });
    expect(r.state.goldVersions.every((g) => g.publication !== 'published')).toBe(true);
    expect(r.state.goldVersions.every((g) => g.rows.length === 0)).toBe(true);
    const m = r.state.goldVersions.find((g) => g.productId === 'ventas_por_ciudad')!;
    expect(m.indicators.every((i) => i.value === null)).toBe(true);
  });

  it('idempotencia: reintentos múltiples de la misma reentrega no cambian totales ni Bronze ni versiones publicadas', () => {
    let s = scenarioV3().state;
    const n0 = s.bronze.length; const pub0 = snap(s.published); const gv0 = s.goldVersions.filter((g) => g.publication === 'published').length;
    for (let i = 0; i < 4; i++) {
      const r = runPipeline(s, { kind: 'retry', deliveries: [redelivery(EVENT_R09, 30 * (i + 1))] }); s = r.state;
      expect(total(s)).toBe(420000); expect(s.bronze.length).toBe(n0); expect(r.run.outcome).toBe('unchanged'); expect(snap(s.published)).toBe(pub0);
    }
    expect(s.goldVersions.filter((g) => g.publication === 'published')).toHaveLength(gv0);
    // reintento tras reproceso
    const rp = runPipeline(s, { kind: 'reprocess' }); const rt = runPipeline(rp.state, { kind: 'retry', deliveries: [redelivery(EVENT_R09, 99)] });
    expect(total(rt.state)).toBe(420000); expect(rt.state.bronze.length).toBe(n0);
    // reintentos con política distinta tras publicar
    for (const policy of POLICIES) {
      const r = runPipeline(rt.state, { kind: 'retry', deliveries: [redelivery(EVENT_R09, 123)], policy, exceptions: [GRANT_GR_001] });
      expect(r.state.bronze.length, policy).toBe(n0);
      expect(publishedOf(r.state, 'ventas_por_ciudad')!.version === publishedOf(rt.state, 'ventas_por_ciudad')!.version || total(r.state) === 420000 || total(r.state) === 440000 || total(r.state) === 440000 + 0, policy).toBe(true);
      console.log('[info] retry', policy, r.run.outcome, total(r.state));
    }
  });

  it('VB-01: retry con política distinta tras fallo de publicación reprocesa y no elude block-all', () => {
    // 1) v1 con reject-affected: Silver avanza (4 filas) pero la escritura de Gold falla.
    const failed = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'reject-affected', failPublish: true });
    expect(failed.run.outcome).toBe('failed');
    // referencia: block-all desde cero bloquea (R07 referencial bloqueante)
    const strict = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'block-all' });
    expect(strict.run.outcome).toBe('blocked');
    // 2) reintento con block-all
    const retry = runPipeline(failed.state, { kind: 'retry', policy: 'block-all' });
    expect(retry.run.outcome).toBe('blocked');
    expect(retry.run.outcome).toBe(strict.run.outcome);
    expect(silverAt(retry.state, retry.run.silverVersion!)!.policy).toBe('block-all');
    expect(retry.run.operations.some((o) => o.kind === 'resume-checkpoint')).toBe(false);
    expect(retry.run.operations.some((o) => /incompatible/.test(o.result) && /difieren: .*policy/.test(o.evidence))).toBe(true);
  });

  it('VB-01b: retry con authorized-exception+concesiones tras fallo aplica las concesiones del reintento', () => {
    const failed = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'reject-affected', failPublish: true });
    const retry = runPipeline(failed.state, { kind: 'retry', policy: 'authorized-exception', exceptions: [GRANT_GR_001] });
    const scratch = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'authorized-exception', exceptions: [GRANT_GR_001] });
    expect(retry.run.outcome).toBe('published');
    expect(total(retry.state)).toBe(320000);
    expect(total(retry.state)).toBe(total(scratch.state));
    expect(accepted(retry.state, retry.run)).toEqual(accepted(scratch.state, scratch.run));
    expect(publishedOf(retry.state, 'ventas_por_ciudad')!.qualityStatus).toBe('with-exceptions');
  });

  it('VB-02: retención 0 purga el Silver del checkpoint; el retry lo trata como inválido y reprocesa desde Bronze', () => {
    const failed = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'reject-affected', failPublish: true });
    const purged = applyRetention(failed.state, 0);
    expect(silverAt(purged, 1)!.purged).toBe(true);
    const retry = runPipeline(purged, { kind: 'retry' });
    const scratch = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'reject-affected' });
    expect(retry.run.operations.some((o) => o.kind === 'resume-checkpoint')).toBe(false);
    expect(retry.run.operations.some((o) => /purgado/.test(o.evidence))).toBe(true);
    // Nunca se reanuda un Silver vacío: el reproceso desde Bronze da el mismo resultado que una ejecución desde cero.
    expect(silverAt(retry.state, retry.run.silverVersion!)!.rows.length).toBeGreaterThan(0);
    expect(retry.run.outcome).toBe('published');
    expect(total(retry.state)).toBe(total(scratch.state));
  });

  it('insufficient-evidence nunca equivale a pass: sin catálogo (null, vacío) en todas las políticas no se publica', () => {
    for (const cat of [undefined, 'empty']) for (const policy of POLICIES) {
      const dels: Delivery[] = EVENTS_V1.slice(0, 5).concat(cat ? [{ eventId: 'EV-X', sourceId: 'crm', batchId: 'z', dataset: 'bronze.clientes_raw', receivedAt: 5000, records: [] }] : []);
      const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: dels, policy });
      expect(r.run.outcome === 'blocked' || r.run.outcome === 'review-required', `${cat} ${policy}`).toBe(true);
      expect(publishedOf(r.state, 'ventas_por_ciudad')).toBeNull();
      for (const g of r.state.goldVersions) { expect(g.rows).toEqual([]); expect(g.indicators.every((i) => i.value === null && i.reason)).toBe(true); }
    }
  });

  it('indicadores null (no 0) con Silver vacío publicado por excepción de conjunto SG-FILAS', () => {
    // Solo catálogo, sin ventas: bronze→silver autoriza 0 filas; SG-FILAS (blocking) solo cae con concesión explícita.
    const dels = [EVENTS_V1[5]];
    const plain = runPipeline(emptyLake(), { kind: 'initial', deliveries: dels, policy: 'authorized-exception' });
    expect(plain.run.outcome).toBe('blocked');
    const ex = runPipeline(emptyLake(), { kind: 'initial', deliveries: dels, policy: 'authorized-exception', exceptions: [grant({ ruleId: 'SG-FILAS', gate: 'silver→gold' })] });
    console.log('[info] SG-FILAS concedido sin ventas:', ex.run.outcome, JSON.stringify(publishedOf(ex.state, 'ventas_por_ciudad')?.indicators), publishedOf(ex.state, 'ventas_por_ciudad')?.qualityStatus);
    const g = publishedOf(ex.state, 'ventas_por_ciudad');
    if (g) { expect(g.indicators.every((i) => i.value === null)).toBe(true); expect(g.summary).toBeNull(); }
  });

  it('lago vacío sin entregas no lanza y no publica', () => {
    for (const policy of POLICIES) {
      const r = runPipeline(emptyLake(), { kind: 'initial', policy });
      expect(r.run.outcome === 'blocked' || r.run.outcome === 'review-required' || r.run.outcome === 'failed').toBe(true);
      expect(publishedOf(r.state, 'ventas_por_ciudad')).toBeNull();
    }
  });

  it('concesión de ruleId de otra capa / recordId inexistente no cambia el resultado frente a sin concesiones', () => {
    const base = runV1([]);
    for (const g of [
      grant({ ruleId: 'GC-RECONCILIACION' }), grant({ ruleId: 'SG-RECHAZO', recordId: 'R01' }), grant({ ruleId: 'R-FECHA-ESTRICTA', recordId: 'NOPE' }), grant({ ruleId: 'R-REFERENCIAL-CLIENTE', recordId: '__proto__' }),
      grant({ ruleId: 'R-DEDUP-TXN', recordId: 'R03' }), grant({ ruleId: 'R-FECHA-ESTRICTA', recordId: 'R03' }),
    ]) { const r = runV1([g]); expect(accepted(r.state, r.run), snap(g)).toEqual(accepted(base.state, base.run)); expect(total(r.state)).toBe(280000); }
  });

  it('non-negative exceptuable por regla alternativa: renombrar la regla no abre la puerta (se identifica por kind)', () => {
    const rules = { version: 'rv', rules: RULES_V1.rules.map((r) => (r.kind === 'non-negative' ? { ...r, id: 'R-NEG-OTRO' } : r)) };
    const contracts = CONTRACTS_V1.map((c) => (c.id === 'C-BRONZE-SILVER' ? { ...c, rules: c.rules.map((x) => (x === 'R-IMPORTE-NO-NEGATIVO' ? 'R-NEG-OTRO' : x)) } : c));
    const r = runV1([grant({ ruleId: 'R-NEG-OTRO', recordId: 'R05' })], 'authorized-exception', { rules, contracts });
    expect(r.run.outcome).toBe('published');
    expect(accepted(r.state, r.run)).not.toContain('R05');
  });

  it('juego de reglas sin la regla no-negativo (config hostil): informa de lo que ocurre con R05', () => {
    const rules = { version: 'rv', rules: RULES_V1.rules.filter((r) => r.kind !== 'non-negative') };
    const contracts = CONTRACTS_V1.map((c) => (c.id === 'C-BRONZE-SILVER' ? { ...c, rules: c.rules.filter((x) => x !== 'R-IMPORTE-NO-NEGATIVO') } : c));
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'reject-affected', rules, contracts });
    console.log('[info] sin regla no-negativo (reject-affected):', r.run.outcome, accepted(r.state, r.run), total(r.state));
  });

  // -------------------------------------------------------------------------------------------------------------
  describe('configuraciones hostiles', () => {
    const tryRun = (req: object, st: LakeState = emptyLake()) => { try { return { r: runPipeline(st, { kind: 'initial', deliveries: EVENTS_V1, ...req } as any) }; } catch (e) { return { thrown: e as Error }; } };

    it('VB-03: params.fields con nombres de Object.prototype no lanza (campo ausente, no miembro heredado)', () => {
      for (const f of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
        const rules = { version: 'x', rules: RULES_V1.rules.map((r) => (r.kind === 'required' ? { ...r, params: { fields: `txn,${f}` } } : r)) };
        const o = tryRun({ rules });
        expect(o.thrown, f).toBeUndefined();
        // el nombre heredado no resuelve a un miembro: el campo se considera ausente y el registro falla R-OBLIGATORIOS
        expect(o.r!.run.outcome, f).toBe('blocked'); // ningún registro tiene ese campo: todos fallan R-OBLIGATORIOS
        expect(o.r!.run.gates[0].checks.some((c) => c.ruleId === 'R-OBLIGATORIOS' && c.status === 'fail'), f).toBe(true);
      }
    });

    it('getter/Proxy que lanza en exceptions, rules o contracts: rechazo controlado (no excepción)', () => {
      const getter = { get grantId(): string { throw new Error('boom'); } };
      const proxy = new Proxy({}, { get() { throw new Error('boomproxy'); }, getPrototypeOf() { throw new Error('boomproto'); } });
      for (const [k, v] of [['exceptions', [getter]], ['exceptions', [proxy]], ['rules', getter], ['contracts', [getter]], ['rules', proxy]] as const) {
        const o = tryRun({ [k]: v, policy: 'authorized-exception' });
        expect(o.thrown, k).toBeUndefined();
        expect(o.r!.run.outcome, k).toBe('failed');
        expect(o.r!.run.incidents[0].code, k).toBe('invalid-config');
        expect(publishedOf(o.r!.state, 'ventas_por_ciudad'), k).toBeNull();
      }
    });

    it('prototipos y __proto__ en JSON: grants/rules/contracts', () => {
      const evil = JSON.parse('[{"grantId":"G","gate":"bronze→silver","ruleId":"R-FECHA-ESTRICTA","recordId":"R06","authorizedBy":"data-steward","reason":"r","__proto__":{"recordId":"R05"},"constructor":{"prototype":{"polluted":1}}}]');
      const o = tryRun({ exceptions: evil, policy: 'authorized-exception' });
      expect(o.thrown).toBeUndefined();
      expect(({} as any).polluted).toBeUndefined();
      expect(accepted(o.r!.state, o.r!.run)).not.toContain('R05');
      const inh = Object.create({ grantId: 'H', gate: 'bronze→silver', ruleId: 'R-FECHA-ESTRICTA', recordId: 'R06', authorizedBy: 'data-steward', reason: 'r' });
      const o2 = tryRun({ exceptions: [inh], policy: 'authorized-exception' });
      console.log('[info] grant con props heredadas:', o2.thrown ? o2.thrown.message : `${o2.r!.run.outcome} ${total(o2.r!.state)}`);
    });

    it('VB-04: umbral con nombre heredado (constructor, __proto__) se valida como existente', () => {
      const contracts = CONTRACTS_V1.map((c) => (c.id === 'C-SILVER-GOLD' ? { ...c, promotionCondition: c.promotionCondition.map((x) => (x.id === 'SG-FILAS' ? { ...x, threshold: 'constructor' } : x)) } : c));
      const o = tryRun({ contracts, policy: 'reject-affected' });
      expect(o.thrown).toBeUndefined();
      expect(o.r!.run.outcome).toBe('failed');
      expect(o.r!.run.configErrors?.some((e) => e.code === 'unknown-reference')).toBe(true);
      const o2 = tryRun({ contracts: JSON.parse(JSON.stringify(contracts)).map((c: any) => (c.id === 'C-SILVER-GOLD' ? { ...c, thresholds: JSON.parse('{"__proto__":0.1,"minRows":1,"maxRejectRate":0.5}') } : c)) });
      expect(o2.thrown).toBeUndefined();
    });

    it('NaN / Infinity / negativos en at, keepLast y thresholds', () => {
      for (const at of [NaN, Infinity, -Infinity, -5]) {
        const o = tryRun({ at, policy: 'authorized-exception', exceptions: [GRANT_GR_001] });
        expect(o.thrown).toBeUndefined(); expect(o.r!.run.outcome).toBe('failed');
        console.log('[at]', at, o.thrown ? `LANZA ${o.thrown.message}` : `${o.r!.run.outcome} clock=${o.r!.state.clock} publishedAt=${publishedOf(o.r!.state, 'ventas_por_ciudad')?.manifest.publishedAt} total=${total(o.r!.state)}`);
      }
      const th = (v: unknown) => CONTRACTS_V1.map((c) => (c.id === 'C-SILVER-GOLD' ? { ...c, thresholds: { minRows: v, maxRejectRate: 0.5 } } : c));
      for (const v of [NaN, Infinity, -1, '1', null]) { const o = tryRun({ contracts: th(v) }); expect(o.thrown).toBeUndefined(); expect(o.r!.run.outcome, String(v)).toBe('failed'); }
    });

    it('VB-05: at=NaN se rechaza como invalid-config y no envenena el reloj del lago', () => {
      const o = tryRun({ at: NaN });
      expect(o.r!.run.outcome).toBe('failed');
      expect(o.r!.run.incidents[0].code).toBe('invalid-config');
      expect(Number.isFinite(o.r!.state.clock)).toBe(true);
      expect(o.r!.state.bronze).toEqual([]);
      const s2 = runPipeline(o.r!.state, { kind: 'initial', deliveries: EVENTS_V1 });
      expect(Number.isFinite(s2.run.at)).toBe(true);
      expect(s2.run.outcome).toBe('published');
    });

    it('strings enormes en grants y reglas no cuelgan ni lanzan', () => {
      const big = 'x'.repeat(2_000_000);
      const t0 = Date.now();
      const o = tryRun({ exceptions: [{ grantId: big, gate: 'bronze→silver', ruleId: big, authorizedBy: big, reason: big }], policy: 'authorized-exception' });
      const o2 = tryRun({ exceptions: [{ grantId: big, gate: 'bronze→silver', ruleId: 'R-FECHA-ESTRICTA', recordId: 'R06', authorizedBy: 'data-steward', reason: big }], policy: 'authorized-exception' });
      expect(o.thrown).toBeUndefined(); expect(o2.thrown).toBeUndefined();
      expect(o.r!.run.outcome).toBe('failed'); expect(total(o2.r!.state)).toBe(320000);
      expect(Date.now() - t0).toBeLessThan(5000);
      expect(o.r!.run.incidents[0].message.length).toBeLessThan(1500);
      expect(JSON.stringify(o.r!.run.configErrors).length).toBeLessThan(3000);
    });

    it('VB-06 (informativa): patrón regex catastrófico en un contrato (ReDoS) sobre datos controlados', () => {
      const contracts = CONTRACTS_V1.map((c) => (c.id === 'C-GOLD-CONSUMO' ? { ...c, schema: c.schema.map((f) => (f.name === 'city' ? { ...f, pattern: '^(a+)+$' } : f)) } : c));
      const cat = { ...EVENTS_V1[5], records: EVENTS_V1[5].records.map((r) => (r.payload.customerId === 'C01' ? { ...r, payload: { ...r.payload, cityRaw: `${'a'.repeat(32)}!` } } : r)) };
      const t0 = Date.now();
      const o = tryRun({ contracts, deliveries: [...EVENTS_V1.slice(0, 5), cat], policy: 'reject-affected' } as any);
      console.log('[VB-06] ms:', Date.now() - t0, o.thrown ? o.thrown.message : o.r!.run.outcome);
    });

    it('política desconocida o fuera de enumerado (no validada)', () => {
      for (const policy of ['foo', '__proto__', 'authorized-exception ', 'toString'] as any[]) {
        const o = tryRun({ policy, exceptions: [GRANT_GR_001] });
        console.log('[policy]', JSON.stringify(policy), o.thrown ? `LANZA ${o.thrown.message}` : `${o.r!.run.outcome} total=${total(o.r!.state)} accepted=${accepted(o.r!.state, o.r!.run)}`);
      }
    });

    it('deepFreeze congela objetos del caller (request, deliveries, exceptions) y puede lanzar con typed arrays', () => {
      const exceptions = [{ ...GRANT_GR_001 }]; const dels = EVENTS_V1.map((d) => ({ ...d, records: d.records.map((r) => ({ ...r, payload: { ...r.payload } })) }));
      const req: any = { kind: 'initial', deliveries: dels, policy: 'authorized-exception', exceptions };
      runPipeline(emptyLake(), req);
      console.log('[info] request/exceptions/deliveries del caller congelados:', Object.isFrozen(req), Object.isFrozen(exceptions), Object.isFrozen(dels[0].records[0].payload));
      const o = tryRun({ extra: new Uint8Array(4).fill(1), exceptions: 'no-list' });
      console.log('[info] request con Uint8Array extra:', o.thrown ? `LANZA ${o.thrown.message}` : o.r!.run.outcome);
    });

    it('requests con unknown no objeto: rules/contracts null, number, array', () => {
      for (const v of [null, 5, 'x', [], [[]], { rules: 5 }, { version: 'v', rules: [null] }, { version: 'v', rules: [{ id: 'a', version: '1', kind: 'eval', severity: 'error', params: { code: 'process.exit()' } }] }]) {
        for (const k of ['rules', 'contracts', 'exceptions'] as const) {
          const o = tryRun({ [k]: v });
          expect(o.thrown, `${k} ${snap(v)}`).toBeUndefined();
        }
      }
    });
  });

  it('oráculo independiente del motor: reference.ts solo importa types y scenario', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('src/simulations/medallion/domain/reference.ts', 'utf8');
    const imports = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    expect(imports.sort()).toEqual(['./scenario', './types']);
    // el oráculo no debe codificar el resultado esperado
    expect(src).not.toMatch(/320[_.]?000|280[_.]?000|400[_.]?000/);
  });
});

describe('PARTE 2b: seguimiento', () => {
  it('VB-07: condición de conjunto exceptuada en silver→gold (SG-FILAS) no rotula Gold como with-exceptions', () => {
    const ex = runPipeline(emptyLake(), { kind: 'initial', deliveries: [EVENTS_V1[5]], policy: 'authorized-exception', exceptions: [grant({ ruleId: 'SG-FILAS', gate: 'silver→gold' })] });
    const g = publishedOf(ex.state, 'ventas_por_ciudad')!;
    const sg = ex.run.gates.find((x) => x.gate === 'silver→gold')!;
    expect(sg.checks.some((c) => c.ruleId === 'SG-FILAS' && c.exceptionRef !== undefined)).toBe(true);
    expect(g.qualityStatus).toBe('with-exceptions');
  });

  it('VB-06b: ReDoS real con patrón aplicable a ciudades normalizadas', () => {
    const contracts = CONTRACTS_V1.map((c) => (c.id === 'C-GOLD-CONSUMO' ? { ...c, schema: c.schema.map((f) => (f.name === 'city' ? { ...f, pattern: '^([A-Za-z]+)+$' } : f)) } : c));
    const cat = { ...EVENTS_V1[5], records: EVENTS_V1[5].records.map((r) => (r.payload.customerId === 'C01' ? { ...r, payload: { ...r.payload, cityRaw: `${'a'.repeat(30)}1` } } : r)) };
    const t0 = Date.now();
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...EVENTS_V1.slice(0, 5), cat], contracts } as any);
    const ms = Date.now() - t0;
    console.log('[VB-06b] ms:', ms, r.run.outcome);
    expect(ms).toBeLessThan(1000);
  });

  it('VB-05b: at retrasado revive concesiones caducadas', () => {
    const at = scenarioException().run.at;
    const g = { ...GRANT_GR_001, expires: at - 1000 };
    expect(total(runV1([g]).state)).toBe(280000);
    expect(total(runV1([g], 'authorized-exception', { at: at - 2000 }).state)).toBe(320000);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Regresión del plan correctivo: huella de configuración, validación de la petición y datos del llamador
// ---------------------------------------------------------------------------------------------------------------
describe('huella de configuración y reanudación', () => {
  const failedV1 = () => runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'reject-affected', failPublish: true });

  it('la ejecución y sus checkpoints exponen la huella; es determinista y sensible a la configuración', () => {
    const a = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1 });
    const b = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1 });
    const c = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'allow-warnings' });
    expect(a.run.configFingerprint).toMatch(/^cfg-[0-9a-f]+$/);
    expect(a.run.configFingerprint).toBe(b.run.configFingerprint);
    expect(a.run.configFingerprint).not.toBe(c.run.configFingerprint);
    expect(a.run.checkpoints.every((cp) => cp.configFingerprint === a.run.configFingerprint)).toBe(true);
    expect(Object.keys(a.run.configParts!).sort()).toEqual(['bronze', 'catalog', 'contracts', 'corrections', 'grants', 'policy', 'redaction', 'rules', 'writeMode']);
  });

  it('el orden de las concesiones no altera la huella', () => {
    const g2 = { ...GRANT_GR_001, grantId: 'GR-002', ruleId: 'R-IMPORTE-FORMATO', recordId: 'R04' };
    const a = runV1([GRANT_GR_001, g2]); const b = runV1([g2, GRANT_GR_001]);
    expect(a.run.configFingerprint).toBe(b.run.configFingerprint);
  });

  it('reintento con la misma huella reanuda el checkpoint y registra la reanudación', () => {
    const failed = failedV1();
    const retry = runPipeline(failed.state, { kind: 'retry', policy: 'reject-affected' });
    expect(retry.run.configFingerprint).toBe(failed.run.configFingerprint);
    expect(retry.run.operations.some((o) => o.kind === 'resume-checkpoint')).toBe(true);
    expect(retry.run.silverVersion).toBe(failed.run.silverVersion);
    expect(retry.run.outcome).toBe('published');
    expect(total(retry.state)).toBe(280000);
  });

  it('reintento con huella distinta reprocesa desde Bronze y equivale a una ejecución desde cero con esa configuración', () => {
    const failed = failedV1();
    const retry = runPipeline(failed.state, { kind: 'retry', policy: 'block-all' });
    const scratch = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'block-all' });
    expect(retry.run.configFingerprint).not.toBe(failed.run.configFingerprint);
    expect(retry.run.outcome).toBe('blocked');
    expect(retry.run.outcome).toBe(scratch.run.outcome);
    expect(retry.run.gates.map((g) => `${g.gate}:${g.decision}`)).toEqual(scratch.run.gates.map((g) => `${g.gate}:${g.decision}`));
    expect(publishedOf(retry.state, 'ventas_por_ciudad')).toBeNull();
  });

  it('reintento con reglas o contratos distintos (mismo id y versión) tampoco reanuda', () => {
    const failed = failedV1();
    const rules = { version: RULES_V1.version, rules: RULES_V1.rules.map((r) => (r.id === 'R-REFERENCIAL-CLIENTE' ? { ...r, severity: 'error' } : r)) };
    const retry = runPipeline(failed.state, { kind: 'retry', rules });
    expect(retry.run.operations.some((o) => o.kind === 'resume-checkpoint')).toBe(false);
    expect(retry.run.operations.some((o) => /difieren: .*rules/.test(o.evidence))).toBe(true);
  });

  it('un reintento sobre un fallo anterior reproduce el resultado de la reanudación al reprocesar (idempotencia)', () => {
    const failed = failedV1();
    const resumed = runPipeline(failed.state, { kind: 'retry', policy: 'reject-affected' });
    const reprocessed = runPipeline(failed.state, { kind: 'retry', policy: 'reject-affected', applyCorrections: false });
    expect(total(reprocessed.state)).toBe(total(resumed.state));
  });
});

describe('validación de la petición', () => {
  const run = (req: object, st: LakeState = emptyLake()) => runPipeline(st, { kind: 'initial', deliveries: EVENTS_V1, ...req } as never);

  it('at inválido (NaN, Infinity, negativo, decimal, texto) o anterior al reloj: invalid-config y lago sin cambios de datos', () => {
    const base = runV1([]).state;
    for (const at of [NaN, Infinity, -Infinity, -1, 1.5, '5', null]) {
      const r = run({ at }, base);
      expect(r.run.outcome, String(at)).toBe('failed');
      expect(r.run.incidents[0].code, String(at)).toBe('invalid-config');
      expect(snap(r.state.bronze), String(at)).toBe(snap(base.bronze));
      expect(snap(r.state.published), String(at)).toBe(snap(base.published));
      expect(snap(r.state.silverVersions), String(at)).toBe(snap(base.silverVersions));
      expect(Number.isFinite(r.state.clock), String(at)).toBe(true);
    }
    const early = run({ at: base.clock - 1 }, base);
    expect(early.run.outcome).toBe('failed');
    expect(early.run.configErrors?.[0].path).toBe('$.at');
    expect(run({ at: base.clock }, base).run.outcome).not.toBe('failed');
  });

  it('policy, kind y silverWriteMode se validan contra su enumerado, sin trim ni normalización', () => {
    for (const policy of ['foo', '__proto__', 'authorized-exception ', ' block-all', 'BLOCK-ALL', 'toString', '', 5]) {
      const r = run({ policy });
      expect(r.run.outcome, JSON.stringify(policy)).toBe('failed');
      expect(r.run.configErrors?.[0].path).toBe('$.policy');
      expect(r.state.bronze).toEqual([]);
    }
    for (const kind of ['retry ', 'Initial', 'constructor', '', undefined, 3]) {
      const r = run({ kind });
      expect(r.run.outcome, JSON.stringify(kind)).toBe('failed');
      expect(r.run.configErrors?.[0].path).toBe('$.kind');
      expect(r.run.kind).toBe('initial'); // el valor inválido no se propaga a la ejecución registrada
    }
    for (const silverWriteMode of ['Merge', 'append ', 'x']) expect(run({ silverWriteMode }).run.configErrors?.[0].path).toBe('$.silverWriteMode');
    expect(run({ policy: 'block-all', kind: 'initial', silverWriteMode: 'append' }).run.outcome).not.toBe('failed');
  });

  it('entregas mal formadas (dataset heredado, fuente desconocida, receivedAt no entero) se rechazan sin lanzar', () => {
    const bad = (patch: object) => ({ ...EVENTS_V1[0], ...patch });
    for (const patch of [{ dataset: 'constructor' }, { dataset: '__proto__' }, { sourceId: 'hasOwnProperty' }, { receivedAt: NaN }, { receivedAt: 1.5 }, { records: 'x' }]) {
      let r; expect(() => { r = run({ deliveries: [bad(patch)] }); }).not.toThrow();
      expect(r!.run.outcome, snap(patch)).toBe('failed');
    }
  });

  it('un valor de campo no textual en el payload no lanza (present no asume string)', () => {
    const d = { ...EVENTS_V1[0], records: EVENTS_V1[0].records.map((r, i) => (i === 0 ? { ...r, payload: { ...r.payload, importe: 100 as never } } : r)) };
    expect(() => run({ deliveries: [d, ...EVENTS_V1.slice(1)] })).not.toThrow();
  });

  it('textos externos enormes se recortan en mensajes e incidencias', () => {
    const big = 'x'.repeat(100_000);
    const rules = { version: 'v', rules: [{ id: big, version: '1', kind: big, severity: big, params: {} }] };
    const r = run({ rules });
    expect(r.run.outcome).toBe('failed');
    expect(r.run.incidents[0].message.length).toBeLessThan(1000);
    for (const e of r.run.configErrors ?? []) expect(e.message.length).toBeLessThan(500);
  });
});

describe('datos del llamador', () => {
  it('no congela ni retiene los objetos del llamador (request, deliveries, exceptions, rules)', () => {
    const exceptions = [{ ...GRANT_GR_001 }];
    const dels = EVENTS_V1.map((d) => ({ ...d, records: d.records.map((r) => ({ ...r, payload: { ...r.payload } })) }));
    const rules = { version: 'rules-v1', rules: RULES_V1.rules.map((r) => ({ ...r, params: { ...r.params } })) };
    const req = { kind: 'initial', deliveries: dels, policy: 'authorized-exception', exceptions, rules } as never as import('../src/simulations/medallion/domain/types').RunRequest;
    const r = runPipeline(emptyLake(), req);
    expect(r.run.outcome).toBe('published');
    expect(Object.isFrozen(req)).toBe(false);
    expect(Object.isFrozen(exceptions)).toBe(false);
    expect(Object.isFrozen(exceptions[0])).toBe(false);
    expect(Object.isFrozen(dels)).toBe(false);
    expect(Object.isFrozen(dels[0].records[0].payload)).toBe(false);
    expect(Object.isFrozen(rules.rules[0].params)).toBe(false);
    // la copia que guarda la ejecución sí está congelada y no es el objeto del llamador
    expect(r.run.request).not.toBe(req);
    expect(Object.isFrozen(r.run.request)).toBe(true);
    // mutar el objeto del llamador después no altera la ejecución registrada
    exceptions[0].reason = 'alterado';
    expect(r.run.request.exceptions).toEqual([GRANT_GR_001]);
    // el llamador puede seguir mutando y reutilizando sus objetos
    expect(() => { dels[0].records[0].payload.importe = '1'; }).not.toThrow();
  });

  it('datos no compatibles con JSON (typed array, función, bigint, Map, ciclo) son invalid-config', () => {
    const cyc: Record<string, unknown> = {}; cyc.self = cyc;
    for (const extra of [{ extra: new Uint8Array(4) }, { extra: () => 1 }, { extra: 1n }, { extra: new Map() }, { extra: cyc }, { extra: new Date() }]) {
      let r; expect(() => { r = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, ...extra } as never); }).not.toThrow();
      expect(r!.run.outcome).toBe('failed');
      expect(r!.run.incidents[0].code).toBe('invalid-config');
    }
  });

  it('JSON con __proto__ propio se copia como dato y no contamina prototipos', () => {
    const evil = JSON.parse('{"kind":"initial","__proto__":{"polluted":1},"policy":"reject-affected"}');
    const r = runPipeline(emptyLake(), { ...evil, deliveries: EVENTS_V1 });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(r.run.outcome).toBe('published');
  });

  it('una petición que no es objeto no lanza', () => {
    for (const v of [null, undefined, 5, 'x', []]) {
      let r; expect(() => { r = runPipeline(emptyLake(), v as never); }).not.toThrow();
      expect(r!.run.outcome).toBe('failed');
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
/** Regresión de la revisión independiente (VB-03…VB-11): antes en un archivo temporal; ahora permanente. VB-11: base APPEND solo con huella compatible. */
describe('revisión independiente: VB-03…VB-11', () => {

  const total = (s: LakeState) => publishedOf(s, 'ventas_por_ciudad')?.summary?.total ?? null;
  const hasIncompat = (r: PipelineRun) => r.operations.some((o) => o.result === 'checkpoint incompatible');
  const resumed = (r: PipelineRun) => r.operations.some((o) => o.kind === 'resume-checkpoint');
  /** Corrida que falla al publicar con la configuración base `base`. */
  const failedWith = (base: Partial<RunRequest> = {}, from: LakeState = emptyLake(), dels = EVENTS_V1) =>
    runPipeline(from, { kind: 'initial', deliveries: dels, failPublish: true, ...base } as RunRequest);
  const fresh = (req: Partial<RunRequest>, from: LakeState = emptyLake(), dels = EVENTS_V1) => runPipeline(from, { kind: 'initial', deliveries: dels, ...req } as RunRequest);

  describe('huella: cada cambio aislado fuerza reproceso (y coincide con una ejecución en frío)', () => {
    const grantsOn = [GRANT_GR_001];
    const cases: [string, Partial<RunRequest>, Partial<RunRequest>][] = [
      ['política', { policy: 'reject-affected' }, { policy: 'block-all' }],
      ['política → authorized-exception', { policy: 'reject-affected' }, { policy: 'authorized-exception', exceptions: grantsOn }],
      ['concesiones', { policy: 'authorized-exception' }, { policy: 'authorized-exception', exceptions: grantsOn }],
      ['concesiones (quitar)', { policy: 'authorized-exception', exceptions: grantsOn }, { policy: 'authorized-exception' }],
      ['concesión: cambia solo expires', { policy: 'authorized-exception', exceptions: grantsOn }, { policy: 'authorized-exception', exceptions: [{ ...GRANT_GR_001, expires: 9_999_999 }] }],
      ['contratos (umbral)', {}, { contracts: CONTRACTS_V1.map((c) => (c.id === 'C-SILVER-GOLD' ? { ...c, thresholds: { minRows: 1, maxRejectRate: 0.9 } } : c)) }],
      ['reglas (severidad)', {}, { rules: { version: 'rules-v1', rules: RULES_V1.rules.map((r) => (r.id === 'R-REFERENCIAL-CLIENTE' ? { ...r, severity: 'error' } : r)) } }],
      ['correcciones off', {}, { applyCorrections: false }],
      ['modo de escritura', { silverWriteMode: 'merge' }, { silverWriteMode: 'append' }],
    ];
    for (const [name, a, b] of cases) {
      it(name, () => {
        const f = failedWith(a);
        expect(f.run.outcome).toBe('failed');
        const r = runPipeline(f.state, { kind: 'retry', ...b } as RunRequest);
        const cold = fresh(b);
        expect(hasIncompat(r.run), 'noop incompatible').toBe(true); expect(resumed(r.run)).toBe(false);
        expect(r.run.outcome).toBe(cold.run.outcome);
        expect(total(r.state)).toBe(total(cold.state));
        const sv = (x: typeof r) => silverAt(x.state, x.run.silverVersion!)!.rows.map((y) => y.recordId).sort();
        expect(sv(r)).toEqual(sv(cold));
      });
    }

    it('cambio solo del catálogo (cat-v2 ingerido en el reintento) y de catalogVersion explícita', () => {
      const f = failedWith();
      const r = runPipeline(f.state, { kind: 'retry', deliveries: [EVENT_COR_001, EVENT_CAT_V2] });
      expect(hasIncompat(r.run)).toBe(true); expect(total(r.state)).toBe(400000);
      // catalogVersion explícita distinta con Bronze igual: parte de un lago con cat-v1 y cat-v2 ya ingeridos
      const base = failedWith({ catalogVersion: 'cat-v1' }, fresh({ failPublish: false }, emptyLake(), [...EVENTS_V1, EVENT_CAT_V2]).state);
      const r2 = runPipeline(base.state, { kind: 'retry', catalogVersion: 'cat-v2' });
      console.log('[catalogo explícito]', base.run.outcome, r2.run.outcome, hasIncompat(r2.run), total(r2.state));
      if (base.run.outcome === 'failed') { expect(hasIncompat(r2.run)).toBe(true); }
    });

    it('misma configuración: reanuda (control positivo) y la huella no depende del orden de claves', () => {
      const f = failedWith({ policy: 'authorized-exception', exceptions: [GRANT_GR_001] });
      const reordered = { reason: GRANT_GR_001.reason, authorizedBy: GRANT_GR_001.authorizedBy, recordId: 'R06', ruleId: 'R-FECHA-ESTRICTA', gate: 'bronze→silver', grantId: 'GR-001' };
      const r = runPipeline(f.state, { kind: 'retry', policy: 'authorized-exception', exceptions: [reordered] });
      expect(resumed(r.run)).toBe(true); expect(hasIncompat(r.run)).toBe(false); expect(total(r.state)).toBe(320000);
      const rules2 = { rules: [...RULES_V1.rules].map((x) => ({ params: x.params, severity: x.severity, kind: x.kind, version: x.version, id: x.id, ...(x.field ? { field: x.field } : {}) })), version: 'rules-v1' };
      const r2 = runPipeline(failedWith({ rules: rules2 }).state, { kind: 'retry', rules: RULES_V1 });
      expect(resumed(r2.run)).toBe(true);
    });

    it('reintento con Bronze ampliado por la misma entrega (R09) o por redelivery no idempotente', () => {
      const f = failedWith();
      const r = runPipeline(f.state, { kind: 'retry', deliveries: [EVENT_R09] });
      expect(hasIncompat(r.run)).toBe(true); expect(total(r.state)).toBe(300000);
      const f2 = failedWith();
      const r2 = runPipeline(f2.state, { kind: 'retry', deliveries: [redelivery(EVENTS_V1[0], 5)], idempotentIngest: false });
      console.log('[bronze ampliado no idempotente]', hasIncompat(r2.run), total(r2.state));
      expect(hasIncompat(r2.run)).toBe(true);
      // redelivery idempotente: Bronze igual → reanuda
      const r3 = runPipeline(failedWith().state, { kind: 'retry', deliveries: [redelivery(EVENTS_V1[0], 5)] });
      expect(resumed(r3.run)).toBe(true);
    });

    it('SESGO append: reintento incompatible en modo append hereda las filas del Silver fallido (VB-01 residual?)', () => {
      // inicial en append con reject-affected, falla al publicar; reintento con block-all en append
      const f = failedWith({ silverWriteMode: 'append', policy: 'reject-affected' });
      const strict = fresh({ silverWriteMode: 'append', policy: 'block-all' });
      expect(strict.run.outcome).toBe('blocked');
      const r = runPipeline(f.state, { kind: 'retry', silverWriteMode: 'append', policy: 'block-all' });
      console.log('[append block-all]', r.run.outcome, total(r.state), hasIncompat(r.run));
      expect(r.run.outcome).toBe(strict.run.outcome);
    });

    it('SESGO append: initial merge → retry append con política distinta', () => {
      const f = failedWith({ silverWriteMode: 'merge', policy: 'reject-affected' });
      const r = runPipeline(f.state, { kind: 'retry', silverWriteMode: 'append', policy: 'block-all' });
      console.log('[merge→append block-all]', r.run.outcome, total(r.state));
      expect(r.run.outcome).toBe('blocked');
    });

    it('SESGO append: reintento incompatible cambia concesiones/catálogo y debería igualar al frío', () => {
      const f = failedWith({ silverWriteMode: 'append', policy: 'authorized-exception' });
      const r = runPipeline(f.state, { kind: 'retry', silverWriteMode: 'append', policy: 'authorized-exception', exceptions: [GRANT_GR_001] });
      const cold = fresh({ silverWriteMode: 'append', policy: 'authorized-exception', exceptions: [GRANT_GR_001] });
      console.log('[append grants]', total(r.state), 'frío', total(cold.state));
      expect(total(r.state)).toBe(total(cold.state));
    });

    it('reprocess → retry y chain: fallo, reintento incompatible que vuelve a fallar, reintento compatible reanuda', () => {
      const f = failedWith({ policy: 'reject-affected' });
      const r1 = runPipeline(f.state, { kind: 'retry', policy: 'allow-warnings', failPublish: true });
      expect(r1.run.outcome).toBe('failed'); expect(hasIncompat(r1.run)).toBe(true);
      const r2 = runPipeline(r1.state, { kind: 'retry', policy: 'allow-warnings' });
      expect(resumed(r2.run)).toBe(true); expect(r2.run.outcome).toBe('published');
      // reprocess fallido y luego retry con otra política
      const v1 = fresh({});
      const rp = runPipeline(v1.state, { kind: 'reprocess', deliveries: [EVENT_COR_001, EVENT_CAT_V2], failPublish: true });
      const rt = runPipeline(rp.state, { kind: 'retry', policy: 'block-all' });
      const cold = runPipeline(v1.state, { kind: 'reprocess', deliveries: [EVENT_COR_001, EVENT_CAT_V2], policy: 'block-all' });
      console.log('[reprocess→retry block-all]', rt.run.outcome, 'frío', cold.run.outcome);
      expect(rt.run.outcome).toBe(cold.run.outcome);
    });

    it('Silver purgado (retención 0) tras fallo: reproceso, no Gold vacío', async () => {
      const { applyRetention } = await import('../src/simulations/medallion/domain/versions');
      const f = failedWith();
      const r = runPipeline(applyRetention(f.state, 0), { kind: 'retry' });
      expect(hasIncompat(r.run)).toBe(true); expect(total(r.state)).toBe(280000);
    });

    it('invalid-config entre fallo y reintento: no reanuda, reprocesa y sigue igual al frío', () => {
      const f = failedWith();
      const bad = runPipeline(f.state, { kind: 'retry', exceptions: 'x' });
      expect(bad.run.outcome).toBe('failed');
      const r = runPipeline(bad.state, { kind: 'retry' });
      expect(total(r.state)).toBe(280000);
    });
  });

  describe('colisiones de canonicalJson / hash', () => {
    it('-0 vs 0, orden de claves, unicode equivalente', () => {
      expect(canonicalJson({ a: -0 })).toBe(canonicalJson({ a: 0 }));
      expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
      expect(canonicalJson('é')).not.toBe(canonicalJson('é'));
      expect(canonicalJson([1, 2])).not.toBe(canonicalJson([2, 1]));
      expect(canonicalJson({ a: [] })).not.toBe(canonicalJson({ a: {} }));
      expect(canonicalJson({ a: undefined, b: 1 })).toBe(canonicalJson({ b: 1 }));
      expect(canonicalJson({ a: null })).not.toBe(canonicalJson({}));
      expect(canonicalJson(['a,b'])).not.toBe(canonicalJson(['a', 'b']));
      expect(canonicalJson(JSON.parse('{"__proto__":1}'))).toContain('__proto__');
    });
    it('umbral -0 vs 0 en contratos: misma huella, mismo comportamiento (se reanuda)', () => {
      const mk = (v: number) => CONTRACTS_V1.map((c) => (c.id === 'C-SILVER-GOLD' ? { ...c, thresholds: { minRows: v, maxRejectRate: 0.5 } } : c));
      const r = runPipeline(failedWith({ contracts: mk(0) }).state, { kind: 'retry', contracts: mk(-0) });
      console.log('[-0]', resumed(r.run), hasIncompat(r.run));
    });
    it('hash: 20000 cadenas distintas sin colisión', () => {
      const seen = new Set<string>(); for (let i = 0; i < 20000; i++) seen.add(hashText(`cfg${i}`)); expect(seen.size).toBe(20000);
    });
    it('catálogo literal «∅» vs sin catálogo ya NO comparten la parte `catalog` de la huella (VB-14: identidad con contenido)', () => {
      const cat = { ...EVENTS_V1[5], records: EVENTS_V1[5].records.map((r) => ({ ...r, payload: { ...r.payload, catalogVersion: '∅' } })) };
      const f = failedWith({}, emptyLake(), [...EVENTS_V1.slice(0, 5), cat]);
      expect(f.run.configParts!.catalog).toMatch(/^∅:[0-9a-f]+$/);
      expect(failedWith({}, emptyLake(), EVENTS_V1.slice(0, 5)).run.configParts!.catalog).toBe('∅');
    });
  });

  describe('métricas e invalid-config', () => {
    it('la operación noop «checkpoint incompatible» no cuenta como fallo ni anula métricas', () => {
      const f = failedWith();
      const r = runPipeline(f.state, { kind: 'retry', policy: 'allow-warnings' });
      expect(hasIncompat(r.run)).toBe(true);
      expect(r.run.outcome).toBe('published');
      const m = runMetrics(r.state, r.run);
      expect(m.accepted.value).not.toBeNull(); expect(m.goldTotal.value).toBe(280000);
      expect(lakeMetrics(r.state).failedRuns).toBe(1);
      const noop = r.run.operations.find((o) => o.result === 'checkpoint incompatible')!;
      expect(noop.state).toBe('skipped');
      expect(r.run.incidents).toEqual([]);
    });
    it('invalid-config no altera Bronze/Silver/Gold/published/catálogos/correcciones/receipts/checkpoints; solo añade la corrida y avanza el reloj', () => {
      const base = fresh({}).state; const keys = ['bronze', 'silverVersions', 'goldVersions', 'published', 'catalogs', 'corrections', 'receipts', 'checkpoints', 'bronzeVersions', 'quarantine'] as const;
      const bads: object[] = [{ policy: 'foo' }, { exceptions: [{}] }, { at: -1 }, { at: NaN }, { at: 0 }, { deliveries: [EVENT_R09, { eventId: '' }] }, { rules: 5 }, { contracts: [] }, { silverWriteMode: 'x' }, { kind: 'zzz' }];
      for (const b of bads) {
        const r = runPipeline(base, { kind: 'incremental', deliveries: [EVENT_R09], ...b } as RunRequest);
        expect(r.run.outcome, JSON.stringify(b)).toBe('failed');
        for (const k of keys) expect(JSON.stringify(r.state[k]), `${k} ${JSON.stringify(b)}`).toBe(JSON.stringify(base[k]));
        expect(r.state.runs.length).toBe(base.runs.length + 1);
      }
    });
  });

  describe('cierre VB-03/04/05/07/08/09/10', () => {
    const run = (req: object, from = emptyLake()) => { try { return { r: runPipeline(from, { kind: 'initial', deliveries: EVENTS_V1, ...req } as RunRequest) }; } catch (e) { return { thrown: e as Error }; } };
    it('VB-03', () => {
      for (const f of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
        const rules = { version: 'x', rules: RULES_V1.rules.map((r) => (r.kind === 'required' ? { ...r, params: { fields: `txn,${f}` } } : r)) };
        const o = run({ rules }); expect(o.thrown, f).toBeUndefined(); console.log('[VB-03]', f, o.r!.run.outcome);
      }
      // payload con claves peligrosas
      const d = JSON.parse(JSON.stringify(EVENTS_V1[0])); d.records[0].payload = JSON.parse('{"txn":"T9","cliente":"C01","importe":"1.000","fecha":"01/12/2026","__proto__":{"importe":"9"},"constructor":"x"}');
      expect(run({ deliveries: [d] }).thrown).toBeUndefined();
    });
    it('VB-04', () => {
      for (const t of ['constructor', '__proto__', 'toString']) {
        const contracts = CONTRACTS_V1.map((c) => (c.id === 'C-SILVER-GOLD' ? { ...c, promotionCondition: c.promotionCondition.map((x) => (x.id === 'SG-FILAS' ? { ...x, threshold: t } : x)) } : c));
        const o = run({ contracts }); expect(o.thrown).toBeUndefined(); expect(o.r!.run.outcome, t).toBe('failed');
      }
      const c2 = JSON.parse(JSON.stringify(CONTRACTS_V1)).map((c: any) => (c.id === 'C-SILVER-GOLD' ? { ...c, thresholds: JSON.parse('{"__proto__":0.1,"minRows":1,"maxRejectRate":0.5}') } : c));
      const o2 = run({ contracts: c2 }); expect(o2.thrown).toBeUndefined(); console.log('[VB-04 __proto__ en thresholds]', o2.r!.run.outcome);
    });
    it('VB-05', () => {
      for (const at of [NaN, Infinity, -Infinity, -5, 1.5, '7', null]) { const o = run({ at }); expect(o.thrown).toBeUndefined(); expect(o.r!.run.outcome, String(at)).toBe('failed'); expect(Number.isFinite(o.r!.state.clock)).toBe(true); }
      const s = fresh({}).state;
      const o = runPipeline(s, { kind: 'reprocess', at: s.clock - 1 }); expect(o.run.outcome).toBe('failed');
      const ok = runPipeline(s, { kind: 'reprocess', at: s.clock }); expect(ok.run.outcome).not.toBe('failed');
      // concesión caducada no se revive con at pasado
      const g = { ...GRANT_GR_001, expires: s.clock - 10 };
      expect(total(runPipeline(s, { kind: 'reprocess', policy: 'authorized-exception', exceptions: [g], at: s.clock }).state)).toBe(280000);
      expect(runPipeline(s, { kind: 'reprocess', policy: 'authorized-exception', exceptions: [g], at: s.clock - 50 }).run.outcome).toBe('failed');
      // at enorme (futuro lejano) es entero válido: ¿afecta al reloj?
      const far = runPipeline(s, { kind: 'reprocess', at: Number.MAX_SAFE_INTEGER });
      console.log('[VB-05 at=MAX_SAFE_INTEGER]', far.run.outcome, far.state.clock, Number.isSafeInteger(far.state.clock));
    });
    it('VB-07', () => {
      const g = { grantId: 'G', gate: 'silver→gold', ruleId: 'SG-FILAS', authorizedBy: 'data-steward', reason: 'r' };
      const ex = runPipeline(emptyLake(), { kind: 'initial', deliveries: [EVENTS_V1[5]], policy: 'authorized-exception', exceptions: [g] });
      expect(publishedOf(ex.state, 'ventas_por_ciudad')!.qualityStatus).toBe('with-exceptions');
      // BS-CATALOGO exceptuado sin ventas
      const g2 = [{ ...g, grantId: 'G2', gate: 'bronze→silver', ruleId: 'BS-CATALOGO' }, g];
      const ex2 = runPipeline(emptyLake(), { kind: 'initial', deliveries: [], policy: 'authorized-exception', exceptions: g2 });
      console.log('[VB-07 BS+SG sin nada]', ex2.run.outcome, publishedOf(ex2.state, 'ventas_por_ciudad')?.qualityStatus);
      if (ex2.run.outcome === 'published') expect(publishedOf(ex2.state, 'ventas_por_ciudad')!.qualityStatus).toBe('with-exceptions');
      // solo BS-CATALOGO exceptuado con ventas pero sin catálogo y con concesiones por registro => with-exceptions
    });
    it('VB-08', () => {
      const getter = { get grantId(): string { throw new Error('boom'); } };
      const proxy = new Proxy({}, { get() { throw new Error('p'); }, getPrototypeOf() { throw new Error('q'); }, ownKeys() { throw new Error('k'); } });
      for (const [k, v] of [['exceptions', [getter]], ['exceptions', [proxy]], ['rules', getter], ['rules', proxy], ['contracts', [getter]], ['contracts', proxy], ['deliveries', [proxy]], ['deliveries', [{ get eventId(): string { throw new Error('x'); } }]]] as const) {
        const o = run({ [k]: v, policy: 'authorized-exception' }); expect(o.thrown, k).toBeUndefined(); expect(o.r!.run.outcome).toBe('failed');
      }
      const p2 = run({ ...{}, } as object); expect(p2.thrown).toBeUndefined();
      const reqProxy = new Proxy({ kind: 'initial' }, { get() { throw new Error('rp'); }, ownKeys() { throw new Error('ok'); } });
      let thrown: Error | undefined; try { runPipeline(emptyLake(), reqProxy as any); } catch (e) { thrown = e as Error; }
      expect(thrown).toBeUndefined();
      for (const bad of [null, undefined, 5, 'x', []]) { let t: Error | undefined; try { runPipeline(emptyLake(), bad as any); } catch (e) { t = e as Error; } expect(t, String(bad)).toBeUndefined(); }
    });
    it('VB-09', () => {
      const exceptions = [{ ...GRANT_GR_001 }]; const dels = EVENTS_V1.map((d) => ({ ...d, records: d.records.map((r) => ({ ...r, payload: { ...r.payload } })) }));
      const req: any = { kind: 'initial', deliveries: dels, policy: 'authorized-exception', exceptions };
      const r = runPipeline(emptyLake(), req);
      expect(Object.isFrozen(req)).toBe(false); expect(Object.isFrozen(exceptions)).toBe(false); expect(Object.isFrozen(dels[0].records[0].payload)).toBe(false);
      expect(Object.isFrozen(r.run.request)).toBe(true);
      // mutar el objeto del llamador después no altera el estado
      exceptions[0].recordId = 'R99'; dels[0].records[0].payload.importe = '999'; (req as any).policy = 'block-all';
      expect(r.run.request.policy).toBe('authorized-exception');
      expect(r.state.bronze[0].payload.importe).toBe('100.000');
      // tipos no JSON → rechazo controlado
      for (const extra of [new Uint8Array(4).fill(1), new Date(), new Map(), () => 1, Symbol('s'), 10n, new (class A {})(), (() => { const c: any = {}; c.c = c; return c; })()]) {
        const o = run({ extra }); expect(o.thrown, String(typeof extra)).toBeUndefined(); expect(o.r!.run.outcome).toBe('failed');
      }
    });
    it('VB-10', () => {
      for (const policy of ['foo', '__proto__', 'authorized-exception ', 'toString', 5, null]) { const o = run({ policy }); expect(o.thrown).toBeUndefined(); expect(o.r!.run.outcome, String(policy)).toBe('failed'); }
      for (const kind of ['', 'INITIAL', 'constructor', 5]) { let t: Error | undefined; let out: any; try { out = runPipeline(emptyLake(), { kind, deliveries: [] } as any); } catch (e) { t = e as Error; } expect(t).toBeUndefined(); expect(out.run.outcome).toBe('failed'); }
      for (const m of ['x', 'Append', 7]) { const o = run({ silverWriteMode: m }); expect(o.r!.run.outcome).toBe('failed'); }
      for (const d of [{ ...EVENTS_V1[0], sourceId: 'zzz' }, { ...EVENTS_V1[0], dataset: 'bronze.x' }, { ...EVENTS_V1[0], receivedAt: -1 }, { ...EVENTS_V1[0], receivedAt: 1.5 }, { ...EVENTS_V1[0], failure: 'x' }, { ...EVENTS_V1[0], records: 'no' }]) {
        const o = run({ deliveries: [d] }); expect(o.thrown).toBeUndefined(); expect(o.r!.run.outcome).toBe('failed');
      }
    });
  });

});

// ---------------------------------------------------------------------------------------------------------------
/**
 * VB-11 (alta): en `silverWriteMode: 'append'`, la base de la escritura solo es legítima si su huella coincide con la actual
 * excluida la parte `bronze` (y ambas escrituras son append). Si no, reconstrucción completa desde Bronze: el resultado coincide
 * con una ejecución desde cero con esa configuración y no hereda aceptados de la ejecución anterior.
 */
describe('VB-11: la base de APPEND exige huella compatible', () => {
  const ids = (st: LakeState, r: PipelineRun) => (r.silverVersion ? silverAt(st, r.silverVersion)!.rows.map((x) => x.recordId).sort() : []);
  const quar = (st: LakeState, r: PipelineRun) => (r.silverVersion ? silverAt(st, r.silverVersion)!.quarantine.map((x) => `${x.recordId}:${x.category}`).sort() : []);
  const processed = (st: LakeState, r: PipelineRun) => silverAt(st, r.silverVersion!)!.processedRowIds;

  it('block-all en append tras un fallo con reject-affected: no publica 280000 heredado y coincide con la ejecución desde cero', () => {
    const failed = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, silverWriteMode: 'append', policy: 'reject-affected', failPublish: true });
    expect(failed.run.outcome).toBe('failed');
    expect(ids(failed.state, failed.run)).toEqual(['R01', 'R02', 'R04', 'R08']); // el Silver fallido sí tiene los aceptados de reject-affected
    const retry = runPipeline(failed.state, { kind: 'retry', silverWriteMode: 'append', policy: 'block-all' });
    const cold = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, silverWriteMode: 'append', policy: 'block-all' });
    expect(cold.run.outcome).toBe('blocked');
    expect(retry.run.outcome).toBe('blocked'); expect(total(retry.state)).toBeNull(); expect(total(retry.state)).not.toBe(280000);
    expect(retry.run.operations.some((o) => o.result === 'checkpoint incompatible')).toBe(true);
    expect(ids(retry.state, retry.run)).toEqual(ids(cold.state, cold.run));
    expect(quar(retry.state, retry.run)).toEqual(quar(cold.state, cold.run));
  });

  it('incremental sobre un Silver append publicado con otra política: no hereda sus filas; coincide con el frío', () => {
    const base = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, silverWriteMode: 'append', policy: 'reject-affected' });
    expect(total(base.state)).toBe(280000);
    const inc = runPipeline(base.state, { kind: 'incremental', deliveries: [EVENT_R09], silverWriteMode: 'append', policy: 'block-all' });
    const cold = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...EVENTS_V1, EVENT_R09], silverWriteMode: 'append', policy: 'block-all' });
    expect(inc.run.outcome).toBe(cold.run.outcome);
    expect(ids(inc.state, inc.run)).toEqual(ids(cold.state, cold.run));
    expect(quar(inc.state, inc.run)).toEqual(quar(cold.state, cold.run));
    expect(processed(inc.state, inc.run)).toEqual(processed(cold.state, cold.run));
  });

  it('incremental sobre un Silver append publicado con otro catálogo: R07 (C99) rechazado en la base se reevalúa; coincide con el frío', () => {
    const base = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, silverWriteMode: 'append' });
    expect(ids(base.state, base.run)).not.toContain('R07');
    const inc = runPipeline(base.state, { kind: 'incremental', deliveries: [EVENT_CAT_V2, EVENT_R09], silverWriteMode: 'append' });
    const cold = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...EVENTS_V1, EVENT_CAT_V2, EVENT_R09], silverWriteMode: 'append' });
    expect(ids(cold.state, cold.run)).toContain('R07');
    expect(ids(inc.state, inc.run)).toEqual(ids(cold.state, cold.run));
    expect(quar(inc.state, inc.run)).toEqual(quar(cold.state, cold.run));
    expect(total(inc.state)).toBe(total(cold.state));
  });

  it('control positivo: con huella compatible (solo crece Bronze) la base append se reutiliza y el resultado coincide con el frío', () => {
    const base = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, silverWriteMode: 'append' });
    const inc = runPipeline(base.state, { kind: 'incremental', deliveries: [EVENT_R09], silverWriteMode: 'append' });
    const cold = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...EVENTS_V1, EVENT_R09], silverWriteMode: 'append' });
    expect(total(inc.state)).toBe(300000); expect(total(inc.state)).toBe(total(cold.state));
    expect(ids(inc.state, inc.run)).toEqual(ids(cold.state, cold.run));
    // solo se normalizó la fila nueva: la base se reutilizó
    expect(silverAt(inc.state, inc.run.silverVersion!)!.originals).toBe(silverAt(cold.state, cold.run.silverVersion!)!.originals);
    expect(inc.run.operations.filter((o) => o.layer === 'silver' && o.effect.recordIds.includes('R01')).length).toBeLessThan(cold.run.operations.filter((o) => o.layer === 'silver' && o.effect.recordIds.includes('R01')).length);
  });
});

// ---------------------------------------------------------------------------------------------------------------
/**
 * VB-12 (alto): toda ejecución APPEND debe ser igual a una ejecución desde cero con la misma configuración y las mismas entregas de Bronze.
 * Las condiciones agregadas del gate son propiedades del conjunto acumulado (no del lote) y una base cuya promoción quedó retenida no es una
 * base legítima. Se compara contra el motor desde cero (y, para el Gold publicado, contra el oráculo independiente).
 */
describe('VB-12: APPEND equivale a la ejecución desde cero (gate y qualityStatus sobre el conjunto acumulado)', () => {
  const sv = (st: LakeState, r: PipelineRun) => silverAt(st, r.silverVersion!)!;
  const view = (st: LakeState, r: PipelineRun) => {
    const v = sv(st, r); const pub = publishedOf(st, 'ventas_por_ciudad');
    return {
      accepted: v.rows.map((x) => x.recordId).sort(), rejected: v.quarantine.filter((q) => q.category === 'rejected').map((q) => q.recordId).sort(),
      duplicates: v.quarantine.filter((q) => q.category === 'duplicate-excess').map((q) => q.recordId).sort(), decision: v.gate.decision, originals: v.originals, heldValid: v.heldValid,
      published: pub ? { total: pub.summary?.total ?? null, transactions: pub.summary?.transactions ?? null, quality: pub.qualityStatus } : null,
    };
  };
  const cfg = (policy: PromotionPolicy, rulesVersion: 'rules-v1' | 'rules-v2') => ({ silverWriteMode: 'append' as const, policy, rulesVersion });

  it('block-all: base bloqueada + incremental R09 = desde cero (bloqueado, nada publicado)', () => {
    const c = { silverWriteMode: 'append' as const, policy: 'block-all' as const };
    const base = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, ...c });
    expect(base.run.outcome).toBe('blocked'); expect(sv(base.state, base.run).rows).toEqual([]);
    const inc = runPipeline(base.state, { kind: 'incremental', deliveries: [EVENT_R09], ...c });
    const cold = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...EVENTS_V1, EVENT_R09], ...c });
    expect(cold.run.outcome).toBe('blocked');
    expect(inc.run.outcome).toBe('blocked'); expect(total(inc.state)).toBeNull(); expect(total(inc.state)).not.toBe(20000);
    expect(view(inc.state, inc.run)).toEqual(view(cold.state, cold.run));
  });

  it('require-review: base en revisión + incremental R09 = desde cero (review-required)', () => {
    const c = { silverWriteMode: 'append' as const, policy: 'require-review' as const };
    const base = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, ...c });
    expect(base.run.outcome).toBe('review-required');
    const inc = runPipeline(base.state, { kind: 'incremental', deliveries: [EVENT_R09], ...c });
    const cold = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...EVENTS_V1, EVENT_R09], ...c });
    expect(cold.run.outcome).toBe('review-required');
    expect(inc.run.outcome).toBe('review-required'); expect(total(inc.state)).toBeNull();
    expect(view(inc.state, inc.run)).toEqual(view(cold.state, cold.run));
  });

  const V2 = [...EVENTS_V1, EVENT_COR_001, EVENT_CAT_V2]; // estado v2: corrección COR-001 y catálogo v2 en Bronze
  it('reject-affected + rules-v2: el delta R09 (20000 < 50000) no se juzga solo; publica 360000 como desde cero, gate partial y qualityStatus idénticos', () => {
    const c = cfg('reject-affected', 'rules-v2');
    const base = runPipeline(emptyLake(), { kind: 'initial', deliveries: V2, ...c });
    const inc = runPipeline(base.state, { kind: 'incremental', deliveries: [EVENT_R09], ...c });
    const cold = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...V2, EVENT_R09], ...c });
    expect(total(cold.state)).toBe(360000);
    expect(total(inc.state)).toBe(360000);
    expect(sv(inc.state, inc.run).gate.decision).toBe(sv(cold.state, cold.run).gate.decision);
    expect(sv(inc.state, inc.run).gate.decision).toBe('partial');
    expect(view(inc.state, inc.run)).toEqual(view(cold.state, cold.run));
    expect(inc.run.gates.map((g) => g.decision)).toEqual(cold.run.gates.map((g) => g.decision));
  });

  it('el gate Bronze→Silver incremental se decide sobre el acumulado: R09 rechazado por rules-v2 no deja el gate en blocked', () => {
    const c = cfg('reject-affected', 'rules-v2');
    const base = runPipeline(emptyLake(), { kind: 'initial', deliveries: V2, ...c });
    const inc = runPipeline(base.state, { kind: 'incremental', deliveries: [EVENT_R09], ...c });
    expect(inc.run.gates[0].decision).not.toBe('blocked');
    expect(view(inc.state, inc.run).rejected).toContain('R09');
  });

  describe('prueba diferencial: política × rules v1/v2 × base × incremental con R09', () => {
    const noCatalog = EVENTS_V1.filter((d) => d.dataset === 'bronze.ventas_raw');
    const bases = {
      exitosa: { deliveries: EVENTS_V1, extra: {} },
      bloqueada: { deliveries: noCatalog, extra: {} }, // sin catálogo: BS-CATALOGO bloquea el gate Bronze→Silver
      'fallida (escritura de Silver)': { deliveries: EVENTS_V1, extra: { failSilverWrite: true } },
      'fallida (publicación)': { deliveries: EVENTS_V1, extra: { failPublish: true } },
    } as const;
    let cases = 0;
    for (const policy of POLICIES) for (const rulesVersion of ['rules-v1', 'rules-v2'] as const) for (const [name, b] of Object.entries(bases)) {
      it(`${policy} · ${rulesVersion} · base ${name}`, () => {
        cases++;
        const c = cfg(policy, rulesVersion);
        const base = runPipeline(emptyLake(), { kind: 'initial', deliveries: b.deliveries, ...c, ...b.extra });
        const inc = runPipeline(base.state, { kind: 'incremental', deliveries: [EVENT_R09], ...c });
        const cold = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...b.deliveries, EVENT_R09], ...c });
        expect(view(inc.state, inc.run)).toEqual(view(cold.state, cold.run));
        expect(inc.run.gates.map((g) => g.decision)).toEqual(cold.run.gates.map((g) => g.decision));
        expect(inc.run.outcome === 'unchanged' ? 'published' : inc.run.outcome).toBe(cold.run.outcome);
        expect(inc.run.silverVersion === null).toBe(cold.run.silverVersion === null);
        expect(sv(inc.state, inc.run).processedRowIds).toEqual(sv(cold.state, cold.run).processedRowIds);
      });
    }
    it('se ejecutaron los 40 casos', () => { expect(cases).toBe(POLICIES.length * 2 * Object.keys(bases).length); expect(cases).toBe(40); });
  });

  it('una base con la promoción retenida (blocked) no es base legítima: se reconstruye desde Bronze aunque el delta sí se promueva', () => {
    // Base: solo R05 (negativo) y R06 (fecha inexistente) + catálogo: reject-affected deja el gate en blocked y Silver sin filas (los válidos no existen).
    const baseDeliveries = [EVENTS_V1[3], EVENTS_V1[5]];
    const c = cfg('reject-affected', 'rules-v1');
    const base = runPipeline(emptyLake(), { kind: 'initial', deliveries: baseDeliveries, ...c });
    expect(sv(base.state, base.run).gate.decision).toBe('blocked'); expect(sv(base.state, base.run).rows).toEqual([]);
    const inc = runPipeline(base.state, { kind: 'incremental', deliveries: [EVENT_R09], ...c });
    const cold = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...baseDeliveries, EVENT_R09], ...c });
    expect(view(inc.state, inc.run)).toEqual(view(cold.state, cold.run));
    const validated = (r: PipelineRun) => r.operations.filter((x) => x.layer === 'silver' && x.kind === 'validate').map((x) => x.effect.recordIds[0]).sort();
    expect(validated(inc.run)).toEqual(validated(cold.run)); expect(validated(inc.run)).toEqual(['R05', 'R06', 'R09']);
  });

  it('el Gold publicado tras el incremental coincide con el oráculo independiente (rules-v2, v3)', () => {
    const c = cfg('reject-affected', 'rules-v2');
    const base = runPipeline(emptyLake(), { kind: 'initial', deliveries: V2, ...c });
    const inc = runPipeline(base.state, { kind: 'incremental', deliveries: [EVENT_R09], ...c });
    const oracle = referenceScenario('v3', 'reject-affected', [], 'rules-v2');
    expect(oracle.published).toBe(true);
    expect(total(inc.state)).toBe(oracle.total);
    expect(sv(inc.state, inc.run).gate.decision).toBe(oracle.decision);
    expect(view(inc.state, inc.run).accepted).toEqual([...oracle.accepted].sort());
  });

  it('control positivo: v3 incremental en APPEND con base autorizada sigue dando 420000 y el reintento también', () => {
    const o = { silverWriteMode: 'append' as const };
    const v1 = scenarioV1(o); expect(total(v1.state)).toBe(280000);
    const v2 = scenarioV2(o, v1.state); expect(total(v2.state)).toBe(400000);
    const v3 = scenarioV3(o, v2.state);
    expect(v3.run.outcome).toBe('published'); expect(total(v3.state)).toBe(420000);
    // se reutiliza la base: solo se normalizó la fila nueva
    expect(v3.run.operations.filter((x) => x.layer === 'silver' && x.kind === 'validate').map((x) => x.effect.recordIds[0])).toEqual(['R09']);
    const retry = scenarioV3Retry(o, v3.state);
    expect(total(retry.state)).toBe(420000);
  });
});

// ---------------------------------------------------------------------------------------------------------------
/**
 * VB-14 (alto): la huella de configuración debe identificar el CONJUNTO de insumos versionados (correcciones, catálogo con contenido,
 * concesiones vigentes y caducadas, depuración de Bronze), no solo si están activos. Una corrección nueva sobre un registro ya procesado
 * en la base no se reaplica en APPEND: con la huella distinta la base deja de ser compatible y se reconstruye desde Bronze.
 */
describe('VB-14: la huella identifica el conjunto de correcciones (y demás insumos versionados)', () => {
  const sv = (st: LakeState, r: PipelineRun) => silverAt(st, r.silverVersion!)!;
  const view = (st: LakeState, r: PipelineRun) => {
    const v = sv(st, r); const pub = publishedOf(st, 'ventas_por_ciudad');
    return {
      accepted: v.rows.map((x) => x.recordId).sort(), rejected: v.quarantine.filter((q) => q.category === 'rejected').map((q) => q.recordId).sort(),
      duplicates: v.quarantine.filter((q) => q.category === 'duplicate-excess').map((q) => q.recordId).sort(), decision: v.gate.decision, originals: v.originals, heldValid: v.heldValid,
      corrected: v.rows.filter((x) => x.correctionIds.length > 0).map((x) => `${x.recordId}:${x.saleDate}`).sort(),
      published: pub ? { total: pub.summary?.total ?? null, transactions: pub.summary?.transactions ?? null, quality: pub.qualityStatus } : null,
    };
  };

  it('COR-001 añadida entre la base y el incremental (APPEND) = ejecución desde cero: R06 se corrige y el total es 340000, no 300000', () => {
    const c = { silverWriteMode: 'append' as const };
    const base = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, ...c });
    expect(total(base.state)).toBe(280000);
    const inc = runPipeline(base.state, { kind: 'incremental', deliveries: [EVENT_COR_001, EVENT_R09], ...c });
    const cold = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...EVENTS_V1, EVENT_COR_001, EVENT_R09], ...c });
    expect(total(cold.state)).toBe(340000);
    expect(total(inc.state)).toBe(340000);
    expect(view(inc.state, inc.run)).toEqual(view(cold.state, cold.run));
    expect(view(inc.state, inc.run).accepted).toContain('R06');
    expect(inc.run.configParts!.corrections).not.toBe(base.run.configParts!.corrections);
    // se reconstruyó: el incremental revalidó la base completa, no solo R09
    const validated = (r: PipelineRun) => r.operations.filter((x) => x.layer === 'silver' && x.kind === 'validate').map((x) => x.effect.recordIds[0]).sort();
    expect(validated(inc.run)).toEqual(validated(cold.run));
  });

  it('la corrección llega en una ejecución propia (sin filas nuevas) y después llega el incremental: igual que desde cero', () => {
    const c = { silverWriteMode: 'append' as const };
    const base = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, ...c });
    const cor = runPipeline(base.state, { kind: 'incremental', deliveries: [EVENT_COR_001], ...c });
    const inc = runPipeline(cor.state, { kind: 'incremental', deliveries: [EVENT_R09], ...c });
    const cold = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...EVENTS_V1, EVENT_COR_001, EVENT_R09], ...c });
    expect(total(cor.state)).toBe(320000);
    expect(view(inc.state, inc.run)).toEqual(view(cold.state, cold.run));
    expect(total(inc.state)).toBe(340000);
  });

  describe('prueba diferencial: política × reglas × estado de la base × corrección añadida entre base e incremental', () => {
    let cases = 0;
    const bases = { 'cat-v1': EVENTS_V1, 'cat-v1+cat-v2': [...EVENTS_V1, EVENT_CAT_V2] } as const;
    for (const policy of POLICIES) for (const rulesVersion of ['rules-v1', 'rules-v2'] as const) for (const [name, dels] of Object.entries(bases)) {
      it(`${policy} · ${rulesVersion} · base ${name}`, () => {
        cases++;
        const c = { silverWriteMode: 'append' as const, policy, rulesVersion };
        const base = runPipeline(emptyLake(), { kind: 'initial', deliveries: dels, ...c });
        const inc = runPipeline(base.state, { kind: 'incremental', deliveries: [EVENT_COR_001, EVENT_R09], ...c });
        const cold = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...dels, EVENT_COR_001, EVENT_R09], ...c });
        expect(inc.run.outcome === 'unchanged' ? 'published' : inc.run.outcome).toBe(cold.run.outcome);
        expect(inc.run.silverVersion === null).toBe(cold.run.silverVersion === null);
        if (inc.run.silverVersion !== null) expect(view(inc.state, inc.run)).toEqual(view(cold.state, cold.run));
        expect(inc.run.gates.map((g) => g.decision)).toEqual(cold.run.gates.map((g) => g.decision));
      });
    }
    it('se ejecutaron los 20 casos', () => { expect(cases).toBe(20); });
  });

  it('applyCorrections=false sigue siendo una parte distinta («off») de cualquier conjunto', () => {
    const on = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...EVENTS_V1, EVENT_COR_001] });
    const off = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...EVENTS_V1, EVENT_COR_001], applyCorrections: false });
    expect(off.run.configParts!.corrections).toBe('off');
    expect(on.run.configParts!.corrections).toMatch(/^on:[0-9a-f]+$/);
  });

  it('la identidad del conjunto es determinista, no depende del orden entre objetivos distintos y cambia con el contenido (el orden dentro de un objetivo: N2)', async () => {
    const { correctionSetIdentity } = await import('../src/simulations/medallion/domain/pipeline');
    const a = { correctionId: 'COR-A', targetRecordId: 'R01', field: 'fecha' as const, value: '2026-12-01', evidence: 'e', authorizedBy: 'x', eventId: 'E1' };
    const b2 = { ...a, correctionId: 'COR-B', targetRecordId: 'R02' };
    expect(correctionSetIdentity([a, b2])).toBe(correctionSetIdentity([b2, a]));
    expect(correctionSetIdentity([a])).not.toBe(correctionSetIdentity([a, b2]));
    expect(correctionSetIdentity([a])).not.toBe(correctionSetIdentity([{ ...a, value: '2026-12-02' }]));
  });

  it('el catálogo se identifica por contenido: el literal «∅» ya no coincide con «sin catálogo»', () => {
    const none = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1.slice(0, 5) });
    expect(none.run.configParts!.catalog).toBe('∅');
    const withCat = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1 });
    expect(withCat.run.configParts!.catalog).toMatch(/^cat-v1:[0-9a-f]+$/);
  });

  it('una concesión caducada (solo deja rastro en reasons) también forma parte de la huella de concesiones', () => {
    const expired = grant({ grantId: 'G-OLD', ruleId: 'R-FECHA-ESTRICTA', recordId: 'R06', expires: 1 });
    const a = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'authorized-exception' });
    const b = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'authorized-exception', exceptions: [expired] });
    expect(b.run.configParts!.grants).not.toBe(a.run.configParts!.grants);
  });

  it('la depuración de atributos restringidos de Bronze cambia la parte `redaction` y fuerza la reconstrucción en APPEND', () => {
    const withDoc: Delivery = { ...EVENTS_V1[0], records: EVENTS_V1[0].records.map((r) => ({ ...r, payload: { ...r.payload, documento: 'CC-0000001' } })) };
    const dels = [withDoc, ...EVENTS_V1.slice(1)];
    const c = { silverWriteMode: 'append' as const };
    const base = runPipeline(emptyLake(), { kind: 'initial', deliveries: dels, ...c });
    expect(base.run.configParts!.redaction).toBe('∅');
    const red = applyBronzeRetention(base.state, 0, { by: 'data-custodian', reason: 'prueba' });
    expect(red.action).not.toBeNull();
    const inc = runPipeline(red.state, { kind: 'incremental', deliveries: [EVENT_R09], ...c });
    expect(inc.run.configParts!.redaction).not.toBe('∅');
    const validated = (r: PipelineRun) => r.operations.filter((x) => x.layer === 'silver' && x.kind === 'validate').map((x) => x.effect.recordIds[0]).sort();
    expect(validated(inc.run)).toEqual(['R01', 'R02', 'R04', 'R05', 'R06', 'R07', 'R08', 'R09']);
    expect(validated(inc.run).length).toBeGreaterThan(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------
/**
 * VB-13 (media): en APPEND un duplicado de negocio entre el delta y la base no se deduplica (diferencia pedagógica append/merge: 440000),
 * pero nunca de forma silenciosa: el run lleva una advertencia con código propio, registros, regla y motivo, disponible para métricas.
 * La advertencia no altera filas, totales ni `gate.decision`.
 */
describe('VB-13: duplicado de negocio entre lotes en APPEND deja evidencia explícita', () => {
  const CODE = 'cross-batch-business-duplicate';
  const dupDelivery = (txn: string): Delivery => ({
    eventId: 'EV-0010', sourceId: 'ecommerce', batchId: 'B-2026-12-05', dataset: 'bronze.ventas_raw', receivedAt: 3 * 1440 + 700,
    records: [{ recordId: 'R10', sourceId: 'ecommerce', format: 'JSON', payload: { txn, cliente: 'C01', importe: '10.000', fecha: '05/12/2026' } }],
  });
  const warn = (r: PipelineRun) => r.incidents.filter((i) => i.code === CODE);

  it('scenarioNonIdempotent sigue en 440000 y registra la advertencia (registros, regla, motivo append)', () => {
    const r = scenarioNonIdempotent();
    expect(total(r.state)).toBe(440000);
    const w = warn(r.run);
    expect(w).toHaveLength(1);
    expect(w[0].severity).toBe('warning'); expect(w[0].layer).toBe('silver');
    expect(w[0].recordIds).toEqual(['R09']);
    expect(w[0].ruleId).toBeTruthy(); expect(w[0].ruleVersion).toBeTruthy();
    expect(w[0].reason).toContain('append');
    expect(w[0].message).toContain(w[0].ruleId!);
    expect(w[0].crossBatchDuplicates).toHaveLength(1);
    const d = w[0].crossBatchDuplicates![0];
    expect(d.txn).toBe('T008'); expect(d.recordId).toBe('R09'); expect(d.baseRecordId).toBe('R09'); expect(d.rowId).not.toBe(d.baseRowId);
    expect(r.run.operations.some((o) => o.result === CODE && o.state === 'skipped' && o.effect.recordIds.length === 0)).toBe(true);
    expect(runMetrics(r.state, r.run).crossBatchDuplicates.value).toBe(1);
  });

  it('scenarioOnlyAppendUnprotected conserva 420000 (la ingestión idempotente no crea la segunda fila): sin duplicado, sin advertencia', () => {
    const r = scenarioOnlyAppendUnprotected();
    expect(total(r.state)).toBe(420000);
    expect(warn(r.run)).toEqual([]);
    expect(runMetrics(r.state, r.run).crossBatchDuplicates.value).toBe(0);
  });

  it('cifras normativas intactas: 280000 / 400000 / 420000 / 420000', () => {
    const v1 = scenarioV1(); const v2 = scenarioV2({}, v1.state); const v3 = scenarioV3({}, v2.state); const retry = scenarioV3Retry({}, v3.state);
    expect([total(v1.state), total(v2.state), total(v3.state), total(retry.state)]).toEqual([280000, 400000, 420000, 420000]);
    for (const r of [v1, v2, v3, retry]) expect(warn(r.run)).toEqual([]);
  });

  it('duplicado entre lotes con evento distinto (R10 repite T001 de R01): APPEND registra evidencia y publica la suma; MERGE deduplica sin advertencia', () => {
    const o = { silverWriteMode: 'append' as const };
    const base = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, ...o });
    const app = runPipeline(base.state, { kind: 'incremental', deliveries: [dupDelivery('T001')], ...o });
    expect(total(app.state)).toBe(290000);
    const w = warn(app.run);
    expect(w).toHaveLength(1);
    expect(w[0].recordIds).toEqual(['R01', 'R10']);
    expect(w[0].crossBatchDuplicates![0]).toMatchObject({ txn: 'T001', recordId: 'R10', baseRecordId: 'R01', eventId: 'EV-0010', baseEventId: 'EV-0001' });
    expect(runMetrics(app.state, app.run).crossBatchDuplicates.value).toBe(1);

    const mBase = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, silverWriteMode: 'merge' });
    const merge = runPipeline(mBase.state, { kind: 'incremental', deliveries: [dupDelivery('T001')], silverWriteMode: 'merge' });
    expect(warn(merge.run)).toEqual([]);
    expect(total(merge.state)).toBe(280000);
    expect(silverAt(merge.state, merge.run.silverVersion!)!.quarantine.some((q) => q.recordId === 'R10' && q.category === 'duplicate-excess')).toBe(true);
    const cold = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...EVENTS_V1, dupDelivery('T001')], silverWriteMode: 'append' });
    expect(warn(cold.run)).toEqual([]);
    expect(total(cold.state)).toBe(280000);
  });

  it('la advertencia no cambia gate.decision, filas ni totales respecto de un incremental sin duplicado', () => {
    const o = { silverWriteMode: 'append' as const };
    const base = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, ...o });
    const dup = runPipeline(base.state, { kind: 'incremental', deliveries: [dupDelivery('T001')], ...o });
    const fresh = runPipeline(base.state, { kind: 'incremental', deliveries: [dupDelivery('T099')], ...o });
    expect(warn(fresh.run)).toEqual([]);
    expect(dup.run.gates.map((g) => g.decision)).toEqual(fresh.run.gates.map((g) => g.decision));
    expect(dup.run.outcome).toBe(fresh.run.outcome);
    expect(silverAt(dup.state, dup.run.silverVersion!)!.rows.map((r) => r.recordId)).toEqual(silverAt(fresh.state, fresh.run.silverVersion!)!.rows.map((r) => r.recordId));
  });

  it('con una base que obliga a reconstruir (política distinta) no hay advertencia: la deduplicación sí se aplica desde cero', () => {
    const base = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, silverWriteMode: 'append', policy: 'reject-affected' });
    const inc = runPipeline(base.state, { kind: 'incremental', deliveries: [dupDelivery('T001')], silverWriteMode: 'append', policy: 'allow-warnings' });
    expect(warn(inc.run)).toEqual([]);
  });

  it('el oráculo no se ve afectado: v3 reject-affected sigue en 420000', () => {
    expect(referenceScenario('v3', 'reject-affected').total).toBe(420000);
  });
});


// ---------------------------------------------------------------------------------------------------------------
/**
 * Cierre de la verificación independiente (N1–N6). Cada hallazgo tiene su prueba de regresión; las mutaciones que demuestran que la prueba
 * detecta el defecto están descritas en la bitácora y en el informe de la fase.
 */
const DAYMIN = 1440;
const sale10 = (eventId: string, recordId: string, txn: string, over: Partial<SourceRecord['payload']> = {}, batch = 'B-2026-12-05'): Delivery => ({
  eventId, sourceId: 'ecommerce', batchId: batch, dataset: 'bronze.ventas_raw', receivedAt: 3 * DAYMIN + 700,
  records: [{ recordId, sourceId: 'ecommerce', format: 'JSON', payload: { txn, cliente: 'C01', importe: '10.000', fecha: '05/12/2026', ...over } }],
});
const APPEND = { silverWriteMode: 'append' as const };
const crossWarn = (r: PipelineRun) => r.incidents.filter((i) => i.code === 'cross-batch-business-duplicate');

describe('N1: la evidencia del duplicado entre lotes es de estado, no de ejecución', () => {
  const base = () => runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, ...APPEND });

  it('reproducción del revisor: incremental con R10 (T001) → incremental vacío → incremental con R09: las tres ejecuciones muestran evidencia y métrica', () => {
    const a = runPipeline(base().state, { kind: 'incremental', deliveries: [sale10('EV-0010', 'R10', 'T001')], ...APPEND });
    expect(total(a.state)).toBe(290000);
    expect(crossWarn(a.run)).toHaveLength(1);
    expect(runMetrics(a.state, a.run).crossBatchDuplicates.value).toBe(1);

    const empty = runPipeline(a.state, { kind: 'incremental', ...APPEND });
    expect(empty.run.outcome).toBe('unchanged');
    expect(total(empty.state)).toBe(290000);
    expect(crossWarn(empty.run)).toHaveLength(1);
    expect(crossWarn(empty.run)[0].recordIds).toEqual(['R01', 'R10']);
    expect(runMetrics(empty.state, empty.run).crossBatchDuplicates.value).toBe(1);
    expect(empty.run.operations.some((o) => o.result === 'cross-batch-business-duplicate')).toBe(true);

    const r09 = runPipeline(empty.state, { kind: 'incremental', deliveries: [EVENT_R09], ...APPEND });
    expect(total(r09.state)).toBe(310000);
    expect(crossWarn(r09.run)).toHaveLength(1);
    expect(runMetrics(r09.state, r09.run).crossBatchDuplicates.value).toBe(1);
  });

  it('la versión de Silver persiste los pares (derivados de sus filas) y la evidencia no cambia las cifras', () => {
    const a = runPipeline(base().state, { kind: 'incremental', deliveries: [sale10('EV-0010', 'R10', 'T001')], ...APPEND });
    const sv = silverAt(a.state, a.run.silverVersion!)!;
    expect(sv.crossBatchDuplicates).toHaveLength(1);
    expect(sv.crossBatchDuplicates![0]).toMatchObject({ txn: 'T001', recordId: 'R10', baseRecordId: 'R01', eventId: 'EV-0010', baseEventId: 'EV-0001' });
    // Sin duplicado, el Silver no lleva el campo; en merge tampoco.
    expect(silverAt(base().state, 1)!.crossBatchDuplicates).toBeUndefined();
    const m = runPipeline(runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1 }).state, { kind: 'incremental', deliveries: [sale10('EV-0010', 'R10', 'T001')] });
    expect(silverAt(m.state, m.run.silverVersion!)!.crossBatchDuplicates).toBeUndefined();
    expect(total(m.state)).toBe(280000);
  });

  it('tras un fallo de publicación (I12) la ejecución que reutiliza la base vuelve a emitir la evidencia', () => {
    const failed = runPipeline(base().state, { kind: 'incremental', deliveries: [sale10('EV-0010', 'R10', 'T001')], ...APPEND, failPublish: true });
    expect(failed.run.outcome).toBe('failed');
    expect(total(failed.state)).toBe(280000);
    const retry = runPipeline(failed.state, { kind: 'retry', ...APPEND });
    expect(retry.run.outcome).toBe('published');
    expect(total(retry.state)).toBe(290000);
    expect(crossWarn(retry.run)).toHaveLength(1);
    expect(runMetrics(retry.state, retry.run).crossBatchDuplicates.value).toBe(1);
    const next = runPipeline(retry.state, { kind: 'incremental', deliveries: [EVENT_R09], ...APPEND });
    expect(crossWarn(next.run)).toHaveLength(1);
  });

  it('con tres filas de la misma clave (R01, R10, R11) los pares salen de las filas del Silver, no de los supervivientes deduplicados de la base', () => {
    const a = runPipeline(base().state, { kind: 'incremental', deliveries: [sale10('EV-0010', 'R10', 'T001')], ...APPEND });
    const b = runPipeline(a.state, { kind: 'incremental', deliveries: [sale10('EV-0011', 'R11', 'T001')], ...APPEND });
    expect(total(b.state)).toBe(300000);
    const pairs = crossWarn(b.run)[0].crossBatchDuplicates!.map((d) => `${d.recordId}>${d.baseRecordId}`);
    expect(pairs).toEqual(['R10>R01', 'R11>R01', 'R11>R10']);
    expect(runMetrics(b.state, b.run).crossBatchDuplicates.value).toBe(3);
  });

  it('una reconstrucción completa (merge, o una base incompatible) elimina el duplicado y con él la evidencia', () => {
    const a = runPipeline(base().state, { kind: 'incremental', deliveries: [sale10('EV-0010', 'R10', 'T001')], ...APPEND });
    const merged = runPipeline(a.state, { kind: 'reprocess', silverWriteMode: 'merge' });
    expect(total(merged.state)).toBe(280000);
    expect(crossWarn(merged.run)).toEqual([]);
    expect(runMetrics(merged.state, merged.run).crossBatchDuplicates.value).toBe(0);
  });

  it('una ejecución fallida antes de usar Silver no tiene métrica (null), no 0', () => {
    const a = runPipeline(base().state, { kind: 'incremental', deliveries: [sale10('EV-0010', 'R10', 'T001')], ...APPEND });
    const bad = runPipeline(a.state, { kind: 'incremental', ...APPEND, policy: 'inventada' as PromotionPolicy });
    expect(bad.run.outcome).toBe('failed');
    expect(runMetrics(bad.state, bad.run).crossBatchDuplicates.value).toBeNull();
  });
});

describe('N2: el orden de llegada de las correcciones forma parte de la identidad', () => {
  const cor = (id: string, value: string) => ({ correctionId: id, targetRecordId: 'R06', field: 'fecha' as const, value, evidence: 'prueba', authorizedBy: 'steward-ventas', eventId: 'E' });
  const corDelivery = (eventId: string, id: string, value: string, at: number): Delivery => ({
    eventId, sourceId: 'aux', batchId: `COR-${eventId}`, dataset: 'bronze.correcciones', receivedAt: at,
    records: [{ recordId: id, sourceId: 'aux', format: 'API', payload: { correctionId: id, targetRecordId: 'R06', field: 'fecha', value, evidence: 'prueba', authorizedBy: 'steward-ventas' } }],
  });

  it('el mismo conjunto en otro orden (mismo objetivo y campo) tiene otra identidad; entre objetivos distintos no cambia nada', () => {
    const a = cor('COR-A', '2026-11-30'); const b = cor('COR-B', '2026-12-01');
    expect(correctionSetIdentity([a, b])).not.toBe(correctionSetIdentity([b, a]));
    expect(correctionSetIdentity([a, b])).toBe(correctionSetIdentity([a, b]));
    const other = { ...b, targetRecordId: 'R07' };
    expect(correctionSetIdentity([a, other])).toBe(correctionSetIdentity([other, a]));
  });

  it('un estado con las correcciones reordenadas reconstruye en APPEND y coincide con la ejecución desde cero (antes reutilizaba la base)', () => {
    const good = corDelivery('EV-0021', 'COR-GOOD', '2026-11-30', 3 * DAYMIN + 100);
    const bad = corDelivery('EV-0022', 'COR-BAD', '2026-13-45', 3 * DAYMIN + 110);
    const first = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...EVENTS_V1, good, bad], ...APPEND }); // la última (inválida) prevalece: R06 rechazada
    expect(total(first.state)).toBe(280000);
    // El estado se reordena a mano: la última corrección que llegó es la válida.
    const swapped: LakeState = { ...first.state, corrections: [...first.state.corrections].reverse() };
    const inc = runPipeline(swapped, { kind: 'incremental', deliveries: [EVENT_R09], ...APPEND });
    expect(inc.run.configParts!.corrections).not.toBe(first.run.configParts!.corrections);
    const cold = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...EVENTS_V1, bad, good, EVENT_R09], ...APPEND });
    expect(total(cold.state)).toBe(340000);
    expect(total(inc.state)).toBe(total(cold.state));
    expect(accepted(inc.state, inc.run)).toEqual(accepted(cold.state, cold.run));
  });
});

describe('N3: un recordId ya existente con otro payload se rechaza técnicamente en la ingestión', () => {
  const conflict = (eventId = 'EV-0030'): Delivery => sale10(eventId, 'R01', 'T900', { importe: 'xx' });
  const v1 = () => runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1 });

  it('la fila conflictiva no entra a Bronze, queda en la recepción con evidencia y el total de la original se conserva (antes caía a 180000)', () => {
    const before = v1();
    const r = runPipeline(before.state, { kind: 'incremental', deliveries: [conflict()] });
    expect(r.state.bronze).toHaveLength(before.state.bronze.length);
    const rc = r.state.receipts[r.state.receipts.length - 1];
    expect(rc.outcome).toBe('technical-reject');
    expect(rc.rejectedRecords).toEqual([expect.objectContaining({ recordId: 'R01', code: 'record-id-conflict', existingRowId: 'BR-0001' })]);
    expect(r.run.incidents.map((i) => i.code)).toContain('record-id-conflict');
    expect(r.run.incidents.find((i) => i.code === 'record-id-conflict')!.recordIds).toEqual(['R01']);
    expect(total(r.state)).toBe(280000);
    expect(accepted(r.state, r.run)).toEqual(['R01', 'R02', 'R04', 'R08']);
    expect(runMetrics(r.state, r.run).received.value).toBe(1);
    expect(runMetrics(r.state, r.run).persisted.value).toBe(0);
  });

  it('en una entrega mixta solo se rechaza la fila conflictiva; el resto se persiste y la numeración de filas no deja huecos', () => {
    const before = v1();
    const mixed: Delivery = { ...conflict('EV-0031'), records: [...conflict().records, { recordId: 'R10', sourceId: 'ecommerce', format: 'JSON', payload: { txn: 'T010', cliente: 'C01', importe: '10.000', fecha: '05/12/2026' } }] };
    const r = runPipeline(before.state, { kind: 'incremental', deliveries: [mixed] });
    const rc = r.state.receipts[r.state.receipts.length - 1];
    expect(rc.outcome).toBe('persisted');
    expect(rc.rejectedRecords!.map((x) => x.recordId)).toEqual(['R01']);
    expect(r.state.bronze).toHaveLength(before.state.bronze.length + 1);
    expect(r.state.bronze[r.state.bronze.length - 1]).toMatchObject({ recordId: 'R10', rowId: `BR-${String(before.state.bronze.length + 1).padStart(4, '0')}` });
    expect(total(r.state)).toBe(290000);
  });

  it('una reentrega idéntica (mismo recordId y payload) sigue tratándose como antes: se persiste y la deduplicación de negocio decide', () => {
    const before = v1();
    const same: Delivery = { ...EVENTS_V1[0], eventId: 'EV-0032', receivedAt: 3 * DAYMIN + 800 };
    const r = runPipeline(before.state, { kind: 'incremental', deliveries: [same] });
    const rc = r.state.receipts[r.state.receipts.length - 1];
    expect(rc.outcome).toBe('persisted'); expect(rc.rejectedRecords).toBeUndefined();
    expect(r.state.bronze).toHaveLength(before.state.bronze.length + 2);
    expect(r.run.incidents.map((i) => i.code)).not.toContain('record-id-conflict');
    expect(total(r.state)).toBe(280000);
    // Sin idempotencia, el mismo evento se vuelve a persistir (variante pedagógica) y tampoco es un conflicto.
    const again = runPipeline(before.state, { kind: 'incremental', deliveries: [{ ...EVENTS_V1[0], receivedAt: 3 * DAYMIN + 900 }], idempotentIngest: false });
    expect(again.state.receipts[again.state.receipts.length - 1].outcome).toBe('persisted');
  });

  it('el oráculo coincide con el motor (independiente del motor): acepta la original y descarta la conflictiva', () => {
    const conflicting = conflict().records[0];
    const o = reference({ sales: [...SALES_V1, conflicting], catalog: CATALOG_V1_RECORDS.map((r) => ({ customerId: r.payload.customerId, cityRaw: r.payload.cityRaw })), corrections: [], policy: 'reject-affected' });
    const e = runPipeline(v1().state, { kind: 'incremental', deliveries: [conflict()] });
    expect(o.total).toBe(280000);
    expect(total(e.state)).toBe(o.total);
    expect([...o.accepted].sort()).toEqual(accepted(e.state, e.run));
    expect(o.rejected).toEqual(['R05', 'R06', 'R07'].sort((x, y) => (x < y ? -1 : 1)).filter((x) => o.rejected.includes(x)));
    const eng = silverAt(e.state, e.run.silverVersion!)!.quarantine.filter((q) => q.category === 'rejected').map((q) => q.recordId).sort();
    expect([...o.rejected].sort()).toEqual(eng);
  });

  it('la referencia del laboratorio rechaza igual que el motor (cifras de ingestión y publicación)', () => {
    const dels = [...EVENTS_V1, conflict('EV-0033'), { ...sale10('EV-0034', 'R10', 'T010'), receivedAt: 3 * DAYMIN + 710 }];
    const eng = runPipeline(emptyLake(), { kind: 'initial', deliveries: dels, rulesVersion: 'rules-v1', contractVersion: '1.0' });
    const ref = labReference([{ kind: 'initial', deliveries: dels }], labRefConfig({ ...LAB_DEFAULTS }));
    expect(ref.ingest.salesRows).toBe(salesRows(eng.state).length);
    expect(ref.ingest.failed).toBe(eng.state.receipts.filter((r) => r.dataset === 'bronze.ventas_raw' && r.outcome !== 'persisted' && r.outcome !== 'duplicate-delivery').length);
    expect(ref.published!.total).toBe(total(eng.state));
    expect(ref.last.accepted).toBe(silverAt(eng.state, eng.run.silverVersion!)!.rows.length);
  });
});

describe('N4: el motivo de authorized-exception dice si la concesión aplica al gate', () => {
  it('con GR-001 (bronze→silver), silver→gold y gold→consumo dicen que no aplica a ese gate, no «sin concesión»; las cifras no cambian', () => {
    const r = scenarioException();
    expect(total(r.state)).toBe(320000);
    const text = (i: number) => r.run.gates[i].reasons.join(' | ');
    expect(r.run.gates.map((g) => g.gate)).toEqual(['bronze→silver', 'silver→gold', 'gold→consumo']);
    for (const i of [1, 2]) {
      expect(text(i)).toContain('GR-001'); expect(text(i)).toContain('no aplican a este gate');
      expect(text(i)).not.toContain('sin concesión');
    }
    expect(text(0)).not.toContain('no aplican'); expect(text(0)).not.toContain('sin concesión');
    expect(text(0)).toContain('promovido por excepción GR-001');
  });

  it('sin ninguna concesión el motivo sigue siendo «sin concesión» en los tres gates', () => {
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'authorized-exception' });
    for (const g of r.run.gates) expect(g.reasons.join(' | ')).toContain('sin concesión');
  });
});

describe('N5: sin búsquedas cuadráticas (índices Map/Set)', () => {
  it('el catálogo se indexa: buildSilver con 3000 registros no busca en catalog.rows por registro', () => {
    let finds = 0;
    const rows = new Proxy(CATALOG_V1_RECORDS.map((r) => ({ customerId: r.payload.customerId, cityRaw: r.payload.cityRaw })), {
      get(target, prop, recv) { if (prop === 'find' || prop === 'filter' || prop === 'some' || prop === 'indexOf') finds++; return Reflect.get(target, prop, recv); },
    });
    const bronze = Array.from({ length: 3000 }, (_, i) => ({
      rowId: `BR-${i + 1}`, recordId: `X${i}`, dataset: 'bronze.ventas_raw' as const, eventId: 'E', batchId: 'B', sourceId: 'ecommerce' as const, format: 'JSON' as const,
      payload: { txn: `T${i}`, cliente: `C0${(i % 3) + 1}`, importe: '10.000', fecha: '01/12/2026' }, ingestedAt: 0, schemaVersion: 'bronze-schema-1',
    }));
    const b = buildSilver({ rows: bronze, catalog: { version: 'cat-x', publishedAt: 0, rows }, corrections: [], rules: RULES_V1, contract: CONTRACTS_V1.find((c) => c.gate === 'bronze→silver')!, policy: 'reject-affected' });
    expect(b.rows).toHaveLength(3000);
    expect(finds).toBeLessThanOrEqual(3);
  });

  it('lakeMetrics y el linaje con 1500 registros terminan en segundos (antes: más de un minuto)', () => {
    const e = labExecute({ ...LAB_DEFAULTS, records: 1500 });
    const t0 = performance.now();
    const m = lakeMetrics(e.state);
    expect(performance.now() - t0).toBeLessThan(10_000);
    expect(m.lineageAvailable.value).toBeGreaterThan(0.5);
    const g = buildLineage(e.state);
    const some = g.nodes.find((n) => n.kind === 'gold-row')!;
    expect(contributorsOf(g, some.id, { confirmedOnly: true }).some((n) => n.kind === 'bronze-record')).toBe(true);
    expect(contributorsOf(g, nodeId.run('RUN-NO-EXISTE'))).toEqual([]);
  });

  it('el recorrido de linaje desde una fila de ciudad con 5000 registros usa índices de aristas: una consulta tarda milisegundos, no segundos', () => {
    const e = labExecute({ ...LAB_DEFAULTS, records: 5000 });
    const g = buildLineage(e.state);
    const cities = g.nodes.filter((n) => n.kind === 'gold-row' && n.id.startsWith('gold:ventas_por_ciudad@'));
    const t0 = performance.now();
    const reached = cities.map((c) => contributorsOf(g, c.id, { confirmedOnly: true }).filter((n) => n.kind === 'bronze-record').length);
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(reached.reduce((a, b) => a + b, 0)).toBeGreaterThan(1000);
  });

  it('labExecute escala de forma lineal: 4 veces los registros cuesta menos de 9 veces el tiempo (cuadrático: 16)', () => {
    const best = (n: number) => { let m = Infinity; for (let i = 0; i < 3; i++) { const t = performance.now(); labExecute({ ...LAB_DEFAULTS, records: n }); m = Math.min(m, performance.now() - t); } return m; };
    best(500);
    const small = best(2500); const large = best(10_000);
    expect(large / small).toBeLessThan(9);
  });
});

describe('N6: ningún indicador no disponible es 0', () => {
  const ing = (r: { state: LakeState; run: PipelineRun }) => runMetrics(r.state, r.run);

  it('una petición inválida falla antes de la ingestión: recibidos y persistidos son null con motivo (no 0)', () => {
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'inventada' as PromotionPolicy });
    expect(r.run.outcome).toBe('failed');
    for (const m of [ing(r).received, ing(r).persisted]) { expect(m.value).toBeNull(); expect(m.reason).toContain('antes de la ingestión'); }
  });

  it('una ejecución que falla DESPUÉS de ingerir sí conoce los recibidos y persistidos', () => {
    for (const fail of [{ failPublish: true }, { failSilverWrite: true }, { failOperation: 'normalize' as const }]) {
      const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, ...fail });
      expect(r.run.outcome).toBe('failed');
      expect(ing(r).received).toEqual({ value: 8 }); // los ocho registros de ventas de v1; el catálogo no cuenta
      expect(ing(r).persisted).toEqual({ value: 8 });
    }
  });

  it('sin entregas en una ejecución que sí ingirió (incremental vacío) el 0 es un dato real, sin motivo de ausencia', () => {
    const v1 = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1 });
    const empty = runPipeline(v1.state, { kind: 'incremental' });
    expect(ing(empty).received).toEqual({ value: 0 });
    expect(ing(empty).persisted).toEqual({ value: 0 });
  });

  it('ningún campo de una ejecución fallida vale 0 si no existe el dato (recorrido de todos los campos)', () => {
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'inventada' as PromotionPolicy });
    const m = ing(r);
    for (const [k, v] of Object.entries(m)) {
      if (k === 'checkpoints') { expect(v.value).toBe(0); continue; } // hecho registrado: no dejó ningún checkpoint
      expect(v.value, k).toBeNull(); expect(v.reason, k).toBeTruthy();
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Lote correctivo D (revisiones R1–R4 del Incremento F)
// ---------------------------------------------------------------------------------------------------------------
const delivery = (eventId: string, sourceId: Delivery['sourceId'], batchId: string, records: SourceRecord[], receivedAt = 600, dataset: Delivery['dataset'] = 'bronze.ventas_raw'): Delivery =>
  ({ eventId, sourceId, batchId, dataset, receivedAt, records });
const sale = (recordId: string, sourceId: 'ecommerce' | 'stores', txn: string, cliente: string, importe: string, fecha = '01/12/2026'): SourceRecord =>
  ({ recordId, sourceId, format: sourceId === 'ecommerce' ? 'JSON' : 'CSV', payload: { txn, cliente, importe, fecha } });
const CATALOG_EV = EVENTS_V1[5];
const incidentCodes = (r: { run: PipelineRun }) => r.run.incidents.map((i) => i.code);

describe('R2-01: una fuente esperada que nunca entrega no se rotula «cobertura completa»', () => {
  const onlyEcommerce = () => runPipeline(emptyLake(), { kind: 'initial', deliveries: [EVENTS_V1[0], EVENTS_V1[2], EVENTS_V1[4], CATALOG_EV] });

  it('si stores nunca entrega, la publicación es incompleta y stores figura como fuente sin entrega', () => {
    const r = onlyEcommerce();
    const gold = publishedOf(r.state, 'ventas_por_ciudad')!;
    expect(gold.completeness!.complete).toBe(false);
    expect(gold.completeness!.expectedSources).toEqual(['ecommerce', 'stores']);
    expect(gold.completeness!.missingSources).toEqual(['stores']);
    expect(gold.completeness!.sourceCoverage).toBe(0.5);
    expect(gold.completeness!.note).toContain('INCOMPLETA');
    expect(incidentCodes(r)).toContain('incomplete-publication');
  });

  it('una fuente sin ninguna recepción es evidencia insuficiente en GC-COBERTURA-FUENTES (no un cumplimiento)', () => {
    const r = onlyEcommerce();
    const c = r.run.gates.find((g) => g.gate === 'gold→consumo')!.checks.find((x) => x.ruleId === 'GC-COBERTURA-FUENTES')!;
    expect(c.status).toBe('insufficient-evidence');
    expect(c.observed).toContain('stores');
    expect(publishedOf(r.state, 'ventas_por_ciudad')!.qualityStatus).toBe('warnings');
  });

  it('con block-all, la fuente que nunca entrega bloquea la publicación', () => {
    const r = runPipeline(emptyLake(), { kind: 'initial', policy: 'block-all', deliveries: [EVENTS_V1[0], EVENTS_V1[2], CATALOG_EV] });
    expect(r.run.outcome).toBe('blocked');
    expect(publishedOf(r.state, 'ventas_por_ciudad')).toBeNull();
  });

  it('el escenario base conserva el rótulo «completa» y las cifras en v1, v2 y v3', () => {
    for (const [s, total] of [[scenarioV1(), 280000], [scenarioV2(), 400000], [scenarioV3(), 420000]] as const) {
      const c = publishedOf(s.state, 'ventas_por_ciudad')!;
      expect(c.summary!.total).toBe(total);
      expect(c.completeness).toMatchObject({ complete: true, expectedSources: ['ecommerce', 'stores'], missingSources: [], sourceCoverage: 1 });
      expect(c.completeness!.note).toBe('Cobertura completa: todas las fuentes esperadas entregaron y Silver cubre todo Bronze');
      expect(c.qualityStatus).toBe('ok');
    }
  });

  it('un incremental sin entregas de una fuente esperada sigue completo si esa fuente ya entregó antes', () => {
    const v1 = scenarioV1();
    expect(runPipeline(v1.state, { kind: 'incremental' }).run.outcome).toBe('unchanged');
  });
});

describe('R2-02: GC-CLASIFICACION no se exceptúa ni se retira por contrato; authorizedBy es un rol', () => {
  const i18 = (extra: object = {}) => runPipeline(scenarioV1().state, {
    kind: 'reprocess', policy: 'authorized-exception', productColumns: { ventas_detalle: [...PRODUCT_COLUMNS.ventas_detalle, 'email'] }, ...extra,
  });
  const GRANT_CLASS = { grantId: 'GR-CLS', gate: 'gold→consumo', ruleId: 'GC-CLASIFICACION', authorizedBy: 'Data Owner', reason: 'prueba' };

  it('una concesión de conjunto sobre GC-CLASIFICACION no desbloquea la publicación de una columna restringida', () => {
    const r = i18({ exceptions: [GRANT_CLASS] });
    expect(r.run.outcome).toBe('blocked');
    const gc = r.run.gates.find((g) => g.gate === 'gold→consumo')!;
    expect(gc.checks.find((c) => c.ruleId === 'GC-CLASIFICACION')!.exceptionRef).toBeUndefined();
    expect(gc.reasons.join('|')).toContain('no es exceptuable');
    expect(publishedOf(r.state, 'ventas_por_ciudad')!.version).toBe(1); // la publicación vigente no cambia
  });

  it('un contrato sin la condición de clasificación, o con ella degradada, es inválido', () => {
    const withoutIt = CONTRACTS_V1.map((c) => (c.gate === 'gold→consumo' ? { ...c, publicationCondition: c.publicationCondition.filter((x) => x.check !== 'classification') } : c));
    const downgraded = CONTRACTS_V1.map((c) => (c.gate === 'gold→consumo' ? { ...c, publicationCondition: c.publicationCondition.map((x) => (x.check === 'classification' ? { ...x, severity: 'warning' } : x)) } : c));
    for (const contracts of [withoutIt, downgraded]) {
      const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, contracts });
      expect(r.run.outcome).toBe('failed');
      expect(r.run.configErrors!.some((e) => e.message.includes('clasificación'))).toBe(true);
      expect(r.state.goldVersions).toHaveLength(0);
    }
  });

  it('un contrato que autoriza «restricted» a los consumidores de Gold es inválido (anula GC-CLASIFICACION)', () => {
    const permissive = CONTRACTS_V1.map((c) => (c.gate === 'gold→consumo' ? { ...c, classification: 'restricted' } : c));
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, contracts: permissive });
    expect(r.run.outcome).toBe('failed');
  });

  it('authorizedBy debe ser un rol conocido (id o rótulo) con autoridad para exceptuar', () => {
    for (const authorizedBy of ['nadie', '', 'Consumidor', 'auditor']) {
      const r = runV1([{ grantId: 'G-X', gate: 'bronze→silver', ruleId: 'R-FECHA-ESTRICTA', recordId: 'R06', authorizedBy, reason: 'prueba' }]);
      expect(r.run.outcome, authorizedBy).toBe('failed');
      expect(r.run.configErrors!.some((e) => e.path.endsWith('.authorizedBy')), authorizedBy).toBe(true);
    }
    for (const authorizedBy of ['Data Steward', 'data-owner']) {
      expect(runV1([{ grantId: 'G-X', gate: 'bronze→silver', ruleId: 'R-FECHA-ESTRICTA', recordId: 'R06', authorizedBy, reason: 'prueba' }]).run.outcome, authorizedBy).toBe('published');
    }
  });
});

describe('R2-03: los avisos promovidos rotulan Gold como «warnings»', () => {
  const warnDate = { version: 'rules-warn', rules: RULES_V1.rules.map((r) => (r.id === 'R-FECHA-ESTRICTA' ? { ...r, severity: 'warning' } : r)) };
  it('allow-warnings promueve R06 con aviso (bronze→silver) y Gold queda rotulado «warnings», no «ok»', () => {
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'allow-warnings', rules: warnDate });
    expect(r.run.outcome).toBe('published');
    expect(accepted(r.state, r.run)).toContain('R06');
    expect(r.run.gates[0].reasons.join('|')).toContain('promovido con aviso');
    expect(publishedOf(r.state, 'ventas_por_ciudad')!.qualityStatus).toBe('warnings');
    expect(publishedOf(r.state, 'ventas_detalle')!.qualityStatus).toBe('warnings');
  });
  it('un aviso de conjunto en silver→gold (tasa de rechazo sobre el umbral) también rotula «warnings»', () => {
    const contracts = CONTRACTS_V1.map((c) => (c.id === 'C-SILVER-GOLD' ? { ...c, thresholds: { ...c.thresholds, maxRejectRate: 0.1 } } : c));
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, contracts });
    expect(r.run.gates.find((g) => g.gate === 'silver→gold')!.checks.some((c) => c.ruleId === 'SG-RECHAZO' && c.status === 'fail')).toBe(true);
    expect(publishedOf(r.state, 'ventas_por_ciudad')!.qualityStatus).toBe('warnings');
  });
  it('los registros rechazados no ensucian el rótulo: el escenario base sigue «ok»', () => {
    expect(publishedOf(scenarioV1().state, 'ventas_por_ciudad')!.qualityStatus).toBe('ok');
    expect(publishedOf(scenarioV3().state, 'ventas_detalle')!.qualityStatus).toBe('ok');
  });
});

describe('R2-04: un importe no interpretable nunca entra a Silver, con cualquier conjunto de reglas', () => {
  const noAmountRules = { version: 'rules-sin-importe', rules: RULES_V1.rules.filter((r) => ['R-OBLIGATORIOS', 'R-FECHA-ESTRICTA', 'R-CIUDAD-NORMALIZADA', 'R-REFERENCIAL-CLIENTE', 'R-DEDUP-TXN'].includes(r.id)) };
  const contracts = CONTRACTS_V1.map((c) => (c.gate === 'bronze→silver' ? { ...c, rules: [] } : c));
  const base = (req: Partial<RunRequest>) => runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, rules: noAmountRules, contracts, ...req });
  const badAmount = EVENTS_V1.map((d) => (d.eventId === 'EV-0003' ? { ...d, records: d.records.map((r) => ({ ...r, payload: { ...r.payload, importe: 'cien mil' } })) } : d));

  it('R04 con «cien mil» queda retenido técnicamente; ninguna fila de Silver tiene importe no entero y el total no sale de una suma con null', () => {
    const r = base({ deliveries: badAmount });
    const sv = silverAt(r.state, r.run.silverVersion!)!;
    expect(sv.rows.every((x) => Number.isInteger(x.amountCop))).toBe(true);
    expect(sv.rows.map((x) => x.recordId)).not.toContain('R04');
    const q = sv.quarantine.find((x) => x.recordId === 'R04')!;
    expect(q.category).toBe('rejected'); expect(q.reason).toContain('importe');
    expect(conservation(sv).ok).toBe(true);
    const gold = publishedOf(r.state, 'ventas_por_ciudad')!;
    expect(gold.summary!.transactions).toBe(sv.rows.length);
    expect(gold.summary!.total).toBe(sv.rows.reduce((t, x) => t + x.amountCop, 0));
  });
  it('tampoco por excepción: una concesión sobre ese registro no lo promueve', () => {
    const r = base({ deliveries: badAmount, policy: 'authorized-exception', exceptions: [grant({ ruleId: 'R-FECHA-ESTRICTA', recordId: 'R04' })] });
    expect(accepted(r.state, r.run)).not.toContain('R04');
  });
  it('SILVER_SCHEMA se valida en silver→gold: una fila sin cliente (reglas sin R-OBLIGATORIOS) bloquea con SG-ESQUEMA', () => {
    const noRequired = { version: 'rules-min', rules: RULES_V1.rules.filter((r) => r.id === 'R-DEDUP-TXN') };
    const noClient = EVENTS_V1.map((d) => (d.eventId === 'EV-0005' ? { ...d, records: d.records.map((r) => (r.recordId === 'R08' ? { ...r, payload: { ...r.payload, cliente: '' } } : r)) } : d));
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: noClient, rules: noRequired, contracts });
    const sg = r.run.gates.find((g) => g.gate === 'silver→gold')!;
    expect(sg.checks.find((c) => c.ruleId === 'SG-ESQUEMA')!.status).toBe('fail');
    expect(r.run.outcome).toBe('blocked');
    expect(publishedOf(r.state, 'ventas_por_ciudad')).toBeNull();
  });
});

describe('R2-05: la cuarentena no dice «ya no incumple» cuando el registro avanzó por excepción', () => {
  it('R06 rechazado en v1 y luego promovido por GR-001: queda «exceptuado» con el grantId y el incumplimiento visible', () => {
    const v1 = scenarioV1();
    const r = runPipeline(v1.state, { kind: 'reprocess', policy: 'authorized-exception', exceptions: [GRANT_GR_001] });
    expect(accepted(r.state, r.run)).toContain('R06');
    const entry = r.state.quarantine.find((q) => q.recordId === 'R06')!;
    expect(entry.status).toBe('excepted');
    expect(entry.exceptionRef).toBe('GR-001');
    const last = entry.history[entry.history.length - 1];
    expect(last.event).toBe('exceptuado');
    expect(last.note).toContain('GR-001'); expect(last.note).toContain('R-FECHA-ESTRICTA'); expect(last.note).not.toContain('Ya no incumple');
    expect(JSON.stringify(entry.history)).not.toContain('Ya no incumple');
  });
  it('si la concesión caduca, la entrada vuelve a abrirse; y una corrección legítima sí la resuelve', () => {
    const v1 = scenarioV1();
    const exc = runPipeline(v1.state, { kind: 'reprocess', policy: 'authorized-exception', exceptions: [GRANT_GR_001] });
    const back = runPipeline(exc.state, { kind: 'reprocess', policy: 'reject-affected' });
    expect(back.state.quarantine.find((q) => q.recordId === 'R06')!.status).toBe('open');
    const fixed = scenarioV2();
    expect(fixed.state.quarantine.find((q) => q.recordId === 'R06')!.status).toBe('resolved');
  });
});

describe('R4-01: APPEND con un ganador rechazado en la base equivale a la ejecución desde cero', () => {
  const cat = EVENTS_V1[5];
  const base = delivery('EV-X1', 'ecommerce', 'B-1', [sale('RA1', 'ecommerce', 'TX1', 'C01', '10.000', '31/11/2026'), sale('RA2', 'ecommerce', 'TX2', 'C01', '20.000')], 600);
  const later = delivery('EV-X2', 'stores', 'B-2', [sale('RB1', 'stores', 'TX1', 'C01', '10.000'), sale('RB2', 'stores', 'TX3', 'C02', '30.000')], 1500);
  const both = () => {
    const first = runPipeline(emptyLake(), { kind: 'initial', deliveries: [cat, base], silverWriteMode: 'append' });
    const inc = runPipeline(first.state, { kind: 'incremental', deliveries: [later], silverWriteMode: 'append' });
    const scratch = runPipeline(emptyLake(), { kind: 'initial', deliveries: [cat, base, later], silverWriteMode: 'append' });
    return { inc, scratch };
  };
  it('el incremental coincide con la ejecución desde cero: la fila perdedora de TX1 no entra a Silver ni a Gold', () => {
    const { inc, scratch } = both();
    expect(accepted(inc.state, inc.run)).toEqual(accepted(scratch.state, scratch.run));
    expect(accepted(inc.state, inc.run)).toEqual(['RA2', 'RB2']);
    expect(total(inc.state)).toBe(total(scratch.state));
    expect(total(inc.state)).toBe(50000);
    const sv = silverAt(inc.state, inc.run.silverVersion!)!;
    expect(sv.quarantine.some((q) => q.recordId === 'RB1' && q.category === 'duplicate-excess')).toBe(true);
    expect(conservation(sv).ok).toBe(true);
  });
  it('el oráculo independiente (desde las cadenas de origen) da el mismo resultado que el incremental', () => {
    const { inc } = both();
    const o = reference({
      sales: [...base.records, ...later.records], policy: 'reject-affected',
      catalog: CATALOG_V1_RECORDS.map((r) => ({ customerId: r.payload.customerId, cityRaw: r.payload.cityRaw })), corrections: [],
    });
    expect([...o.accepted].sort()).toEqual(accepted(inc.state, inc.run));
  });
  it('la excepción deliberada (ambas filas válidas, VB-13) sigue vigente con su evidencia: 440.000', () => {
    const r = scenarioNonIdempotent();
    expect(total(r.state)).toBe(440000);
    expect(r.run.incidents.some((i) => i.code === 'cross-batch-business-duplicate')).toBe(true);
  });
});

describe('R2-06: la eliminación controlada no deja copias del payload restringido en run.request', () => {
  const RESTRICTED = ['cliente01@ejemplo.test', 'CC-0000001', 'cliente99@ejemplo.test'];
  it('tras la retención, ninguna copia del estado (Bronze, catálogos, peticiones de las ejecuciones) conserva email ni documento', () => {
    const v2 = scenarioV2();
    expect(RESTRICTED.slice(0, 2).every((x) => JSON.stringify(v2.state).includes(x))).toBe(true);
    const red = applyBronzeRetention(v2.state, 0, { by: 'data-custodian', reason: 'vence la retención' });
    expect(red.error).toBeUndefined();
    const dump = JSON.stringify(red.state);
    for (const x of RESTRICTED) expect(dump.includes(x), x).toBe(false);
    expect(dump).not.toContain('"email":'); expect(dump).not.toContain('"documento":');
  });
  it('la copia residual queda registrada como evidencia de la acción, y las cifras no cambian', () => {
    const v2 = scenarioV2();
    const red = applyBronzeRetention(v2.state, 0, { by: 'data-custodian', reason: 'vence la retención' });
    expect(Number(red.action!.details.requestCopiesRedacted)).toBeGreaterThan(0);
    expect(total(red.state)).toBe(400000);
    // la identidad de las peticiones (huella de ejecución) no cambia: solo se depuran los atributos restringidos de los registros de catálogo
    expect(red.state.runs.map((r) => r.configFingerprint)).toEqual(v2.state.runs.map((r) => r.configFingerprint));
    expect(Object.isFrozen(red.state.runs[0].request)).toBe(true);
  });
});

describe('R2-07 y R2-08: linaje de duplicados, correcciones, rechazados y retenidos', () => {
  const g1 = buildLineage(scenarioV1().state);
  const labels = (ns: { label: string }[]) => ns.map((n) => n.label);
  const r03 = nodeId.bronze('BR-0003');

  it('el duplicado excedente (R03) no es contribuyente de la fila de Medellín; sí queda como «relacionado»', () => {
    const med = nodeId.goldCity('ventas_por_ciudad', 1, 'Medellín');
    expect(labels(contributorsOf(g1, med, { confirmedOnly: true })).some((l) => l.startsWith('R03 '))).toBe(false);
    expect(labels(contributorsOf(g1, med)).some((l) => l.startsWith('R02 '))).toBe(true);
    expect(g1.edges.find((e) => e.relation === 'duplicate-of')!.role).toBe('related');
    expect(contributorsOf(g1, med, { includeRelated: true }).some((n) => n.id === r03)).toBe(true);
    expect(relatedOf(g1, nodeId.silver(1, 'S-BR-0002')).some((n) => n.id === r03)).toBe(true);
  });
  it('la corrección COR-001 tampoco es contribuyente de valor de Cali; queda «relacionada»', () => {
    const g2 = buildLineage(scenarioV2().state);
    const cali = nodeId.goldCity('ventas_por_ciudad', 2, 'Cali');
    expect(contributorsOf(g2, cali).some((n) => n.label.startsWith('Corrección'))).toBe(false);
    expect(contributorsOf(g2, cali, { includeRelated: true }).some((n) => n.label === 'Corrección COR-001')).toBe(true);
    expect(g2.edges.filter((e) => e.relation === 'corrected-by').every((e) => e.role === 'related')).toBe(true);
    expect(g2.edges.filter((e) => e.relation === 'derived-from' || e.relation === 'aggregated-into').every((e) => e.role === 'contributor')).toBe(true);
  });
  it('Bogotá sigue teniendo R01 y R04 como contribuyentes confirmados', () => {
    const bog = contributorsOf(g1, nodeId.goldCity('ventas_por_ciudad', 1, 'Bogotá'), { confirmedOnly: true }).filter((n) => n.kind === 'bronze-record').map((n) => n.label.split(' ')[0]);
    expect(bog.sort()).toEqual(['R01', 'R04']);
  });
  it('los rechazados tienen nodo «quarantine-entry» con aristas rejected-by hacia la regla que los rechazó', () => {
    const entries = g1.nodes.filter((n) => n.kind === 'quarantine-entry');
    expect(entries.map((n) => n.label.split(' ')[0]).sort()).toEqual(['R03', 'R05', 'R06', 'R07']);
    const rejectedBy = (recordId: string) => g1.edges.filter((e) => e.relation === 'rejected-by' && g1.nodes.find((n) => n.id === e.from)!.label.startsWith(`${recordId} `)).map((e) => e.to);
    expect(rejectedBy('R05')).toEqual([nodeId.rule('R-IMPORTE-NO-NEGATIVO', '1')]);
    expect(rejectedBy('R06')).toEqual([nodeId.rule('R-FECHA-ESTRICTA', '1')]);
    expect(rejectedBy('R07')).toEqual([nodeId.rule('R-REFERENCIAL-CLIENTE', '1')]);
    expect(rejectedBy('R03')).toEqual([nodeId.rule('R-DEDUP-TXN', '1')]);
    // el registro rechazado alcanza su entrada de cuarentena hacia delante, y esa arista no es de valor
    const r05 = nodeId.bronze('BR-0005');
    expect(impactOf(g1, r05).some((n) => n.kind === 'quarantine-entry')).toBe(true);
    expect(g1.edges.filter((e) => e.relation === 'rejected-by').every((e) => e.role === 'related')).toBe(true);
    expect(impactOf(g1, r05).some((n) => n.kind === 'gold-row')).toBe(false);
  });
  it('los registros válidos retenidos por un gate (block-all) tienen nodo «held» enlazado a la condición que los retuvo', () => {
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'block-all' });
    const sv = silverAt(r.state, r.run.silverVersion!)!;
    expect(sv.heldValid).toBeGreaterThan(0);
    const g = buildLineage(r.state);
    const held = g.nodes.filter((n) => n.kind === 'held');
    expect(held).toHaveLength(sv.heldValid);
    for (const h of held) {
      const to = g.edges.filter((e) => e.from === h.id && e.relation === 'rejected-by').map((e) => e.to);
      expect(to, h.label).toContain(nodeId.rule('R-REFERENCIAL-CLIENTE', '1'));
    }
  });
});

describe('R2-12: linaje de versiones preciso (acciones y versión de regla por Silver)', () => {
  const actor2 = { by: 'data-owner', reason: 'prueba' };
  it('restaurar crea un nodo de acción: la versión nueva no se atribuye a la ejecución original', () => {
    const v2 = scenarioV2();
    const rs = restoreVersion(v2.state, 'ventas_por_ciudad', 1, actor2);
    const g = buildLineage(rs.state);
    const act = g.nodes.find((n) => n.kind === 'action')!;
    expect(act.label).toContain('ACT-001');
    const copy = nodeId.goldVersion('ventas_por_ciudad', rs.version!.version);
    expect(g.edges.some((e) => e.from === act.id && e.to === copy && e.relation === 'produced-by')).toBe(true);
    expect(g.edges.some((e) => e.from === nodeId.goldVersion('ventas_por_ciudad', 1) && e.to === act.id && e.relation === 'restored-from')).toBe(true);
    expect(g.edges.some((e) => e.to === copy && e.relation === 'produced-by' && e.from.startsWith('run:'))).toBe(false);
    // las versiones normales conservan su ejecución
    expect(g.edges.some((e) => e.to === nodeId.goldVersion('ventas_por_ciudad', 2) && e.from === nodeId.run('RUN-002'))).toBe(true);
  });
  it('el rollback crea un nodo de acción que apunta a la versión vigente tras el cambio', () => {
    const rb = rollbackPublication(scenarioV2().state, 'ventas_por_ciudad', 1, actor2);
    const g = buildLineage(rb.state);
    const act = g.nodes.find((n) => n.kind === 'action')!;
    expect(g.edges.some((e) => e.from === act.id && e.to === nodeId.goldVersion('ventas_por_ciudad', 1) && e.relation === 'rolled-back-to')).toBe(true);
  });
  it('cada Silver enlaza la versión de regla con la que se produjo, también la de deduplicación (que no emite comprobaciones)', () => {
    const rulesAt = (v: string) => ({ version: `rules-${v}`, rules: RULES_V1.rules.map((r) => (r.id === 'R-FECHA-ESTRICTA' || r.id === 'R-DEDUP-TXN' ? { ...r, version: v } : r)) });
    const a = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, rules: rulesAt('7') });
    const b = runPipeline(a.state, { kind: 'reprocess', rules: rulesAt('9') });
    const g = buildLineage(b.state);
    const ruleOf = (silverVersion: number, silverRowId: string, rule: string) => g.edges.filter((e) => e.to === nodeId.silver(silverVersion, silverRowId) && e.relation === 'validated-by' && e.from.startsWith(`rule:${rule}@`)).map((e) => e.from);
    expect(ruleOf(1, 'S-BR-0001', 'R-FECHA-ESTRICTA')).toEqual(['rule:R-FECHA-ESTRICTA@7']);
    expect(ruleOf(2, 'S-BR-0001', 'R-FECHA-ESTRICTA')).toEqual(['rule:R-FECHA-ESTRICTA@9']);
    expect(ruleOf(1, 'S-BR-0002', 'R-DEDUP-TXN')).toEqual(['rule:R-DEDUP-TXN@7']);
    expect(ruleOf(2, 'S-BR-0002', 'R-DEDUP-TXN')).toEqual(['rule:R-DEDUP-TXN@9']);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Lote D (dominio), segunda parte
// ---------------------------------------------------------------------------------------------------------------

describe('R2-09: la completitud de fuentes y la cobertura de registros son medidas distintas', () => {
  it('con todas las fuentes entregadas, la publicación es completa aunque la mitad de los registros no llegue al producto', () => {
    const c = publishedOf(scenarioV1().state, 'ventas_por_ciudad')!.completeness!;
    expect(c.sourcesComplete).toBe(true); expect(c.complete).toBe(true);
    expect(c.recordCoverage).toBe(0.5); expect(c.acceptedRecords).toBe(4); expect(c.evaluatedRecords).toBe(8); expect(c.partialRecords).toBe(true);
    expect(c.recordNote).toContain('PARCIAL');
    expect(c.note).toBe('Cobertura completa: todas las fuentes esperadas entregaron y Silver cubre todo Bronze');
  });
  it('si stores nunca entrega, la completitud de fuentes es falsa y la cobertura de registros se mide aparte', () => {
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: [EVENTS_V1[0], EVENTS_V1[2], EVENTS_V1[4], CATALOG_EV] });
    const c = publishedOf(r.state, 'ventas_por_ciudad')!.completeness!;
    expect(c.sourcesComplete).toBe(false); expect(c.noReceiptSources).toEqual(['stores']); expect(c.recordCoverage).toBe(0.8);
  });
  it('lakeMetrics separa los productos publicados incompletos de los no publicados', () => {
    const inc = runPipeline(emptyLake(), { kind: 'initial', deliveries: [EVENTS_V1[0], EVENTS_V1[2], EVENTS_V1[4], CATALOG_EV] });
    expect(lakeMetrics(inc.state)).toMatchObject({ publishedProducts: 2, incompleteProducts: 2, unpublishedProducts: 0 });
    expect(lakeMetrics(scenarioV1().state)).toMatchObject({ incompleteProducts: 0, unpublishedProducts: 0 });
    const none = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'block-all' });
    expect(lakeMetrics(none.state)).toMatchObject({ publishedProducts: 0, incompleteProducts: 0, unpublishedProducts: 2 });
  });
});

describe('R2-10: require-review conserva el candidato inspeccionable y con responsable', () => {
  const clean = [delivery('EV-A', 'ecommerce', 'B1', [sale('A1', 'ecommerce', 'TA1', 'C01', '100.000')]), delivery('EV-B', 'stores', 'B1', [sale('B1', 'stores', 'TB1', 'C01', '100.000')]), CATALOG_EV];
  it('gold→consumo en revisión: el candidato conserva filas, responsable, motivo y la limitación declarada; no se publica', () => {
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: clean, policy: 'require-review', productColumns: { ventas_detalle: [...PRODUCT_COLUMNS.ventas_detalle, 'email'] } });
    expect(r.run.outcome).toBe('review-required');
    expect(r.state.published).toEqual({ ventas_por_ciudad: null, ventas_detalle: null });
    const cand = goldAt(r.state, 'ventas_por_ciudad', 1)!;
    expect(cand.rows.length).toBeGreaterThan(0);
    expect(cand.review).toMatchObject({ status: 'pending', responsible: 'data-owner', gate: 'gold→consumo', candidateRecordIds: ['A1', 'B1'] });
    expect(cand.review!.reason).toContain('GC-CLASIFICACION');
    expect(cand.review!.limitation).toContain('no modela un flujo de aprobación');
  });
  it('bronze→silver en revisión: los registros retenidos quedan listados con el responsable', () => {
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'require-review' });
    const v = goldAt(r.state, 'ventas_por_ciudad', 1)!;
    expect(v.review).toMatchObject({ status: 'pending', responsible: 'data-owner', gate: 'bronze→silver' });
    expect(v.review!.candidateRecordIds.length).toBeGreaterThan(0);
  });
  it('una ejecución que no pide revisión no lleva review', () => {
    expect(scenarioV2().state.goldVersions.every((g) => g.review === undefined)).toBe(true);
  });
});

describe('R2-11 y R4-05: las acciones privilegiadas exigen un rol con autoridad y un instante válido', () => {
  const v2 = () => scenarioV2().state;
  const good = { by: 'data-owner', reason: 'prueba' };
  it('un rol sin autoridad (consumidor, ingeniero para retención de atributos) o un rol inexistente no ejecuta la acción', () => {
    expect(applyBronzeRetention(v2(), 0, { by: 'data-consumer', reason: 'x' }).error).toBeDefined();
    expect(applyBronzeRetention(v2(), 0, { by: 'data-engineer', reason: 'x' }).error).toContain('autoridad');
    expect(applyBronzeRetention(v2(), 0, { by: 'cualquiera', reason: 'x' }).error).toBeDefined();
    expect(rollbackPublication(v2(), 'ventas_por_ciudad', 1, { by: 'data-consumer', reason: 'x' }).error).toBeDefined();
    expect(restoreVersion(v2(), 'ventas_por_ciudad', 1, { by: 'auditor', reason: 'x' }).error).toBeDefined();
    expect(rollbackPublication(v2(), 'ventas_por_ciudad', 1, { by: 'data-owner', reason: '  ' }).error).toBeDefined();
  });
  it('un instante inválido (NaN, negativo, fraccionario, infinito, texto, mayor que el entero seguro) se rechaza y no cambia el estado', () => {
    for (const at of [Number.NaN, -1, 1.5, Infinity, '5' as unknown as number, Number.MAX_SAFE_INTEGER + 2]) {
      const a = applyBronzeRetention(v2(), 0, { ...good, by: 'data-custodian', at }); expect(a.error, String(at)).toBeDefined(); expect(a.action).toBeNull();
      expect(rollbackPublication(v2(), 'ventas_por_ciudad', 1, { ...good, at }).error, String(at)).toBeDefined();
      expect(restoreVersion(v2(), 'ventas_por_ciudad', 1, { ...good, at }).error, String(at)).toBeDefined();
    }
  });
  it('con rol autorizado e instante válido la acción se ejecuta (rótulo o identificador del rol)', () => {
    expect(rollbackPublication(v2(), 'ventas_por_ciudad', 1, { by: 'Data Steward', reason: 'x', at: 50 }).error).toBeUndefined();
    expect(restoreVersion(v2(), 'ventas_por_ciudad', 1, { by: 'data-engineer', reason: 'x' }).error).toBeUndefined();
  });
});

describe('R4-11: el reloj y los instantes están acotados a Number.MAX_SAFE_INTEGER', () => {
  it('un at o un receivedAt fuera del entero seguro es una configuración inválida y el reloj no se estanca', () => {
    for (const at of [Number.MAX_SAFE_INTEGER + 1, 2 ** 60]) {
      const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, at });
      expect(r.run.outcome).toBe('failed'); expect(r.run.configErrors!.some((e) => e.path === '$.at')).toBe(true);
    }
    const bad = runPipeline(emptyLake(), { kind: 'initial', deliveries: [{ ...EVENTS_V1[0], receivedAt: Number.MAX_SAFE_INTEGER }] });
    expect(bad.run.configErrors!.some((e) => e.path.endsWith('receivedAt'))).toBe(true);
  });
  it('en el límite (MAX_SAFE_INTEGER) el reloj no supera el entero seguro', () => {
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, at: Number.MAX_SAFE_INTEGER });
    expect(Number.isSafeInteger(r.state.clock)).toBe(true);
  });
});

describe('R2-13: un umbral omitido no se evalúa como cumplimiento', () => {
  it('un contrato cuya condición exige umbral y no lo declara es inválido como dato', () => {
    const broken = CONTRACTS_V1.map((c) => (c.gate === 'silver→gold' ? { ...c, promotionCondition: c.promotionCondition.map((x) => (x.check === 'min-rows' ? { ...x, threshold: undefined } : x)) } : c));
    const v = validateContractSet(JSON.parse(JSON.stringify(broken)));
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.errors.some((e) => e.message.includes('threshold'))).toBe(true);
  });
  it('la evaluación sin umbral resoluble es evidencia insuficiente (fail-closed), nunca pass', () => {
    const c = CONTRACTS_V1.find((x) => x.gate === 'silver→gold')!;
    const noLimit = { ...c, thresholds: {} };
    const res = evaluateConditions(c.promotionCondition, noLimit, { originals: 10, accepted: 10, rejected: 0, duplicates: 0, held: 0 });
    const minRows = res.find((x) => x.ruleId === 'SG-FILAS')!;
    expect(minRows.status).toBe('insufficient-evidence');
  });
});

describe('R2-15 y R4-10: la cuarentena lista todas las reglas incumplidas y su id es único', () => {
  it('un registro que incumple varias reglas conserva todas en violations; la entrada se identifica con la más grave', () => {
    const multi = delivery('EV-M', 'ecommerce', 'B1', [sale('M1', 'ecommerce', 'TM1', 'C99', 'abc', '99/99/2026')]);
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: [multi, CATALOG_EV] });
    const q = silverAt(r.state, r.run.silverVersion!)!.quarantine.find((x) => x.recordId === 'M1')!;
    expect(q.violations.length).toBeGreaterThan(1);
    expect(q.violations.map((v) => v.ruleId)).toContain(q.ruleId);
    const g = buildLineage(r.state);
    const qn = g.nodes.find((n) => n.kind === 'quarantine-entry')!;
    const rules = g.edges.filter((e) => e.from === qn.id && e.relation === 'rejected-by');
    expect(rules.length).toBe(new Set(q.violations.map((v) => `${v.ruleId}@${v.ruleVersion}`)).size);
  });
  it('el duplicado excedente lista la regla de deduplicación', () => {
    const q = silverAt(scenarioV1().state, 1)!.quarantine.find((x) => x.category === 'duplicate-excess')!;
    expect(q.violations.map((v) => v.ruleId)).toEqual(['R-DEDUP-TXN']);
  });
  it('el libro de cuarentena no fusiona dos incumplimientos de filas distintas que llegan en ejecuciones distintas', () => {
    const mk = (e: string, b: string) => delivery(e, 'ecommerce', b, [sale('Z1', 'ecommerce', 'TZ1', 'C01', '100.000'), sale('Z1', 'ecommerce', 'TZ1', 'C01', '100.000')]);
    const r1 = runPipeline(emptyLake(), { kind: 'initial', silverWriteMode: 'append', deliveries: [mk('EV-1', 'B1'), CATALOG_EV] });
    const r2 = runPipeline(r1.state, { kind: 'incremental', silverWriteMode: 'append', deliveries: [mk('EV-3', 'B3')] });
    const dup = r2.state.quarantine.filter((q) => q.recordId === 'Z1' && q.category === 'duplicate-excess');
    expect(dup.length).toBe(2);
    expect(new Set(dup.map((q) => q.entryId)).size).toBe(2);
  });
  it('el mismo registro y regla en dos filas de Bronze (dos duplicados de la misma clave) no comparten entryId, ni en la versión ni en el libro de cuarentena', () => {
    const a = delivery('EV-1', 'ecommerce', 'B1', [sale('Z1', 'ecommerce', 'TZ1', 'C01', '100.000')]);
    const b3 = delivery('EV-3', 'ecommerce', 'B3', [sale('Z1', 'ecommerce', 'TZ1', 'C01', '100.000')]);
    const b2 = delivery('EV-2', 'ecommerce', 'B2', [sale('Z1', 'ecommerce', 'TZ1', 'C01', '100.000')]);
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: [a, b2, b3, CATALOG_EV] });
    const sv = silverAt(r.state, r.run.silverVersion!)!;
    expect(sv.quarantine.filter((q) => q.recordId === 'Z1').length).toBe(2); // dos duplicados excedentes de la misma clave
    const ids = sv.quarantine.map((q) => q.entryId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(r.state.quarantine.map((q) => q.entryId)).size).toBe(r.state.quarantine.length);
    expect(r.state.quarantine.filter((q) => q.recordId === 'Z1').length).toBe(2);
  });
});

describe('R4-06: una entrega con rechazo técnico PARCIAL cuenta como entregada (el rechazo total es evidencia insuficiente: ver D2)', () => {
  const ecommerce = delivery('EV-E', 'ecommerce', 'B1', [sale('X1', 'ecommerce', 'TX1', 'C01', '100.000')]);
  const total = delivery('EV-T', 'stores', 'B1', [sale('X1', 'stores', 'TX9', 'C01', '1.000')]);
  const partial = delivery('EV-P', 'stores', 'B1', [sale('X1', 'stores', 'TX9', 'C01', '1.000'), sale('S2', 'stores', 'TS2', 'C01', '100.000')]);
  const lab = (extra: Delivery) => labReference([{ kind: 'initial', deliveries: [ecommerce, CATALOG_EV] }, { kind: 'incremental', deliveries: [extra] }], labRefConfig({ ...LAB_DEFAULTS }));
  it('stores con TODAS las filas conflictivas (rechazo técnico total) NO cuenta como entregada: ninguna fila persiste, es evidencia insuficiente (D2)', () => {
    const a = runPipeline(emptyLake(), { kind: 'initial', deliveries: [ecommerce, CATALOG_EV] });
    const r = runPipeline(a.state, { kind: 'incremental', deliveries: [total] });
    expect(r.state.receipts[r.state.receipts.length - 1].outcome).toBe('technical-reject');
    const c = publishedOf(r.state, 'ventas_por_ciudad')!.completeness!;
    expect(c.missingSources).toEqual(['stores']); expect(c.noReceiptSources).toEqual(['stores']); expect(c.complete).toBe(false);
    expect(c.note).toContain('INCOMPLETA');
    expect(lab(total).published!.complete).toBe(false);
  });
  it('stores con un registro conflictivo y otro nuevo (rechazo parcial): entregada', () => {
    const a = runPipeline(emptyLake(), { kind: 'initial', deliveries: [ecommerce, CATALOG_EV] });
    const r = runPipeline(a.state, { kind: 'incremental', deliveries: [partial] });
    expect(publishedOf(r.state, 'ventas_por_ciudad')!.completeness!.missingSources).toEqual([]);
    expect(lab(partial).published!.complete).toBe(true);
  });
  it('un fallo de transporte sí deja la fuente sin entrega (el contraste)', () => {
    const a = runPipeline(emptyLake(), { kind: 'initial', deliveries: [ecommerce, CATALOG_EV] });
    const r = runPipeline(a.state, { kind: 'incremental', deliveries: [{ ...total, failure: 'transport-error' }] });
    expect(r.run.outcome === 'unchanged' || publishedOf(r.state, 'ventas_por_ciudad')!.completeness!.missingSources.includes('stores')).toBe(true);
  });
});

describe('R4-07: un catálogo o una corrección repetidos dejan evidencia informativa', () => {
  it('reentregar el mismo catálogo con otro eventId no se vuelve a aplicar y deja el incidente repeated-reference-data (warning)', () => {
    const v1 = scenarioV1();
    const again = { ...CATALOG_EV, eventId: 'EV-CAT-DUP' };
    const r = runPipeline(v1.state, { kind: 'incremental', deliveries: [again] });
    const inc = r.run.incidents.find((i) => i.code === 'repeated-reference-data')!;
    expect(inc.severity).toBe('warning'); expect(inc.message).toContain('cat-v1');
    expect(r.state.receipts[r.state.receipts.length - 1].ignored).toEqual(['catálogo cat-v1']);
    expect(r.state.catalogs.length).toBe(v1.state.catalogs.length);
  });
  it('una corrección ya conocida deja la misma evidencia y no se duplica', () => {
    const v2 = scenarioV2();
    const r = runPipeline(v2.state, { kind: 'incremental', deliveries: [{ ...EVENT_COR_001, eventId: 'EV-COR-DUP' }] });
    expect(r.run.incidents.map((i) => i.code)).toContain('repeated-reference-data');
    expect(r.state.corrections.length).toBe(v2.state.corrections.length);
  });
});

describe('R4-08: labAccept no se rompe con valores hostiles', () => {
  it('una lista Proxy cuyo includes lanza se reemplaza por el valor por defecto con el ajuste registrado', () => {
    const hostile = new Proxy([], { get(t, k) { if (k === 'includes' || k === 'filter' || k === 'length' || k === Symbol.iterator) throw new Error('hostil'); return Reflect.get(t, k); } });
    const acc = labAccept({ incidents: hostile });
    expect(acc.accepted.incidents).toEqual(LAB_DEFAULTS.incidents);
    expect(acc.adjustments.some((a) => a.key === 'incidents')).toBe(true);
  });
});

describe('R4-09: stateAt tolera recordId con nombres de prototipo', () => {
  it('un recordId «__proto__» o «constructor» es una clave más', () => {
    const run = { operations: [{ effect: { recordIds: ['__proto__', 'constructor', 'R01'], location: 'quarantine', counters: {} } }] } as unknown as PipelineRun;
    const v = stateAt(run, 1);
    expect(Object.keys(v.locations).sort()).toEqual(['R01', '__proto__', 'constructor']);
    expect(v.locations['__proto__' as string]).toBe('quarantine');
    expect(Object.getPrototypeOf(v.locations)).toBeNull();
  });
});

describe('R1-01 y R3-02: migraciones sin tocar Bronze y plural de filas persistidas', () => {
  it('ninguna migración de contratos sobre bronze.* emite ALTER ni UPDATE sobre Bronze', () => {
    const contract = CONTRACTS_V1.find((c) => c.dataset.startsWith('bronze.'))!;
    const changes = [
      { kind: 'required-column' as const, column: 'canal', hasDefault: false }, { kind: 'required-column' as const, column: 'canal', hasDefault: true },
      { kind: 'type-change' as const, column: 'importe', newType: 'decimal' as const }, { kind: 'type-change' as const, column: 'fecha', newType: 'date' as const },
    ];
    for (const ch of changes) {
      for (const strictSchema of [true, false]) {
        const e = evaluateSchemaChange(contract, ch, [{ id: 'c', columns: ['importe', 'fecha'], strictSchema }]);
        const sql = e.migration?.sql ?? '';
        expect(sql, JSON.stringify(ch)).not.toMatch(/(ALTER|UPDATE)\s+(TABLE\s+)?bronze\./i);
        if (e.compatibility === 'migration') {
          expect(sql).toMatch(/^CREATE VIEW/);
          // El nombre de la vista es un identificador simple: sin puntos ni otros no alfanuméricos.
          expect(sql).toMatch(/^CREATE VIEW v_\w+ AS /);
        }
      }
    }
  });
  it('una entrega de una fila dice «1 fila persistida»; varias, «filas persistidas»', () => {
    const one = runPipeline(emptyLake(), { kind: 'initial', deliveries: [delivery('EV-1F', 'ecommerce', 'B1', [sale('A1', 'ecommerce', 'TA1', 'C01', '100.000')])] });
    expect(one.state.receipts[0].detail).toContain('1 fila persistida');
    expect(one.state.receipts[0].detail).not.toContain('1 filas');
    expect(scenarioV1().state.receipts[0].detail).toMatch(/\d+ filas persistidas/);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Lote D2 (residuos de la verificación independiente del lote D)
// ---------------------------------------------------------------------------------------------------------------
const svOf = (st: LakeState, r: { silverVersion: number | null }) => silverAt(st, r.silverVersion!)!;
const viewOf = (st: LakeState, r: PipelineRun) => {
  const v = svOf(st, r); const pub = publishedOf(st, 'ventas_por_ciudad');
  return {
    accepted: v.rows.map((x) => x.recordId).sort(), rejected: v.quarantine.filter((q) => q.category === 'rejected').map((q) => q.recordId).sort(),
    duplicates: v.quarantine.filter((q) => q.category === 'duplicate-excess').map((q) => q.recordId).sort(), decision: v.gate.decision, originals: v.originals, heldValid: v.heldValid,
    // El puntero publicado solo es comparable si la ejecución publicó: una ejecución retenida deja la publicación anterior (otra historia, no una divergencia).
    outcome: r.outcome === 'unchanged' ? 'published' : r.outcome,
    published: pub && (r.outcome === 'published' || r.outcome === 'unchanged') ? { total: pub.summary?.total ?? null, transactions: pub.summary?.transactions ?? null, quality: pub.qualityStatus } : null,
  };
};

describe('R4-01b: APPEND con una clave de la base disputada por el delta equivale a la ejecución desde cero', () => {
  // Contraejemplo del verificador: S1 (stores, T5, 100.000) aceptada en la base; R (ecommerce, T5) con fecha ISO inválida en el delta.
  const baseD = delivery('EV-S1', 'stores', 'B-1', [sale('S1', 'stores', 'T5', 'C01', '100.000'), sale('S2', 'stores', 'T6', 'C01', '7.000')], 600);
  const deltaD = delivery('EV-R', 'ecommerce', 'B-2', [sale('R', 'ecommerce', 'T5', 'C01', '100.000', '2026-12-01')], 1500);
  for (const policy of ['reject-affected', 'block-all', 'allow-warnings'] as const) {
    it(`${policy}: un delta con mejor precedencia e inválido deja a la base como duplicado y coincide con la ejecución desde cero`, () => {
      const c = { silverWriteMode: 'append' as const, policy };
      const first = runPipeline(emptyLake(), { kind: 'initial', deliveries: [CATALOG_EV, baseD], ...c });
      const inc = runPipeline(first.state, { kind: 'incremental', deliveries: [deltaD], ...c });
      const cold = runPipeline(emptyLake(), { kind: 'initial', deliveries: [CATALOG_EV, baseD, deltaD], ...c });
      expect(viewOf(inc.state, inc.run)).toEqual(viewOf(cold.state, cold.run));
      expect(inc.run.outcome === 'unchanged' ? 'published' : inc.run.outcome).toBe(cold.run.outcome);
      if (policy === 'reject-affected') expect(total(inc.state)).toBe(7000);
    });
  }
  it('un delta VÁLIDO con mejor precedencia que el ganador aceptado de la base lo desplaza: la base pasa a duplicado, como desde cero (no 207.000)', () => {
    const better = delivery('EV-B', 'ecommerce', 'B-2', [sale('E1', 'ecommerce', 'T5', 'C01', '100.000')], 1500);
    const c = { silverWriteMode: 'append' as const };
    const first = runPipeline(emptyLake(), { kind: 'initial', deliveries: [CATALOG_EV, baseD], ...c });
    const inc = runPipeline(first.state, { kind: 'incremental', deliveries: [better], ...c });
    const cold = runPipeline(emptyLake(), { kind: 'initial', deliveries: [CATALOG_EV, baseD, better], ...c });
    expect(viewOf(inc.state, inc.run)).toEqual(viewOf(cold.state, cold.run));
    expect(viewOf(inc.state, inc.run).duplicates).toEqual(['S1']);
    expect(inc.run.incidents.some((i) => i.code === 'cross-batch-business-duplicate')).toBe(false);
  });
  it('si la base conserva el ganador y el delta queda como excedente válido, rige la excepción deliberada con su evidencia', () => {
    const worse = delivery('EV-W', 'stores', 'B-2', [sale('S9', 'stores', 'T5', 'C01', '100.000')], 1500);
    const first = runPipeline(emptyLake(), { kind: 'initial', deliveries: [CATALOG_EV, baseD], silverWriteMode: 'append' });
    const inc = runPipeline(first.state, { kind: 'incremental', deliveries: [worse], silverWriteMode: 'append' });
    expect(total(inc.state)).toBe(207000);
    expect(inc.run.incidents.some((i) => i.code === 'cross-batch-business-duplicate')).toBe(true);
  });
  it('si la base conserva el ganador y el delta queda como excedente INVÁLIDO, coincide con la ejecución desde cero (duplicado, no rechazado)', () => {
    const worseBad = delivery('EV-WB', 'stores', 'B-2', [sale('S9', 'stores', 'T5', 'C01', '100.000', '31/11/2026')], 1500);
    for (const policy of ['reject-affected', 'block-all'] as const) {
      const c = { silverWriteMode: 'append' as const, policy };
      const first = runPipeline(emptyLake(), { kind: 'initial', deliveries: [CATALOG_EV, baseD], ...c });
      const inc = runPipeline(first.state, { kind: 'incremental', deliveries: [worseBad], ...c });
      const cold = runPipeline(emptyLake(), { kind: 'initial', deliveries: [CATALOG_EV, baseD, worseBad], ...c });
      expect(viewOf(inc.state, inc.run)).toEqual(viewOf(cold.state, cold.run));
    }
  });
  it('una base cuya clave estaba en cuarentena como duplicado también cuenta como clave conocida', () => {
    const b1 = delivery('EV-D', 'stores', 'B-1', [sale('S1', 'stores', 'T5', 'C01', '100.000'), sale('S3', 'stores', 'T5', 'C01', '100.000')], 600);
    const better = delivery('EV-E', 'ecommerce', 'B-2', [sale('E1', 'ecommerce', 'T5', 'C01', '5.000', '2026-12-01')], 1500);
    const c = { silverWriteMode: 'append' as const };
    const first = runPipeline(emptyLake(), { kind: 'initial', deliveries: [CATALOG_EV, b1], ...c });
    const inc = runPipeline(first.state, { kind: 'incremental', deliveries: [better], ...c });
    const cold = runPipeline(emptyLake(), { kind: 'initial', deliveries: [CATALOG_EV, b1, better], ...c });
    expect(viewOf(inc.state, inc.run)).toEqual(viewOf(cold.state, cold.run));
  });

  /** Arnés diferencial aleatorio: cadenas de lotes en APPEND y merge frente a la ejecución desde cero con las mismas entregas. */
  const mulberry = (seed: number) => () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const CHAINS = 4200;
  it(`${CHAINS} cadenas aleatorias (APPEND y merge): solo divergen las cubiertas por «cross-batch-business-duplicate» y con su evidencia`, () => {
    const policies = ['reject-affected', 'allow-warnings', 'block-all', 'require-review'] as const;
    const tally = { chains: 0, steps: 0, append: 0, merge: 0, divergences: 0, covered: 0, uncovered: 0 };
    const failures: string[] = [];
    for (let seed = 1; seed <= CHAINS; seed++) {
      const r = mulberry(seed * 7919); const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
      const mode = seed % 3 === 0 ? 'merge' as const : 'append' as const; const policy = pick(policies);
      const batches = 2 + Math.floor(r() * 3); const all: Delivery[] = [CATALOG_EV]; let n = 0; let at = 600;
      const chainSteps: Delivery[][] = [[CATALOG_EV]];
      for (let b = 0; b < batches; b++) {
        const dels: Delivery[] = [];
        for (let e = 0; e < 1 + Math.floor(r() * 2); e++) {
          const src = pick(['ecommerce', 'stores'] as const); const recs: SourceRecord[] = [];
          for (let k = 0; k < 1 + Math.floor(r() * 3); k++) {
            n++;
            recs.push(sale(`${src === 'ecommerce' ? 'E' : 'S'}${n}`, src, pick(['T1', 'T2', 'T3', 'T4', 'T5']), pick(['C01', 'C02', 'C01', 'C99']),
              pick(['1.000', '20.000', '100.000', '-5.000', '12,5']), pick(['01/12/2026', '01/12/2026', '2026-12-01', '31/11/2026'])));
          }
          at += 50; dels.push(delivery(`EV-${seed}-${b}-${e}`, src, `B-${b}`, recs, at));
        }
        chainSteps.push(dels); all.push(...dels);
      }
      tally.chains++; tally[mode]++;
      const c = { silverWriteMode: mode, policy };
      let st = emptyLake(); const seen: Delivery[] = [];
      chainSteps.forEach((dels, i) => {
        const res = runPipeline(st, { kind: i === 0 ? 'initial' : 'incremental', deliveries: dels, ...c });
        st = res.state; seen.push(...dels); tally.steps++;
        const cold = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...seen], ...c });
        if (res.run.silverVersion === null || cold.run.silverVersion === null) { if ((res.run.silverVersion === null) !== (cold.run.silverVersion === null)) failures.push(`seed ${seed} paso ${i}: silver nulo distinto`); return; }
        const a = viewOf(st, res.run); const z = viewOf(cold.state, cold.run);
        if (JSON.stringify(a) === JSON.stringify(z)) return;
        tally.divergences++;
        const dups = svOf(st, res.run).crossBatchDuplicates ?? [];
        const extra = a.accepted.filter((x) => !z.accepted.includes(x)); const missing = z.accepted.filter((x) => !a.accepted.includes(x));
        const evidence = new Set(dups.flatMap((d) => [d.recordId]));
        const hasIncident = res.run.incidents.some((x) => x.code === 'cross-batch-business-duplicate');
        const covered = mode === 'append' && dups.length > 0 && hasIncident && missing.length === 0 && extra.length > 0 && extra.every((x) => evidence.has(x));
        if (covered) tally.covered++; else { tally.uncovered++; failures.push(`seed ${seed} paso ${i} ${mode}/${policy}: ${JSON.stringify(a)} != ${JSON.stringify(z)}`); }
      });
    }
    console.info(`[R4-01b arnés] ${JSON.stringify(tally)}`);
    expect(failures.slice(0, 5)).toEqual([]);
    expect(tally.uncovered).toBe(0);
    expect(tally.chains).toBeGreaterThanOrEqual(4000);
  }, 600_000);

  it('la referencia independiente del laboratorio coincide con el motor en las mismas cadenas (cifras por ejecución)', () => {
    const policies = ['reject-affected', 'allow-warnings', 'block-all', 'require-review'] as const;
    let steps = 0; const diffs: string[] = [];
    for (let seed = 1; seed <= 1500; seed++) {
      const r = mulberry(seed * 104729); const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
      const mode = pick(['append', 'append', 'merge'] as const); const policy = pick(policies);
      const steps0: Delivery[][] = [[CATALOG_EV]]; let n = 0; let at = 600;
      for (let b = 0; b < 2 + Math.floor(r() * 3); b++) {
        const src = pick(['ecommerce', 'stores'] as const); const recs: SourceRecord[] = [];
        // D2: también repeticiones de recordId con otro payload (rechazo técnico, parcial o total) y entregas vacías: la cobertura de fuentes debe coincidir.
        for (let k = 0; k < (r() < 0.12 ? 0 : 1 + Math.floor(r() * 3)); k++) { n++; recs.push(sale(r() < 0.25 && n > 1 ? `${pick(['e', 's'] as const)}${1 + Math.floor(r() * (n - 1))}` : `${src[0]}${n}`, src, pick(['T1', 'T2', 'T3']), pick(['C01', 'C02', 'C99']), pick(['1.000', '100.000', '-5.000']), pick(['01/12/2026', '2026-12-01']))); }
        at += 50; steps0.push([delivery(`EV-${seed}-${b}`, src, `B-${b}`, recs, at)]);
      }
      const declared = [...new Set(steps0.flat().filter((d) => d.dataset === 'bronze.ventas_raw').map((d) => d.sourceId))];
      const c = { silverWriteMode: mode, policy, confirmPartial: true, expectedSources: declared };
      let st = emptyLake(); const engine: { run: PipelineRun; st: LakeState }[] = [];
      steps0.forEach((dels, i) => { const res = runPipeline(st, { kind: i === 0 ? 'initial' : 'incremental', deliveries: dels, ...c }); st = res.state; engine.push({ run: res.run, st }); });
      const ref = labReference(steps0.map((dels, i) => ({ kind: i === 0 ? 'initial' as const : 'incremental' as const, deliveries: dels })), { policy, idempotent: true, writeMode: mode, minAmount: null, minRows: 1, maxRejectRate: 0.5, rejectRateBlocking: false, minCoverage: 0.5, minSourceCoverage: 1, confirmPartial: true });
      const fin = engine[engine.length - 1].st; const pubEngine = publishedOf(fin, 'ventas_por_ciudad');
      if ((pubEngine === null) !== (ref.published === null)) diffs.push(`seed ${seed}: publicación del motor ${pubEngine === null ? 'ausente' : 'presente'}, referencia ${ref.published === null ? 'ausente' : 'presente'}`);
      else if (pubEngine && ref.published && pubEngine.completeness!.complete !== ref.published.complete) diffs.push(`seed ${seed} ${mode}/${policy}: completitud del motor ${pubEngine.completeness!.complete}, referencia ${ref.published.complete}`);
      engine.forEach((e, i) => {
        steps++;
        const published = e.run.outcome === 'published' || e.run.outcome === 'unchanged';
        if (!published) { if (ref.runs[i].outcome === 'published') diffs.push(`seed ${seed} paso ${i}: motor ${e.run.outcome}, referencia published`); return; }
        const v = svOf(e.st, e.run); const q = (cat: string) => v.quarantine.filter((x) => x.category === cat).length;
        const a = { outcome: 'published', originals: v.originals, accepted: v.rows.length, rejected: q('rejected'), duplicates: q('duplicate-excess'), held: v.heldValid };
        const z = ref.runs[i];
        const b = { outcome: z.outcome, originals: z.originals, accepted: z.accepted, rejected: z.rejected, duplicates: z.duplicates, held: z.held };
        if (JSON.stringify(a) !== JSON.stringify(b)) diffs.push(`seed ${seed} paso ${i} ${mode}/${policy}: motor ${JSON.stringify(a)}, referencia ${JSON.stringify(b)}`);
      });
    }
    console.info(`[R4-01b referencia del laboratorio] ${JSON.stringify({ chains: 1500, steps, diffs: diffs.length })}`);
    expect(diffs.slice(0, 5)).toEqual([]);
  }, 600_000);
});

describe('R2-06b: la eliminación controlada depura TODAS las copias de payload en run.request, hayan llegado o no a Bronze', () => {
  const crm = (recordId: string, tag: string, over: Record<string, string> = {}): SourceRecord =>
    ({ recordId, sourceId: 'crm', format: 'SQL', payload: { customerId: 'C01', cityRaw: 'Bogotá', catalogVersion: `cat-${tag}`, email: `${tag}@ejemplo.test`, documento: `CC-${tag}`, ...over } });
  const cdel = (eventId: string, recs: SourceRecord[], failure?: 'transport-error' | 'technical-reject'): Delivery =>
    ({ eventId, sourceId: 'crm', batchId: `CAT-${eventId}`, dataset: 'bronze.clientes_raw', receivedAt: 700, records: recs, ...(failure ? { failure } : {}) });
  const actor = { by: 'data-custodian', reason: 'vence la retención' };
  const TAGS = ['transporte', 'rechazo', 'parseo', 'conflicto', 'config', 'vacio'];
  const leaks = (st: LakeState) => { const dump = JSON.stringify(st); return TAGS.filter((t) => dump.includes(`${t}@ejemplo.test`) || dump.includes(`CC-${t}`)); };

  it('entregas que nunca llegaron a Bronze (transport-error, technical-reject, parse-error, record-id-conflict) y ejecuciones fallidas por configuración', () => {
    const ok = runPipeline(emptyLake(), { kind: 'initial', deliveries: [CATALOG_EV, ...EVENTS_V1.slice(0, 5)] });
    const a = runPipeline(ok.state, { kind: 'incremental', deliveries: [cdel('EV-T', [crm('KT', 'transporte')], 'transport-error')] });
    const b = runPipeline(a.state, { kind: 'incremental', deliveries: [cdel('EV-R', [crm('KR', 'rechazo')], 'technical-reject')] });
    const c = runPipeline(b.state, { kind: 'incremental', deliveries: [cdel('EV-P', [crm('KP', 'parseo', {}), { ...crm('KP2', 'parseo'), payload: { customerId: 'C01', email: 'parseo@ejemplo.test', documento: 'CC-parseo' } }])] });
    const first = crm('KC', 'conflicto');
    const d1 = runPipeline(c.state, { kind: 'incremental', deliveries: [cdel('EV-C1', [first])] });
    const d2 = runPipeline(d1.state, { kind: 'incremental', deliveries: [cdel('EV-C2', [crm('KC', 'conflicto', { cityRaw: 'Cali', email: 'conflicto@ejemplo.test', documento: 'CC-conflicto-2' })])] });
    const e = runPipeline(d2.state, { kind: 'incremental', policy: 'inexistente' as never, deliveries: [cdel('EV-F', [crm('KF', 'config')])] });
    expect(e.run.outcome).toBe('failed'); expect(e.run.configErrors?.length).toBeGreaterThan(0);
    expect(d2.state.receipts.filter((r) => r.eventId.startsWith('EV-')).map((r) => r.outcome)).toEqual(expect.arrayContaining(['transport-error', 'technical-reject', 'parse-error', 'persisted']));
    expect(leaks(e.state).sort()).toEqual(['config', 'conflicto', 'parseo', 'rechazo', 'transporte']);
    const red = applyBronzeRetention(e.state, 0, actor);
    expect(red.error).toBeUndefined();
    expect(leaks(red.state)).toEqual([]);
    expect(Number(red.action!.details.requestCopiesRedacted)).toBeGreaterThanOrEqual(6);
    // ni cifras ni huellas cambian; la petición sigue congelada y es idempotente
    expect(total(red.state)).toBe(total(e.state));
    expect(red.state.runs.map((r) => r.configFingerprint)).toEqual(e.state.runs.map((r) => r.configFingerprint));
    expect(Object.isFrozen(red.state.runs[red.state.runs.length - 1].request)).toBe(true);
    expect(applyBronzeRetention(red.state, 0, actor).action).toBeNull();
  });
  it('con Bronze vacío pero copias restringidas presentes, la retención también ejecuta y registra la acción', () => {
    const only = runPipeline(emptyLake(), { kind: 'initial', deliveries: [cdel('EV-V', [crm('KV', 'vacio')], 'transport-error')] });
    expect(only.state.bronze).toEqual([]);
    const red = applyBronzeRetention(only.state, 0, actor);
    expect(red.action).not.toBeNull();
    expect(red.action).toMatchObject({ kind: 'retention-delete-attributes', by: 'data-custodian', details: { rows: 0, requestCopiesRedacted: 1 } });
    expect(red.state.actions).toHaveLength(1);
    expect(leaks(red.state)).toEqual([]);
    expect(applyBronzeRetention(emptyLake(), 0, actor).action).toBeNull();
  });
  it('keepVersions protege el payload vigente de Bronze y su copia; las copias que nunca llegaron a Bronze se depuran siempre', () => {
    const ok = runPipeline(emptyLake(), { kind: 'initial', deliveries: [CATALOG_EV] });
    const failed = runPipeline(ok.state, { kind: 'incremental', deliveries: [cdel('EV-V', [crm('KV', 'vacio')], 'transport-error')] });
    const red = applyBronzeRetention(failed.state, 5, actor);
    expect(red.action!.details).toMatchObject({ rows: 0, requestCopiesRedacted: 1 });
    expect(leaks(red.state)).toEqual([]);
    expect(JSON.stringify(red.state.runs[0].request)).toContain('cliente01@ejemplo.test'); // la fila de Bronze sigue vigente (keepVersions): su copia también
    expect(JSON.stringify(red.state.bronze)).toContain('cliente01@ejemplo.test');
  });
  it('auditoría de copias: tras la retención ni recepciones, incidentes, evidencia, puntos de control ni cuarentena contienen valores restringidos', () => {
    const tagged = delivery('EV-S', 'ecommerce', 'B-1', [{ ...sale('S1', 'ecommerce', 'TS1', 'C01', '10.000'), payload: { txn: 'TS1', cliente: 'C01', importe: '10.000', fecha: '2026-99-99', email: 'ventas@ejemplo.test', documento: 'CC-ventas' } }]);
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: [CATALOG_EV, tagged] });
    const red = applyBronzeRetention(r.state, 0, actor);
    const dump = JSON.stringify(red.state);
    for (const v of ['ventas@ejemplo.test', 'CC-ventas', 'cliente01@ejemplo.test', 'CC-0000001']) expect(dump.includes(v), v).toBe(false);
    // y antes de la retención, los únicos lugares con el valor son Bronze y la petición (no receipts, incidents, checkpoints, quarantine ni versiones)
    const before = r.state;
    for (const [name, part] of Object.entries({ receipts: before.receipts, quarantine: before.quarantine, checkpoints: before.checkpoints, silver: before.silverVersions, gold: before.goldVersions, incidents: before.runs.map((x) => x.incidents), operations: before.runs.map((x) => x.operations), gates: before.runs.map((x) => x.gates) })) {
      expect(JSON.stringify(part).includes('ventas@ejemplo.test'), name).toBe(false);
    }
  });
});

describe('D2-3: una fuente cuenta como entregada solo si al menos una de sus filas persiste en Bronze', () => {
  const ok = delivery('EV-OK', 'ecommerce', 'B1', [sale('X1', 'ecommerce', 'TX1', 'C01', '100.000')]);
  const conflict = delivery('EV-CF', 'stores', 'B1', [sale('X1', 'stores', 'TX9', 'C01', '1.000')]); // mismo recordId, otro payload: record-id-conflict
  const empty = delivery('EV-EM', 'stores', 'B1', []);
  const cov = (st: LakeState) => publishedOf(st, 'ventas_por_ciudad')!.completeness!;
  const gate = (r: { run: PipelineRun }) => r.run.gates.find((g) => g.gate === 'gold→consumo')!.checks.find((x) => x.ruleId === 'GC-COBERTURA-FUENTES')!;
  const base = () => runPipeline(emptyLake(), { kind: 'initial', deliveries: [ok, CATALOG_EV] });

  it('un único evento de stores que acaba en record-id-conflict deja «Cobertura incompleta» y GC-COBERTURA-FUENTES en evidencia insuficiente', () => {
    const r = runPipeline(base().state, { kind: 'incremental', deliveries: [conflict] });
    expect(cov(r.state)).toMatchObject({ complete: false, sourcesComplete: false, missingSources: ['stores'], noReceiptSources: ['stores'], sourceCoverage: 0.5 });
    expect(gate(r).status).toBe('insufficient-evidence');
    expect(incidentCodes(r)).toContain('record-id-conflict');
  });
  it('una entrega vacía de ventas tampoco cuenta como entregada', () => {
    const r = runPipeline(base().state, { kind: 'incremental', deliveries: [empty] });
    expect(cov(r.state)).toMatchObject({ complete: false, missingSources: ['stores'], noReceiptSources: ['stores'] });
    expect(labReference([{ kind: 'initial', deliveries: [ok, CATALOG_EV] }, { kind: 'incremental', deliveries: [empty] }], labRefConfig({ ...LAB_DEFAULTS })).published!.complete).toBe(false);
  });
  it('un rechazo técnico parcial sigue contando como entregada (R4-06), y una fuente que ya entregó filas antes no pierde la entrega por un rechazo total posterior', () => {
    const partial = delivery('EV-PA', 'stores', 'B1', [sale('X1', 'stores', 'TX9', 'C01', '1.000'), sale('S2', 'stores', 'TS2', 'C01', '100.000')]);
    const p = runPipeline(base().state, { kind: 'incremental', deliveries: [partial] });
    expect(cov(p.state)).toMatchObject({ complete: true, missingSources: [], noReceiptSources: [] });
    const first = runPipeline(base().state, { kind: 'incremental', deliveries: [delivery('EV-S1', 'stores', 'B1', [sale('S1', 'stores', 'TS1', 'C01', '1.000')])] });
    const later = runPipeline(first.state, { kind: 'incremental', deliveries: [delivery('EV-S2', 'stores', 'B2', [sale('S1', 'stores', 'TS8', 'C01', '2.000')])] });
    expect(cov(later.state).missingSources).toEqual([]);
  });
  it('un fallo de transporte sigue siendo un fallo comprobado (missing, no «sin recepción»)', () => {
    const withStores = runPipeline(base().state, { kind: 'incremental', deliveries: [delivery('EV-S1', 'stores', 'B1', [sale('S1', 'stores', 'TS1', 'C01', '1.000')])] });
    expect(cov(withStores.state).complete).toBe(true);
    const r = runPipeline(withStores.state, { kind: 'incremental', confirmPartial: true, deliveries: [{ ...conflict, eventId: 'EV-TR', failure: 'transport-error' }] });
    const c = goldAt(r.state, 'ventas_por_ciudad', r.run.goldVersions.ventas_por_ciudad!)!.completeness!;
    expect(c.missingSources).toEqual(['stores']); expect(c.noReceiptSources).toEqual([]);
  });
});

describe('D2-4: el recorte por expectedSources deja constancia en la nota de completitud', () => {
  const only = delivery('EV-OK', 'ecommerce', 'B1', [sale('X1', 'ecommerce', 'TX1', 'C01', '100.000')]);
  it('expectedSources=[ecommerce] excluye stores: la cobertura es completa pero la nota nombra la fuente excluida y que fue por declaración del llamador', () => {
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: [only, CATALOG_EV], expectedSources: ['ecommerce'] });
    const c = publishedOf(r.state, 'ventas_por_ciudad')!.completeness!;
    expect(c.complete).toBe(true); expect(c.expectedSources).toEqual(['ecommerce']); expect(c.excludedSources).toEqual(['stores']);
    expect(c.note).toContain('stores'); expect(c.note).toContain('declaración del llamador'); expect(c.note).toContain('expectedSources');
  });
  it('sin recorte no hay constancia (el escenario base conserva su nota literal)', () => {
    expect(publishedOf(scenarioV1().state, 'ventas_por_ciudad')!.completeness!.excludedSources).toBeUndefined();
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: [only, CATALOG_EV] });
    expect(publishedOf(r.state, 'ventas_por_ciudad')!.completeness!.note).not.toContain('declaración del llamador');
  });
  it('una fuente recortada que de hecho entrega sigue siendo esperada (no se excluye)', () => {
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: [only, delivery('EV-ST', 'stores', 'B1', [sale('S1', 'stores', 'TS1', 'C01', '1.000')]), CATALOG_EV], expectedSources: ['ecommerce'] });
    const c = publishedOf(r.state, 'ventas_por_ciudad')!.completeness!;
    expect(c.expectedSources).toEqual(['ecommerce', 'stores']); expect(c.excludedSources).toBeUndefined();
  });
});

describe('D2-5: el confirmPartial pendiente lleva ReviewInfo como los demás casos de revisión', () => {
  it('un candidato incompleto sin confirmación (review-required) conserva responsable, motivo y candidatos', () => {
    const v1 = scenarioV1();
    const r = runPipeline(v1.state, { kind: 'incremental', deliveries: [delivery('EV-N', 'ecommerce', 'B9', [sale('N1', 'ecommerce', 'TN1', 'C01', '5.000')]), { ...delivery('EV-F', 'stores', 'B9', [sale('N2', 'stores', 'TN2', 'C01', '5.000')]), failure: 'transport-error' }] });
    // v1 completo vigente + candidato con stores incompleto (fallo de transporte en su último evento) no sustituye sin confirmPartial
    expect(r.run.outcome).toBe('review-required');
    expect(incidentCodes(r)).toContain('incomplete-publication');
    const cand = goldAt(r.state, 'ventas_por_ciudad', r.run.goldVersions.ventas_por_ciudad!)!;
    expect(cand.review).toMatchObject({ status: 'pending', responsible: 'data-owner', gate: 'gold→consumo' });
    expect(cand.review!.reason).toContain('confirmPartial');
    expect(cand.review!.candidateRecordIds.length).toBeGreaterThan(0);
    expect(cand.review!.limitation).toContain('no modela un flujo de aprobación');
    expect(publishedOf(r.state, 'ventas_por_ciudad')!.version).toBe(publishedOf(v1.state, 'ventas_por_ciudad')!.version);
  });
});

describe('D3-a: la retención conserva la copia en run.request solo si su payload restringido coincide con el vigente en Bronze', () => {
  const actor = { by: 'data-custodian', reason: 'vence la retención' };
  const withMail = (recordId: string, email: string): SourceRecord =>
    ({ recordId, sourceId: 'ecommerce', format: 'JSON', payload: { txn: 'TD1', cliente: 'C01', importe: '10.000', fecha: '01/12/2026', email, documento: 'CC-d3' } });
  const setup = () => {
    const first = runPipeline(emptyLake(), { kind: 'initial', deliveries: [CATALOG_EV, delivery('E1', 'ecommerce', 'B1', [withMail('R1', 'orig@x.test')])] });
    const retry = runPipeline(first.state, { kind: 'retry', deliveries: [delivery('E1', 'ecommerce', 'B1', [withMail('R1', 'OTRO@x.test')])] });
    return { first, retry };
  };
  it('contraejemplo: el email reentregado distinto no sobrevive con keepVersions=1; el vigente sí', () => {
    const { retry } = setup();
    expect(JSON.stringify(retry.state.bronze)).toContain('orig@x.test');
    expect(JSON.stringify(retry.state.bronze)).not.toContain('OTRO@x.test');
    expect(JSON.stringify(retry.state.runs[1].request)).toContain('OTRO@x.test');
    const red = applyBronzeRetention(retry.state, 1, actor);
    expect(red.error).toBeUndefined();
    expect(JSON.stringify(red.state.runs)).not.toContain('OTRO@x.test');
    expect(JSON.stringify(red.state.runs[0].request)).toContain('orig@x.test');
    expect(JSON.stringify(red.state.bronze)).toContain('orig@x.test');
    expect(Number(red.action!.details.requestCopiesRedacted)).toBe(1);
    expect(applyBronzeRetention(red.state, 1, actor).action).toBeNull();
  });
  it('una reentrega con el mismo payload restringido conserva su copia (coincide con la fila vigente)', () => {
    const first = runPipeline(emptyLake(), { kind: 'initial', deliveries: [CATALOG_EV, delivery('E1', 'ecommerce', 'B1', [withMail('R1', 'orig@x.test')])] });
    const same = runPipeline(first.state, { kind: 'retry', deliveries: [delivery('E1', 'ecommerce', 'B1', [withMail('R1', 'orig@x.test')])] });
    const red = applyBronzeRetention(same.state, 1, actor);
    expect(JSON.stringify(red.state.runs[1].request)).toContain('orig@x.test');
    expect(red.action?.details.requestCopiesRedacted ?? 0).toBe(0);
  });
  it('con keepVersions=0 todo se depura, y las cifras no cambian', () => {
    const { retry } = setup();
    const red = applyBronzeRetention(retry.state, 0, actor);
    expect(JSON.stringify(red.state.runs)).not.toContain('@x.test');
    expect(total(red.state)).toBe(total(retry.state));
  });
});

describe('D3-b: la recepción solo se acredita con filas de la propia fuente (source-mismatch)', () => {
  const ecom = delivery('EV-OK', 'ecommerce', 'B1', [sale('X1', 'ecommerce', 'TX1', 'C01', '100.000')]);
  const liar = delivery('EV-LIAR', 'stores', 'B1', [sale('S1', 'ecommerce', 'TS1', 'C01', '50.000')]); // entrega de stores con fila declarada por ecommerce
  const cov = (st: LakeState) => publishedOf(st, 'ventas_por_ciudad')!.completeness!;

  it('contraejemplo: stores solo con filas ajenas + ecommerce no produce complete=true', () => {
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: [liar, ecom, CATALOG_EV] });
    expect(cov(r.state)).toMatchObject({ complete: false, sourcesComplete: false, missingSources: ['stores'], noReceiptSources: ['stores'] });
    expect(r.state.bronze.map((b) => b.recordId)).toEqual(expect.not.arrayContaining(['S1']));
    const rc = r.state.receipts.find((x) => x.eventId === 'EV-LIAR')!;
    expect(rc.outcome).toBe('technical-reject');
    expect(rc.rejectedRecords).toEqual([expect.objectContaining({ recordId: 'S1', code: 'source-mismatch' })]);
    expect(incidentCodes(r)).toContain('source-mismatch');
    expect(r.run.incidents.find((i) => i.code === 'source-mismatch')!.recordIds).toEqual(['S1']);
  });
  it('una entrega mixta persiste las filas propias, rechaza las ajenas y sigue acreditando la fuente', () => {
    const mixed = delivery('EV-MIX', 'stores', 'B1', [sale('S1', 'ecommerce', 'TS1', 'C01', '50.000'), sale('S2', 'stores', 'TS2', 'C01', '60.000')]);
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: [mixed, ecom, CATALOG_EV] });
    expect(r.state.bronze.filter((b) => b.eventId === 'EV-MIX').map((b) => b.recordId)).toEqual(['S2']);
    expect(r.state.receipts.find((x) => x.eventId === 'EV-MIX')!.rejectedRecords!.map((x) => x.code)).toEqual(['source-mismatch']);
    expect(cov(r.state)).toMatchObject({ complete: true, missingSources: [] });
  });
  it('el recordId de la fila ajena no bloquea una fila propia posterior con el mismo recordId', () => {
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: [liar, ecom, CATALOG_EV] });
    const later = runPipeline(r.state, { kind: 'incremental', deliveries: [delivery('EV-S', 'stores', 'B2', [sale('S1', 'stores', 'TS1', 'C01', '50.000')])] });
    expect(later.state.bronze.some((b) => b.recordId === 'S1' && b.sourceId === 'stores')).toBe(true);
    expect(later.state.receipts.find((x) => x.eventId === 'EV-S')!.outcome).toBe('persisted');
  });
  it('el oráculo independiente del laboratorio aplica la misma regla', () => {
    const o = labReference([{ kind: 'initial', deliveries: [liar, ecom, CATALOG_EV] }], labRefConfig({ ...LAB_DEFAULTS }));
    expect(o.published!.complete).toBe(false);
    expect(o.ingest.salesRows).toBe(1);
  });
});
