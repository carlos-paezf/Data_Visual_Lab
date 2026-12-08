import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONTRACTS_V1, CONTRACTS_V2, diffContracts } from '../src/simulations/medallion/domain/contracts';
import { ATTRIBUTE_CLASSIFICATION, PRODUCT_COLUMNS, applyBronzeRetention, applyLayerRetention, canAccess, classify, exposedClassification, maskValue, PSEUDONYMIZATION_NOTE, pseudonymize, ROLES } from '../src/simulations/medallion/domain/governance';
import { cityRowsOf } from '../src/simulations/medallion/domain/gold';
import { emptyLake } from '../src/simulations/medallion/domain/ingest';
import { runPipeline } from '../src/simulations/medallion/domain/pipeline';
import { referenceScenario } from '../src/simulations/medallion/domain/reference';
import { RULES_V1, RULES_V2, diffRules } from '../src/simulations/medallion/domain/rules';
import { DEFAULT_CONSUMERS, evaluateSchemaChange } from '../src/simulations/medallion/domain/schema';
import type { SchemaConsumer } from '../src/simulations/medallion/domain/schema';
import { EVENTS_V1, EVENT_CAT_V2, EVENT_COR_001, EVENT_R09, SALES_V1 } from '../src/simulations/medallion/domain/scenario';
import { scenarioV1, scenarioV2 } from '../src/simulations/medallion/domain/scenarios';
import { canonicalJson, hashText } from '../src/simulations/medallion/domain/safe';
import { goldAt, publicationTimeline, publishedAtTime, publishedOf, restoreVersion, rollbackPublication, silverAt } from '../src/simulations/medallion/domain/versions';
import type { DataContract, FieldSpec, LakeState, PipelineRun, PromotionPolicy } from '../src/simulations/medallion/domain/types';

const total = (s: LakeState) => publishedOf(s, 'ventas_por_ciudad')?.summary?.total ?? null;
const actor = { by: 'data-owner', reason: 'prueba de gobernanza' };
const POLICIES: PromotionPolicy[] = ['reject-affected', 'block-all', 'allow-warnings', 'require-review', 'authorized-exception'];

// ---------------------------------------------------------------------------------------------------------------
describe('D.1 gobernanza: clasificación, minimización y seudonimización', () => {
  it('email y documento son restricted; city, importes y fechas internal; lo desconocido falla cerrado como restricted', () => {
    expect(classify('email')).toBe('restricted'); expect(classify('documento')).toBe('restricted');
    for (const c of ['city', 'importe', 'amountCop', 'fecha', 'saleDate', 'total']) expect(classify(c), c).toBe('internal');
    expect(classify('atributo-inventado')).toBe('restricted'); expect(classify('__proto__')).toBe('restricted'); expect(classify('constructor')).toBe('restricted');
    expect(Object.keys(ATTRIBUTE_CLASSIFICATION)).toEqual(expect.arrayContaining(['email', 'documento']));
  });

  it('Bronze conserva los atributos restringidos del CRM tal cual; Silver los descarta y seudonimiza al cliente', () => {
    const { state, run } = scenarioV1();
    const crm = state.bronze.filter((b) => b.dataset === 'bronze.clientes_raw');
    expect(crm.length).toBeGreaterThan(0);
    expect(crm.every((b) => /^cliente\d\d@ejemplo\.test$/.test(b.payload.email) && /^CC-\d{7}$/.test(b.payload.documento))).toBe(true);
    const sv = silverAt(state, run.silverVersion!)!;
    const dump = JSON.stringify(sv);
    expect(dump).not.toContain('ejemplo.test'); expect(dump).not.toContain('CC-0'); expect(dump).not.toContain('"email"'); expect(dump).not.toContain('"documento"');
    for (const r of sv.rows) expect(r.customerToken).toBe(pseudonymize(r.customerId));
    expect(sv.rows.every((r) => /^CLI-[0-9A-F]{8}$/.test(r.customerToken!))).toBe(true);
    // determinista, y distinto por cliente
    expect(pseudonymize('C01')).toBe(pseudonymize('C01')); expect(pseudonymize('C01')).not.toBe(pseudonymize('C02'));
    expect(PSEUDONYMIZATION_NOTE).toMatch(/simulada/i); expect(PSEUDONYMIZATION_NOTE).toMatch(/no es anonimizaci/i);
  });

  it('Gold detalle expone token, ciudad, importe y fecha (sin cliente ni atributos restringidos); Gold agregado no expone clientes', () => {
    const { state } = scenarioV1();
    const detail = publishedOf(state, 'ventas_detalle')!;
    expect(detail.rows.length).toBe(4);
    for (const row of detail.rows as unknown as readonly Record<string, unknown>[]) {
      expect(row.customerToken).toMatch(/^CLI-/); expect(row).not.toHaveProperty('customerId'); expect(row).not.toHaveProperty('email'); expect(row).not.toHaveProperty('documento');
      expect(row).toHaveProperty('city'); expect(row).toHaveProperty('amountCop'); expect(row).toHaveProperty('saleDate');
    }
    expect(PRODUCT_COLUMNS.ventas_por_ciudad).toEqual(['city', 'transactions', 'total']);
    expect(JSON.stringify(publishedOf(state, 'ventas_por_ciudad')!.rows)).not.toMatch(/CLI-|customer|email|documento/);
    expect(exposedClassification(PRODUCT_COLUMNS, ['ventas_por_ciudad', 'ventas_detalle']).highest).toBe('internal');
    expect(exposedClassification({ ventas_detalle: [...PRODUCT_COLUMNS.ventas_detalle, 'email'] }, ['ventas_detalle'])).toMatchObject({ highest: 'restricted', offenders: ['ventas_detalle.email'] });
  });

  it('los ocho registros de ventas del escenario no cambian y no se tocan las cifras con los atributos nuevos', () => {
    expect(SALES_V1.map((r) => r.recordId)).toEqual(['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07', 'R08']);
    expect(total(scenarioV1().state)).toBe(280000); expect(total(scenarioV2().state)).toBe(400000);
  });

  it('GC-CLASIFICACION pasa en la configuración nominal y es bloqueante', () => {
    const { run } = scenarioV1();
    const chk = run.gates.at(-1)!.checks.find((c) => c.ruleId === 'GC-CLASIFICACION')!;
    expect(chk.status).toBe('pass');
    expect(CONTRACTS_V1.find((c) => c.gate === 'gold→consumo')!.publicationCondition.find((c) => c.id === 'GC-CLASIFICACION')!.severity).toBe('blocking');
  });
});

describe('D.1 roles y acceso por capa', () => {
  it('el acceso a Gold no concede acceso a Bronze, y la existencia de una copia no elimina la política', () => {
    expect(canAccess('consumidor', 'gold', 'gold.ventas_por_ciudad').access).toBe('allow');
    const b = canAccess('consumidor', 'bronze', 'bronze.clientes_raw', 'email');
    expect(b.access).toBe('deny'); expect(b.reason).toMatch(/Gold no concede acceso a Bronze/);
    expect(canAccess('consumidor', 'silver', 'silver.ventas').access).toBe('deny');
    // la política sigue al atributo: el científico de datos no lee `email` en ninguna capa donde exista una copia
    expect(canAccess('data-scientist', 'bronze', 'bronze.clientes_raw', 'email').access).toBe('deny');
    expect(canAccess('data-scientist', 'silver', 'silver.ventas').access).toBe('allow');
    expect(canAccess('data-scientist', 'silver', 'silver.ventas', 'customerToken').access).toBe('allow');
  });

  it('atributos restringidos: Data Owner y Custodian permitidos, Steward/Engineer/Quality enmascarado, el resto denegado', () => {
    const access = (role: (typeof ROLES)[number]) => canAccess(role, 'bronze', 'bronze.clientes_raw', 'email').access;
    expect(access('data-owner')).toBe('allow'); expect(access('data-custodian')).toBe('allow');
    for (const r of ['data-steward', 'data-engineer', 'data-quality-analyst'] as const) expect(access(r), r).toBe('masked');
    for (const r of ['data-scientist', 'auditor', 'consumidor'] as const) expect(access(r), r).toBe('deny');
    expect(canAccess('data-engineer', 'bronze', 'bronze.clientes_raw').access).toBe('masked');
    expect(canAccess('data-engineer', 'bronze', 'bronze.clientes_raw', 'cityRaw').access).toBe('allow');
    for (const r of ROLES) expect(canAccess(r, 'bronze', 'bronze.clientes_raw', 'email').reason.length, r).toBeGreaterThan(10);
  });

  it('el Auditor lee metadatos, recepciones y manifiestos de todas las capas, pero no payloads restringidos', () => {
    for (const layer of ['bronze', 'silver', 'gold'] as const) for (const ds of ['metadata', 'receipts', 'manifest']) expect(canAccess('auditor', layer, ds).access, `${layer}/${ds}`).toBe('allow');
    expect(canAccess('auditor', 'bronze', 'bronze.clientes_raw', 'email').access).toBe('deny');
    expect(canAccess('auditor', 'bronze', 'bronze.clientes_raw', 'documento').access).toBe('deny');
    expect(canAccess('consumidor', 'bronze', 'receipts').access).toBe('deny');
  });

  it('se deniega por defecto ante rol, capa, dataset o columna desconocidos, y el enmascarado no revela el valor', () => {
    expect(canAccess('intruso' as never, 'gold', 'gold.ventas_por_ciudad').access).toBe('deny');
    expect(canAccess('data-owner', 'publish', 'gold.ventas_por_ciudad').access).toBe('deny');
    expect(canAccess('data-owner', 'gold', 'gold.inventado').access).toBe('deny');
    expect(canAccess('data-owner', 'gold', 'gold.ventas_por_ciudad', 'inventada').access).toBe('deny');
    expect(canAccess('data-owner', 'bronze', 'gold.ventas_por_ciudad').access).toBe('deny'); // dataset de otra capa
    expect(canAccess('consumidor', 'gold', 'gold.ventas_detalle').access).toBe('deny');
    expect(maskValue('cliente01@ejemplo.test')).not.toContain('cliente01'); expect(maskValue('ab')).toBe('**');
  });
});

describe('D.1 retención por capa y eliminación controlada', () => {
  it('Bronze elimina los atributos restringidos tras N versiones: registra responsable, motivo y hash; conserva filas, identidad y cifras', () => {
    const { state } = scenarioV2();
    const before = state.bronze;
    const r = applyBronzeRetention(state, 0, { by: 'data-custodian', reason: 'vence la retención de datos personales', at: 9000 });
    expect(r.error).toBeUndefined(); expect(r.action).toMatchObject({ kind: 'retention-delete-attributes', by: 'data-custodian', reason: 'vence la retención de datos personales', at: 9000, layer: 'bronze' });
    expect(r.state.bronze.length).toBe(before.length); // ninguna fila se borra
    const redacted = r.state.bronze.filter((b) => b.redaction);
    expect(redacted.length).toBe(r.action!.evidence.length); expect(redacted.length).toBeGreaterThan(0);
    for (const row of redacted) {
      expect(row.payload).not.toHaveProperty('email'); expect(row.payload).not.toHaveProperty('documento');
      const orig = before.find((b) => b.rowId === row.rowId)!;
      expect(row.recordId).toBe(orig.recordId);
      expect(row.redaction!.payloadHash).toBe(hashText(canonicalJson(orig.payload))); expect(row.redaction!.actionId).toBe(r.action!.actionId);
    }
    expect(JSON.stringify(r.state.catalogs)).not.toContain('ejemplo.test');
    expect(JSON.stringify(state.bronze)).toContain('ejemplo.test'); // el estado de entrada no se muta
    // las cifras ya publicadas no cambian y un reproceso desde Bronze depurado da el mismo Gold
    expect(total(r.state)).toBe(400000);
    const again = runPipeline(r.state, { kind: 'reprocess' });
    expect(total(again.state)).toBe(400000);
    // es idempotente y queda en el registro de acciones
    const second = applyBronzeRetention(r.state, 0, actor);
    expect(second.action).toBeNull(); expect(second.state).toBe(r.state);
    expect(r.state.actions).toHaveLength(1);
  });

  it('keepVersions protege las versiones recientes; los argumentos inválidos devuelven error y no modifican el lago', () => {
    const { state } = scenarioV2();
    const keepAll = applyBronzeRetention(state, 5, actor);
    expect(keepAll.action).toBeNull(); expect(keepAll.state.bronze.some((b) => b.redaction)).toBe(false);
    const keepOne = applyBronzeRetention(state, 1, actor);
    expect(keepOne.action).not.toBeNull();
    const keptRows = keepOne.state.bronze.filter((b) => !b.redaction && b.payload.email !== undefined);
    expect(keptRows.length).toBeGreaterThan(0); // las filas de la versión vigente conservan el payload
    for (const bad of [{ by: '', reason: 'x' }, { by: 'x', reason: ' ' }]) expect(applyBronzeRetention(state, 0, bad).error).toBeDefined();
    for (const k of [-1, 1.5, Number.NaN]) { const x = applyBronzeRetention(state, k, actor); expect(x.error).toBeDefined(); expect(x.state).toBe(state); }
  });

  it('Silver y Gold se purgan por keepLast con una acción registrada; la publicación vigente nunca se purga', () => {
    const { state } = scenarioV2();
    const r = applyLayerRetention(state, { silverKeepLast: 1, goldKeepLast: 1 }, actor);
    expect(r.action).toMatchObject({ kind: 'retention-purge', by: actor.by, reason: actor.reason });
    expect(r.action!.evidence.length).toBeGreaterThan(0);
    expect(goldAt(r.state, 'ventas_por_ciudad', 1)!.purged).toBe(true);
    expect(publishedOf(r.state, 'ventas_por_ciudad')!.purged).toBeFalsy(); expect(total(r.state)).toBe(400000);
    expect(goldAt(r.state, 'ventas_por_ciudad', 1)!.manifest.productVersion).toBe(1); // el manifiesto se conserva
    expect(applyLayerRetention(state, { silverKeepLast: 1, goldKeepLast: 1 }, { by: '', reason: 'x' }).error).toBeDefined();
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('D.2 evolución de esquemas', () => {
  const ingest = CONTRACTS_V1.find((c) => c.gate === 'ingest→bronze')!; // ventas: txn, cliente, importe, fecha, canal?
  // El contrato de ingestión v1 ya declara `canal` como opcional (I14): para evaluar «añadir canal» se parte del esquema sin esa columna.
  const withoutCanal: DataContract = { ...ingest, schema: ingest.schema.filter((f) => f.name !== 'canal') };
  const strictConsumer: SchemaConsumer = { id: 'tablero-estricto', columns: ['txn', 'importe'], strictSchema: true };
  const mode = (c: DataContract, compatibility: DataContract['compatibility']): DataContract => ({ ...c, compatibility });

  it('columna opcional nueva `canal` → compatible; con un consumidor de esquema estricto o sin garantías → migración', () => {
    const e = evaluateSchemaChange(withoutCanal, { kind: 'optional-column', column: 'canal' }, DEFAULT_CONSUMERS);
    expect(e.compatibility).toBe('compatible'); expect(e.affectedConsumers).toEqual([]); expect(e.migration).toBeUndefined(); expect(e.reasons.length).toBeGreaterThan(0);
    const s = evaluateSchemaChange(withoutCanal, { kind: 'optional-column', column: 'canal' }, [...DEFAULT_CONSUMERS, strictConsumer]);
    expect(s.compatibility).toBe('migration'); expect(s.affectedConsumers).toEqual(['tablero-estricto']);
    expect(evaluateSchemaChange(mode(withoutCanal, 'none'), { kind: 'optional-column', column: 'canal' }, DEFAULT_CONSUMERS).compatibility).toBe('migration');
    expect(evaluateSchemaChange(ingest, { kind: 'optional-column', column: 'canal' }, DEFAULT_CONSUMERS).compatibility).toBe('blocking'); // ya existe
  });

  it('columna obligatoria `canal` sin valor por defecto → migración con relleno del histórico; con valor por defecto y sin estrictos → compatible', () => {
    const e = evaluateSchemaChange(withoutCanal, { kind: 'required-column', column: 'canal' }, DEFAULT_CONSUMERS);
    expect(e.compatibility).toBe('migration'); expect(e.migration!.steps.join(' ')).toMatch(/Rellenar el histórico/); expect(e.migration!.sql).toContain('canal');
    expect(evaluateSchemaChange(withoutCanal, { kind: 'required-column', column: 'canal', hasDefault: true }, DEFAULT_CONSUMERS).compatibility).toBe('compatible');
    expect(evaluateSchemaChange(withoutCanal, { kind: 'required-column', column: 'canal', hasDefault: true }, [strictConsumer]).compatibility).toBe('migration');
  });

  it('`importe` de texto a decimal → migración con CAST; en modo full con consumidores que lo usan → bloqueante', () => {
    const e = evaluateSchemaChange(ingest, { kind: 'type-change', column: 'importe', newType: 'decimal' }, DEFAULT_CONSUMERS);
    expect(e.compatibility).toBe('migration'); expect(e.migration!.sql).toContain('CAST(importe AS DECIMAL(18,2))');
    expect(e.affectedConsumers).toEqual(['ventas_detalle', 'ventas_por_ciudad']);
    expect(evaluateSchemaChange(mode(ingest, 'full'), { kind: 'type-change', column: 'importe', newType: 'decimal' }, DEFAULT_CONSUMERS).compatibility).toBe('blocking');
    expect(evaluateSchemaChange(ingest, { kind: 'type-change', column: 'importe', newType: 'string' }, DEFAULT_CONSUMERS).compatibility).toBe('compatible'); // sin cambio efectivo
    expect(evaluateSchemaChange(ingest, { kind: 'type-change', column: 'importe' }, DEFAULT_CONSUMERS).compatibility).toBe('blocking');
  });

  it('renombrar `cliente`: migración (alias) si los consumidores la leen con alias; bloqueante si alguno la usa sin alias; la clave nunca se renombra', () => {
    const rename = { kind: 'rename', column: 'cliente', to: 'client_id' } as const;
    const unaliased = evaluateSchemaChange(ingest, rename, DEFAULT_CONSUMERS);
    expect(unaliased.compatibility).toBe('blocking'); expect(unaliased.affectedConsumers).toEqual(['ventas_detalle', 'ventas_por_ciudad']);
    const aliased = DEFAULT_CONSUMERS.map((c) => ({ ...c, aliasedColumns: ['cliente'] }));
    const m = evaluateSchemaChange(ingest, rename, aliased);
    expect(m.compatibility).toBe('migration'); expect(m.migration!.sql).toMatch(/CREATE VIEW/); expect(m.migration!.steps.join(' ')).toMatch(/alias/i);
    const partial = evaluateSchemaChange(ingest, rename, [aliased[0], DEFAULT_CONSUMERS[1]]);
    expect(partial.compatibility).toBe('blocking'); expect(partial.affectedConsumers).toEqual(['ventas_por_ciudad']);
    expect(evaluateSchemaChange(ingest, { kind: 'rename', column: 'txn', to: 'id' }, aliased).compatibility).toBe('blocking'); // clave
    expect(evaluateSchemaChange(ingest, { kind: 'rename', column: 'inexistente', to: 'x' }, aliased).compatibility).toBe('blocking');
  });

  it('eliminar `fecha` (usada por ventas_detalle) → bloqueante; eliminar una columna que nadie usa es admisible', () => {
    const e = evaluateSchemaChange(ingest, { kind: 'drop', column: 'fecha' }, DEFAULT_CONSUMERS);
    expect(e.compatibility).toBe('blocking'); expect(e.affectedConsumers).toEqual(['ventas_detalle']);
    expect(evaluateSchemaChange(ingest, { kind: 'drop', column: 'canal' }, DEFAULT_CONSUMERS).compatibility).toBe('compatible');
    expect(evaluateSchemaChange(ingest, { kind: 'drop', column: 'txn' }, []).compatibility).toBe('blocking'); // clave
    expect(evaluateSchemaChange(mode(ingest, 'none'), { kind: 'drop', column: 'canal' }, DEFAULT_CONSUMERS).compatibility).toBe('migration');
  });

  it('campo anidado: CSV no lo admite (bloqueante), JSON opcional es compatible, JSON con consumidor estricto o SQL exige migración', () => {
    expect(evaluateSchemaChange(ingest, { kind: 'nested-field', column: 'cliente.direccion', format: 'CSV' }, DEFAULT_CONSUMERS).compatibility).toBe('blocking');
    expect(evaluateSchemaChange(ingest, { kind: 'nested-field', column: 'cliente.direccion', format: 'JSON' }, DEFAULT_CONSUMERS).compatibility).toBe('compatible');
    expect(evaluateSchemaChange(ingest, { kind: 'nested-field', column: 'cliente.direccion' }, [strictConsumer]).compatibility).toBe('migration');
    expect(evaluateSchemaChange(ingest, { kind: 'nested-field', column: 'cliente.direccion', format: 'SQL' }, DEFAULT_CONSUMERS).compatibility).toBe('migration');
  });

  it('esquema incompatible: sin la clave o sin columnas que usan los consumidores → bloqueante; cambios de tipo o columnas nuevas obligatorias → migración; equivalente → compatible', () => {
    const f = (name: string, type: FieldSpec['type'] = 'string', required = true): FieldSpec => ({ name, type, required });
    const keep = ingest.schema;
    expect(evaluateSchemaChange(ingest, { kind: 'incompatible-schema', column: '*', newSchema: keep.filter((x) => x.name !== 'txn') }, DEFAULT_CONSUMERS).compatibility).toBe('blocking');
    expect(evaluateSchemaChange(ingest, { kind: 'incompatible-schema', column: '*', newSchema: keep.filter((x) => x.name !== 'fecha') }, DEFAULT_CONSUMERS).compatibility).toBe('blocking');
    expect(evaluateSchemaChange(ingest, { kind: 'incompatible-schema', column: '*', newSchema: [...keep.filter((x) => x.name !== 'importe'), f('importe', 'integer')] }, DEFAULT_CONSUMERS).compatibility).toBe('migration');
    expect(evaluateSchemaChange(ingest, { kind: 'incompatible-schema', column: '*', newSchema: [...keep, f('region')] }, DEFAULT_CONSUMERS).compatibility).toBe('migration');
    expect(evaluateSchemaChange(ingest, { kind: 'incompatible-schema', column: '*', newSchema: keep }, DEFAULT_CONSUMERS).compatibility).toBe('compatible');
  });

  it('la evaluación es pura: no muta el contrato ni los consumidores, y el resultado es determinista', () => {
    const before = JSON.stringify([ingest, DEFAULT_CONSUMERS]);
    const a = evaluateSchemaChange(ingest, { kind: 'drop', column: 'fecha' }, DEFAULT_CONSUMERS);
    const b = evaluateSchemaChange(ingest, { kind: 'drop', column: 'fecha' }, DEFAULT_CONSUMERS);
    expect(a).toEqual(b); expect(JSON.stringify([ingest, DEFAULT_CONSUMERS])).toBe(before);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('D.4 Backfill, restauración, rollback y tiempos', () => {
  const invalid = (r: PipelineRun) => r.outcome === 'failed' && (r.configErrors?.length ?? 0) > 0;

  it('Backfill por fechas: reprocesa solo el intervalo y el candidato es un Silver completo (partición + resto vigente); las filas fuera del intervalo se conservan', () => {
    const { state } = scenarioV2();
    const base = silverAt(state, 2)!;
    const r = runPipeline(state, { kind: 'backfill', interval: { from: '2026-12-03', to: '2026-12-03' }, rules: RULES_V2 });
    expect(r.run.kind).toBe('backfill');
    const sv = silverAt(r.state, r.run.silverVersion!)!;
    expect(sv.backfill).toMatchObject({ baseSilverVersion: 2, writePolicy: 'replace-partition', reprocessedRecordIds: ['R07', 'R08'] });
    const outside = base.rows.filter((x) => !['R07', 'R08'].includes(x.recordId)).map((x) => x.recordId).sort();
    expect(sv.rows.map((x) => x.recordId)).toEqual(expect.arrayContaining(outside));
    expect(sv.rows.map((x) => x.recordId).sort()).toEqual(['R01', 'R02', 'R04', 'R06', 'R07', 'R08']);
    expect(sv.originals).toBe(base.originals);
    expect(total(r.state)).toBe(400000);
    expect(goldAt(r.state, 'ventas_por_ciudad', 2)!.summary!.total).toBe(400000); // las versiones anteriores no se tocan
  });

  it('una ejecución parcial declara su cobertura y nunca sustituye en silencio la publicación vigente con un candidato que no pasa el gate', () => {
    const { state } = scenarioV2();
    const strict = runPipeline(state, { kind: 'backfill', interval: { batches: ['B-2026-12-03'] }, policy: 'block-all', catalogVersion: 'cat-v1' });
    expect(strict.run.outcome).toBe('blocked'); expect(JSON.stringify(strict.state.published)).toBe(JSON.stringify(state.published)); expect(total(strict.state)).toBe(400000);
    const ok = runPipeline(state, { kind: 'backfill', interval: { batches: ['B-2026-12-02'] }, rules: RULES_V2 });
    expect(publishedOf(ok.state, 'ventas_por_ciudad')!.completeness).toMatchObject({ scope: 'backfill', complete: true });
    expect(ok.run.operations.map((o) => o.result)).toEqual(expect.arrayContaining(['backfill: candidato', 'backfill: validación', 'backfill: confirmación', 'published']));
    // writePolicy 'merge' también está declarada
    const merge = runPipeline(state, { kind: 'backfill', interval: { batches: ['B-2026-12-02'] }, writePolicy: 'merge' });
    expect(silverAt(merge.state, merge.run.silverVersion!)!.backfill!.writePolicy).toBe('merge');
  });

  it('el intervalo se valida como dato: lotes o fechas (no ambos), fechas existentes y desde ≤ hasta, o falta del intervalo', () => {
    const { state } = scenarioV2();
    const bad: Record<string, unknown>[] = [
      { kind: 'backfill' }, { kind: 'backfill', interval: {} }, { kind: 'backfill', interval: { batches: [] } }, { kind: 'backfill', interval: { batches: ['B'], from: '2026-12-01', to: '2026-12-02' } },
      { kind: 'backfill', interval: { from: '2026-12-05', to: '2026-12-01' } }, { kind: 'backfill', interval: { from: '2026-11-31', to: '2026-12-01' } }, { kind: 'reprocess', interval: { batches: ['B'] } },
      { kind: 'backfill', interval: { batches: ['B'] }, writePolicy: 'xyz' }, { kind: 'backfill', interval: { batches: ['B'] }, silverWriteMode: 'append' },
    ];
    for (const req of bad) { const r = runPipeline(state, req as never); expect(invalid(r.run), JSON.stringify(req)).toBe(true); const data = (x: LakeState) => JSON.stringify([x.bronze, x.silverVersions, x.goldVersions, x.published]); expect(data(r.state), JSON.stringify(req)).toBe(data(state)); }
  });

  it('rollback mueve el puntero a una versión anterior sin crear versiones ni borrar nada, con responsable y motivo', () => {
    const { state } = scenarioV2();
    const r = rollbackPublication(state, 'ventas_por_ciudad', 1, { by: 'data-owner', reason: 'cifra @2 en revisión', at: 7000 });
    expect(r.error).toBeUndefined(); expect(r.action).toMatchObject({ kind: 'rollback', by: 'data-owner', reason: 'cifra @2 en revisión', at: 7000, productId: 'ventas_por_ciudad', details: { from: 2, to: 1 } });
    expect(r.state.published.ventas_por_ciudad).toBe(1); expect(total(r.state)).toBe(280000);
    expect(r.state.goldVersions.length).toBe(state.goldVersions.length); // no crea versiones
    expect(goldAt(r.state, 'ventas_por_ciudad', 2)).toMatchObject({ publication: 'superseded' }); expect(goldAt(r.state, 'ventas_por_ciudad', 2)!.summary!.total).toBe(400000);
    expect(r.state.published.ventas_detalle).toBe(state.published.ventas_detalle); // otro producto intacto
    expect(state.published.ventas_por_ciudad).toBe(2); // entrada inmutable
    // y se puede volver a avanzar
    const fwd = rollbackPublication(r.state, 'ventas_por_ciudad', 2, actor);
    expect(total(fwd.state)).toBe(400000); expect(fwd.state.actions).toHaveLength(2);
  });

  it('el rollback rechaza destinos inválidos: sin responsable o motivo, inexistente, ya vigente, nunca publicado o purgado', () => {
    const { state } = scenarioV2();
    expect(rollbackPublication(state, 'ventas_por_ciudad', 1, { by: '', reason: 'x' }).error).toBeDefined();
    expect(rollbackPublication(state, 'ventas_por_ciudad', 1, { by: 'x', reason: '' }).error).toBeDefined();
    expect(rollbackPublication(state, 'ventas_por_ciudad', 99, actor).error).toMatch(/No existe/);
    expect(rollbackPublication(state, 'ventas_por_ciudad', 2, actor).error).toMatch(/ya es la versión vigente/);
    const failed = runPipeline(state, { kind: 'reprocess', failPublish: true });
    const gv = failed.state.goldVersions.find((g) => g.publication === 'failed')!;
    expect(rollbackPublication(failed.state, gv.productId, gv.version, actor).error).toMatch(/nunca se publicó/);
    const purged = applyLayerRetention(state, { silverKeepLast: null, goldKeepLast: 1 }, actor).state;
    expect(rollbackPublication(purged, 'ventas_por_ciudad', 1, actor).error).toMatch(/purgada/);
    for (const r of [rollbackPublication(state, 'ventas_por_ciudad', 99, actor), rollbackPublication(state, 'ventas_por_ciudad', 2, actor)]) expect(r.state).toBe(state);
  });

  it('restauración copia una versión antigua COMO versión nueva y la publica; la versión copiada no se toca', () => {
    const { state } = scenarioV2();
    const r = restoreVersion(state, 'ventas_por_ciudad', 1, { by: 'data-steward', reason: 'restaurar cifra auditada', at: 8000 });
    expect(r.error).toBeUndefined(); expect(r.version!.version).toBe(3); expect(r.state.published.ventas_por_ciudad).toBe(3); expect(total(r.state)).toBe(280000);
    expect(r.version!.manifest.restoredFrom).toEqual({ productId: 'ventas_por_ciudad', version: 1 }); expect(r.version!.manifest.publishedAt).toBe(8000);
    expect(goldAt(r.state, 'ventas_por_ciudad', 1)).toEqual(goldAt(state, 'ventas_por_ciudad', 1)); // @1 intacta (incluida su publicación)
    expect(goldAt(r.state, 'ventas_por_ciudad', 2)!.publication).toBe('superseded');
    expect(r.state.goldVersions.length).toBe(state.goldVersions.length + 1);
    expect(r.action).toMatchObject({ kind: 'restore', details: { from: 1, to: 3, supersedes: 2 } });
    expect(restoreVersion(state, 'ventas_por_ciudad', 1, { by: '', reason: 'x' }).error).toBeDefined();
    expect(restoreVersion(state, 'ventas_por_ciudad', 42, actor).error).toMatch(/No existe/);
  });

  it('la consulta histórica y el retroceso pedagógico son de solo lectura: no modifican el lago', () => {
    const { state } = scenarioV2();
    const before = JSON.stringify(state);
    goldAt(state, 'ventas_por_ciudad', 1); silverAt(state, 1); publicationTimeline(state, 'ventas_por_ciudad'); publishedAtTime(state, 'ventas_por_ciudad', 1);
    expect(JSON.stringify(state)).toBe(before);
  });

  it('línea de tiempo de publicación: publicaciones, rollback y restauración en orden, y la versión vigente en cada instante', () => {
    const { state } = scenarioV2();
    const t1 = state.goldVersions.find((g) => g.productId === 'ventas_por_ciudad' && g.version === 1)!.manifest.publishedAt!;
    const t2 = state.goldVersions.find((g) => g.productId === 'ventas_por_ciudad' && g.version === 2)!.manifest.publishedAt!;
    expect(t2).toBeGreaterThan(t1);
    const rb = rollbackPublication(state, 'ventas_por_ciudad', 1, { by: 'data-owner', reason: 'r', at: t2 + 100 });
    const rs = restoreVersion(rb.state, 'ventas_por_ciudad', 2, { by: 'data-owner', reason: 'r', at: t2 + 200 });
    expect(publicationTimeline(rs.state, 'ventas_por_ciudad').map((e) => `${e.kind}@${e.version}`)).toEqual(['publish@1', 'publish@2', 'rollback@1', 'restore@3']);
    expect(publishedAtTime(rs.state, 'ventas_por_ciudad', t1 - 1)).toBeNull();
    expect(publishedAtTime(rs.state, 'ventas_por_ciudad', t1)).toBe(1); expect(publishedAtTime(rs.state, 'ventas_por_ciudad', t2)).toBe(2);
    expect(publishedAtTime(rs.state, 'ventas_por_ciudad', t2 + 150)).toBe(1); expect(publishedAtTime(rs.state, 'ventas_por_ciudad', t2 + 250)).toBe(3);
  });

  it('cuatro tiempos y versiones de dataset y de contrato separadas en el manifiesto', () => {
    const { state } = scenarioV2();
    const m = publishedOf(state, 'ventas_por_ciudad')!.manifest;
    expect(m.times).toMatchObject({ dataTime: { from: '2026-11-30', to: '2026-12-03' } });
    expect(m.times!.ingestedAt).toBeLessThanOrEqual(m.times!.processedAt); expect(m.times!.processedAt).toBeLessThanOrEqual(m.times!.publishedAt!);
    expect(m.datasetVersions).toEqual({ bronze: 2, catalog: 'cat-v2', silver: 2 }); expect(Object.values(m.contractVersions)).toEqual(['1.0', '1.0', '1.0', '1.0']);
    expect(m.rulesVersion).toBe('rules-v1');
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('D.5 reglas y contratos versionados; oráculo con rules-v2', () => {
  it('diffRules describe reglas añadidas, retiradas y modificadas, y es vacío entre versiones idénticas', () => {
    const d = diffRules(RULES_V1, RULES_V2);
    expect(d).toMatchObject({ fromVersion: 'rules-v1', toVersion: 'rules-v2', removed: [], changed: [] });
    expect(d.added.map((r) => r.id)).toEqual(['R-IMPORTE-MINIMO']); expect(d.added[0].params).toEqual({ min: 50000 });
    const back = diffRules(RULES_V2, RULES_V1);
    expect(back.removed.map((r) => r.id)).toEqual(['R-IMPORTE-MINIMO']); expect(back.added).toEqual([]);
    expect(diffRules(RULES_V1, RULES_V1)).toMatchObject({ added: [], removed: [], changed: [] });
    const tweaked = { version: 'rules-v1b', rules: RULES_V1.rules.map((r) => (r.id === 'R-REFERENCIAL-CLIENTE' ? { ...r, severity: 'error' as const, version: '2' } : r)) };
    const c = diffRules(RULES_V1, tweaked);
    expect(c.changed).toHaveLength(1); expect(c.changed[0].id).toBe('R-REFERENCIAL-CLIENTE');
    expect(c.changed[0].changes.map((x) => x.field).sort()).toEqual(['severity', 'version']);
  });

  it('diffContracts entre contracts-v1 y contracts-v2 describe versión, reglas y esquema; es vacío entre idénticos', () => {
    expect(diffContracts(CONTRACTS_V1, CONTRACTS_V1)).toEqual([]);
    const d = diffContracts(CONTRACTS_V1, CONTRACTS_V2);
    expect(d.map((x) => x.gate).sort()).toEqual(['bronze→silver', 'gold→consumo', 'ingest→bronze', 'silver→gold']);
    for (const x of d) { expect(x.status).toBe('changed'); expect(x.changes.find((c) => c.what === 'version')).toEqual({ what: 'version', from: '1.0', to: '2.0' }); }
    const bs = d.find((x) => x.gate === 'bronze→silver')!;
    expect(bs.changes.find((c) => c.what === 'rules')!.to).toContain('R-IMPORTE-MINIMO'); expect(bs.changes.find((c) => c.what === 'rules')!.from).not.toContain('R-IMPORTE-MINIMO');
    expect(bs.changes.some((c) => c.what === 'schema:canal' && c.from === '—')).toBe(true);
    expect(diffContracts([], CONTRACTS_V2).every((x) => x.status === 'added')).toBe(true);
  });

  it('el motor ejecuta con rules-v2 y contracts-v2 como datos: Gold 360.000, manifiesto con rules-v2 y contratos 2.0, y @2 sigue consultable', () => {
    const v2 = scenarioV2();
    const r = runPipeline(v2.state, { kind: 'reprocess', rulesVersion: 'rules-v2', contractVersion: '2.0' });
    expect(r.run.outcome).toBe('published'); expect(total(r.state)).toBe(360000);
    const m = publishedOf(r.state, 'ventas_por_ciudad')!.manifest;
    expect(m.rulesVersion).toBe('rules-v2'); expect(Object.values(m.contractVersions)).toEqual(['2.0', '2.0', '2.0', '2.0']);
    expect(goldAt(r.state, 'ventas_por_ciudad', 2)!.summary!.total).toBe(400000); expect(goldAt(r.state, 'ventas_por_ciudad', 2)!.manifest.rulesVersion).toBe('rules-v1');
    for (const bad of [{ rulesVersion: 'rules-v9' }, { contractVersion: '9.0' }]) expect(runPipeline(v2.state, { kind: 'reprocess', ...bad }).run.outcome).toBe('failed');
  });

  it('el oráculo incorpora rules-v2 por su cuenta y coincide con el motor en v1, v2 y v3 con cada política', () => {
    const engine = (s: LakeState, run: PipelineRun) => {
      const sv = silverAt(s, run.silverVersion!)!;
      const g = goldAt(s, 'ventas_por_ciudad', run.goldVersions.ventas_por_ciudad!)!;
      return {
        accepted: sv.rows.map((x) => x.recordId).sort(), rejected: sv.quarantine.filter((q) => q.category === 'rejected').map((q) => q.recordId).sort(),
        duplicates: sv.quarantine.filter((q) => q.category === 'duplicate-excess').map((q) => q.recordId).sort(), total: g.summary?.total ?? null,
        byCity: Object.fromEntries(cityRowsOf(g).map((c) => [c.city, { n: c.transactions, total: c.total }])),
      };
    };
    const oracle = (v: 'v1' | 'v2' | 'v3', policy: PromotionPolicy) => { const o = referenceScenario(v, policy, [], 'rules-v2'); return { accepted: [...o.accepted].sort(), rejected: [...o.rejected].sort(), duplicates: [...o.duplicates].sort(), total: o.total, byCity: o.byCity }; };
    for (const policy of POLICIES) {
      const a = runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy, rules: RULES_V2 });
      expect(engine(a.state, a.run), `v1 ${policy}`).toEqual(oracle('v1', policy));
      const b = runPipeline(a.state, { kind: 'reprocess', deliveries: [EVENT_COR_001, EVENT_CAT_V2], policy, rules: RULES_V2 });
      expect(engine(b.state, b.run), `v2 ${policy}`).toEqual(oracle('v2', policy));
      const c = runPipeline(b.state, { kind: 'incremental', deliveries: [EVENT_R09], policy, rules: RULES_V2 });
      expect(engine(c.state, c.run), `v3 ${policy}`).toEqual(oracle('v3', policy));
    }
    expect(oracle('v2', 'reject-affected').total).toBe(360_000);
    expect(oracle('v2', 'reject-affected').rejected).toEqual(['R05', 'R06']);
    expect(oracle('v3', 'reject-affected').rejected).toEqual(['R05', 'R06', 'R09']); // R09 (20.000) también queda bajo el mínimo
    expect(oracle('v3', 'reject-affected').total).toBe(360_000);
    // sin rules-v2 el oráculo conserva las cifras normativas
    expect(referenceScenario('v2', 'reject-affected', [], 'rules-v1').total).toBe(400_000);
    expect(referenceScenario('v3').total).toBe(420_000);
  });

  it('el oráculo sigue sin importar nada del motor: solo types y scenario', () => {
    const src = readFileSync('src/simulations/medallion/domain/reference.ts', 'utf8');
    const imports = [...src.matchAll(/^\s*import\s[^;]*?from\s*['"]([^'"]+)['"]/gms)].map((m) => m[1]);
    expect(imports.sort()).toEqual(['./scenario', './types']);
    expect(src).not.toMatch(/RULES_V2|diffRules|from '\.\/rules'/);
  });
});
