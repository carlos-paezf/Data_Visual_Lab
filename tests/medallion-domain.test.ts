import { describe, expect, it } from 'vitest';
import { CONTRACTS_V1, GOLD_CITY_SCHEMA, SILVER_SCHEMA, contractFor, validateRows } from '../src/simulations/medallion/domain/contracts';
import { cityRowsOf } from '../src/simulations/medallion/domain/gold';
import { emptyLake, salesRows } from '../src/simulations/medallion/domain/ingest';
import { buildLineage, contributorsOf, impactOf, nodeId } from '../src/simulations/medallion/domain/lineage';
import { runMetrics } from '../src/simulations/medallion/domain/metrics';
import { runPipeline } from '../src/simulations/medallion/domain/pipeline';
import { RULES_V1, validateRuleSet } from '../src/simulations/medallion/domain/rules';
import {
  CATALOG_V1_RECORDS, CATALOG_V2_RECORDS, COR_001, EVENTS_V1, EVENT_COR_001, EVENT_R09, EXPECTED, SALES_V1, SALE_R09,
} from '../src/simulations/medallion/domain/scenario';
import {
  scenarioException, scenarioNonIdempotent, scenarioOnlyAppendUnprotected, scenarioOnlyIngestUnprotected, scenarioPublishFailure, scenarioPublishRecovery, scenarioStrict, scenarioV1, scenarioV2, scenarioV3, scenarioV3Retry,
} from '../src/simulations/medallion/domain/scenarios';
import { conservation } from '../src/simulations/medallion/domain/silver';
import { catalogAt, goldAt, publishedOf, silverAt } from '../src/simulations/medallion/domain/versions';
import type { LakeState, ProductVersion } from '../src/simulations/medallion/domain/types';

const city = (pv: ProductVersion) => Object.fromEntries(cityRowsOf(pv).map((r) => [r.city, [r.transactions, r.total]]));
const ids = (xs: readonly { recordId: string }[]) => xs.map((x) => x.recordId).sort();
const cityProduct = (s: LakeState, v: number) => goldAt(s, 'ventas_por_ciudad', v)!;
const v1 = scenarioV1(); const v2 = scenarioV2(); const v3 = scenarioV3(); const retry = scenarioV3Retry();

describe('v1: escenario base (1–7)', () => {
  const silver = silverAt(v1.state, 1)!;
  const gold = publishedOf(v1.state, 'ventas_por_ciudad')!;

  it('1: Bronze conserva los 8 originales de ventas; el catálogo se cuenta aparte', () => {
    expect(salesRows(v1.state)).toHaveLength(8);
    expect(v1.state.bronze.filter((b) => b.dataset === 'bronze.clientes_raw')).toHaveLength(3);
    expect(salesRows(v1.state).map((r) => r.payload.importe)).toEqual(SALES_V1.map((r) => r.payload.importe));
    expect(v1.run.outcome).toBe('published');
  });
  it('2–4: Silver 4 válidas, 3 rechazadas, 1 duplicado excedente; conservación 8 = 4 + 3 + 1', () => {
    expect(silver.rows.map((r) => r.recordId).sort()).toEqual(['R01', 'R02', 'R04', 'R08']);
    expect(silver.rows.map((r) => r.txnId).sort()).toEqual(['T001', 'T002', 'T003', 'T007']);
    expect(silver.quarantine.filter((q) => q.category === 'rejected').map((q) => q.recordId).sort()).toEqual(['R05', 'R06', 'R07']);
    expect(silver.quarantine.filter((q) => q.category === 'duplicate-excess').map((q) => q.recordId)).toEqual(['R03']);
    expect(conservation(silver)).toMatchObject({ originals: 8, accepted: 4, rejected: 3, duplicates: 1, ok: true });
    const byRule = Object.fromEntries(silver.quarantine.map((q) => [q.recordId, q.ruleId]));
    expect(byRule).toMatchObject({ R05: 'R-IMPORTE-NO-NEGATIVO', R06: 'R-FECHA-ESTRICTA', R07: 'R-REFERENCIAL-CLIENTE', R03: 'R-DEDUP-TXN' });
    expect(silver.quarantine.find((q) => q.recordId === 'R03')!.duplicateOf).toBe('R02');
  });
  it('5–7: Gold 280.000, promedio 70.000, tres filas de ciudad y resumen separado', () => {
    expect(city(gold)).toEqual(EXPECTED.v1.byCity);
    expect(gold.summary).toEqual({ transactions: 4, total: 280_000, average: 70_000 });
    expect(gold.rows).toHaveLength(3);
    expect(gold.rows.every((r) => r.kind === 'city')).toBe(true);
    expect(gold.indicators.map((i) => [i.id, i.value])).toEqual([['transacciones', 4], ['total', 280_000], ['promedio', 70_000]]);
    for (const r of cityRowsOf(gold)) expect(r.contributingRecordIds.length).toBe(r.transactions);
    const detail = publishedOf(v1.state, 'ventas_detalle')!;
    expect(detail.rows).toHaveLength(4);
    expect(detail.summary).toBeNull();
  });
  it('la ciudad se normaliza con tildes preservadas y se guarda el valor de origen', () => {
    expect(Object.fromEntries(silver.rows.map((r) => [r.recordId, [r.city, r.cityRaw]]))).toMatchObject({ R01: ['Bogotá', ' bogotá '], R02: ['Medellín', 'MEDELLÍN'], R08: ['Cali', 'Cali'] });
  });
});

describe('8: contratos validan esquemas', () => {
  it('Silver y Gold del motor cumplen los esquemas de los contratos; un valor inválido se detecta', () => {
    expect(validateRows(SILVER_SCHEMA, silverAt(v3.state, 3)!.rows)).toEqual([]);
    expect(validateRows(GOLD_CITY_SCHEMA, cityRowsOf(publishedOf(v3.state, 'ventas_por_ciudad')!))).toEqual([]);
    expect(validateRows(GOLD_CITY_SCHEMA, [{ city: 'Cali', transactions: 1.5, total: 10 }, { city: 'X', total: 1 }]).map((v) => `${v.index}:${v.field}`)).toEqual(['0:transactions', '1:transactions']);
    expect(validateRows(SILVER_SCHEMA, [{ ...silverAt(v1.state, 1)!.rows[0], saleDate: '2026-02-30' }]).map((v) => v.field)).toEqual(['saleDate']);
    expect(CONTRACTS_V1.map((c) => c.gate)).toEqual(['ingest→bronze', 'bronze→silver', 'silver→gold', 'gold→consumo']);
    for (const c of CONTRACTS_V1) expect(Object.isFrozen(c)).toBe(true);
  });
  it('la ingestión rechaza (parse-error) una carga sin los campos del esquema y no persiste nada', () => {
    const bad = { ...EVENTS_V1[0], eventId: 'EV-X', records: [{ ...SALES_V1[0], payload: { txn: 'T9' } }] };
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: [bad] });
    expect(r.state.receipts[0].outcome).toBe('parse-error');
    expect(r.state.bronze).toHaveLength(0);
  });
});

describe('9–11: gates y políticas', () => {
  it('9: una condición bloqueante incumplida impide publicar (block-all en v1: blocked, indicadores null, no 0)', () => {
    const s = scenarioStrict();
    expect(s.run.outcome).toBe('blocked');
    expect(s.state.published.ventas_por_ciudad).toBeNull();
    const g = cityProduct(s.state, 1);
    expect(g.publication).toBe('blocked');
    expect(g.rows).toEqual([]);
    expect(g.summary).toBeNull();
    for (const i of g.indicators) { expect(i.value).toBeNull(); expect(i.reason).toBeTruthy(); }
    expect(s.run.gates[0]).toMatchObject({ decision: 'blocked', promoted: [] });
    expect(s.run.gates[0].reasons.join(' ')).toContain('R07');
  });
  it('9b: sin catálogo, la condición bloqueante de evidencia bloquea; con require-review pide revisión', () => {
    const noCatalog = { kind: 'initial' as const, deliveries: EVENTS_V1.filter((d) => d.dataset === 'bronze.ventas_raw') };
    expect(runPipeline(emptyLake(), noCatalog).run.outcome).toBe('blocked');
    expect(runPipeline(emptyLake(), { ...noCatalog, policy: 'require-review' }).run.outcome).toBe('review-required');
  });
  it('10: la ausencia de evidencia no equivale a cumplimiento', () => {
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1.filter((d) => d.dataset === 'bronze.ventas_raw') });
    const sv = silverAt(r.state, 1)!;
    const ref = sv.checks.filter((c) => c.ruleId === 'R-REFERENCIAL-CLIENTE' && c.recordId);
    expect(ref).toHaveLength(7);
    expect(ref.every((c) => c.status === 'insufficient-evidence')).toBe(true);
    const cat = sv.checks.find((c) => c.ruleId === 'BS-CATALOGO')!;
    expect(cat.status).toBe('insufficient-evidence');
    expect(sv.gate.decision).toBe('blocked');
    expect(sv.rows).toEqual([]);
    expect(r.state.published.ventas_por_ciudad).toBeNull();
  });
  it('11: la política parcial conserva las incidencias en cuarentena con historial', () => {
    const g = v1.run.gates[0];
    expect(g).toMatchObject({ decision: 'partial', policy: 'reject-affected' });
    expect([...g.held].sort()).toEqual(['R05', 'R06', 'R07']);
    expect([...g.promoted].sort()).toEqual(['R01', 'R02', 'R04', 'R08']);
    expect(v1.state.quarantine.filter((q) => q.status === 'open')).toHaveLength(4);
    expect(v1.state.quarantine.every((q) => q.history.length >= 1 && q.owner === 'steward-ventas')).toBe(true);
  });
  it('allow-warnings: los avisos pasan y quedan registrados; reject-affected los excluye', () => {
    const rules = { ...RULES_V1, rules: [...RULES_V1.rules, { id: 'R-ATIPICO', version: '1', kind: 'amount-range', severity: 'warning', field: 'importe', params: { max: 60_000 } }] };
    const strict = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, rules, policy: 'reject-affected' });
    const lenient = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, rules, policy: 'allow-warnings' });
    expect(ids(silverAt(strict.state, 1)!.rows)).toEqual(['R02', 'R08']);
    expect(ids(silverAt(lenient.state, 1)!.rows)).toEqual(['R01', 'R02', 'R04', 'R08']);
    expect(lenient.run.gates[0].reasons.join(' ')).toContain('promovido con aviso');
  });
});

describe('12–13: inmutabilidad y trazabilidad de correcciones', () => {
  it('12: los originales están congelados y no cambian tras ninguna ejecución', () => {
    const before = structuredClone([SALES_V1, SALE_R09, COR_001, CATALOG_V1_RECORDS, CATALOG_V2_RECORDS, EVENTS_V1, EVENT_COR_001, EVENT_R09]);
    scenarioNonIdempotent(); scenarioPublishRecovery(); scenarioStrict();
    expect(structuredClone([SALES_V1, SALE_R09, COR_001, CATALOG_V1_RECORDS, CATALOG_V2_RECORDS, EVENTS_V1, EVENT_COR_001, EVENT_R09])).toEqual(before);
    for (const r of SALES_V1) { expect(Object.isFrozen(r)).toBe(true); expect(Object.isFrozen(r.payload)).toBe(true); }
    expect(() => { (SALES_V1[5].payload as Record<string, string>).fecha = '30/11/2026'; }).toThrow();
    for (const b of retry.state.bronze) { expect(Object.isFrozen(b)).toBe(true); expect(Object.isFrozen(b.payload)).toBe(true); }
    expect(salesRows(retry.state).find((b) => b.recordId === 'R06')!.payload).toEqual({ txn: 'T005', cliente: 'C03', importe: '40.000', fecha: '31/11/2026' });
  });
  it('13: la corrección de R06 se vincula, no reescribe Bronze, y el incumplimiento original se conserva con historial', () => {
    const sv2 = silverAt(v2.state, 2)!;
    const r06 = sv2.rows.find((r) => r.recordId === 'R06')!;
    expect(r06).toMatchObject({ saleDate: '2026-11-30', correctionIds: ['COR-001'], amountCop: 40_000, city: 'Cali' });
    expect(salesRows(v2.state).find((b) => b.recordId === 'R06')!.payload.fecha).toBe('31/11/2026');
    expect(v2.state.corrections).toEqual([{ ...COR_001 }]);
    const op = v2.run.operations.find((o) => o.kind === 'apply-correction')!;
    expect(op.evidence).toContain('no se modifica');
    // el fallo original sigue en Silver@1 y en el libro de cuarentena (cerrado con historial)
    expect(silverAt(v2.state, 1)!.checks.find((c) => c.recordId === 'R06' && c.ruleId === 'R-FECHA-ESTRICTA')!.status).toBe('fail');
    const q = v2.state.quarantine.find((e) => e.entryId === 'Q-R06-R-FECHA-ESTRICTA')!;
    expect(q.status).toBe('resolved');
    expect(q.history.map((h) => h.event)).toEqual(['abierto', 'resuelto']);
    expect(q.history[1].note).toContain('COR-001');
  });
});

describe('14–19, 21: versiones v2, v3 y reintento', () => {
  it('14: el catálogo v2 incorpora C99 → Barranquilla y cat-v1 queda intacto', () => {
    expect(catalogAt(v2.state, 'cat-v2')!.rows.find((r) => r.customerId === 'C99')!.cityRaw).toBe('Barranquilla');
    expect(catalogAt(v2.state, 'cat-v1')!.rows.some((r) => r.customerId === 'C99')).toBe(false);
  });
  it('15–16: v2 tiene 6 válidas, R05 rechazada, R03 duplicado; total 400.000', () => {
    const sv = silverAt(v2.state, 2)!;
    expect(ids(sv.rows)).toEqual(['R01', 'R02', 'R04', 'R06', 'R07', 'R08']);
    expect(sv.quarantine.map((q) => [q.recordId, q.category]).sort()).toEqual([['R03', 'duplicate-excess'], ['R05', 'rejected']]);
    expect(conservation(sv)).toMatchObject({ originals: 8, accepted: 6, rejected: 1, duplicates: 1, ok: true });
    const g = publishedOf(v2.state, 'ventas_por_ciudad')!;
    expect(g.version).toBe(2);
    expect(city(g)).toEqual(EXPECTED.v2.byCity);
    expect(g.summary!.total).toBe(400_000);
  });
  it('17: @1 sigue consultable con 280.000 y su manifiesto intacto', () => {
    const before = cityProduct(v1.state, 1);
    const after = cityProduct(v3.state, 1);
    expect(after.summary!.total).toBe(280_000);
    expect(after.manifest).toEqual(before.manifest);
    expect(after.rows).toEqual(before.rows);
    expect(after.publication).toBe('superseded');
    expect(cityProduct(v3.state, 2).publication).toBe('superseded');
    expect(cityProduct(v3.state, 3).publication).toBe('published');
  });
  it('18: v3 incremental deja 7 válidas y 420.000 (Bogotá 195.000)', () => {
    const g = publishedOf(v3.state, 'ventas_por_ciudad')!;
    expect(g.version).toBe(3);
    expect(silverAt(v3.state, 3)!.rows).toHaveLength(7);
    expect(g.summary).toEqual({ transactions: 7, total: 420_000, average: 60_000 });
    expect(city(g).Bogotá).toEqual([3, 195_000]);
    expect(v3.run.kind).toBe('incremental');
  });
  it('19: el reintento de EV-0009 conserva 420.000 y el registro de recepciones guarda los dos intentos', () => {
    expect(retry.run.outcome).toBe('unchanged');
    expect(retry.state.goldVersions.filter((g) => g.productId === 'ventas_por_ciudad')).toHaveLength(3);
    expect(retry.state.published.ventas_por_ciudad).toBe(3);
    expect(publishedOf(retry.state, 'ventas_por_ciudad')!.summary!.total).toBe(420_000);
    const r = retry.state.receipts.filter((e) => e.eventId === 'EV-0009');
    expect(r.map((e) => [e.attempt, e.outcome])).toEqual([[1, 'persisted'], [2, 'duplicate-delivery']]);
    expect(salesRows(retry.state)).toHaveLength(9);
  });
  it('variante no idempotente: ambas protecciones rotas → 440.000; con una sola → 420.000', () => {
    const bad = scenarioNonIdempotent();
    expect(bad.run.outcome).toBe('published');
    expect(publishedOf(bad.state, 'ventas_por_ciudad')!.summary!.total).toBe(440_000);
    expect(city(publishedOf(bad.state, 'ventas_por_ciudad')!).Bogotá).toEqual([4, 215_000]);
    expect(salesRows(bad.state)).toHaveLength(10);
    for (const ok of [scenarioOnlyIngestUnprotected(), scenarioOnlyAppendUnprotected()]) expect(publishedOf(ok.state, 'ventas_por_ciudad')!.summary!.total).toBe(420_000);
    expect(conservation(silverAt(bad.state, bad.run.silverVersion!)!).ok).toBe(true);
  });
  it('21: los snapshots conservan sus dependencias en el manifiesto', () => {
    const m1 = cityProduct(v3.state, 1).manifest; const m2 = cityProduct(v3.state, 2).manifest; const m3 = cityProduct(v3.state, 3).manifest;
    expect(m1).toMatchObject({ productVersion: 1, silverVersion: 1, bronzeVersion: 1, catalogVersion: 'cat-v1', rulesVersion: 'rules-v1', runId: 'RUN-001' });
    expect(m2).toMatchObject({ productVersion: 2, silverVersion: 2, bronzeVersion: 2, catalogVersion: 'cat-v2', runId: 'RUN-002' });
    expect(m3).toMatchObject({ productVersion: 3, silverVersion: 3, bronzeVersion: 3, catalogVersion: 'cat-v2' });
    expect([...m1.contributingRecordIds].sort()).toEqual(['R01', 'R02', 'R04', 'R08']);
    expect(Object.keys(m1.contractVersions).sort()).toEqual(CONTRACTS_V1.map((c) => c.id).sort());
    for (const m of [m1, m2, m3]) expect(m.publishedAt).not.toBeNull();
    // Bronze append-only: cada versión es subconjunto de la siguiente (inv. 4)
    const b = v3.state.bronzeVersions.map((v) => v3.state.bronze.slice(0, v.rowCount).map((r) => r.rowId));
    for (let i = 0; i + 1 < b.length; i++) expect(b[i + 1].slice(0, b[i].length)).toEqual(b[i]);
    expect(b.map((x) => x.length)).toEqual([11, 16, 17]);
  });
});

describe('22: el linaje reconstruye los indicadores', () => {
  const g = buildLineage(v3.state);
  const bronzeIds = (nid: string) => contributorsOf(g, nid).filter((n) => n.kind === 'bronze-record').map((n) => n.label.split(' ')[0]).sort();
  it('Bogotá@1 → R01 y R04; la suma de los contribuyentes coincide con cada indicador', () => {
    expect(bronzeIds(nodeId.goldCity('ventas_por_ciudad', 1, 'Bogotá'))).toEqual(['R01', 'R04']);
    for (const version of [1, 2, 3]) {
      const pv = cityProduct(v3.state, version);
      const sv = silverAt(v3.state, pv.manifest.silverVersion)!;
      const total = contributorsOf(g, nodeId.indicator('ventas_por_ciudad', version, 'total')).filter((n) => n.kind === 'silver-row')
        .reduce((t, n) => t + sv.rows.find((r) => n.id === nodeId.silver(sv.version, r.silverRowId))!.amountCop, 0);
      expect(total).toBe(pv.summary!.total);
      const rows = cityRowsOf(pv);
      expect(rows.reduce((t, r) => t + r.total, 0)).toBe(pv.summary!.total);
      expect(new Set(rows.flatMap((r) => r.contributingRecordIds))).toEqual(new Set(sv.rows.map((r) => r.recordId)));
    }
  });
  it('contributorsOf incluye reglas, catálogo y ejecución; impactOf propaga hacia Gold y los indicadores', () => {
    const kinds = new Set(contributorsOf(g, nodeId.goldCity('ventas_por_ciudad', 2, 'Cali')).map((n) => n.kind));
    expect([...kinds].sort()).toEqual(['bronze-record', 'rule', 'run', 'silver-row', 'transformation', 'version']);
    const r01 = nodeId.bronze(salesRows(v3.state).find((b) => b.recordId === 'R01')!.rowId);
    const impact = impactOf(g, r01).map((n) => n.id);
    for (const v of [1, 2, 3]) { expect(impact).toContain(nodeId.goldCity('ventas_por_ciudad', v, 'Bogotá')); expect(impact).toContain(nodeId.indicator('ventas_por_ciudad', v, 'total')); }
    const r06 = nodeId.bronze(salesRows(v3.state).find((b) => b.recordId === 'R06')!.rowId);
    const i06 = impactOf(g, r06).map((n) => n.id);
    expect(i06).toContain(nodeId.goldCity('ventas_por_ciudad', 2, 'Cali'));
    expect(i06.some((i) => i.startsWith('gold:ventas_por_ciudad@1:'))).toBe(false);
  });
  it('relaciones 1:1, 1:N y N:1 con aristas confirmadas', () => {
    const card = (relation: string) => new Set(g.edges.filter((e) => e.relation === relation).map((e) => e.cardinality));
    expect(card('derived-from').has('1:1')).toBe(true);
    expect(card('aggregated-into')).toEqual(new Set(['N:1']));
    expect(card('validated-by')).toEqual(new Set(['1:N']));
    expect(g.edges.every((e) => e.confirmed)).toBe(true);
    expect(g.edges.some((e) => e.relation === 'duplicate-of')).toBe(true);
  });
});

describe('23–25: fallos, checkpoints y excepciones', () => {
  const f = scenarioPublishFailure();
  it('23: un fallo de publicación deja la publicación vigente intacta y la ejecución failed', () => {
    expect(f.run.outcome).toBe('failed');
    expect(f.run.incidents.map((i) => i.code)).toContain('publish-failure');
    expect(f.state.published.ventas_por_ciudad).toBe(1);
    expect(goldAt(f.state, 'ventas_por_ciudad', 1)).toEqual(goldAt(f.before, 'ventas_por_ciudad', 1));
    expect(publishedOf(f.state, 'ventas_por_ciudad')!.summary!.total).toBe(280_000);
    const failed = cityProduct(f.state, 2);
    expect(failed.publication).toBe('failed');
    expect(failed.indicators.every((i) => i.value === null && i.reason)).toBe(true);
    expect(f.state.runs).toHaveLength(2);
  });
  it('24: los checkpoints son coherentes y un reintento reanuda desde el último válido', () => {
    const layers = ['bronze', 'silver', 'gold', 'publish'];
    for (const s of [v3.state, f.state, scenarioPublishRecovery().state]) {
      for (const run of s.runs) {
        const idx = run.checkpoints.map((c) => layers.indexOf(c.layer));
        expect(idx).toEqual([...idx].sort((a, b) => a - b));
        for (const c of run.checkpoints) {
          if (c.layer === 'bronze') expect(s.bronzeVersions.some((v) => v.version === c.version)).toBe(true);
          if (c.layer === 'silver') expect(silverAt(s, c.version)).toBeDefined();
          if (c.layer === 'gold') expect(goldAt(s, 'ventas_por_ciudad', c.version)).toBeDefined();
          if (c.layer === 'publish') expect(s.published.ventas_por_ciudad === c.version || s.goldVersions.some((g) => g.version === c.version && g.publication === 'superseded')).toBe(true);
        }
      }
      expect(s.checkpoints).toEqual(s.runs.flatMap((r) => r.checkpoints));
    }
    expect(f.run.checkpoints.map((c) => c.layer)).toEqual(['bronze', 'silver', 'gold']);
    const rec = scenarioPublishRecovery();
    expect(rec.run.outcome).toBe('published');
    expect(rec.run.operations.some((o) => o.kind === 'resume-checkpoint')).toBe(true);
    expect(rec.run.silverVersion).toBe(f.run.silverVersion);
    expect(rec.state.silverVersions).toHaveLength(2);
    expect(publishedOf(rec.state, 'ventas_por_ciudad')!.summary!.total).toBe(400_000);
    expect(goldAt(rec.state, 'ventas_por_ciudad', 1)!.summary!.total).toBe(280_000);
  });
  it('25: una excepción con concesión no elimina el incumplimiento: lo conserva y rotula la fila (GR-001 sobre R06)', () => {
    const e = scenarioException();
    const sv = silverAt(e.state, 1)!;
    expect(ids(sv.rows)).toEqual(['R01', 'R02', 'R04', 'R06', 'R08']);
    expect(sv.gate).toMatchObject({ decision: 'partial', policy: 'authorized-exception', exceptions: ['R06'] });
    expect([...sv.gate.held].sort()).toEqual(['R05', 'R07']);
    expect(sv.gate.reasons.join(' ')).toContain('GR-001');
    const r06 = sv.rows.find((r) => r.recordId === 'R06')!;
    expect(r06).toMatchObject({ exceptionRef: 'GR-001', saleDate: null, city: 'Cali', amountCop: 40_000 });
    expect(sv.checks.find((c) => c.recordId === 'R06' && c.ruleId === 'R-FECHA-ESTRICTA')).toMatchObject({ status: 'fail', exceptionRef: 'GR-001' });
    expect(sv.rows.find((r) => r.recordId === 'R01')!.exceptionRef).toBeUndefined();
    expect(sv.quarantine.filter((q) => q.category === 'rejected').map((q) => q.recordId).sort()).toEqual(['R05', 'R07']);
    const g = publishedOf(e.state, 'ventas_por_ciudad')!;
    expect(g.summary!.total).toBe(320_000);
    expect(city(g)).toEqual({ Bogotá: [2, 175_000], Medellín: [1, 50_000], Cali: [2, 95_000] });
    expect(g.qualityStatus).toBe('with-exceptions');
    expect(g.indicators.map((i) => i.exceptedContributors)).toEqual([1, 1, 1]);
    expect(publishedOf(v1.state, 'ventas_por_ciudad')!.indicators.every((i) => i.exceptedContributors === 0)).toBe(true);
  });
  it('25b: la regla no-negativo no es exceptuable aunque haya concesión; la concesión rechazada queda en reasons', () => {
    const grant = { grantId: 'GR-005', gate: 'bronze→silver', ruleId: 'R-IMPORTE-NO-NEGATIVO', recordId: 'R05', authorizedBy: 'Data Steward', reason: 'devolución' };
    const e = scenarioException([grant as never]);
    const sv = silverAt(e.state, 1)!;
    expect(ids(sv.rows)).toEqual(['R01', 'R02', 'R04', 'R08']);
    expect(sv.gate.exceptions).toEqual([]);
    expect(sv.gate.reasons.join(' ')).toContain('Concesión GR-005 rechazada');
    expect(publishedOf(e.state, 'ventas_por_ciudad')!.summary!.total).toBe(280_000);
  });
  it('25c: concesión parcial, de otro gate, vencida o ausente no promueve; con todas las concesiones sí', () => {
    const sale = { recordId: 'Z1', sourceId: 'ecommerce' as const, format: 'JSON' as const, payload: { txn: 'TZ', cliente: 'C99', importe: '5.000', fecha: '31/11/2026' } };
    const deliveries = [...EVENTS_V1.filter((d) => d.dataset === 'bronze.clientes_raw'), { ...EVENTS_V1[0], eventId: 'EV-Z', records: [sale] }];
    const grant = (ruleId: string, extra: object = {}) => ({ grantId: `GR-${ruleId}`, gate: 'bronze→silver', ruleId, recordId: 'Z1', authorizedBy: 'Data Steward', reason: 'prueba', ...extra });
    const run = (exceptions: unknown[]) => runPipeline(emptyLake(), { kind: 'initial', deliveries, policy: 'authorized-exception', exceptions });
    const promoted = (exceptions: unknown[]) => silverAt(run(exceptions).state, 1)!.rows.map((r) => r.recordId);
    expect(promoted([])).toEqual([]);
    expect(run([]).run.gates[0].reasons.join(' ')).toContain('excepción sin concesión');
    expect(promoted([grant('R-FECHA-ESTRICTA')])).toEqual([]); // dos problemas, una concesión
    expect(promoted([grant('R-REFERENCIAL-CLIENTE')])).toEqual([]);
    expect(promoted([grant('R-FECHA-ESTRICTA', { gate: 'silver→gold' }), grant('R-REFERENCIAL-CLIENTE', { gate: 'gold→consumo' })])).toEqual([]);
    expect(promoted([grant('R-FECHA-ESTRICTA', { recordId: 'OTRO' }), grant('R-REFERENCIAL-CLIENTE')])).toEqual([]);
    expect(promoted([grant('R-FECHA-ESTRICTA', { expires: 0 }), grant('R-REFERENCIAL-CLIENTE')])).toEqual([]);
    const all = silverAt(run([grant('R-FECHA-ESTRICTA'), grant('R-REFERENCIAL-CLIENTE')]).state, 1)!;
    expect(all.rows.map((r) => [r.recordId, r.city, r.saleDate, r.exceptionRef])).toEqual([['Z1', 'Sin correspondencia', null, 'GR-R-FECHA-ESTRICTA,GR-R-REFERENCIAL-CLIENTE']]);
    expect(scenarioException([]).run.gates[0].decision).toBe('partial');
    expect(publishedOf(scenarioException([]).state, 'ventas_por_ciudad')!.summary!.total).toBe(280_000);
  });
  it('25d: una concesión de conjunto exceptúa la condición bloqueante de catálogo', () => {
    const sales = EVENTS_V1.filter((d) => d.dataset === 'bronze.ventas_raw');
    const set = { grantId: 'GR-CAT', gate: 'bronze→silver', ruleId: 'BS-CATALOGO', authorizedBy: 'Data Steward', reason: 'catálogo pendiente' };
    expect(runPipeline(emptyLake(), { kind: 'initial', deliveries: sales, policy: 'authorized-exception' }).run.outcome).toBe('blocked');
    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: sales, policy: 'authorized-exception', exceptions: [set] });
    expect(silverAt(r.state, 1)!.gate.reasons.join(' ')).toContain('GR-CAT');
  });
});

describe('31–32: configuraciones inválidas y métricas', () => {
  it('31: las configuraciones inválidas se rechazan con error tipado, sin ejecutar nada ni tocar el estado', () => {
    const bad = { version: 'x', rules: [{ id: 'A', version: '1', kind: 'eval', severity: 'error', params: { code: 'process.exit(1)' } }] };
    const v = validateRuleSet(bad);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.errors[0]).toMatchObject({ code: 'unknown-kind', path: '$.rules[0].kind' });
    const dup = validateRuleSet({ version: 'x', rules: [RULES_V1.rules[0], RULES_V1.rules[0]] });
    expect(dup.ok === false && dup.errors.map((e) => e.code)).toContain('duplicate-id');
    expect(validateRuleSet({ version: 'x', rules: [{ id: 'A', version: '1', kind: 'amount-range', severity: 'error', params: {} }] }).ok).toBe(false);
    expect(validateRuleSet({ version: 'x', rules: [{ id: 'A', version: '1', kind: 'required', severity: 'bogus', params: { fields: 'a' } }] }).ok).toBe(false);
    expect(validateRuleSet({ version: 'x', rules: [{ id: 'A', version: '1', kind: 'required', severity: 'error', params: { fields: () => 1 } }] }).ok).toBe(false);
    expect(validateRuleSet(null).ok).toBe(false);
    expect(validateRuleSet(RULES_V1).ok).toBe(true);

    const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, rules: bad });
    expect(r.run.outcome).toBe('failed');
    expect(r.run.configErrors![0].code).toBe('unknown-kind');
    expect(r.state.bronze).toHaveLength(0);
    expect(r.state.silverVersions).toHaveLength(0);
    expect(r.state.published.ventas_por_ciudad).toBeNull();
    // un fallo de configuración tras una publicación no la reemplaza
    const after = runPipeline(v1.state, { kind: 'reprocess', rules: bad });
    expect(after.run.outcome).toBe('failed');
    expect(after.state.published.ventas_por_ciudad).toBe(1);
  });
  it('31b: contratos inválidos (gate faltante, umbral o regla inexistentes, comprobación no permitida)', () => {
    const c = (i: number, patch: object) => CONTRACTS_V1.map((x, k) => (k === i ? { ...x, ...patch } : x));
    const reject = (contracts: unknown) => runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, contracts }).run;
    expect(reject(CONTRACTS_V1.slice(0, 3)).configErrors!.some((e) => e.message.includes('gold→consumo'))).toBe(true);
    expect(reject(c(2, { promotionCondition: [{ id: 'X', type: 'sla', severity: 'warning', check: 'min-rows', threshold: 'noExiste', description: '' }] })).configErrors![0].code).toBe('unknown-reference');
    expect(reject(c(1, { rules: ['R-INEXISTENTE'] })).configErrors![0].code).toBe('unknown-reference');
    expect(reject(c(1, { promotionCondition: [{ id: 'X', type: 'sla', severity: 'warning', check: 'eval(1)', description: '' }] })).configErrors![0].code).toBe('unknown-kind');
    expect(reject(c(3, { thresholds: { minCoverage: 1.5 } })).configErrors![0].code).toBe('invalid-value');
    expect(reject('no es una lista').outcome).toBe('failed');
    expect(reject(CONTRACTS_V1).outcome).toBe('published');
    expect(contractFor(CONTRACTS_V1, 'silver→gold').thresholds.minRows).toBe(1);
  });
  it('31c: concesiones inválidas se rechazan con error tipado y sin tocar el estado', () => {
    const g = { grantId: 'G', gate: 'bronze→silver', ruleId: 'R-FECHA-ESTRICTA', recordId: 'R06', authorizedBy: 'data-steward', reason: 'y' };
    const bad: [unknown, string][] = [['x', 'not-an-object'], [[{ ...g, reason: '' }], 'missing-field'], [[{ ...g, gate: 'nada' }], 'invalid-value'], [[{ ...g, ruleId: 'NO-EXISTE' }], 'unknown-reference'], [[g, g], 'duplicate-id'], [[{ ...g, expires: 'mañana' }], 'invalid-type']];
    for (const [exceptions, code] of bad) {
      const r = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'authorized-exception', exceptions });
      expect(r.run.outcome, code).toBe('failed');
      expect(r.run.configErrors!.map((e) => e.code), code).toContain(code);
      expect(r.state.bronze).toHaveLength(0);
    }
  });
  it('32: las métricas de una ejecución fallida o bloqueada son null con motivo, nunca 0', () => {
    for (const run of [scenarioPublishFailure(), scenarioStrict()]) {
      const m = runMetrics(run.state, run.run);
      for (const k of ['evaluated', 'accepted', 'rejected', 'duplicates', 'goldRows', 'goldTotal', 'goldAverage', 'coverage'] as const) {
        expect(m[k].value, k).toBeNull(); expect(m[k].reason, k).toBeTruthy();
      }
    }
    const ok = runMetrics(v1.state, v1.run);
    expect(ok).toMatchObject({ received: { value: 8 }, persisted: { value: 8 }, evaluated: { value: 8 }, accepted: { value: 4 }, rejected: { value: 3 }, duplicates: { value: 1 }, goldRows: { value: 3 }, goldTotal: { value: 280_000 }, goldAverage: { value: 70_000 } });
    expect(runMetrics(retry.state, retry.run)).toMatchObject({ received: { value: 1 }, persisted: { value: 0 } });
  });
});
