import { describe, expect, it } from 'vitest';
import { lakeMetrics, runMetrics } from '../src/simulations/medallion/domain/metrics';
import { canonicalJson, hashText } from '../src/simulations/medallion/domain/safe';
import type { PipelineRun, RunRequest } from '../src/simulations/medallion/domain/types';
import { cityRowsOf } from '../src/simulations/medallion/domain/gold';
import { emptyLake, salesRows } from '../src/simulations/medallion/domain/ingest';
import { runPipeline } from '../src/simulations/medallion/domain/pipeline';
import { reference } from '../src/simulations/medallion/domain/reference';
import type { OracleInput } from '../src/simulations/medallion/domain/reference';
import { RULES_V1 } from '../src/simulations/medallion/domain/rules';
import { CONTRACTS_V1 } from '../src/simulations/medallion/domain/contracts';
import {
  CATALOG_V1_RECORDS, CATALOG_V2_RECORDS, COR_001_RECORD, EVENTS_V1, EVENT_CAT_V2, EVENT_COR_001, EVENT_R09, SALES_V1, SALE_R09,
} from '../src/simulations/medallion/domain/scenario';
import { GRANT_GR_001, redelivery, scenarioException, scenarioV1, scenarioV2, scenarioV3, scenarioV3Retry } from '../src/simulations/medallion/domain/scenarios';
import { conservation } from '../src/simulations/medallion/domain/silver';
import { applyRetention, goldAt, publishedOf, silverAt } from '../src/simulations/medallion/domain/versions';
import type { Delivery, ExceptionGrant, LakeState, PromotionPolicy, SourceRecord } from '../src/simulations/medallion/domain/types';

const POLICIES: PromotionPolicy[] = ['reject-affected', 'allow-warnings', 'block-all', 'require-review', 'authorized-exception'];
const snap = (x: unknown) => JSON.stringify(x);
const grant = (o: Partial<ExceptionGrant> & { ruleId: string }): ExceptionGrant => ({ grantId: `G-${Math.random().toString(36).slice(2, 8)}`, gate: 'bronze→silver', authorizedBy: 'steward', reason: 'prueba', ...o }) as ExceptionGrant;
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
function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const pick = <T,>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

describe('PARTE 1b: motor vs oráculo (fuzz con concesiones)', () => {
  const RULES = ['R-OBLIGATORIOS', 'R-IMPORTE-FORMATO', 'R-IMPORTE-NO-NEGATIVO', 'R-FECHA-ESTRICTA', 'R-CIUDAD-NORMALIZADA', 'R-REFERENCIAL-CLIENTE', 'R-DEDUP-TXN', 'BS-CATALOGO'];
  const compare = (sales: SourceRecord[], catalog: SourceRecord[], policy: PromotionPolicy, gr: { ruleId: string; recordId?: string }[], label: string) => {
    const dels: Delivery[] = [{ eventId: 'E1', sourceId: 'ecommerce', batchId: 'b', dataset: 'bronze.ventas_raw', receivedAt: 1, records: sales }];
    if (catalog.length) dels.push({ eventId: 'E2', sourceId: 'crm', batchId: 'c', dataset: 'bronze.clientes_raw', receivedAt: 2, records: catalog });
    const grants = gr.map((g, i) => ({ grantId: `G${i}`, gate: 'bronze→silver', authorizedBy: 'x', reason: 'y', ...g }));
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
      const evil = JSON.parse('[{"grantId":"G","gate":"bronze→silver","ruleId":"R-FECHA-ESTRICTA","recordId":"R06","authorizedBy":"a","reason":"r","__proto__":{"recordId":"R05"},"constructor":{"prototype":{"polluted":1}}}]');
      const o = tryRun({ exceptions: evil, policy: 'authorized-exception' });
      expect(o.thrown).toBeUndefined();
      expect(({} as any).polluted).toBeUndefined();
      expect(accepted(o.r!.state, o.r!.run)).not.toContain('R05');
      const inh = Object.create({ grantId: 'H', gate: 'bronze→silver', ruleId: 'R-FECHA-ESTRICTA', recordId: 'R06', authorizedBy: 'a', reason: 'r' });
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
      const o2 = tryRun({ exceptions: [{ grantId: big, gate: 'bronze→silver', ruleId: 'R-FECHA-ESTRICTA', recordId: 'R06', authorizedBy: big, reason: big }], policy: 'authorized-exception' });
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
    expect(Object.keys(a.run.configParts!).sort()).toEqual(['bronze', 'catalog', 'contracts', 'corrections', 'grants', 'policy', 'rules', 'writeMode']);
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
    it('catálogo literal «∅» vs sin catálogo comparten la parte `catalog` de la huella (informativo)', () => {
      const cat = { ...EVENTS_V1[5], records: EVENTS_V1[5].records.map((r) => ({ ...r, payload: { ...r.payload, catalogVersion: '∅' } })) };
      const f = failedWith({}, emptyLake(), [...EVENTS_V1.slice(0, 5), cat]);
      expect(f.run.configParts!.catalog).toBe('∅');
      console.log('[∅] parts.catalog =', f.run.configParts!.catalog, '(no explotable: el catálogo solo crece)');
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
      const g = { grantId: 'G', gate: 'silver→gold', ruleId: 'SG-FILAS', authorizedBy: 'a', reason: 'r' };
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
