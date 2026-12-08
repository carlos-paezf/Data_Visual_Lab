import { describe, expect, it } from 'vitest';
import { cityRowsOf } from '../src/simulations/medallion/domain/gold';
import { emptyLake } from '../src/simulations/medallion/domain/ingest';
import { INCIDENTS, applyIncident, applyIncidents, incidentById } from '../src/simulations/medallion/domain/incidents';
import { runMetrics } from '../src/simulations/medallion/domain/metrics';
import { runPipeline } from '../src/simulations/medallion/domain/pipeline';
import { EVENTS_V1, EVENT_CAT_V2, EVENT_COR_001 } from '../src/simulations/medallion/domain/scenario';
import { scenarioV1, scenarioV2, scenarioV3 } from '../src/simulations/medallion/domain/scenarios';
import { conservation } from '../src/simulations/medallion/domain/silver';
import { diffProducts, goldAt, publishedOf, silverAt } from '../src/simulations/medallion/domain/versions';
import { diffRules } from '../src/simulations/medallion/domain/rules';
import { RULES_V1, RULES_V2 } from '../src/simulations/medallion/domain/rules';
import type { LakeState, PipelineRun, RunRequest } from '../src/simulations/medallion/domain/types';

/** Petición base de v1 (todas las entregas). Cada incidente la perturba con `applyIncident`. */
const V1: RunRequest = { kind: 'initial', deliveries: EVENTS_V1 };
const total = (s: LakeState) => publishedOf(s, 'ventas_por_ciudad')?.summary?.total ?? null;
const silverOf = (s: LakeState, r: PipelineRun) => silverAt(s, r.silverVersion!)!;
const ids = (s: LakeState, r: PipelineRun) => silverOf(s, r).rows.map((x) => x.recordId).sort();
const quarantined = (s: LakeState, r: PipelineRun, cat: 'rejected' | 'duplicate-excess') => silverOf(s, r).quarantine.filter((q) => q.category === cat).map((q) => q.recordId).sort();
const outcomes = (s: LakeState) => s.receipts.map((x) => `${x.eventId}:${x.outcome}`);
const resumed = (r: PipelineRun) => r.operations.some((o) => o.kind === 'resume-checkpoint');
const pointers = (s: LakeState) => JSON.stringify(s.published);
const cities = (s: LakeState) => Object.fromEntries(cityRowsOf(publishedOf(s, 'ventas_por_ciudad')!).map((c) => [c.city, c.total]));

describe('catálogo de incidentes I01–I18', () => {
  it('declara id, causa, capa, política por defecto dentro de las opciones y recuperación; apply es puro', () => {
    expect(INCIDENTS.map((i) => i.id)).toEqual(Array.from({ length: 18 }, (_, k) => `I${String(k + 1).padStart(2, '0')}`));
    for (const i of INCIDENTS) {
      expect(i.name.length, i.id).toBeGreaterThan(3); expect(i.cause.length, i.id).toBeGreaterThan(10); expect(i.recovery.length, i.id).toBeGreaterThan(10);
      expect(i.policyOptions, i.id).toContain(i.defaultPolicy);
      const before = JSON.stringify(V1);
      const out = i.apply(V1);
      expect(JSON.stringify(V1), `${i.id} no muta la entrada`).toBe(before);
      expect(out.incidents).toEqual([i.id]); expect(out.policy).toBe(i.defaultPolicy);
      expect(JSON.stringify(out), `${i.id} cambia la petición`).not.toBe(JSON.stringify({ ...V1, incidents: [i.id], policy: i.defaultPolicy }));
    }
    expect(() => applyIncident('I99', V1)).toThrow();
    expect(() => applyIncident('I02', V1, { policy: 'allow-warnings' })).toThrow(); // I02 solo ofrece reject-affected / block-all / require-review
    expect(incidentById('I05')!.layer).toBe('ingest');
  });
});

describe('cada incidente cambia el resultado del motor (outcome, recuentos, publicación o linaje)', () => {
  it('I01 entrega truncada: parse-error de la entrega completa, nada persiste, se rotula incompleta y la reentrega íntegra recupera 280000', () => {
    const r = runPipeline(emptyLake(), applyIncident('I01', V1));
    expect(outcomes(r.state)).toContain('EV-0005:parse-error');
    expect(r.state.bronze.some((b) => b.recordId === 'R07' || b.recordId === 'R08')).toBe(false); // nada de la entrega truncada persistió
    expect(ids(r.state, r.run)).toEqual(['R01', 'R02', 'R04']); expect(total(r.state)).toBe(225000);
    const pub = publishedOf(r.state, 'ventas_por_ciudad')!;
    expect(pub.completeness).toMatchObject({ complete: false, missingSources: ['ecommerce'] }); expect(pub.qualityStatus).toBe('warnings');
    expect(r.run.incidents.map((i) => i.code)).toEqual(expect.arrayContaining(['ingest-parse-error', 'incomplete-publication']));
    const fixed = runPipeline(r.state, incidentById('I01')!.recover!(V1));
    // la recepción fallida queda como evidencia y NO cuenta como persistida: la reentrega del mismo eventId no es duplicado
    expect(fixed.state.receipts.filter((x) => x.eventId === 'EV-0005').map((x) => x.outcome)).toEqual(['parse-error', 'persisted']);
    expect(total(fixed.state)).toBe(280000);
    expect(publishedOf(fixed.state, 'ventas_por_ciudad')!.completeness!.complete).toBe(true);
    expect(goldAt(fixed.state, 'ventas_por_ciudad', 1)!.summary!.total).toBe(225000); // la versión incompleta sigue consultable
  });

  it('I02 fuente stores indisponible: Silver sin R03/R05/R06; incompleta con reject-affected; bloqueada con block-all (sin R07 que bloquee antes)', () => {
    const r = runPipeline(emptyLake(), applyIncident('I02', V1));
    expect(outcomes(r.state)).toEqual(expect.arrayContaining(['EV-0002:transport-error', 'EV-0004:transport-error']));
    expect(silverOf(r.state, r.run).originals).toBe(5);
    expect(quarantined(r.state, r.run, 'rejected')).toEqual(['R07']); expect(quarantined(r.state, r.run, 'duplicate-excess')).toEqual([]);
    expect(r.state.bronze.some((b) => ['R03', 'R05', 'R06'].includes(b.recordId))).toBe(false);
    expect(publishedOf(r.state, 'ventas_por_ciudad')!.completeness).toMatchObject({ complete: false, missingSources: ['stores'], sourceCoverage: 0.5 });
    // con cat-v2 (R07 válido) y block-all, la cobertura de fuentes es lo único que bloquea
    const withCat: RunRequest = { kind: 'initial', deliveries: [...EVENTS_V1, EVENT_CAT_V2] };
    const partial = runPipeline(emptyLake(), applyIncident('I02', withCat, { policy: 'reject-affected' }));
    const strict = runPipeline(emptyLake(), applyIncident('I02', withCat, { policy: 'block-all' }));
    expect(partial.run.outcome).toBe('published'); expect(publishedOf(partial.state, 'ventas_por_ciudad')!.completeness!.complete).toBe(false);
    expect(strict.run.outcome).toBe('blocked'); expect(publishedOf(strict.state, 'ventas_por_ciudad')).toBeNull();
    expect(strict.run.gates.at(-1)!.checks.find((c) => c.ruleId === 'GC-COBERTURA-FUENTES')!.status).toBe('fail');
    // recuperación: cuando stores entrega, la versión completa sustituye a la incompleta
    const ok = runPipeline(partial.state, incidentById('I02')!.recover!(withCat));
    expect(publishedOf(ok.state, 'ventas_por_ciudad')!.completeness!.complete).toBe(true); expect(ok.run.outcome).toBe('published');
  });

  it('I03 R08 sin cliente: rechazo estructural; ni authorized-exception lo promueve; desaparece la fila de Cali', () => {
    const r = runPipeline(emptyLake(), applyIncident('I03', V1));
    expect(quarantined(r.state, r.run, 'rejected')).toEqual(['R05', 'R06', 'R07', 'R08']); expect(total(r.state)).toBe(225000);
    expect(cities(r.state)).toEqual({ Bogotá: 175000, Medellín: 50000 });
    const grant = { grantId: 'G-I03', gate: 'bronze→silver', ruleId: 'R-OBLIGATORIOS', recordId: 'R08', authorizedBy: 'data-steward', reason: 'prueba' };
    const ex = runPipeline(emptyLake(), applyIncident('I03', { ...V1, exceptions: [grant] }, { policy: 'authorized-exception' }));
    expect(ids(ex.state, ex.run)).not.toContain('R08'); expect(total(ex.state)).toBe(225000);
  });

  it('I04 importe «cien mil»: parse-amount falla y va a cuarentena (no exceptuable); total 205000', () => {
    const r = runPipeline(emptyLake(), applyIncident('I04', V1));
    const q = silverOf(r.state, r.run).quarantine.find((x) => x.recordId === 'R04')!;
    expect(q.ruleId).toBe('R-IMPORTE-FORMATO'); expect(q.observed).toBe('cien mil');
    expect(total(r.state)).toBe(205000); expect(cities(r.state).Bogotá).toBe(100000);
  });

  it('I05 reentrega: duplicate-delivery registrada, Bronze y publicación idénticos (unchanged); sin idempotencia Bronze crece pero el resultado se conserva', () => {
    const v1 = scenarioV1();
    const r = runPipeline(v1.state, applyIncident('I05', { kind: 'retry' }));
    expect(r.state.receipts.at(-1)!.outcome).toBe('duplicate-delivery'); expect(r.state.receipts.length).toBe(v1.state.receipts.length + 1);
    expect(r.state.bronze.length).toBe(v1.state.bronze.length); expect(r.run.outcome).toBe('unchanged'); expect(total(r.state)).toBe(280000);
    const raw = runPipeline(v1.state, applyIncident('I05', { kind: 'retry', idempotentIngest: false }));
    expect(raw.state.bronze.length).toBeGreaterThan(v1.state.bronze.length); expect(total(raw.state)).toBe(280000);
    expect(quarantined(raw.state, raw.run, 'duplicate-excess').length).toBeGreaterThan(1);
  });

  it('I06 misma transacción por dos fuentes: duplicado excedente por precedencia (R03 y R10 pierden), total intacto', () => {
    const r = runPipeline(emptyLake(), applyIncident('I06', V1));
    expect(quarantined(r.state, r.run, 'duplicate-excess')).toEqual(['R03', 'R10']); expect(silverOf(r.state, r.run).originals).toBe(9);
    expect(conservation(silverOf(r.state, r.run)).ok).toBe(true); expect(total(r.state)).toBe(280000);
    expect(silverOf(r.state, r.run).quarantine.find((q) => q.recordId === 'R10')!.duplicateOf).toBe('R04');
  });

  it('I07 cliente C77: la regla referencial falla; con block-all bloquea y con require-review pide revisión', () => {
    const r = runPipeline(emptyLake(), applyIncident('I07', V1));
    expect(quarantined(r.state, r.run, 'rejected')).toContain('R11'); expect(silverOf(r.state, r.run).quarantine.find((q) => q.recordId === 'R11')!.ruleId).toBe('R-REFERENCIAL-CLIENTE');
    expect(total(r.state)).toBe(280000);
    const clean = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...EVENTS_V1, EVENT_CAT_V2], policy: 'block-all' });
    expect(clean.run.outcome).toBe('published');
    expect(runPipeline(emptyLake(), applyIncident('I07', { kind: 'initial', deliveries: [...EVENTS_V1, EVENT_CAT_V2] }, { policy: 'block-all' })).run.outcome).toBe('blocked');
    expect(runPipeline(emptyLake(), applyIncident('I07', { kind: 'initial', deliveries: [...EVENTS_V1, EVENT_CAT_V2] }, { policy: 'require-review' })).run.outcome).toBe('review-required');
  });

  it('I08 tasa de rechazo sobre el umbral elevado a bloqueante: el gate silver→gold bloquea; la v1 nominal publica', () => {
    const r = runPipeline(emptyLake(), applyIncident('I08', V1));
    expect(r.run.outcome).toBe('blocked'); expect(publishedOf(r.state, 'ventas_por_ciudad')).toBeNull();
    const sg = r.run.gates.find((g) => g.gate === 'silver→gold')!;
    expect(sg.decision).toBe('blocked'); expect(sg.checks.find((c) => c.ruleId === 'SG-RECHAZO')).toMatchObject({ status: 'fail', severity: 'blocking', observed: '0.375' });
    expect(runPipeline(emptyLake(), V1).run.outcome).toBe('published');
    expect(runMetrics(r.state, r.run).goldTotal.value).toBeNull();
  });

  it('I09 contrato incompatible (cliente → client_id): technical-reject en ingest→bronze; solo entra stores', () => {
    const r = runPipeline(emptyLake(), applyIncident('I09', V1));
    expect(outcomes(r.state)).toEqual(expect.arrayContaining(['EV-0001:technical-reject', 'EV-0003:technical-reject', 'EV-0005:technical-reject']));
    expect(r.state.receipts.find((x) => x.eventId === 'EV-0001')!.detail).toContain('client_id');
    expect(r.state.bronze.filter((b) => b.dataset === 'bronze.ventas_raw').map((b) => b.recordId)).toEqual(['R03', 'R05', 'R06']);
    expect(total(r.state)).toBe(50000); expect(publishedOf(r.state, 'ventas_por_ciudad')!.completeness!.missingSources).toEqual(['ecommerce']);
  });

  it('I10 error técnico en normalización: failed, checkpoint de Bronze válido, sin Silver nuevo, publicación vigente intacta; el reintento publica', () => {
    const v1 = scenarioV1();
    const r = runPipeline(v1.state, applyIncident('I10', { kind: 'reprocess', deliveries: [EVENT_COR_001, EVENT_CAT_V2] }));
    expect(r.run.outcome).toBe('failed'); expect(r.run.incidents[0].code).toBe('technical-error');
    expect(r.run.checkpoints.some((c) => c.layer === 'bronze' && c.valid)).toBe(true); expect(r.run.checkpoints.some((c) => c.layer === 'silver')).toBe(false);
    expect(r.state.silverVersions.length).toBe(v1.state.silverVersions.length); expect(pointers(r.state)).toBe(pointers(v1.state)); expect(total(r.state)).toBe(280000);
    expect(runMetrics(r.state, r.run).goldTotal.value).toBeNull();
    const ok = runPipeline(r.state, { kind: 'retry' });
    expect(ok.run.outcome).toBe('published'); expect(total(ok.state)).toBe(400000);
  });

  it('I11 fallo de escritura de Silver: failed, Silver anterior y Gold vigentes intactos; el reintento reanuda desde Bronze', () => {
    const v1 = scenarioV1();
    const r = runPipeline(v1.state, applyIncident('I11', { kind: 'reprocess', deliveries: [EVENT_COR_001, EVENT_CAT_V2] }));
    expect(r.run.outcome).toBe('failed'); expect(r.run.incidents[0].code).toBe('silver-write-failure');
    expect(r.state.silverVersions.length).toBe(1); expect(JSON.stringify(r.state.silverVersions)).toBe(JSON.stringify(v1.state.silverVersions));
    expect(pointers(r.state)).toBe(pointers(v1.state)); expect(total(r.state)).toBe(280000);
    const ok = runPipeline(r.state, incidentById('I11')!.recover!({ kind: 'reprocess' }));
    expect(ok.run.outcome).toBe('published'); expect(total(ok.state)).toBe(400000); expect(ok.state.silverVersions.length).toBe(2);
  });

  it('I12 fallo de publicación: failed, la publicación anterior intacta, versión failed sin contenido; el reintento reanuda el checkpoint', () => {
    const v1 = scenarioV1();
    const r = runPipeline(v1.state, applyIncident('I12', { kind: 'reprocess', deliveries: [EVENT_COR_001, EVENT_CAT_V2] }));
    expect(r.run.outcome).toBe('failed'); expect(pointers(r.state)).toBe(pointers(v1.state)); expect(total(r.state)).toBe(280000);
    expect(goldAt(r.state, 'ventas_por_ciudad', 2)).toMatchObject({ publication: 'failed', rows: [], summary: null });
    const ok = runPipeline(r.state, { kind: 'retry' });
    expect(resumed(ok.run)).toBe(true); expect(total(ok.state)).toBe(400000);
  });

  it('I13 checkpoint perdido/inconsistente: se descarta (queda no válido) y se reprocesa desde Bronze con el mismo resultado', () => {
    const v1 = scenarioV1();
    const failed = runPipeline(v1.state, applyIncident('I12', { kind: 'reprocess', deliveries: [EVENT_COR_001, EVENT_CAT_V2] }));
    const resume = runPipeline(failed.state, { kind: 'retry' });
    for (const variant of ['lost', 'inconsistent'] as const) {
      const r = runPipeline(failed.state, applyIncident('I13', { kind: 'retry' }, { variant }));
      expect(resumed(r.run)).toBe(false); expect(resumed(resume.run)).toBe(true);
      expect(r.run.operations.some((o) => o.result === 'checkpoint descartado')).toBe(true);
      expect(r.state.checkpoints.some((c) => c.layer === 'silver' && !c.valid && c.runId === r.run.runId)).toBe(true);
      expect(total(r.state)).toBe(total(resume.state)); expect(total(r.state)).toBe(400000);
      expect(r.run.operations.length).toBeGreaterThan(resume.run.operations.length); // recalcula Silver
      expect(r.run.checkpoints.find((c) => c.layer === 'silver' && c.valid)!.version).toBe(resume.run.checkpoints.find((c) => c.layer === 'silver')!.version); // idempotencia: misma versión de Silver
    }
  });

  it('I14 columna opcional canal: Bronze la persiste, Silver la propaga, Gold no cambia', () => {
    const plain = runPipeline(emptyLake(), V1);
    const r = runPipeline(emptyLake(), applyIncident('I14', V1));
    expect(r.state.bronze.filter((b) => b.dataset === 'bronze.ventas_raw').every((b) => typeof b.payload.canal === 'string')).toBe(true);
    expect(silverOf(r.state, r.run).rows.map((x) => x.canal)).toEqual(['web', 'web', 'web', 'web']);
    expect(silverOf(r.state, r.run).rows.every((x) => x.canal !== undefined)).toBe(true);
    expect(silverOf(plain.state, plain.run).rows.every((x) => x.canal === undefined)).toBe(true);
    expect(publishedOf(r.state, 'ventas_por_ciudad')!.contentKey).toBe(publishedOf(plain.state, 'ventas_por_ciudad')!.contentKey);
    expect(publishedOf(r.state, 'ventas_detalle')!.contentKey).toBe(publishedOf(plain.state, 'ventas_detalle')!.contentKey);
    // sobre un lago ya publicado, reprocesar con canal deja Gold sin cambios
    expect(total(r.state)).toBe(280000);
  });

  it('I15 rules-v2 (importe mínimo 50.000): reproceso con la versión nueva y diff de indicadores; @2 sigue consultable', () => {
    const v2 = scenarioV2();
    const r = runPipeline(v2.state, applyIncident('I15', { kind: 'reprocess' }));
    expect(r.run.outcome).toBe('published'); expect(total(r.state)).toBe(360000);
    expect(quarantined(r.state, r.run, 'rejected')).toEqual(['R05', 'R06']);
    expect(silverOf(r.state, r.run).quarantine.find((q) => q.recordId === 'R06')).toMatchObject({ ruleId: 'R-IMPORTE-MINIMO', ruleVersion: '2' });
    const pub = publishedOf(r.state, 'ventas_por_ciudad')!;
    expect(pub.manifest.rulesVersion).toBe('rules-v2');
    expect(diffProducts(goldAt(r.state, 'ventas_por_ciudad', 2)!, pub).indicators).toEqual([{ id: 'transacciones', from: 6, to: 5 }, { id: 'total', from: 400000, to: 360000 }, { id: 'promedio', from: 400000 / 6, to: 360000 / 5 }]); // spec §4: v2 tiene 6 válidas (400.000/6); rules-v2 rechaza R06 (40.000) → 5 válidas (360.000/5 = 72.000)
    expect(goldAt(r.state, 'ventas_por_ciudad', 2)!.summary!.total).toBe(400000);
    const d = diffRules(RULES_V1, RULES_V2);
    expect(d.added.map((x) => x.id)).toEqual(['R-IMPORTE-MINIMO']); expect(d.removed).toEqual([]); expect(d.changed).toEqual([]);
    // v1 con rules-v2: el mínimo no muerde (todas las ventas válidas ≥ 50.000): mismo Gold, Silver nuevo
    const r1 = runPipeline(scenarioV1().state, applyIncident('I15', { kind: 'reprocess' }));
    expect(r1.run.outcome).toBe('unchanged'); expect(r1.state.silverVersions.length).toBe(2);
  });

  it('I16 catálogo desactualizado: R07 falla la referencia con cat-v1; block-all bloquea; la recuperación con cat-v2 lo acepta', () => {
    const v2 = scenarioV2();
    const r = runPipeline(v2.state, applyIncident('I16', { kind: 'reprocess' }));
    expect(quarantined(r.state, r.run, 'rejected')).toContain('R07'); expect(total(r.state)).toBe(320000);
    expect(r.state.quarantine.find((q) => q.recordId === 'R07')!.status).toBe('open');
    expect(runPipeline(v2.state, applyIncident('I16', { kind: 'reprocess' }, { policy: 'block-all' })).run.outcome).toBe('blocked');
    const fix = runPipeline(r.state, incidentById('I16')!.recover!({ kind: 'reprocess' }));
    expect(ids(fix.state, fix.run)).toContain('R07'); expect(total(fix.state)).toBe(400000);
    expect(fix.state.quarantine.find((q) => q.recordId === 'R07')!.status).toBe('resolved');
  });

  it('I17 reproceso del lote B-2026-12-02: Backfill acotado, candidato sobre el Silver completo y publicación atómica', () => {
    const v2 = scenarioV2();
    const r = runPipeline(v2.state, applyIncidents(['I17', 'I15'], { kind: 'reprocess' }));
    expect(r.run.kind).toBe('backfill'); expect(r.run.outcome).toBe('published');
    const sv = silverOf(r.state, r.run);
    expect(sv.backfill).toMatchObject({ baseSilverVersion: 2, writePolicy: 'replace-partition', reprocessedRecordIds: ['R04', 'R05', 'R06'] });
    expect(ids(r.state, r.run)).toEqual(['R01', 'R02', 'R04', 'R07', 'R08']); expect(total(r.state)).toBe(360000);
    expect(publishedOf(r.state, 'ventas_por_ciudad')!.completeness).toMatchObject({ complete: true, scope: 'backfill', reprocessed: 3 });
    expect(conservation(sv).ok).toBe(true);
    expect(r.run.operations.map((o) => o.result)).toEqual(expect.arrayContaining(['backfill: candidato', 'backfill: validación', 'backfill: confirmación', 'published']));
  });

  it('I18 ventas_detalle con email: GC-CLASIFICACION bloquea, ningún consumidor recibe el atributo y la publicación vigente sigue', () => {
    const v1 = scenarioV1();
    const r = runPipeline(v1.state, applyIncident('I18', { kind: 'reprocess', deliveries: [EVENT_COR_001, EVENT_CAT_V2] }));
    expect(r.run.outcome).toBe('blocked'); expect(pointers(r.state)).toBe(pointers(v1.state)); expect(total(r.state)).toBe(280000);
    const chk = r.run.gates.at(-1)!.checks.find((c) => c.ruleId === 'GC-CLASIFICACION')!;
    expect(chk).toMatchObject({ status: 'fail', severity: 'blocking' }); expect(chk.observed).toContain('ventas_detalle.email');
    expect(r.state.goldVersions.filter((g) => g.publication === 'blocked').every((g) => g.rows.length === 0)).toBe(true);
    expect(JSON.stringify(r.state.goldVersions)).not.toContain('ejemplo.test');
    const ok = runPipeline(r.state, { kind: 'retry' });
    expect(ok.run.outcome).toBe('published'); expect(total(ok.state)).toBe(400000);
  });
});

describe('combinaciones de incidentes con reintentos y versiones', () => {
  it('I02 + I12, luego recuperación: falla sin tocar nada, el reintento con stores íntegra publica 280000 completo', () => {
    const r = runPipeline(emptyLake(), applyIncidents(['I02', 'I12'], V1));
    expect(r.run.outcome).toBe('failed'); expect(publishedOf(r.state, 'ventas_por_ciudad')).toBeNull();
    const ok = runPipeline(r.state, { kind: 'retry', deliveries: EVENTS_V1 });
    expect(ok.run.outcome).toBe('published'); expect(total(ok.state)).toBe(280000); expect(publishedOf(ok.state, 'ventas_por_ciudad')!.completeness!.complete).toBe(true);
    expect(ok.run.operations.some((o) => o.result === 'checkpoint incompatible')).toBe(true); // Bronze creció: no se reanuda
  });

  it('cadena I10 → I11 → I12 → éxito: ninguna falla reemplaza la publicación vigente y cada paso registra su causa', () => {
    const v1 = scenarioV1();
    const f1 = runPipeline(v1.state, applyIncident('I10', { kind: 'reprocess', deliveries: [EVENT_COR_001, EVENT_CAT_V2] }));
    const f2 = runPipeline(f1.state, applyIncident('I11', { kind: 'retry' }));
    const f3 = runPipeline(f2.state, applyIncident('I12', { kind: 'retry' }));
    const ok = runPipeline(f3.state, { kind: 'retry' });
    for (const x of [f1, f2, f3]) { expect(x.run.outcome).toBe('failed'); expect(pointers(x.state)).toBe(pointers(v1.state)); expect(total(x.state)).toBe(280000); }
    expect(resumed(ok.run)).toBe(true); expect(total(ok.state)).toBe(400000);
    // la versión @2 la consume el candidato fallido de I12 (las versiones no se borran ni se renumeran); el éxito publica @3
    expect(goldAt(ok.state, 'ventas_por_ciudad', 2)).toMatchObject({ publication: 'failed' }); expect(ok.state.published.ventas_por_ciudad).toBe(3);
    expect([f1, f2, f3].map((x) => x.run.incidents[0].code)).toEqual(['technical-error', 'silver-write-failure', 'publish-failure']);
  });

  it('I12 + I13 en modo append (VB-11): descartar el checkpoint reconstruye desde Bronze, no hereda filas del Silver fallido', () => {
    const base: RunRequest = { kind: 'initial', deliveries: EVENTS_V1, silverWriteMode: 'append' };
    const f = runPipeline(emptyLake(), applyIncident('I12', base));
    const r = runPipeline(f.state, applyIncident('I13', { kind: 'retry', silverWriteMode: 'append' }));
    const cold = runPipeline(emptyLake(), base);
    expect(total(r.state)).toBe(total(cold.state)); expect(total(r.state)).toBe(280000);
  });

  it('I05 en cada versión (v1, v2, v3): la reentrega nunca cambia la cifra publicada', () => {
    const chain = [scenarioV1(), scenarioV2(), scenarioV3()];
    chain.forEach((x, i) => {
      const r = runPipeline(x.state, applyIncident('I05', { kind: 'retry' }));
      expect(total(r.state), `v${i + 1}`).toBe([280000, 400000, 420000][i]); expect(r.run.outcome).toBe('unchanged');
    });
  });

  it('I09 + I15 y luego recuperación: lo que no entró no se promueve; con la entrega íntegra y rules-v2 se llega a 360000 en v2', () => {
    const base: RunRequest = { kind: 'initial', deliveries: [...EVENTS_V1, EVENT_COR_001, EVENT_CAT_V2] };
    const r = runPipeline(emptyLake(), applyIncidents(['I09', 'I15'], base));
    expect(total(r.state)).toBe(50000); // solo entra stores: R03 (50.000) pasa el mínimo; R06 corregido (40.000) no
    expect(ids(r.state, r.run)).toEqual(['R03']);
    const ok = runPipeline(r.state, { ...base, kind: 'retry', rules: RULES_V2 });
    expect(total(ok.state)).toBe(360000);
  });

  it('cualquier incidente sobre v1: la conservación se cumple y un fallo nunca reemplaza la publicación vigente ni anula como 0', () => {
    const v1 = scenarioV1();
    for (const i of INCIDENTS) {
      const req = i.apply({ kind: 'reprocess', deliveries: [EVENT_COR_001, EVENT_CAT_V2] }, { policy: i.defaultPolicy });
      const r = runPipeline(v1.state, req);
      if (r.run.silverVersion !== null) expect(conservation(silverOf(r.state, r.run)).ok, i.id).toBe(true);
      if (r.run.outcome === 'failed' || r.run.outcome === 'blocked' || r.run.outcome === 'review-required') {
        expect(pointers(r.state), i.id).toBe(pointers(v1.state)); expect(total(r.state), i.id).toBe(280000);
        expect(runMetrics(r.state, r.run).goldTotal.value, i.id).toBeNull();
      }
      expect(goldAt(r.state, 'ventas_por_ciudad', 1)!.summary!.total, `${i.id}: @1 inmutable`).toBe(280000);
    }
  });

  it('una publicación incompleta no sustituye en silencio a una completa: exige confirmPartial', () => {
    const v1 = scenarioV1();
    const lost = { eventId: 'EV-0201', sourceId: 'stores' as const, batchId: 'B-2026-12-05', dataset: 'bronze.ventas_raw' as const, receivedAt: 5000, records: [], failure: 'transport-error' as const };
    const r = runPipeline(v1.state, { kind: 'incremental', deliveries: [lost] });
    expect(r.run.outcome).toBe('review-required'); expect(pointers(r.state)).toBe(pointers(v1.state));
    expect(r.run.incidents.map((i) => i.code)).toContain('incomplete-publication');
    expect(goldAt(r.state, 'ventas_por_ciudad', 2)).toMatchObject({ publication: 'candidate' });
    const ok = runPipeline(v1.state, { kind: 'incremental', deliveries: [lost], confirmPartial: true });
    expect(ok.run.outcome).toBe('published'); expect(publishedOf(ok.state, 'ventas_por_ciudad')!.completeness).toMatchObject({ complete: false, missingSources: ['stores'] });
  });
});
