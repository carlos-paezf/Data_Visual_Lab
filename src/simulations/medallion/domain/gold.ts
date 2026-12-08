import { deepFreeze } from './freeze';
import { pseudonymize } from './classification';
import type {
  Completeness, DataProduct, GoldCityRow, GoldDetailRow, GoldRow, GoldSummary, Indicator, Manifest, ProductId, ProductVersion, PublicationState, ReviewInfo, SilverRow, SilverVersion,
} from './types';

/**
 * Productos de datos de Gold. `ventas_por_ciudad` (agregado: filas de ciudad + resumen derivado + indicadores) y
 * `ventas_detalle` (detalle por transacción para un consumidor autorizado). Los indicadores no calculables son `null`
 * con motivo; nunca 0 ni NaN.
 */

export const PRODUCTS: readonly DataProduct[] = deepFreeze([
  {
    id: 'ventas_por_ciudad', purpose: 'Ventas aceptadas agregadas por ciudad para la dirección comercial', owner: 'analitica', contract: 'C-GOLD-CONSUMO',
    consumers: ['direccion-comercial', 'analitica'], limitations: ['Solo incluye filas aceptadas en Silver', 'Excluye rechazadas, duplicados y registros retenidos', 'No contiene datos personales'],
  },
  {
    id: 'ventas_detalle', purpose: 'Detalle por transacción para análisis autorizado', owner: 'analitica', contract: 'C-GOLD-CONSUMO',
    consumers: ['analista-autorizado'], limitations: ['Acceso restringido a un consumidor autorizado', 'Solo filas aceptadas en Silver'],
  },
] satisfies DataProduct[]);
export const PRODUCT_IDS: readonly ProductId[] = ['ventas_por_ciudad', 'ventas_detalle'];

export const cityRowsOf = (pv: Pick<ProductVersion, 'rows'>): GoldCityRow[] => pv.rows.filter((r): r is GoldCityRow => r.kind === 'city');

/** Agrega las filas Silver aceptadas por ciudad (orden determinista por nombre). */
export function aggregateByCity(rows: readonly SilverRow[]): GoldCityRow[] {
  const groups = new Map<string, SilverRow[]>();
  for (const r of rows) { const g = groups.get(r.city); if (g) g.push(r); else groups.set(r.city, [r]); }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, 'es')).map(([city, rs]) => ({
    kind: 'city' as const, city, transactions: rs.length, total: rs.reduce((s, r) => s + r.amountCop, 0),
    contributingRecordIds: rs.map((r) => r.recordId), contributingSilverRowIds: rs.map((r) => r.silverRowId),
  }));
}

export function detailRows(rows: readonly SilverRow[]): GoldDetailRow[] {
  return [...rows].sort((a, b) => (a.txnId < b.txnId ? -1 : a.txnId > b.txnId ? 1 : a.silverRowId < b.silverRowId ? -1 : 1)).map((r) => ({
    kind: 'detail' as const, txnId: r.txnId, recordId: r.recordId, silverRowId: r.silverRowId, customerToken: r.customerToken ?? pseudonymize(r.customerId), city: r.city, amountCop: r.amountCop, saleDate: r.saleDate,
  }));
}

/** Resumen derivado de las filas de ciudad (no es una fila de ciudad). `null` si no hay transacciones. */
export function summaryOf(cities: readonly GoldCityRow[]): GoldSummary | null {
  const transactions = cities.reduce((s, r) => s + r.transactions, 0);
  if (cities.length === 0 || transactions === 0) return null;
  const total = cities.reduce((s, r) => s + r.total, 0);
  return { transactions, total, average: total / transactions };
}

const NO_ROWS = 'Sin filas de Gold: no hay transacciones aceptadas';
export function indicatorsOf(cities: readonly GoldCityRow[]): Indicator[] {
  const s = summaryOf(cities);
  const ids = cities.flatMap((c) => c.contributingRecordIds);
  if (!s) return (['transacciones', 'total', 'promedio'] as const).map((id) => ({ id, value: null, reason: id === 'promedio' ? 'Promedio no calculable: sin transacciones' : NO_ROWS, contributingRecordIds: [] }));
  return [
    { id: 'transacciones', value: s.transactions, contributingRecordIds: ids },
    { id: 'total', value: s.total, contributingRecordIds: ids },
    { id: 'promedio', value: s.average, contributingRecordIds: ids },
  ];
}

/** Indicadores de una versión no publicable (bloqueada o fallida): `null` con motivo, nunca 0. */
export const nullIndicators = (reason: string): Indicator[] => (['transacciones', 'total', 'promedio'] as const).map((id) => ({ id, value: null, reason, contributingRecordIds: [] }));

export interface CandidateInput {
  readonly productId: ProductId;
  readonly version: number;
  readonly runId: string;
  readonly silver: SilverVersion;
  readonly contractVersions: Readonly<Record<string, string>>;
  readonly publication: PublicationState;
  /** Instante de procesamiento (tick de la ejecución); alimenta `manifest.times.processedAt`. */
  readonly processedAt?: number;
  /** Instante de ingestión por fila de Bronze (rowId → tick); alimenta `manifest.times.ingestedAt`. */
  readonly ingestedAtByRow?: ReadonlyMap<string, number>;
  /** Cobertura declarada de la versión. */
  readonly completeness?: Completeness;
}

const contentKeyOf = (rows: readonly GoldRow[], summary: GoldSummary | null, indicators: readonly Indicator[]): string => JSON.stringify([rows, summary, indicators]);

export function buildCandidate(i: CandidateInput): ProductVersion {
  const cities = aggregateByCity(i.silver.rows);
  const rows: GoldRow[] = i.productId === 'ventas_por_ciudad' ? cities : detailRows(i.silver.rows);
  const summary = i.productId === 'ventas_por_ciudad' ? summaryOf(cities) : null;
  const excepted = new Set(i.silver.rows.filter((r) => r.exceptionRef !== undefined).map((r) => r.recordId));
  const indicators = i.productId === 'ventas_por_ciudad' ? indicatorsOf(cities).map((x) => ({ ...x, exceptedContributors: x.contributingRecordIds.filter((id) => excepted.has(id)).length })) : [];
  return deepFreeze({
    productId: i.productId, version: i.version, rows, summary, indicators,
    coverage: i.silver.originals > 0 ? i.silver.rows.length / i.silver.originals : null,
    qualityStatus: 'ok' as const, publication: i.publication, purged: false, contentKey: contentKeyOf(rows, summary, indicators),
    manifest: manifestOf(i, i.silver.rows.map((r) => r.recordId), i.silver.rows),
    ...(i.completeness ? { completeness: i.completeness } : {}),
  });
}

function manifestOf(i: CandidateInput, ids: readonly string[], rows: readonly SilverRow[] = []): Manifest {
  // Tiempos separados (D.4): del dato (fechas de venta), de ingestión (Bronze), de procesamiento y de publicación.
  const dates = rows.map((r) => r.saleDate).filter((d): d is string => d !== null).sort();
  const ingested = rows.flatMap((r) => r.sourceRowIds.map((id) => i.ingestedAtByRow?.get(id))).filter((x): x is number => x !== undefined);
  return {
    productVersion: i.version, runId: i.runId, silverVersion: i.silver.version, bronzeVersion: i.silver.bronzeVersion, catalogVersion: i.silver.catalogVersion,
    rulesVersion: i.silver.rulesVersion, contractVersions: i.contractVersions, contributingRecordIds: ids, publishedAt: null,
    times: { dataTime: { from: dates[0] ?? null, to: dates[dates.length - 1] ?? null }, ingestedAt: ingested.length ? Math.max(...ingested) : null, processedAt: i.processedAt ?? 0, publishedAt: null },
    datasetVersions: { bronze: i.silver.bronzeVersion, catalog: i.silver.catalogVersion, silver: i.silver.version },
  };
}

/** Versión que no llega a publicarse (`blocked` o `failed`): sin filas y con indicadores `null` y motivo. */
export function nonPublishable(i: CandidateInput, state: 'blocked' | 'failed', reason: string, review?: ReviewInfo): ProductVersion {
  return deepFreeze({
    ...(review ? { review } : {}),
    productId: i.productId, version: i.version, rows: [], summary: null, indicators: i.productId === 'ventas_por_ciudad' ? nullIndicators(reason) : [],
    coverage: null, qualityStatus: state, publication: state, purged: false, contentKey: `${state}:${reason}`, manifest: manifestOf(i, []),
    ...(i.completeness ? { completeness: i.completeness } : {}),
  });
}

export function publishVersion(pv: ProductVersion, at: number): ProductVersion {
  return deepFreeze({ ...pv, publication: 'published' as const, manifest: { ...pv.manifest, publishedAt: at, ...(pv.manifest.times ? { times: { ...pv.manifest.times, publishedAt: at } } : {}) } });
}
export const supersede = (pv: ProductVersion): ProductVersion => Object.freeze({ ...pv, publication: 'superseded' as const });
