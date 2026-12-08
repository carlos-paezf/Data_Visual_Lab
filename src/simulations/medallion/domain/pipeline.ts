import { CONTRACTS_V1, CONTRACT_SETS, GOLD_CITY_SCHEMA, contractFor, contractVersions, validateContractSet, validateExceptionGrants, validateRows } from './contracts';
import { deepFreeze } from './freeze';
import { decideGate, evaluateConditions, gateAdvances, isProblem } from './gate';
import { exposedClassification } from './governance';
import { PRODUCT_IDS, aggregateByCity, buildCandidate, cityRowsOf, nonPublishable, publishVersion, supersede } from './gold';
import { ingestDelivery, salesRows } from './ingest';
import { SOURCES } from './scenario';
import { DataError, canonicalJson, clip, cloneData, hashText, own, setOwn } from './safe';
import { RULESETS, RULES_V1, isRecord, parseCorrectionDate, parseStrictDate, validateRuleSet } from './rules';
import { buildSilver, compareByPrecedence, contestOfBase, crossBatchDuplicatesOf, describeBase, reconcileQuarantine, silverTotal } from './silver';
import { catalogAt, goldAt, publishedOf, silverAt } from './versions';
import { DATASET_IDS, PROMOTION_POLICIES, RUN_KINDS, SILVER_WRITE_MODES, SOURCE_IDS, WRITE_POLICIES } from './types';
import type {
  BackfillInfo, BackfillInterval, BronzeRow, BronzeVersion, CatalogVersion, Checkpoint, Completeness, ConfigError, Correction, Counters, CounterKey, DataContract, DraftOperation, GateDecision, GoldRow,
  LakeState, Operation, PipelineRun, ProductId, ProductVersion, PromotionPolicy, QuarantineEntry, RunIncident, RunKind, RunOutcome, RunRequest, RunView, RuleSet, SilverRow, SilverVersion, SilverWriteMode,
  ExceptionGrant, Delivery, WritePolicy, CheckResult, IngestionEvent, ReviewInfo, SourceId,
} from './types';

/**
 * Orquestación: `runPipeline(state, request) → { state, run }`. Función pura; el estado de entrada no se modifica.
 * Publicación atómica: Gold se calcula como candidato en un área separada y la publicación vigente solo cambia si el
 * gate `gold→consumo` autoriza y la escritura termina. Cualquier fallo deja la publicación anterior intacta.
 */

const pad = (n: number, w: number) => String(n).padStart(w, '0');
const nextVersion = (xs: readonly { readonly version: number }[]) => Math.max(0, ...xs.map((x) => x.version)) + 1;

const gateOp = (g: GateDecision, layer: Operation['layer']): DraftOperation => ({
  layer, kind: 'gate-decision', input: { gate: g.gate, policy: g.policy, checks: g.checks.length }, output: { decision: g.decision, promoted: g.promoted.length, held: g.held.length, exceptions: g.exceptions.length },
  result: g.decision, evidence: g.reasons.join(' | ') || `${g.checks.length} comprobaciones sin incumplimientos`, state: gateAdvances(g) ? 'applied' : 'blocked',
  lineage: { from: [], to: [] }, effect: { recordIds: [], location: null, counters: {} },
});

/** Valida la petición como dato: enumerados exactos (sin `trim`), `at` entero no negativo y no anterior al reloj, entregas bien formadas. */
function validateRequest(req: RunRequest, clock: number): ConfigError[] {
  const errors: ConfigError[] = [];
  const err = (code: ConfigError['code'], path: string, message: string) => errors.push({ code, path: clip(path, 300), message: clip(message, 400) });
  const kind: unknown = own(req, 'kind'); const policy: unknown = own(req, 'policy'); const mode: unknown = own(req, 'silverWriteMode'); const at: unknown = own(req, 'at');
  if (typeof kind !== 'string' || !(RUN_KINDS as readonly string[]).includes(kind)) err('invalid-value', '$.kind', `Tipo de ejecución no válido: ${clip(kind)}`);
  if (policy !== undefined && (typeof policy !== 'string' || !(PROMOTION_POLICIES as readonly string[]).includes(policy))) err('invalid-value', '$.policy', `Política de promoción no válida: ${clip(policy)}`);
  if (mode !== undefined && (typeof mode !== 'string' || !(SILVER_WRITE_MODES as readonly string[]).includes(mode))) err('invalid-value', '$.silverWriteMode', `Modo de escritura no válido: ${clip(mode)}`);
  if (at !== undefined) {
    // R4-11: acotado a Number.MAX_SAFE_INTEGER (un `at` mayor haría que el reloj deje de avanzar: `at + 1` no se distinguiría de `at`).
    if (typeof at !== 'number' || !Number.isSafeInteger(at) || at < 0) err('invalid-value', '$.at', 'El instante de la ejecución (at) debe ser un entero no negativo y no superar Number.MAX_SAFE_INTEGER');
    else if (at < clock) err('invalid-value', '$.at', `El instante de la ejecución (at = ${at}) no puede ser anterior al reloj del lago (${clock})`);
  }
  for (const k of ['idempotentIngest', 'applyCorrections', 'failPublish', 'failSilverWrite', 'confirmPartial'] as const) {
    const v = own(req, k);
    if (v !== undefined && typeof v !== 'boolean') err('invalid-type', `$.${k}`, `${k} debe ser booleano`);
  }
  const fo = own(req, 'failOperation'); const cfault = own(req, 'checkpointFault'); const wpol = own(req, 'writePolicy');
  if (fo !== undefined && fo !== 'normalize') err('invalid-value', '$.failOperation', `Operación de fallo no válida: ${clip(fo)}`);
  if (cfault !== undefined && cfault !== 'lost' && cfault !== 'inconsistent') err('invalid-value', '$.checkpointFault', `Fallo de checkpoint no válido: ${clip(cfault)}`);
  if (wpol !== undefined && (typeof wpol !== 'string' || !(WRITE_POLICIES as readonly string[]).includes(wpol))) err('invalid-value', '$.writePolicy', `Política de escritura no válida: ${clip(wpol)}`);
  for (const k of ['rulesVersion', 'contractVersion'] as const) { const v = own(req, k); if (v !== undefined && (typeof v !== 'string' || v === '')) err('invalid-type', `$.${k}`, `${k} debe ser texto no vacío`); }
  const prods = own(req, 'products');
  if (prods !== undefined && (!Array.isArray(prods) || prods.length === 0 || prods.some((x) => typeof x !== 'string' || !(PRODUCT_IDS as readonly string[]).includes(x)))) err('invalid-value', '$.products', 'products debe ser una lista no vacía de productos conocidos');
  const esrc = own(req, 'expectedSources');
  if (esrc !== undefined && (!Array.isArray(esrc) || esrc.length === 0 || esrc.some((x) => typeof x !== 'string' || !(SOURCE_IDS as readonly string[]).includes(x)))) err('invalid-value', '$.expectedSources', 'expectedSources debe ser una lista no vacía de fuentes conocidas');
  const pcols = own(req, 'productColumns');
  if (pcols !== undefined) {
    if (!isRecord(pcols)) err('invalid-type', '$.productColumns', 'productColumns debe ser un objeto');
    else for (const [k, v] of Object.entries(pcols)) if (!(PRODUCT_IDS as readonly string[]).includes(k) || !Array.isArray(v) || v.some((x) => typeof x !== 'string' || x === '')) err('invalid-value', `$.productColumns.${clip(k, 60)}`, 'Cada producto conocido admite una lista de nombres de columna');
  }
  const incs = own(req, 'incidents');
  if (incs !== undefined && (!Array.isArray(incs) || incs.some((x) => typeof x !== 'string'))) err('invalid-type', '$.incidents', 'incidents debe ser una lista de textos');
  const interval = own(req, 'interval');
  if (interval !== undefined) {
    if (kind !== 'backfill' && kind !== 'retry') err('invalid-value', '$.interval', 'El intervalo solo se admite en ejecuciones backfill (o retry de un backfill)');
    err2(validateInterval(interval), errors);
  } else if (kind === 'backfill') err('missing-field', '$.interval', 'Un Backfill exige el intervalo reprocesado');
  if (kind === 'backfill' && mode !== undefined) err('invalid-value', '$.silverWriteMode', 'Un Backfill usa writePolicy, no silverWriteMode');
  const cv = own(req, 'catalogVersion');
  if (cv !== undefined && typeof cv !== 'string') err('invalid-type', '$.catalogVersion', 'catalogVersion debe ser texto');
  const deliveries = own(req, 'deliveries');
  if (deliveries !== undefined) {
    if (!Array.isArray(deliveries)) err('invalid-type', '$.deliveries', 'Las entregas deben ser una lista');
    else deliveries.forEach((d: unknown, i: number) => {
      const p = `$.deliveries[${i}]`;
      if (!isRecord(d)) return err('not-an-object', p, 'La entrega debe ser un objeto');
      if (typeof own(d, 'eventId') !== 'string' || own(d, 'eventId') === '') err('missing-field', `${p}.eventId`, 'Falta eventId');
      if (typeof own(d, 'batchId') !== 'string') err('missing-field', `${p}.batchId`, 'Falta batchId');
      const src = own(d, 'sourceId'); const ds = own(d, 'dataset'); const ra = own(d, 'receivedAt'); const fl = own(d, 'failure'); const recs = own(d, 'records');
      if (typeof src !== 'string' || !(SOURCE_IDS as readonly string[]).includes(src)) err('invalid-value', `${p}.sourceId`, `Fuente no válida: ${clip(src)}`);
      if (typeof ds !== 'string' || !(DATASET_IDS as readonly string[]).includes(ds)) err('invalid-value', `${p}.dataset`, `Dataset no válido: ${clip(ds)}`);
      if (typeof ra !== 'number' || !Number.isSafeInteger(ra) || ra < 0 || ra >= Number.MAX_SAFE_INTEGER) err('invalid-value', `${p}.receivedAt`, 'receivedAt debe ser un entero no negativo menor que Number.MAX_SAFE_INTEGER');
      if (fl !== undefined && fl !== 'transport-error' && fl !== 'technical-reject') err('invalid-value', `${p}.failure`, `Fallo simulado no válido: ${clip(fl)}`);
      if (!Array.isArray(recs)) err('missing-field', `${p}.records`, 'Faltan los registros de la entrega');
      else recs.forEach((r: unknown, j: number) => {
        const q = `${p}.records[${j}]`;
        if (!isRecord(r)) return err('not-an-object', q, 'El registro debe ser un objeto');
        if (typeof own(r, 'recordId') !== 'string') err('missing-field', `${q}.recordId`, 'Falta recordId');
        const rs = own(r, 'sourceId');
        if (typeof rs !== 'string' || !(SOURCE_IDS as readonly string[]).includes(rs)) err('invalid-value', `${q}.sourceId`, `Fuente no válida: ${clip(rs)}`);
        if (!isRecord(own(r, 'payload'))) err('invalid-type', `${q}.payload`, 'La carga útil debe ser un objeto');
      });
    });
  }
  return errors;
}

/** Normaliza las concesiones vigentes para la huella: ordenadas por grantId y contenido. */
const normalizeGrants = (grants: readonly ExceptionGrant[]): string =>
  canonicalJson([...grants].map((g) => canonicalJson(g)).sort());

/**
 * Identidad determinista de las correcciones vigentes (VB-14, N2): cada corrección con su identificador y su contenido efectivo (objetivo, campo, valor,
 * autorización). Cualquier corrección añadida o distinta cambia la huella: la base APPEND deja de ser compatible y se reconstruye completa desde Bronze,
 * porque una corrección nueva sobre un registro ya procesado no se reaplicaría sobre la base.
 * El ORDEN DE LLEGADA forma parte de la identidad allí donde cambia el efecto: las correcciones de un mismo objetivo se aplican en el orden en que llegaron
 * (con el mismo campo, la última prevalece; con campos distintos, cambia el orden de `correctionIds` de la fila de Silver), así que el mismo conjunto en
 * otro orden NO comparte huella. El orden relativo entre objetivos distintos no tiene efecto alguno y no la altera.
 */
export const correctionSetIdentity = (corrections: readonly Correction[]): string => {
  const byTarget = new Map<string, string[]>();
  for (const c of corrections) {
    const entry = `${c.correctionId}|${canonicalJson(c)}`;
    const g = byTarget.get(c.targetRecordId);
    if (g) g.push(entry); else byTarget.set(c.targetRecordId, [entry]);
  }
  return hashText(canonicalJson([...byTarget.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))));
};

/** Contenido del catálogo que consume Silver (cliente → ciudad), no los atributos restringidos que la retención puede retirar. */
const catalogIdentity = (catalog: CatalogVersion | null): string =>
  catalog === null ? '∅' : `${catalog.version}:${hashText(canonicalJson(catalog.rows.map((r) => [r.customerId, r.cityRaw])))}`;

/** Filas de ventas cuyo payload fue depurado por la retención de Bronze: cambian los datos que ve una reconstrucción desde cero. */
const redactionIdentity = (sales: readonly BronzeRow[]): string => {
  const red = sales.filter((r) => r.redaction !== undefined).map((r) => `${r.rowId}:${r.redaction!.payloadHash}`).sort();
  return red.length === 0 ? '∅' : hashText(canonicalJson(red));
};

/**
 * ¿Puede `prev` servir de base para una escritura APPEND con la configuración actual? Huella idéntica salvo `bronze`; `writeMode` append en ambas;
 * y (VB-12) su promoción Bronze→Silver quedó resuelta (`authorized`/`partial`) con la escritura de Silver confirmada (checkpoint de Silver válido).
 * Una base retenida (blocked / review-required) no aporta un Silver legítimo: se reconstruye por completo desde Bronze.
 */
function appendBaseCompatible(s: LakeState, prev: SilverVersion, parts: Readonly<Record<string, string>>, writeMode: SilverWriteMode): boolean {
  if (prev.purged || prev.writeMode !== 'append' || writeMode !== 'append') return false;
  if (!gateAdvances(prev.gate) || !s.checkpoints.some((c) => c.runId === prev.runId && c.layer === 'silver' && c.valid)) return false;
  const prevParts = s.runs.find((r) => r.runId === prev.runId)?.configParts;
  if (!prevParts) return false;
  const keys = new Set([...Object.keys(prevParts), ...Object.keys(parts)]);
  for (const k of keys) if (k !== 'bronze' && prevParts[k] !== parts[k]) return false;
  return true;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** R2-05: registros que avanzaron a Silver por una excepción autorizada, con la concesión (`grantId`) que los dejó pasar. */
const exceptedRefs = (rows: readonly SilverRow[]): ReadonlyMap<string, string> => new Map(rows.filter((r) => r.exceptionRef !== undefined).map((r) => [r.recordId, r.exceptionRef!] as const));

/** Valida el intervalo de un Backfill: lotes concretos o rango de fechas de venta (aaaa-mm-dd existentes, desde ≤ hasta); nunca ambos. */
function validateInterval(v: unknown): ConfigError[] {
  const errors: ConfigError[] = [];
  const err = (path: string, message: string) => errors.push({ code: 'invalid-value', path, message: clip(message, 400) });
  if (!isRecord(v)) return [{ code: 'not-an-object', path: '$.interval', message: 'El intervalo debe ser un objeto' }];
  const batches = own(v, 'batches'); const from = own(v, 'from'); const to = own(v, 'to');
  if (batches !== undefined && (from !== undefined || to !== undefined)) err('$.interval', 'El intervalo es por lotes o por fechas, no ambos');
  else if (batches !== undefined) {
    if (!Array.isArray(batches) || batches.length === 0 || batches.some((b) => typeof b !== 'string' || b === '')) err('$.interval.batches', 'batches debe ser una lista no vacía de lotes');
  } else {
    const ok = (x: unknown) => typeof x === 'string' && ISO.test(x) && parseCorrectionDate(x) !== null;
    if (!ok(from) || !ok(to)) err('$.interval', 'Un intervalo por fechas exige from y to (aaaa-mm-dd existentes)');
    else if ((from as string) > (to as string)) err('$.interval', 'from no puede ser posterior a to');
  }
  return errors;
}
const err2 = (list: ConfigError[], target: ConfigError[]) => { target.push(...list); };

/** Última corrección de fecha por registro objetivo (N5: un índice en lugar de filtrar todas las correcciones por cada fila). */
const lastDateFixes = (corrections: readonly Correction[]): Map<string, Correction> => {
  const m = new Map<string, Correction>();
  for (const c of corrections) if (c.field === 'fecha') m.set(c.targetRecordId, c);
  return m;
};
const inInterval = (row: BronzeRow, interval: BackfillInterval, fixes: ReadonlyMap<string, Correction>): boolean => {
  if (interval.batches) return interval.batches.includes(row.batchId);
  const fix = fixes.get(row.recordId);
  const date = fix ? parseCorrectionDate(fix.value) : parseStrictDate(own<string>(row.payload, 'fecha'));
  return date !== null && date >= interval.from! && date <= interval.to!;
};

interface BackfillBuild {
  readonly rows: readonly SilverRow[]; readonly quarantine: readonly QuarantineEntry[]; readonly partQuarantine: readonly QuarantineEntry[]; readonly checks: readonly CheckResult[]; readonly gate: GateDecision;
  readonly operations: readonly DraftOperation[]; readonly originals: number; readonly heldValid: number; readonly processedRowIds: readonly string[]; readonly info: BackfillInfo; readonly partRecordIds: ReadonlySet<string>;
}

/**
 * Backfill (D.4): reprocesa solo el intervalo y lo combina con el Silver vigente fuera de él. El candidato resultante es un Silver COMPLETO
 * (partición reprocesada + resto vigente). `replace-partition` sustituye la partición; `merge` fusiona por clave de negocio (txnId) y conserva
 * las filas de la partición que el reproceso ya no produce (quedan rotuladas como obsoletas en `staleKeptRecordIds`).
 */
function backfillSilver(s: LakeState, a: {
  interval: BackfillInterval; writePolicy: WritePolicy; catalog: CatalogVersion | null; corrections: readonly Correction[]; rules: RuleSet; contract: DataContract; policy: PromotionPolicy;
  grants: readonly ExceptionGrant[]; expiredGrants: readonly ExceptionGrant[]; at: number;
}): BackfillBuild | { readonly error: string } {
  const sales = salesRows(s);
  const fixes = lastDateFixes(a.corrections);
  const part = sales.filter((r) => inInterval(r, a.interval, fixes));
  if (part.length === 0) return { error: 'El intervalo no contiene registros de Bronze: no hay nada que reprocesar' };
  const baseVersion = publishedOf(s, 'ventas_por_ciudad')?.manifest.silverVersion;
  const base = baseVersion === undefined ? undefined : silverAt(s, baseVersion);
  if (!base || base.purged) return { error: 'No hay un Silver vigente utilizable como base: un Backfill parcial no puede publicarse como si fuera completo; ejecute un reprocesamiento completo' };
  const partIds = new Set(part.map((r) => r.rowId)); const partRec = new Set(part.map((r) => r.recordId));
  const b = buildSilver({ rows: part, catalog: a.catalog, corrections: a.corrections, rules: a.rules, contract: a.contract, policy: a.policy, grants: a.grants, expiredGrants: a.expiredGrants, at: a.at });
  const inside = (r: SilverRow) => r.sourceRowIds.some((id) => partIds.has(id));
  const outside = base.rows.filter((r) => !inside(r));
  let rows: SilverRow[]; let stale: string[] = [];
  if (a.writePolicy === 'replace-partition') rows = [...outside, ...b.rows];
  else {
    const newTxn = new Set(b.rows.map((r) => r.txnId));
    const kept = base.rows.filter((r) => inside(r) && !newTxn.has(r.txnId));
    stale = kept.map((r) => r.recordId);
    rows = [...outside, ...kept, ...b.rows];
  }
  const staleIds = new Set(stale);
  const partQuarantine: QuarantineEntry[] = b.quarantine.filter((q) => !staleIds.has(q.recordId));
  // Duplicados entre la partición y el resto vigente: gana la precedencia habitual; el perdedor pasa a cuarentena como duplicado excedente.
  const dedupe = a.rules.rules.find((r) => r.kind === 'dedupe-business-key');
  if (dedupe) {
    const byTxn = new Map<string, SilverRow[]>();
    for (const r of rows) { const g = byTxn.get(r.txnId); if (g) g.push(r); else byTxn.set(r.txnId, [r]); }
    let byRowId: Map<string, BronzeRow> | undefined;
    const bronzeOf = (r: SilverRow) => (byRowId ??= new Map(s.bronze.map((x) => [x.rowId, x] as const))).get(r.sourceRowIds[0])!;
    const losers = new Set<string>();
    for (const g of byTxn.values()) {
      if (g.length < 2) continue;
      const sorted = [...g].sort((x, y) => compareByPrecedence(bronzeOf(x), bronzeOf(y)));
      for (const l of sorted.slice(1)) {
        losers.add(l.silverRowId);
        partQuarantine.push({
          entryId: `Q-${l.recordId}-${dedupe.id}`, recordId: l.recordId, rowId: bronzeOf(l).rowId, sourceId: bronzeOf(l).sourceId, category: 'duplicate-excess', ruleId: dedupe.id, ruleVersion: dedupe.version,
          field: 'txn', observed: l.txnId, expected: 'una fila por clave de negocio', severity: dedupe.severity, reason: `Duplicado excedente de ${sorted[0].recordId} al combinar la partición con el resto vigente`,
          violations: [{ ruleId: dedupe.id, ruleVersion: dedupe.version, field: 'txn', observed: l.txnId, expected: 'una fila por clave de negocio', severity: dedupe.severity, status: 'fail' }],
          duplicateOf: sorted[0].recordId, status: 'open', owner: 'steward-ventas', history: [],
        });
      }
    }
    rows = rows.filter((r) => !losers.has(r.silverRowId));
  }
  rows.sort((x, y) => (x.silverRowId < y.silverRowId ? -1 : x.silverRowId > y.silverRowId ? 1 : 0));
  const partEntryIds = new Set(partQuarantine.map((q) => q.entryId));
  const quarantine = [...base.quarantine.filter((q) => !partIds.has(q.rowId) && !partEntryIds.has(q.entryId)), ...partQuarantine];
  const insideProcessed = base.processedRowIds.filter((id) => partIds.has(id)).length;
  const info: BackfillInfo = { interval: a.interval, writePolicy: a.writePolicy, baseSilverVersion: base.version, reprocessedRecordIds: part.map((r) => r.recordId), staleKeptRecordIds: stale };
  const plan: DraftOperation = {
    layer: 'silver', kind: 'noop', input: { interval: canonicalJson(a.interval), writePolicy: a.writePolicy, baseSilver: base.version }, output: { reprocessed: part.length, carriedOver: outside.length },
    result: 'backfill: candidato', state: 'applied', lineage: { from: [], to: [] }, effect: { recordIds: [], location: null, counters: {} },
    evidence: `Backfill (${a.writePolicy}): ${part.length} registros reprocesados desde Bronze; ${outside.length} filas del Silver@${base.version} vigente se conservan fuera del intervalo; el candidato es un Silver completo${stale.length ? `; ${stale.length} filas obsoletas conservadas por merge` : ''}`,
  };
  return {
    rows, quarantine, partQuarantine, checks: [...base.checks.filter((c) => c.recordId !== undefined && !partRec.has(c.recordId)), ...b.checks], gate: b.gate, operations: [plan, ...b.operations],
    originals: base.originals - insideProcessed + b.originals, heldValid: b.heldValid,
    processedRowIds: [...base.processedRowIds.filter((id) => !partIds.has(id)), ...part.map((r) => r.rowId)], info, partRecordIds: partRec,
  };
}

/** Fuentes que el escenario declara para las ventas (`SOURCES`): lo esperado no depende de lo que de hecho llegó (R2-01). */
const DECLARED_SALES_SOURCES: readonly SourceId[] = SOURCE_IDS.filter((id) => SOURCES[id].dataset === 'bronze.ventas_raw');

/** Filas de la recepción que de hecho se persistieron en Bronze: las de la entrega menos las rechazadas técnicamente (`record-id-conflict`, `source-mismatch`). */
const persistedRows = (r: IngestionEvent): number => (r.outcome === 'persisted' ? r.recordIds.length - (r.rejectedRecords?.length ?? 0) : 0);
/**
 * R4-06 / D2: una recepción sin evidencia ni a favor ni en contra: todas sus filas se rechazaron técnicamente (`record-id-conflict`) o la entrega de
 * ventas llegó vacía. No prueba que la fuente entregara (no persistió ninguna fila) ni es un fallo comprobado de transporte: es ausencia de evidencia.
 */
const receiptInconclusive = (r: IngestionEvent): boolean => (r.outcome === 'persisted' && persistedRows(r) === 0) || (r.outcome === 'technical-reject' && (r.rejectedRecords?.length ?? 0) > 0);

/**
 * Cobertura declarada: fuentes esperadas/entregadas (por recepciones de ventas) y filas de Bronze no cubiertas por el Silver.
 * Una fuente cuenta como ENTREGADA solo si al menos una de sus filas persiste en Bronze (un rechazo técnico parcial, R4-06, sigue contando: sí persistió filas).
 * Si todas sus filas se rechazan técnicamente, o su entrega llegó vacía, es `insufficient-evidence` (`noReceiptSources`), como si no hubiera recepción.
 */
function completenessOf(s: LakeState, silver: SilverVersion, declared: readonly SourceId[]): Completeness {
  const sales = salesRows(s);
  const processed = new Set(silver.processedRowIds);
  const notCovered = sales.filter((r) => !processed.has(r.rowId)).length;
  const salesReceipts = s.receipts.filter((r) => r.dataset === 'bronze.ventas_raw');
  const delivered = new Set(salesReceipts.filter((r) => persistedRows(r) > 0).map((r) => r.eventId));
  const observed = new Set(salesReceipts.map((r) => r.sourceId));
  // R2-01: esperadas = declaradas (contrato/escenario/petición) ∪ observadas. Una fuente que nunca entrega sigue esperada.
  const expectedSources = SOURCE_IDS.filter((id) => declared.includes(id) || observed.has(id));
  // D2: fuentes con alguna fila persistida; y fuentes con una recepción fallida comprobada (transporte, rechazo técnico de la entrega, parseo, evento sin filas persistidas).
  const withRows = new Set(salesReceipts.filter((r) => persistedRows(r) > 0).map((r) => r.sourceId));
  const failedSources = new Set(salesReceipts.filter((r) => !delivered.has(r.eventId) && !receiptInconclusive(r)).map((r) => r.sourceId));
  const noReceiptSources = expectedSources.filter((id) => !withRows.has(id) && !failedSources.has(id));
  const missingSources = expectedSources.filter((id) => !withRows.has(id) || failedSources.has(id));
  // D2: si el llamador recorta las fuentes declaradas por contrato (`expectedSources`), la nota registra cuáles se excluyeron y que fue por su declaración.
  const excludedSources = DECLARED_SALES_SOURCES.filter((id) => !expectedSources.includes(id));
  const sourceCoverage = expectedSources.length === 0 ? null : (expectedSources.length - missingSources.length) / expectedSources.length;
  const reprocessed = silver.backfill ? silver.backfill.reprocessedRecordIds.length : silver.originals;
  const sourcesComplete = expectedSources.length > 0 && missingSources.length === 0;
  const complete = sourcesComplete && notCovered === 0;
  const accepted = silver.rows.length;
  const recordCoverage = silver.originals > 0 ? accepted / silver.originals : null;
  const partialRecords = silver.originals > accepted;
  const exclusionNote = excludedSources.length ? `. Fuentes excluidas de lo esperado por declaración del llamador (expectedSources): ${excludedSources.join(', ')}; su entrega no se comprobó` : '';
  const note = (complete ? 'Cobertura completa: todas las fuentes esperadas entregaron y Silver cubre todo Bronze'
    : `Cobertura INCOMPLETA${missingSources.length ? `: sin entrega completa de ${missingSources.join(', ')}${noReceiptSources.length ? ` (${noReceiptSources.join(', ')} sin filas persistidas en Bronze: sin ninguna recepción o con todas sus filas rechazadas técnicamente)` : ''}` : ''}${notCovered ? `; ${notCovered} filas de Bronze sin cubrir` : ''}`) + exclusionNote;
  const recordNote = silver.originals === 0 ? 'Sin registros evaluados: la cobertura de registros no es calculable'
    : partialRecords ? `Cobertura de registros PARCIAL: ${accepted} de ${silver.originals} registros evaluados llegan al producto (el resto quedó rechazado, duplicado o retenido)`
      : `Cobertura de registros total: ${accepted} de ${silver.originals} registros evaluados llegan al producto`;
  return {
    complete, scope: silver.backfill ? 'backfill' : 'full', expectedSources, ...(excludedSources.length ? { excludedSources } : {}), missingSources, noReceiptSources, sourceCoverage, sourcesComplete, recordCoverage, acceptedRecords: accepted, evaluatedRecords: silver.originals,
    partialRecords, reprocessed, carriedOver: Math.max(0, silver.processedRowIds.length - reprocessed), notCovered, note, recordNote,
  };
}

export function runPipeline(state: LakeState, rawRequest: RunRequest): { state: LakeState; run: PipelineRun } {
  const runId = `RUN-${pad(state.runs.length + 1, 3)}`;
  const ops: DraftOperation[] = [];
  let checkpoints: Checkpoint[] = [];
  const incidents: RunIncident[] = [];
  const gates: GateDecision[] = [];
  const goldVersions: Partial<Record<ProductId, number>> = {};
  let s = state;
  let bronzeVersion: number | null = null; let silverVersion: number | null = null;
  let fingerprint: string | undefined; let fingerprintParts: Record<string, string> | undefined;

  // Copia estructural de la petición: no se congela ni se retiene el objeto del llamador; lo no compatible con JSON es una configuración inválida.
  let request: RunRequest; let requestErrors: ConfigError[] = [];
  try {
    if (!isRecord(rawRequest)) throw new DataError('La petición debe ser un objeto');
    request = deepFreeze(cloneData(rawRequest));
    requestErrors = validateRequest(request, state.clock);
  } catch (e) {
    request = deepFreeze({ kind: 'initial' } as RunRequest);
    requestErrors = [{ code: 'invalid-value', path: '$', message: `La petición no es un dato JSON válido: ${e instanceof DataError ? clip(e.message) : 'acceso que lanza una excepción (getter o Proxy)'}` }];
  }
  const requestOk = requestErrors.length === 0;
  const kind: RunKind = (RUN_KINDS as readonly string[]).includes(request.kind) ? request.kind : 'initial';
  const deliveries: readonly Delivery[] = requestOk ? request.deliveries ?? [] : [];
  const at = requestOk ? request.at ?? Math.max(state.clock, ...deliveries.map((d) => d.receivedAt + 1)) : state.clock;
  const policy: PromotionPolicy = requestOk ? request.policy ?? 'reject-affected' : 'reject-affected';
  const writeMode: SilverWriteMode = requestOk ? request.silverWriteMode ?? 'merge' : 'merge';

  const finish = (outcome: RunOutcome, extra: { publishedVersion?: number; configErrors?: readonly ConfigError[] } = {}): { state: LakeState; run: PipelineRun } => {
    const operations = ops.map((o, i): Operation => deepFreeze({ ...o, opId: `${runId}-OP${pad(i + 1, 3)}` }));
    const stamped = fingerprint ? checkpoints.map((c): Checkpoint => ({ ...c, configFingerprint: fingerprint })) : checkpoints;
    const run: PipelineRun = deepFreeze({
      runId, kind, request, at, operations, checkpoints: stamped, outcome, incidents, gates, bronzeVersion, silverVersion, goldVersions,
      ...(extra.publishedVersion !== undefined ? { publishedVersion: extra.publishedVersion } : {}), ...(extra.configErrors ? { configErrors: extra.configErrors } : {}),
      ...(fingerprint ? { configFingerprint: fingerprint, configParts: fingerprintParts } : {}),
    });
    return { state: { ...s, runs: [...s.runs, run], checkpoints: [...s.checkpoints, ...stamped], clock: Math.min(Number.MAX_SAFE_INTEGER, Math.max(s.clock, at) + 1) }, run };
  };
  const fail = (code: string, layer: RunIncident['layer'], message: string, errors?: readonly ConfigError[]) => {
    incidents.push({ code, layer, message });
    ops.push({ layer, kind: 'noop', input: { runId }, output: {}, result: 'failed', evidence: message, state: 'failed', lineage: { from: [], to: [] }, effect: { recordIds: [], location: null, counters: {} } });
    return finish('failed', errors ? { configErrors: errors } : {});
  };
  const describe = (errors: readonly ConfigError[]) => errors.slice(0, 20).map((e) => `${e.path} ${e.message}`).join('; ') + (errors.length > 20 ? `; … (${errors.length - 20} más)` : '');

  if (!requestOk) return fail('invalid-config', 'bronze', `Petición inválida: ${describe(requestErrors)}`, requestErrors);

  // 0. Configuración: se valida como dato (nunca se ejecuta). Una configuración inválida se rechaza sin tocar nada.
  const knownRules = request.rulesVersion !== undefined ? own<RuleSet>(RULESETS, request.rulesVersion) : undefined;
  if (request.rules === undefined && request.rulesVersion !== undefined && !knownRules) {
    const e: ConfigError[] = [{ code: 'invalid-value', path: '$.rulesVersion', message: `Versión de reglas desconocida: ${clip(request.rulesVersion)}` }];
    return fail('invalid-config', 'bronze', `Conjunto de reglas inválido: ${describe(e)}`, e);
  }
  const rv = request.rules === undefined ? ({ ok: true, value: knownRules ?? RULES_V1 } as const) : validateRuleSet(request.rules);
  if (!rv.ok) return fail('invalid-config', 'bronze', `Conjunto de reglas inválido: ${describe(rv.errors)}`, rv.errors);
  const rules: RuleSet = rv.value;
  if (request.rulesVersion !== undefined && rules.version !== request.rulesVersion) {
    const e: ConfigError[] = [{ code: 'invalid-value', path: '$.rulesVersion', message: `rulesVersion ${clip(request.rulesVersion)} no coincide con la versión de las reglas aportadas (${clip(rules.version)})` }];
    return fail('invalid-config', 'bronze', `Conjunto de reglas inválido: ${describe(e)}`, e);
  }
  const knownContracts = request.contractVersion !== undefined ? own<readonly DataContract[]>(CONTRACT_SETS, request.contractVersion) : undefined;
  if (request.contracts === undefined && request.contractVersion !== undefined && !knownContracts) {
    const e: ConfigError[] = [{ code: 'invalid-value', path: '$.contractVersion', message: `Versión de contratos desconocida: ${clip(request.contractVersion)}` }];
    return fail('invalid-config', 'bronze', `Contratos inválidos: ${describe(e)}`, e);
  }
  const cv = request.contracts === undefined ? validateContractSet(knownContracts ?? CONTRACTS_V1, rules) : validateContractSet(request.contracts, rules);
  if (!cv.ok) return fail('invalid-config', 'bronze', `Contratos inválidos: ${describe(cv.errors)}`, cv.errors);
  const contracts: readonly DataContract[] = cv.value;
  if (request.contractVersion !== undefined && contracts.some((c) => c.version !== request.contractVersion)) {
    const e: ConfigError[] = [{ code: 'invalid-value', path: '$.contractVersion', message: `contractVersion ${clip(request.contractVersion)} no coincide con las versiones de los contratos aportados` }];
    return fail('invalid-config', 'bronze', `Contratos inválidos: ${describe(e)}`, e);
  }
  const isBackfill = request.interval !== undefined && (kind === 'backfill' || kind === 'retry');
  const writePolicy: WritePolicy = request.writePolicy ?? 'replace-partition';
  const wanted: readonly ProductId[] = isBackfill ? request.products ?? PRODUCT_IDS : PRODUCT_IDS;
  const gv0 = request.exceptions === undefined ? ({ ok: true, value: [] } as const) : validateExceptionGrants(request.exceptions, rules, contracts);
  if (!gv0.ok) return fail('invalid-config', 'bronze', `Concesiones inválidas: ${describe(gv0.errors)}`, gv0.errors);
  const grants = gv0.value.filter((g) => g.expires === undefined || g.expires >= at);
  const expiredGrants = gv0.value.filter((g) => g.expires !== undefined && g.expires < at);
  const versionsOfContracts = contractVersions(contracts);

  // 1. Ingestión (idempotente por eventId salvo que se desactive).
  for (const d of deliveries) {
    const r = ingestDelivery(s, d, { idempotent: request.idempotentIngest !== false });
    s = r.state;
    const sales = d.dataset === 'bronze.ventas_raw';
    const persisted = r.event.outcome === 'persisted';
    const rejected = r.event.rejectedRecords ?? [];
    // N3: las filas rechazadas por recordId conflictivo dejan su propia evidencia (con o sin filas persistidas en la misma entrega).
    // D3-b: una incidencia por código de rechazo (record-id-conflict, source-mismatch).
    for (const code of [...new Set(rejected.map((x) => x.code))]) {
      const group = rejected.filter((x) => x.code === code);
      incidents.push({ code, layer: 'ingest', message: r.event.detail, recordIds: [...new Set(group.map((x) => x.recordId))], reason: group[0].detail });
    }
    if (rejected.length === 0 && !persisted && r.event.outcome !== 'duplicate-delivery') incidents.push({ code: `ingest-${r.event.outcome}`, layer: 'ingest', message: r.event.detail });
    // R4-07: catálogo o corrección repetidos: no cambian el resultado; quedan como incidente informativo.
    if (r.event.ignored?.length) incidents.push({ code: 'repeated-reference-data', layer: 'ingest', severity: 'warning', message: `${d.eventId} repitió ${r.event.ignored.join(', ')}: ya existían y no se volvieron a aplicar`, recordIds: [...new Set(d.records.map((x) => x.recordId))] });
    ops.push({
      layer: 'ingest', kind: 'ingest-event', input: { eventId: d.eventId, source: d.sourceId, batchId: d.batchId, dataset: d.dataset, attempt: r.event.attempt, records: d.records.length },
      output: { outcome: r.event.outcome, rows: r.rows.length, ...(rejected.length > 0 ? { rejected: rejected.length } : {}) }, ruleId: 'C-INGESTA-BRONZE', ruleVersion: contractFor(contracts, 'ingest→bronze').version, result: r.event.outcome, evidence: r.event.detail,
      state: persisted ? 'applied' : r.event.outcome === 'duplicate-delivery' ? 'skipped' : 'failed',
      lineage: { from: d.records.map((x) => x.recordId), to: r.rows.map((x) => x.rowId) },
      effect: { recordIds: persisted && sales ? r.rows.map((x) => x.recordId) : [], location: persisted && sales ? 'bronze' : null, counters: sales ? { received: d.records.length, persisted: r.rows.length } : {} },
    });
  }

  // 2. Versión de Bronze (prefijo de filas; sin filas nuevas se reutiliza la anterior).
  const lastB = s.bronzeVersions[s.bronzeVersions.length - 1];
  if (!lastB || lastB.rowCount !== s.bronze.length) {
    const bv: BronzeVersion = { version: (lastB?.version ?? 0) + 1, rowCount: s.bronze.length, receiptCount: s.receipts.length, takenAt: at };
    s = { ...s, bronzeVersions: [...s.bronzeVersions, bv] };
    bronzeVersion = bv.version;
  } else bronzeVersion = lastB.version;
  checkpoints.push({ runId, layer: 'bronze', version: bronzeVersion, at, valid: true });

  // 3. Silver: reanuda desde el último checkpoint válido y compatible tras un fallo, o calcula.
  let catalog: CatalogVersion | null = null;
  if (request.catalogVersion !== undefined) {
    catalog = catalogAt(s, request.catalogVersion) ?? null;
    if (!catalog) return fail('unknown-catalog', 'bronze', `La versión de catálogo ${clip(request.catalogVersion)} no existe`);
  } else catalog = s.catalogs[s.catalogs.length - 1] ?? null;
  // Huella de configuración: todo lo que puede cambiar el resultado de Silver/Gold para el mismo Bronze.
  fingerprintParts = {
    bronze: String(bronzeVersion), catalog: catalogIdentity(catalog), rules: hashText(canonicalJson(rules)), contracts: hashText(canonicalJson(contracts)),
    policy, grants: hashText(canonicalJson({ active: normalizeGrants(grants), expired: normalizeGrants(expiredGrants) })), writeMode,
    // VB-14: no basta saber si las correcciones están activas; cuenta cuáles (ids y contenido).
    corrections: request.applyCorrections === false ? 'off' : `on:${correctionSetIdentity(s.corrections)}`,
    redaction: redactionIdentity(salesRows(s)),
  };
  if (isBackfill) {
    // Un Backfill añade a la huella el intervalo, la política de escritura, los productos y el Silver vigente que sirve de base.
    const baseSilver = publishedOf(s, 'ventas_por_ciudad')?.manifest.silverVersion;
    fingerprintParts = { ...fingerprintParts, backfill: hashText(canonicalJson({ interval: request.interval, writePolicy, products: wanted })), base: String(baseSilver ?? '∅') };
  }
  fingerprint = `cfg-${hashText(canonicalJson(fingerprintParts))}`;
  const prevRun = s.runs[s.runs.length - 1];
  const retryAfterFailure = request.kind === 'retry' && prevRun?.outcome === 'failed' && prevRun.silverVersion !== null;
  let resumeFrom: SilverVersion | null = null;
  let incompatibleCheckpoint = false;
  if (retryAfterFailure) {
    const prevSilver = silverAt(s, prevRun.silverVersion!);
    const cp = s.checkpoints.find((c) => c.runId === prevRun.runId && c.layer === 'silver' && c.valid);
    const differs = Object.keys(fingerprintParts).filter((k) => prevRun.configParts?.[k] !== fingerprintParts![k]);
    let why: string | null = null;
    if (request.checkpointFault) why = `checkpoint de Silver ${request.checkpointFault === 'lost' ? 'perdido' : 'inconsistente'} (I13): se descarta`;
    else if (!cp) why = 'no hay un checkpoint válido de Silver';
    else if (!prevSilver || prevSilver.purged) why = 'el Silver del checkpoint fue purgado o no existe';
    else if (cp.configFingerprint === undefined || cp.configFingerprint !== fingerprint) why = `checkpoint incompatible con la configuración (difieren: ${differs.length ? differs.join(', ') : 'huella sin registrar'})`;
    if (why === null) resumeFrom = prevSilver!;
    else incompatibleCheckpoint = true;
    if (why !== null && request.checkpointFault) {
      // I13: el checkpoint se invalida (queda registrado como no válido) y se reprocesa desde Bronze; la idempotencia garantiza el mismo resultado.
      checkpoints.push({ runId, layer: 'silver', version: prevRun.silverVersion!, at, valid: false });
      ops.push({
        layer: 'silver', kind: 'noop', input: { fromRun: prevRun.runId, layer: 'silver', fault: request.checkpointFault }, output: { resumed: 'no', discarded: 'sí' }, result: 'checkpoint descartado',
        evidence: `Checkpoint descartado: reproceso desde Bronze (${why}); el resultado es el mismo por idempotencia`, state: 'skipped', lineage: { from: [], to: [] }, effect: { recordIds: [], location: null, counters: {} },
      });
    } else if (why !== null) ops.push({
      layer: 'silver', kind: 'noop', input: { fromRun: prevRun.runId, layer: 'silver' }, output: { resumed: 'no', differs: differs.join(',') }, result: 'checkpoint incompatible',
      evidence: `Checkpoint incompatible con la configuración: reproceso desde Bronze (${why})`, state: 'skipped', lineage: { from: [], to: [] }, effect: { recordIds: [], location: null, counters: {} },
    });
  }
  let silver: SilverVersion;
  if (resumeFrom) {
    silver = resumeFrom;
    ops.push({
      layer: 'silver', kind: 'resume-checkpoint', input: { fromRun: prevRun!.runId, layer: 'silver' }, output: { silverVersion: silver.version }, result: 'reanudado',
      evidence: `Reanuda desde el checkpoint válido de Silver@${silver.version} de ${prevRun!.runId} (huella de configuración idéntica); no se recalcula Silver`, state: 'applied', lineage: { from: [], to: [] },
      effect: { recordIds: [], location: null, counters: {} },
    });
  } else if (request.failOperation) {
    // I10: error técnico en una operación de Silver: la ejecución falla con el checkpoint de Bronze válido y la publicación vigente intacta.
    return fail('technical-error', 'silver', `Error técnico simulado en la operación ${request.failOperation === 'normalize' ? 'normalizar-ciudad' : request.failOperation} de Silver: la ejecución falla; el checkpoint de Bronze@${bronzeVersion} sigue válido y la publicación vigente no cambia`);
  } else if (isBackfill) {
    const corrections = request.applyCorrections === false ? [] : s.corrections;
    const bf = backfillSilver(s, { interval: request.interval!, writePolicy, catalog, corrections, rules, contract: contractFor(contracts, 'bronze→silver'), policy, grants, expiredGrants, at });
    if ('error' in bf) return fail('backfill-invalid', 'silver', bf.error);
    ops.push(...bf.operations);
    gates.push(bf.gate);
    const contentKey = JSON.stringify(['backfill', bf.info.interval, writePolicy, bf.info.baseSilverVersion, bf.processedRowIds, catalog?.version ?? null, rules.version, corrections.map((c) => c.correctionId), policy, bf.rows, bf.quarantine.map((q) => q.entryId), bf.gate.decision]);
    const latest = s.silverVersions[s.silverVersions.length - 1];
    if (latest && latest.contentKey === contentKey && !latest.purged) silver = latest;
    else {
      if (request.failSilverWrite) return fail('silver-write-failure', 'silver', 'Fallo simulado al escribir Silver (I11): el Silver anterior y la publicación vigente no cambian; un reintento reanuda desde el checkpoint de Bronze');
      silver = deepFreeze({
        version: nextVersion(s.silverVersions), runId, bronzeVersion, catalogVersion: catalog?.version ?? null, rulesVersion: rules.version, ruleVersions: rules.rules.map((r) => ({ ruleId: r.id, version: r.version })), policy, writeMode: 'merge' as const, rows: bf.rows, quarantine: bf.quarantine,
        checks: bf.checks, gate: bf.gate, originals: bf.originals, heldValid: bf.heldValid, processedRowIds: bf.processedRowIds, backfill: bf.info, purged: false, contentKey,
      } satisfies SilverVersion);
      s = {
        ...s, silverVersions: [...s.silverVersions, silver],
        quarantine: reconcileQuarantine(s.quarantine, bf.partQuarantine, { runId, at, corrections, catalogVersion: catalog?.version ?? null, scope: bf.partRecordIds, excepted: exceptedRefs(bf.rows) }),
      };
    }
  } else {
    const corrections = request.applyCorrections === false ? [] : s.corrections;
    const prev = s.silverVersions[s.silverVersions.length - 1];
    // Una base para APPEND solo es legítima si su configuración coincide con la actual salvo la parte `bronze` y ambas escrituras son append;
    // con un checkpoint incompatible o una base distinta se reconstruye por completo desde Bronze (VB-11).
    const legitBase = writeMode === 'append' && (request.kind === 'incremental' || request.kind === 'retry') && prev !== undefined && !incompatibleCheckpoint
      && appendBaseCompatible(s, prev, fingerprintParts, writeMode);
    const sales = salesRows(s);
    const contractBS = contractFor(contracts, 'bronze→silver');
    let incremental = false;
    let rowsIn: readonly BronzeRow[] = sales;
    let b: ReturnType<typeof buildSilver> | undefined;
    if (legitBase) {
      // VB-12: reglas, deduplicación y referencias solo sobre el delta; el gate se decide sobre el conjunto acumulado (base + delta).
      const done = new Set(prev!.processedRowIds);
      const delta = sales.filter((r) => !done.has(r.rowId));
      const baseRows = sales.filter((r) => done.has(r.rowId));
      const base = describeBase(baseRows, corrections, rules, prev!.checks);
      // R4-01 / R4-01b: si el delta disputa una clave de negocio ya conocida en la base (en cualquier categoría: aceptada, rechazada, retenida, cuarentena o
      // duplicada), se determina si la ejecución desde cero cambiaría la suerte de algún registro de la base: porque el ganador de la base NO llegó a Silver o
      // porque una fila del delta tiene mejor precedencia que él. Entonces se reconstruye desde Bronze. Si la base conserva el ganador y el delta queda como
      // excedente, rige la excepción deliberada de APPEND (no deduplica entre lotes) y la documenta `cross-batch-business-duplicate`; esa excepción solo cubre
      // un excedente que termina aceptado en Silver: si el delta lo rechazara o lo retuviera, la categoría (duplicado) y el gate difieren de los de cero: reconstrucción.
      const contest = rules.rules.some((r) => r.kind === 'dedupe-business-key') ? contestOfBase(delta, base, new Set(prev!.rows.map((r) => r.recordId)), corrections) : { rebuild: false, excess: [] as readonly string[] };
      if (!contest.rebuild) {
        const cand = buildSilver({ rows: delta, catalog, corrections, rules, contract: contractBS, policy, grants, expiredGrants, at, base });
        // Si el conjunto acumulado cambia la suerte de algún registro de la base (p. ej. un bloqueo nuevo), la base ya no es válida: reconstrucción completa.
        const promoted = new Set(cand.gate.promoted); const accepted = new Set(prev!.rows.map((r) => r.recordId));
        const landed = new Set([...cand.rows.map((r) => r.sourceRowIds[0]), ...cand.quarantine.filter((q) => q.category === 'duplicate-excess').map((q) => q.rowId)]);
        if (gateAdvances(cand.gate) && base.survivorIds.every((id) => promoted.has(id) === accepted.has(id)) && contest.excess.every((id) => landed.has(id))) { incremental = true; rowsIn = delta; b = cand; }
      }
    }
    if (!b) b = buildSilver({ rows: sales, catalog, corrections, rules, contract: contractBS, policy, grants, expiredGrants, at });
    ops.push(...b.operations);
    gates.push(b.gate);
    const rows = incremental ? [...prev!.rows, ...b.rows] : b.rows;
    const quarantine = incremental ? [...prev!.quarantine, ...b.quarantine] : b.quarantine;
    const processedRowIds = sales.map((r) => r.rowId);
    // N1 (VB-13): los duplicados de negocio que quedan en el Silver acumulado se derivan de las filas (prev.rows + delta), no de la ejecución.
    const crossBatch = writeMode === 'append' ? crossBatchDuplicatesOf(rows, sales, rules) : [];
    const contentKey = JSON.stringify([processedRowIds, catalog?.version ?? null, rules.version, corrections.map((c) => c.correctionId), policy, writeMode, rows, quarantine.map((q) => q.entryId), b.gate.decision]);
    const latest = s.silverVersions[s.silverVersions.length - 1];
    if (latest && latest.contentKey === contentKey && !latest.purged) silver = latest;
    else {
      if (request.failSilverWrite) return fail('silver-write-failure', 'silver', 'Fallo simulado al escribir Silver (I11): el Silver anterior y la publicación vigente no cambian; un reintento reanuda desde el checkpoint de Bronze');
      silver = deepFreeze({
        version: nextVersion(s.silverVersions), runId, bronzeVersion, catalogVersion: catalog?.version ?? null, rulesVersion: rules.version, ruleVersions: rules.rules.map((r) => ({ ruleId: r.id, version: r.version })), policy, writeMode, rows, quarantine,
        checks: b.checks, gate: b.gate, originals: (incremental ? prev!.originals : 0) + b.originals,
        heldValid: (incremental ? prev!.heldValid : 0) + b.heldValid, processedRowIds, purged: false, contentKey, ...(crossBatch.length > 0 ? { crossBatchDuplicates: crossBatch } : {}),
      } satisfies SilverVersion);
      s = {
        ...s, silverVersions: [...s.silverVersions, silver],
        quarantine: reconcileQuarantine(s.quarantine, b.quarantine, { runId, at, corrections, catalogVersion: catalog?.version ?? null, scope: new Set(rowsIn.map((r) => r.recordId)), excepted: exceptedRefs(b.rows) }),
      };
    }
  }
  silverVersion = silver.version;
  // N1 (VB-13): la evidencia es de ESTADO. Toda ejecución que use o conserve un Silver con duplicados de negocio entre lotes (incremental, vacía,
  // reanudada, reutilizada tras un fallo de publicación) la vuelve a emitir: el Silver inflado persiste hasta una reconstrucción completa o un merge.
  const dups = silver.crossBatchDuplicates ?? [];
  if (dups.length > 0) {
    const rule = `${dups[0].ruleId}@${dups[0].ruleVersion}`;
    const recordIds = [...new Set(dups.flatMap((d) => [d.baseRecordId, d.recordId]))].sort();
    const reason = `silverWriteMode=append: la deduplicación por clave de negocio (${rule}) solo se aplica dentro del lote entregado y no entre lotes; en merge o desde cero estos duplicados se deduplicarían. Silver@${silver.version} los conserva (Silver y Gold inflados) hasta una reconstrucción completa`;
    incidents.push({
      code: 'cross-batch-business-duplicate', layer: 'silver', severity: 'warning', ruleId: dups[0].ruleId, ruleVersion: dups[0].ruleVersion, recordIds, reason, crossBatchDuplicates: dups,
      message: `Duplicado de negocio entre lotes en APPEND: ${dups.map((d) => `${d.recordId}/${d.rowId} (${d.batchId}) repite la clave ${d.txn} de ${d.baseRecordId}/${d.baseRowId} (${d.baseBatchId})`).join('; ')}. Regla ${rule} no aplicada entre lotes. ${reason}`,
    });
    ops.push({
      layer: 'silver', kind: 'noop', ruleId: dups[0].ruleId, ruleVersion: dups[0].ruleVersion,
      input: { duplicates: dups.length, keys: [...new Set(dups.map((d) => d.txn))].join(','), writeMode: silver.writeMode }, output: { deduplicated: false, resultChanged: false },
      result: 'cross-batch-business-duplicate', evidence: reason, state: 'skipped', lineage: { from: [], to: [] }, effect: { recordIds: [], location: null, counters: {} },
    });
  }
  checkpoints.push({ runId, layer: 'silver', version: silver.version, at, valid: true });

  // 4. Gold como candidato (área separada). Cada producto consume un número de versión, también si queda bloqueado o falla.
  const bsDecision = silver.gate;
  const completeness = completenessOf(s, silver, request.expectedSources ?? DECLARED_SALES_SOURCES);
  const ingestedAtByRow = new Map(s.bronze.map((r) => [r.rowId, r.ingestedAt] as const));
  const verOf = (p: ProductId) => nextVersion(s.goldVersions.filter((g) => g.productId === p));
  const base = (p: ProductId) => ({
    productId: p, version: verOf(p), runId, silver, contractVersions: versionsOfContracts, publication: 'candidate' as const, processedAt: at, ingestedAtByRow, completeness,
  });
  const store = (versions: readonly ProductVersion[]) => {
    s = { ...s, goldVersions: [...s.goldVersions, ...versions] };
    for (const v of versions) goldVersions[v.productId] = v.version;
  };
  // R2-10: con `require-review` el candidato queda inspeccionable y con responsable. No hay flujo de aprobación (limitación declarada en `review.limitation`).
  const REVIEW_LIMITATION = 'El motor no modela un flujo de aprobación: la revisión queda pendiente hasta que una ejecución posterior (con datos o políticas corregidos) publique.';
  const reviewOf = (decision: GateDecision, recordIds: readonly string[]): ReviewInfo | undefined => decision.decision === 'review-required'
    ? { status: 'pending', responsible: 'data-owner', gate: decision.gate, reason: decision.reasons[0] ?? `Revisión requerida en ${decision.gate}`, candidateRecordIds: [...recordIds].sort(), limitation: REVIEW_LIMITATION }
    : undefined;
  const blockedAll = (decision: GateDecision, why: string): { state: LakeState; run: PipelineRun } => {
    const review = reviewOf(decision, decision.held.length > 0 ? decision.held : silver.rows.map((r) => r.recordId));
    store(wanted.map((p) => nonPublishable(base(p), 'blocked', why, review)));
    return finish(decision.decision === 'review-required' ? 'review-required' : 'blocked');
  };
  if (!gateAdvances(bsDecision)) return blockedAll(bsDecision, `Silver no promovido (${bsDecision.decision}): ${bsDecision.reasons[0] ?? 'gate bronze→silver'}`);

  const cG = contractFor(contracts, 'silver→gold');
  const qRej = silver.quarantine.filter((q) => q.category === 'rejected').length;
  const qDup = silver.quarantine.filter((q) => q.category === 'duplicate-excess').length;
  const sg = decideGate('silver→gold', policy, evaluateConditions(cG.promotionCondition, cG, {
    originals: silver.originals, accepted: silver.rows.length, rejected: qRej, duplicates: qDup, held: silver.heldValid, catalogRowCount: silver.catalogVersion ? catalogAt(s, silver.catalogVersion)?.rows.length ?? null : null,
    // R2-04: las filas de Silver se validan contra el esquema del contrato antes de calcular Gold.
    schemaViolations: validateRows(cG.schema, silver.rows).length,
  }), silver.rows.map((r) => r.recordId), { grants, expiredGrants, at });
  gates.push(sg);
  ops.push(gateOp(sg, 'gold'));
  if (!gateAdvances(sg) && sg.decision !== 'review-required') return blockedAll(sg, `Gold no calculado (${sg.decision}): ${sg.reasons[0] ?? 'gate silver→gold'}`);

  const candidates = wanted.map((p) => buildCandidate(base(p)));
  if (!gateAdvances(sg)) {
    // R2-10: el gate silver→gold pidió revisión: el candidato se calcula y se conserva para inspección, sin publicarse.
    const rv = reviewOf(sg, silver.rows.map((r) => r.recordId))!;
    store(candidates.map((c) => deepFreeze({ ...c, qualityStatus: 'blocked' as const, review: rv })));
    return finish('review-required');
  }
  const city = candidates.find((c) => c.productId === 'ventas_por_ciudad');
  const detail = candidates.find((c) => c.productId === 'ventas_detalle');
  const cityRows = city ? cityRowsOf(city) : aggregateByCity(silver.rows);
  if (city) {
    for (const r of cityRows) ops.push({
      layer: 'gold', kind: 'aggregate', input: { city: r.city, silverRows: r.contributingSilverRowIds.length }, output: { transactions: r.transactions, total: r.total },
      ruleId: 'C-GOLD-CONSUMO', ruleVersion: cG.version, result: 'fila de ciudad', evidence: `Σ importes de ${r.contributingRecordIds.join(', ')} = ${r.total}`, state: 'applied',
      lineage: { from: r.contributingSilverRowIds, to: [`gold:ventas_por_ciudad@${city.version}:${r.city}`] }, effect: { recordIds: r.contributingRecordIds, location: 'gold', counters: { goldRows: 1 } },
    });
    for (const i of city.indicators) ops.push({
      layer: 'gold', kind: 'compute-indicator', input: { indicator: i.id }, output: { value: i.value, reason: i.reason ?? null }, result: i.value === null ? 'no calculable' : 'calculado',
      evidence: i.value === null ? i.reason ?? 'sin valor' : `Indicador ${i.id} = ${i.value} sobre ${i.contributingRecordIds.length} registros`, state: i.value === null ? 'held' : 'applied',
      lineage: { from: i.contributingRecordIds, to: [`indicator:ventas_por_ciudad@${city.version}:${i.id}`] }, effect: { recordIds: [], location: null, counters: {} },
    });
  }
  if (detail) ops.push({
    layer: 'gold', kind: 'build-detail', input: { product: 'ventas_detalle', consumer: 'analista-autorizado' }, output: { rows: detail.rows.length }, result: 'detalle por transacción',
    evidence: 'Detalle restringido a un consumidor autorizado; expone el seudónimo del cliente (seudonimización simulada), no su identificador ni atributos restringidos', state: 'applied', lineage: { from: [], to: [] }, effect: { recordIds: [], location: null, counters: {} },
  });
  checkpoints.push({ runId, layer: 'gold', version: (city ?? detail)!.version, at, valid: true });
  const primary = (city ?? detail)!;
  if (isBackfill) ops.push({
    layer: 'gold', kind: 'noop', input: { products: wanted.join(','), coverage: completeness.complete ? 'completa' : 'incompleta' }, output: { candidate: primary.version }, result: 'backfill: validación',
    evidence: `Candidato sobre el Silver completo (${completeness.reprocessed} reprocesados + ${completeness.carriedOver} conservados); ${completeness.note}`, state: 'applied', lineage: { from: [], to: [] }, effect: { recordIds: [], location: null, counters: {} },
  });

  // 5. Gate gold→consumo (incluye GC-CLASIFICACION y la cobertura de fuentes).
  const cC = contractFor(contracts, 'gold→consumo');
  const exposure = exposedClassification(request.productColumns ?? {}, wanted);
  const escalate = new Set(cC.publicationCondition.filter((c) => c.check === 'source-coverage').map((c) => c.id));
  const gc = decideGate('gold→consumo', policy, evaluateConditions(cC.publicationCondition, cC, {
    originals: silver.originals, accepted: silver.rows.length, rejected: qRej, duplicates: qDup, held: silver.heldValid, silverTotal: silverTotal(silver.rows),
    goldTotal: cityRows.reduce((t, r) => t + r.total, 0), schemaViolations: validateRows(GOLD_CITY_SCHEMA, cityRows).length,
    coverage: silver.originals > 0 ? silver.rows.length / silver.originals : null, sourceCoverage: completeness.sourceCoverage, silentSources: completeness.noReceiptSources, exposure,
  }), silver.rows.map((r) => r.recordId), {
    grants, expiredGrants, at, escalateSetErrors: escalate,
    // R2-02: la clasificación de los datos expuestos no se exceptúa con una concesión: una columna restringida no se publica por excepción.
    nonExceptableRules: new Set(cC.publicationCondition.filter((c) => c.check === 'classification').map((c) => c.id)),
  });
  gates.push(gc);
  ops.push(gateOp(gc, 'gold'));
  if (!gateAdvances(gc)) {
    const why = `Publicación no autorizada (${gc.decision}): ${gc.reasons[0] ?? 'gate gold→consumo'}`;
    const rv = reviewOf(gc, silver.rows.map((r) => r.recordId));
    // R2-10: en revisión, el candidato calculado se conserva (inspeccionable) con su responsable; si se bloquea, no hay candidato publicable.
    store(rv ? candidates.map((c) => deepFreeze({ ...c, qualityStatus: 'blocked' as const, review: rv })) : wanted.map((p) => nonPublishable(base(p), 'blocked', why)));
    return finish(gc.decision === 'review-required' ? 'review-required' : 'blocked');
  }
  // R2-03: el rótulo de calidad mira los TRES gates: avisos de conjunto y avisos de registros que sí avanzaron (los rechazados no cuentan: no están en el producto).
  const warnedIn = (g: GateDecision): boolean => { const adv = new Set(g.promoted); return g.checks.some((c) => isProblem(c) && (c.recordId === undefined || adv.has(c.recordId))); };
  const warned = warnedIn(silver.gate) || warnedIn(sg) || warnedIn(gc);
  const withExceptions = silver.rows.some((r) => r.exceptionRef !== undefined) || silver.gate.checks.some((c) => c.exceptionRef !== undefined) || sg.exceptions.length > 0
    || sg.checks.some((c) => c.exceptionRef !== undefined) || gc.checks.some((c) => c.exceptionRef !== undefined);
  const withQuality = (v: ProductVersion): ProductVersion => (withExceptions ? deepFreeze({ ...v, qualityStatus: 'with-exceptions' as const }) : warned ? deepFreeze({ ...v, qualityStatus: 'warnings' as const }) : v);

  // Una versión incompleta nunca sustituye en silencio a una completa: sin confirmación explícita queda como candidato a la espera de revisión.
  const currentOf = (p: ProductId) => publishedOf(s, p);
  if (!completeness.complete && wanted.some((p) => { const c = currentOf(p); return c !== null && c.completeness?.complete !== false; }) && request.confirmPartial !== true) {
    incidents.push({ code: 'incomplete-publication', layer: 'publish', message: `Candidato incompleto (${completeness.note}): no sustituye a la publicación completa vigente sin confirmación` });
    // D2 (R2-10): el candidato pendiente de `confirmPartial` es una revisión como las demás: lleva responsable, motivo y los registros que lo conforman.
    const pending: ReviewInfo = { status: 'pending', responsible: 'data-owner', gate: 'gold→consumo', reason: `Publicación incompleta pendiente de confirmPartial: ${completeness.note}`, candidateRecordIds: silver.rows.map((r) => r.recordId).sort(), limitation: REVIEW_LIMITATION };
    store(candidates.map((c) => deepFreeze({ ...c, review: pending })));
    ops.push({
      layer: 'publish', kind: 'noop', input: { candidate: primary.version, confirm: false }, output: { published: false }, result: isBackfill ? 'backfill: confirmación requerida' : 'confirmación requerida',
      evidence: `La publicación vigente es completa y el candidato no (${completeness.note}): requiere confirmPartial; la versión vigente no cambia`, state: 'blocked', lineage: { from: [], to: [] }, effect: { recordIds: [], location: null, counters: {} },
    });
    return finish('review-required');
  }

  // 6. Publicación atómica.
  if (request.failPublish) {
    incidents.push({ code: 'publish-failure', layer: 'publish', message: 'Error simulado al escribir Gold: la publicación vigente no cambia' });
    store(wanted.map((p) => nonPublishable(base(p), 'failed', 'Fallo al escribir Gold; la publicación vigente sigue intacta')));
    ops.push({
      layer: 'publish', kind: 'publish-failed', input: { products: wanted.join(',') }, output: { published: false }, result: 'failed',
      evidence: 'Error de escritura: el candidato no reemplaza a la versión vigente (publicación atómica)', state: 'failed', lineage: { from: [], to: [] }, effect: { recordIds: [], location: null, counters: {} },
    });
    return finish('failed');
  }
  const sameAsCurrent = candidates.every((c) => { const cur = currentOf(c.productId); return cur !== null && cur.contentKey === c.contentKey && (cur.completeness?.complete ?? true) === completeness.complete && cur.qualityStatus === withQuality(c).qualityStatus; });
  if (sameAsCurrent) {
    // D2 (decisión de diseño): la versión `unchanged` NO recalcula su cobertura. Su `completeness` (incluida la lista de fuentes faltantes) describe los datos
    // con que se CONSTRUYÓ esa versión, no las recepciones posteriores que no cambiaron el producto; es correcta y se conserva tal cual. La ejecución
    // `unchanged` sí deja su propio rastro (operación «sin cambios», recepciones, incidentes); lo que no hace es reescribir la versión ya publicada.
    const cur = currentOf(primary.productId)!;
    ops.push({
      layer: 'publish', kind: 'noop', input: { candidate: primary.version }, output: { publishedVersion: cur.version }, result: 'sin cambios',
      evidence: `El candidato es idéntico a ${primary.productId}@${cur.version}: no se crea una versión nueva`, state: 'skipped', lineage: { from: [], to: [] }, effect: { recordIds: [], location: null, counters: {} },
    });
    for (const p of wanted) goldVersions[p] = currentOf(p)!.version;
    const gi = checkpoints.findIndex((c) => c.layer === 'gold');
    checkpoints[gi] = { ...checkpoints[gi], version: cur.version };
    checkpoints.push({ runId, layer: 'publish', version: cur.version, at, valid: true });
    return finish('unchanged', { publishedVersion: cur.version });
  }
  if (!completeness.complete) {
    incidents.push({ code: 'incomplete-publication', layer: 'publish', message: `Publicación rotulada incompleta: ${completeness.note}` });
  }
  if (isBackfill) ops.push({
    layer: 'publish', kind: 'noop', input: { candidate: primary.version }, output: { confirmed: true }, result: 'backfill: confirmación',
    evidence: 'Validación superada y confirmación recibida: se publica el candidato de forma atómica', state: 'applied', lineage: { from: [], to: [] }, effect: { recordIds: [], location: null, counters: {} },
  });
  const published = candidates.map((c) => publishVersion(withQuality(c), at));
  let gv: readonly ProductVersion[] = s.goldVersions;
  const pointers: Record<ProductId, number | null> = { ...s.published };
  for (const p of published) {
    const old = pointers[p.productId];
    if (old !== null) gv = gv.map((g) => (g.productId === p.productId && g.version === old ? supersede(g) : g));
    pointers[p.productId] = p.version;
    goldVersions[p.productId] = p.version;
    ops.push({
      layer: 'publish', kind: 'publish', input: { product: p.productId, candidate: p.version }, output: { published: p.version, previous: old }, ruleId: 'C-GOLD-CONSUMO', ruleVersion: cC.version, result: 'published',
      evidence: `${p.productId}@${p.version} publicado de forma atómica${completeness.complete ? '' : ' (rotulado INCOMPLETO)'}${old !== null ? `; @${old} queda superseded y consultable` : ''}`, state: 'applied',
      lineage: { from: [`silver@${silver.version}`], to: [`gold:${p.productId}@${p.version}`] }, effect: { recordIds: [], location: null, counters: { published: 1 } },
    });
  }
  s = { ...s, goldVersions: [...gv, ...published], published: pointers };
  const pv = published.find((p) => p.productId === primary.productId)!.version;
  checkpoints.push({ runId, layer: 'publish', version: pv, at, valid: true });
  return finish('published', { publishedVersion: pv });
}

// ---------------------------------------------------------------------------------------------------------------
// Reproducción: la posición lógica es el número de operaciones aplicadas.
// ---------------------------------------------------------------------------------------------------------------

const ZERO: Counters = { received: 0, persisted: 0, accepted: 0, rejected: 0, duplicates: 0, goldRows: 0, published: 0 };

/** Reconstruye la vista tras aplicar `position` operaciones. Función pura: ir y volver da el mismo resultado. */
export function stateAt(run: Pick<PipelineRun, 'operations'>, position: number): RunView {
  const k = Math.max(0, Math.min(run.operations.length, Math.trunc(position)));
  // R4-09: objeto sin prototipo: un recordId «__proto__» o «constructor» es una clave más, no toca el prototipo.
  const locations: Record<string, RunView['locations'][string]> = Object.create(null);
  const counters: Record<CounterKey, number> = { ...ZERO };
  for (const o of run.operations.slice(0, k)) {
    if (o.effect.location) for (const id of o.effect.recordIds) setOwn(locations, id, o.effect.location);
    for (const [key, d] of Object.entries(o.effect.counters)) counters[key as CounterKey] += d ?? 0;
  }
  return { position: k, total: run.operations.length, locations, counters, lastOperation: k > 0 ? run.operations[k - 1] : null };
}

// Re-exportaciones de utilidades de consulta usadas por los escenarios y las pruebas.
export { goldAt };
export type { GoldRow };
