import { DATASET_SCHEMAS } from './contracts';
import { deepFreeze } from './freeze';
import { canonicalJson, hasOwn, hashText, own } from './safe';
import type { BronzeRow, CatalogVersion, Correction, Delivery, IngestionEvent, LakeState, RecordRejection, RetentionPolicy, SourceRecord } from './types';

/**
 * Motor de ingestión → Bronze. Bronze es append-only: ninguna operación modifica ni elimina una `BronzeRow`.
 * Todas las recepciones (también las repetidas y las fallidas) quedan en el registro de recepciones.
 */

export function emptyLake(retention: RetentionPolicy = { keepLast: null }): LakeState {
  return {
    bronze: [], receipts: [], catalogs: [], corrections: [], bronzeVersions: [], silverVersions: [], goldVersions: [],
    published: { ventas_por_ciudad: null, ventas_detalle: null }, quarantine: [], runs: [], checkpoints: [], retention, clock: 0,
  };
}

export interface IngestResult {
  readonly state: LakeState;
  readonly event: IngestionEvent;
  /** Filas añadidas a Bronze por esta recepción (vacío si no se persistió). */
  readonly rows: readonly BronzeRow[];
}

const CORRECTION_FIELDS: readonly string[] = ['fecha', 'importe', 'cliente'];

/**
 * Ingiere una entrega. Con `idempotent` (por defecto), reentregar un `eventId` ya persistido se registra como
 * `duplicate-delivery` y no altera Bronze. Sin idempotencia, la reentrega se vuelve a persistir (variante pedagógica).
 */
export function ingestDelivery(state: LakeState, delivery: Delivery, opts: { idempotent?: boolean } = {}): IngestResult {
  const idempotent = opts.idempotent !== false;
  const attempt = state.receipts.filter((r) => r.eventId === delivery.eventId).length + 1;
  const mk = (outcome: IngestionEvent['outcome'], detail: string, rejectedRecords?: readonly RecordRejection[]): IngestionEvent => ({
    eventId: delivery.eventId, sourceId: delivery.sourceId, batchId: delivery.batchId, dataset: delivery.dataset, attempt,
    receivedAt: delivery.receivedAt, recordIds: delivery.records.map((r) => r.recordId), outcome, detail,
    ...(rejectedRecords && rejectedRecords.length > 0 ? { rejectedRecords } : {}),
  });
  const reject = (event: IngestionEvent): IngestResult => ({ state: { ...state, receipts: [...state.receipts, event] }, event, rows: [] });

  if (delivery.failure) return reject(mk(delivery.failure, delivery.failure === 'transport-error' ? 'Fallo de transporte: nada persistido' : 'Rechazo técnico de la entrega'));
  if (idempotent && state.receipts.some((r) => r.eventId === delivery.eventId && r.outcome === 'persisted')) {
    return reject(mk('duplicate-delivery', `El evento ${delivery.eventId} ya estaba persistido: no se vuelve a escribir`));
  }
  if (!hasOwn(DATASET_SCHEMAS, delivery.dataset)) return reject(mk('parse-error', 'Dataset de la entrega no reconocido'));
  // Bronze conserva el origen tal cual: solo se exige la presencia de cada campo del esquema (el valor vacío se valida en Silver).
  const violations = delivery.records.flatMap((r, index) => DATASET_SCHEMAS[delivery.dataset].filter((f) => f.required && typeof own(r.payload, f.name) !== 'string').map((f) => ({ index, message: `falta el campo ${f.name}` })));
  const badCorrection = delivery.dataset === 'bronze.correcciones' && delivery.records.some((r) => !CORRECTION_FIELDS.includes(r.payload.field ?? ''));
  if (violations.length > 0 || badCorrection) {
    const first = violations[0];
    // Un productor que renombra o añade campos no declarados Y deja sin enviar un campo obligatorio rompe el contrato ingest→bronze (I09).
    const declared = new Set(DATASET_SCHEMAS[delivery.dataset].map((f) => f.name));
    const undeclared = [...new Set(delivery.records.flatMap((r) => Object.keys(r.payload).filter((k) => !declared.has(k))))];
    const missing = [...new Set(violations.map((v) => v.message.replace('falta el campo ', '')))];
    if (violations.length > 0 && undeclared.length > 0) {
      return reject(mk('technical-reject', `Contrato ingest→bronze incompatible: faltan ${missing.join(', ')} y llegan campos no declarados (${undeclared.join(', ')}); posible renombramiento del productor`));
    }
    return reject(mk('parse-error', first ? `Registro ${delivery.records[first.index].recordId}: ${first.message}` : 'Campo de corrección no permitido'));
  }

  // N3: un recordId que ya existe en Bronze (de este dataset) con OTRO payload no entra: se rechaza técnicamente, con evidencia en la recepción.
  // Una reentrega con el mismo payload (otro evento, o sin idempotencia) sigue persistiéndose como siempre. La fila original manda.
  const { accepted, rejections } = splitConflicts(state, delivery);
  if (accepted.length === 0 && rejections.length > 0) {
    return reject(mk('technical-reject', `Rechazo técnico (${rejectionCodes(rejections)}): ${rejections.length} de ${delivery.records.length} filas rechazadas (recordId ya existente con otro payload, o fuente de la fila distinta de la de la entrega); nada persistido`, rejections));
  }

  const rows: BronzeRow[] = accepted.map((r, i) => deepFreeze({
    rowId: `BR-${String(state.bronze.length + i + 1).padStart(4, '0')}`, recordId: r.recordId, dataset: delivery.dataset, eventId: delivery.eventId,
    batchId: delivery.batchId, sourceId: r.sourceId, format: r.format, payload: { ...r.payload }, ingestedAt: delivery.receivedAt, schemaVersion: 'bronze-schema-1',
  }));

  let catalogs = state.catalogs;
  let corrections = state.corrections;
  // R4-07: un catálogo o una corrección que ya existe NO se vuelve a aplicar; queda como evidencia informativa en la recepción.
  const ignored: string[] = [];
  if (delivery.dataset === 'bronze.clientes_raw') {
    const versions = [...new Set(accepted.map((r) => r.payload.catalogVersion))];
    for (const v of versions) if (catalogs.some((c) => c.version === v)) ignored.push(`catálogo ${v}`);
    const added: CatalogVersion[] = versions.filter((v) => !catalogs.some((c) => c.version === v)).map((v) => deepFreeze({
      version: v, publishedAt: delivery.receivedAt,
      rows: accepted.filter((r) => r.payload.catalogVersion === v).map((r) => ({
        customerId: r.payload.customerId, cityRaw: r.payload.cityRaw,
        ...(typeof r.payload.email === 'string' ? { email: r.payload.email } : {}), ...(typeof r.payload.documento === 'string' ? { documento: r.payload.documento } : {}),
      })),
    }));
    catalogs = [...catalogs, ...added];
  }
  if (delivery.dataset === 'bronze.correcciones') {
    const known = new Set(corrections.map((c) => c.correctionId));
    for (const id of new Set(accepted.map((r) => r.payload.correctionId))) if (known.has(id)) ignored.push(`corrección ${id}`);
    const added: Correction[] = accepted.filter((r) => !known.has(r.payload.correctionId)).map((r) => deepFreeze({
      correctionId: r.payload.correctionId, targetRecordId: r.payload.targetRecordId, field: r.payload.field as Correction['field'], value: r.payload.value,
      evidence: r.payload.evidence, authorizedBy: r.payload.authorizedBy, eventId: delivery.eventId,
    }));
    corrections = [...corrections, ...added];
  }
  const event = mk('persisted', `${rows.length} ${rows.length === 1 ? 'fila persistida' : 'filas persistidas'} en ${delivery.dataset}${rejections.length > 0 ? `; ${rejections.length} rechazadas técnicamente (${rejectionCodes(rejections)}: ${rejections.map((x) => x.recordId).join(', ')})` : ''}`, rejections);
  const recorded: IngestionEvent = ignored.length > 0 ? { ...event, ignored } : event;
  return { state: { ...state, bronze: [...state.bronze, ...rows], receipts: [...state.receipts, recorded], catalogs, corrections }, event: recorded, rows };
}

const rejectionCodes = (rejections: readonly RecordRejection[]): string => [...new Set(rejections.map((x) => x.code))].join(', ');

/** Identidad del contenido de un payload (el de una fila depurada por retención conserva el hash del original). */
const payloadKey = (payload: Readonly<Record<string, string>>): string => canonicalJson(payload);

/**
 * N3: separa las filas de la entrega que chocan con un `recordId` ya existente (en Bronze o antes en la misma entrega) con otro payload.
 * Un solo recorrido de Bronze y un índice por `recordId` (sin búsquedas por fila). Compara con la fila ORIGINAL (la primera).
 */
function splitConflicts(state: LakeState, delivery: Delivery): { accepted: SourceRecord[]; rejections: RecordRejection[] } {
  const wanted = new Set(delivery.records.map((r) => r.recordId));
  const first = new Map<string, { rowId: string; same: (payload: Readonly<Record<string, string>>) => boolean }>();
  for (const b of state.bronze) {
    if (b.dataset !== delivery.dataset || !wanted.has(b.recordId) || first.has(b.recordId)) continue;
    const redacted = b.redaction;
    first.set(b.recordId, { rowId: b.rowId, same: redacted ? (p) => hashText(payloadKey(p)) === redacted.payloadHash : (p) => payloadKey(p) === payloadKey(b.payload) });
  }
  const accepted: SourceRecord[] = []; const rejections: RecordRejection[] = [];
  let next = state.bronze.length;
  for (const r of delivery.records) {
    // D3-b: la fila declara otra fuente que la de su entrega: no se persiste ni acredita la recepción de la fuente de la entrega.
    if (r.sourceId !== delivery.sourceId) {
      rejections.push({ recordId: r.recordId, code: 'source-mismatch', detail: `La fila ${r.recordId} declara la fuente ${String(r.sourceId)} pero llega en una entrega de ${delivery.sourceId}: no se persiste y no acredita la recepción de ${delivery.sourceId}` });
      continue;
    }
    const prior = first.get(r.recordId);
    if (prior && !prior.same(r.payload)) {
      rejections.push({ recordId: r.recordId, code: 'record-id-conflict', existingRowId: prior.rowId, detail: `El recordId ${r.recordId} ya existe en Bronze (${prior.rowId}) con otro payload: la fila conflictiva no se persiste` });
      continue;
    }
    next++;
    accepted.push(r);
    if (!prior) { const key = payloadKey(r.payload); first.set(r.recordId, { rowId: `BR-${String(next).padStart(4, '0')}`, same: (p) => payloadKey(p) === key }); }
  }
  return { accepted, rejections };
}

/** Filas de ventas (`bronze.ventas_raw`) de un estado, en orden de llegada. */
export const salesRows = (state: LakeState): readonly BronzeRow[] => state.bronze.filter((r) => r.dataset === 'bronze.ventas_raw');
