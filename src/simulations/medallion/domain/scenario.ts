import { deepFreeze } from './freeze';
import type { Correction, Delivery, SourceId, SourceRecord } from './types';

/**
 * Datos exactos del escenario transversal (especificación §3–4). Todo son cadenas de origen: el formato de origen
 * («100.000», «31/11/2026») se conserva tal cual; la interpretación ocurre en Silver. Constantes con congelación profunda.
 */

export const SOURCES: Readonly<Record<SourceId, { readonly name: string; readonly format: string; readonly dataset: string }>> = deepFreeze({
  ecommerce: { name: 'Plataforma de comercio electrónico', format: 'JSON', dataset: 'bronze.ventas_raw' },
  stores: { name: 'Tiendas físicas', format: 'CSV', dataset: 'bronze.ventas_raw' },
  crm: { name: 'CRM', format: 'SQL', dataset: 'bronze.clientes_raw' },
  billing: { name: 'Facturación', format: 'CSV', dataset: '(incidentes y Backfill)' },
  aux: { name: 'Servicio complementario', format: 'API', dataset: 'bronze.correcciones' },
});

const sale = (recordId: string, sourceId: 'ecommerce' | 'stores', txn: string, cliente: string, importe: string, fecha: string): SourceRecord => ({
  recordId, sourceId, format: sourceId === 'ecommerce' ? 'JSON' : 'CSV', payload: { txn, cliente, importe, fecha },
});

/** Los ocho registros de ventas de v1, en orden de origen. */
export const SALES_V1: readonly SourceRecord[] = deepFreeze([
  sale('R01', 'ecommerce', 'T001', 'C01', '100.000', '01/12/2026'),
  sale('R02', 'ecommerce', 'T002', 'C02', '50.000', '01/12/2026'),
  sale('R03', 'stores', 'T002', 'C02', '50.000', '01/12/2026'),
  sale('R04', 'ecommerce', 'T003', 'C01', '75.000', '02/12/2026'),
  sale('R05', 'stores', 'T004', 'C03', '-5.000', '02/12/2026'),
  sale('R06', 'stores', 'T005', 'C03', '40.000', '31/11/2026'),
  sale('R07', 'ecommerce', 'T006', 'C99', '80.000', '03/12/2026'),
  sale('R08', 'ecommerce', 'T007', 'C03', '55.000', '03/12/2026'),
]);

/** Registro incremental de v3 (evento EV-0009). */
export const SALE_R09: SourceRecord = deepFreeze(sale('R09', 'ecommerce', 'T008', 'C01', '20.000', '04/12/2026'));

/** Atributos restringidos FICTICIOS del CRM (D.1): `cliente01@ejemplo.test`, `CC-0000001`. No intervienen en ninguna cifra. */
const restrictedOf = (customerId: string): { email: string; documento: string } => {
  const n = customerId.replace(/\D/g, '').padStart(2, '0');
  return { email: `cliente${n}@ejemplo.test`, documento: `CC-${n.padStart(7, '0')}` };
};

const catalogRecords = (version: string, rows: readonly (readonly [string, string])[]): readonly SourceRecord[] =>
  rows.map(([customerId, cityRaw]) => ({
    recordId: `K-${customerId}@${version}`, sourceId: 'crm', format: 'SQL', payload: { customerId, cityRaw, catalogVersion: version, ...restrictedOf(customerId) },
  }));

/** Catálogo v1: C01 → « bogotá », C02 → «MEDELLÍN», C03 → «Cali» (suciedad intencional de formato). */
export const CATALOG_V1_RECORDS: readonly SourceRecord[] = deepFreeze(catalogRecords('cat-v1', [['C01', ' bogotá '], ['C02', 'MEDELLÍN'], ['C03', 'Cali']]));
/** Catálogo v2: añade C99 → Barranquilla. */
export const CATALOG_V2_RECORDS: readonly SourceRecord[] = deepFreeze(catalogRecords('cat-v2', [['C01', ' bogotá '], ['C02', 'MEDELLÍN'], ['C03', 'Cali'], ['C99', 'Barranquilla']]));

/** Corrección COR-001: R06 → 2026-11-30 (la fecha original 31/11/2026 no existe). */
export const COR_001_RECORD: SourceRecord = deepFreeze({
  recordId: 'COR-001', sourceId: 'aux', format: 'API',
  payload: {
    correctionId: 'COR-001', targetRecordId: 'R06', field: 'fecha', value: '2026-11-30',
    evidence: 'Confirmación de la tienda: la venta se registró el 30 de noviembre', authorizedBy: 'steward-ventas',
  },
});
export const COR_001: Correction = deepFreeze({
  correctionId: 'COR-001', targetRecordId: 'R06', field: 'fecha', value: '2026-11-30',
  evidence: COR_001_RECORD.payload.evidence, authorizedBy: 'steward-ventas', eventId: 'EV-0007',
});

const DAY = 1440;
const delivery = (eventId: string, sourceId: SourceId, batchId: string, dataset: Delivery['dataset'], receivedAt: number, records: readonly SourceRecord[]): Delivery =>
  ({ eventId, sourceId, batchId, dataset, receivedAt, records });
const byId = (ids: readonly string[]) => SALES_V1.filter((r) => ids.includes(r.recordId));

/** Eventos de ingestión de v1: cinco de ventas y uno de catálogo. */
export const EVENTS_V1: readonly Delivery[] = deepFreeze([
  delivery('EV-0001', 'ecommerce', 'B-2026-12-01', 'bronze.ventas_raw', 600, byId(['R01', 'R02'])),
  delivery('EV-0002', 'stores', 'B-2026-12-01', 'bronze.ventas_raw', 660, byId(['R03'])),
  delivery('EV-0003', 'ecommerce', 'B-2026-12-02', 'bronze.ventas_raw', DAY + 600, byId(['R04'])),
  delivery('EV-0004', 'stores', 'B-2026-12-02', 'bronze.ventas_raw', DAY + 660, byId(['R05', 'R06'])),
  delivery('EV-0005', 'ecommerce', 'B-2026-12-03', 'bronze.ventas_raw', 2 * DAY + 600, byId(['R07', 'R08'])),
  delivery('EV-0006', 'crm', 'CAT-2026-12-01', 'bronze.clientes_raw', 2 * DAY + 700, CATALOG_V1_RECORDS),
]);

/** Evidencia de v2: corrección COR-001 (evento propio) y catálogo cat-v2. */
export const EVENT_COR_001: Delivery = deepFreeze(delivery('EV-0007', 'aux', 'COR-2026-12-04', 'bronze.correcciones', 3 * DAY + 100, [COR_001_RECORD]));
export const EVENT_CAT_V2: Delivery = deepFreeze(delivery('EV-0008', 'crm', 'CAT-2026-12-04', 'bronze.clientes_raw', 3 * DAY + 120, CATALOG_V2_RECORDS));
/** Ingestión incremental de v3. */
export const EVENT_R09: Delivery = deepFreeze(delivery('EV-0009', 'ecommerce', 'B-2026-12-04', 'bronze.ventas_raw', 3 * DAY + 600, [SALE_R09]));

/** Valores esperados normativos (especificación §3–4), usados solo por las pruebas y como documentación. */
export const EXPECTED = deepFreeze({
  v1: { valid: ['R01', 'R02', 'R04', 'R08'], rejected: ['R05', 'R06', 'R07'], duplicates: ['R03'], total: 280_000, average: 70_000, byCity: { Bogotá: [2, 175_000], Medellín: [1, 50_000], Cali: [1, 55_000] } },
  v2: { total: 400_000, byCity: { Bogotá: [2, 175_000], Medellín: [1, 50_000], Cali: [2, 95_000], Barranquilla: [1, 80_000] } },
  v3: { total: 420_000, bogota: 195_000 },
  appendVariant: { total: 440_000 },
});
