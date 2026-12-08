import { DATASET_SCHEMAS } from './contracts';
import { deepFreeze } from './freeze';
import { hasOwn, own } from './safe';
import type { BronzeRow, CatalogVersion, Correction, Delivery, IngestionEvent, LakeState, RetentionPolicy } from './types';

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
  const mk = (outcome: IngestionEvent['outcome'], detail: string): IngestionEvent => ({
    eventId: delivery.eventId, sourceId: delivery.sourceId, batchId: delivery.batchId, dataset: delivery.dataset, attempt,
    receivedAt: delivery.receivedAt, recordIds: delivery.records.map((r) => r.recordId), outcome, detail,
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

  const rows: BronzeRow[] = delivery.records.map((r, i) => deepFreeze({
    rowId: `BR-${String(state.bronze.length + i + 1).padStart(4, '0')}`, recordId: r.recordId, dataset: delivery.dataset, eventId: delivery.eventId,
    batchId: delivery.batchId, sourceId: r.sourceId, format: r.format, payload: { ...r.payload }, ingestedAt: delivery.receivedAt, schemaVersion: 'bronze-schema-1',
  }));

  let catalogs = state.catalogs;
  let corrections = state.corrections;
  if (delivery.dataset === 'bronze.clientes_raw') {
    const versions = [...new Set(delivery.records.map((r) => r.payload.catalogVersion))];
    const added: CatalogVersion[] = versions.filter((v) => !catalogs.some((c) => c.version === v)).map((v) => deepFreeze({
      version: v, publishedAt: delivery.receivedAt,
      rows: delivery.records.filter((r) => r.payload.catalogVersion === v).map((r) => ({
        customerId: r.payload.customerId, cityRaw: r.payload.cityRaw,
        ...(typeof r.payload.email === 'string' ? { email: r.payload.email } : {}), ...(typeof r.payload.documento === 'string' ? { documento: r.payload.documento } : {}),
      })),
    }));
    catalogs = [...catalogs, ...added];
  }
  if (delivery.dataset === 'bronze.correcciones') {
    const added: Correction[] = delivery.records.filter((r) => !corrections.some((c) => c.correctionId === r.payload.correctionId)).map((r) => deepFreeze({
      correctionId: r.payload.correctionId, targetRecordId: r.payload.targetRecordId, field: r.payload.field as Correction['field'], value: r.payload.value,
      evidence: r.payload.evidence, authorizedBy: r.payload.authorizedBy, eventId: delivery.eventId,
    }));
    corrections = [...corrections, ...added];
  }
  const event = mk('persisted', `${rows.length} filas persistidas en ${delivery.dataset}`);
  return { state: { ...state, bronze: [...state.bronze, ...rows], receipts: [...state.receipts, event], catalogs, corrections }, event, rows };
}

/** Filas de ventas (`bronze.ventas_raw`) de un estado, en orden de llegada. */
export const salesRows = (state: LakeState): readonly BronzeRow[] => state.bronze.filter((r) => r.dataset === 'bronze.ventas_raw');
