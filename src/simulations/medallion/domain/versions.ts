import { nullIndicators } from './gold';
import type { BronzeRow, CatalogVersion, GoldCityRow, GoldDetailRow, LakeState, ProductId, ProductVersion, SilverRow, SilverVersion } from './types';

/**
 * Almacén inmutable de versiones (Bronze, catálogo, Silver y Gold con Manifest): consulta histórica (Time Travel),
 * diferencias entre versiones y política de retención `keepLast`.
 */

/** Filas de Bronze de una versión (Bronze es append-only: cada versión es un prefijo de la siguiente). */
export function bronzeAt(state: LakeState, version: number): readonly BronzeRow[] {
  const v = state.bronzeVersions.find((b) => b.version === version);
  return v ? state.bronze.slice(0, v.rowCount) : [];
}
export const catalogAt = (state: LakeState, version: string): CatalogVersion | undefined => state.catalogs.find((c) => c.version === version);
export const silverAt = (state: LakeState, version: number): SilverVersion | undefined => state.silverVersions.find((s) => s.version === version);
export const goldAt = (state: LakeState, productId: ProductId, version: number): ProductVersion | undefined =>
  state.goldVersions.find((g) => g.productId === productId && g.version === version);

/** Versión publicada vigente de un producto (`null` si no hay ninguna). */
export function publishedOf(state: LakeState, productId: ProductId): ProductVersion | null {
  const v = state.published[productId];
  return v === null ? null : goldAt(state, productId, v) ?? null;
}

export const versionsOf = (state: LakeState, productId: ProductId): readonly ProductVersion[] => state.goldVersions.filter((g) => g.productId === productId);

// ---------------------------------------------------------------------------------------------------------------
// Diferencias
// ---------------------------------------------------------------------------------------------------------------

export interface FieldChange { readonly field: string; readonly from: string | number | null; readonly to: string | number | null }
export interface SilverDiff {
  readonly added: readonly string[];
  readonly excluded: readonly string[];
  readonly modified: readonly { readonly recordId: string; readonly changes: readonly FieldChange[] }[];
}

const silverFields = (r: SilverRow): Record<string, string | number | null> => ({ txnId: r.txnId, amountCop: r.amountCop, saleDate: r.saleDate, city: r.city, correctionIds: r.correctionIds.join(',') || null });
const diffFields = (a: Record<string, string | number | null>, b: Record<string, string | number | null>): FieldChange[] =>
  Object.keys(a).filter((k) => a[k] !== b[k]).map((field) => ({ field, from: a[field], to: b[field] }));

/** Registros añadidos, excluidos y modificados entre dos versiones de Silver. */
export function diffSilver(a: SilverVersion, b: SilverVersion): SilverDiff {
  const ma = new Map(a.rows.map((r) => [r.recordId, r])); const mb = new Map(b.rows.map((r) => [r.recordId, r]));
  return {
    added: [...mb.keys()].filter((k) => !ma.has(k)), excluded: [...ma.keys()].filter((k) => !mb.has(k)),
    modified: [...mb.entries()].filter(([k]) => ma.has(k)).map(([k, r]) => ({ recordId: k, changes: diffFields(silverFields(ma.get(k)!), silverFields(r)) })).filter((m) => m.changes.length > 0),
  };
}

export interface IndicatorDiff { readonly id: string; readonly from: number | null; readonly to: number | null }
export interface ProductDiff {
  readonly addedRecordIds: readonly string[];
  readonly excludedRecordIds: readonly string[];
  /** Registros presentes en ambas versiones cuyos valores cambiaron (producto de detalle). */
  readonly modifiedRecords: readonly { readonly recordId: string; readonly changes: readonly FieldChange[] }[];
  /** Filas de ciudad nuevas, eliminadas o con transacciones o total distintos (producto agregado). */
  readonly rows: readonly { readonly key: string; readonly change: 'added' | 'removed' | 'modified'; readonly from: { transactions: number; total: number } | null; readonly to: { transactions: number; total: number } | null }[];
  readonly indicators: readonly IndicatorDiff[];
}

const idsOf = (pv: ProductVersion): string[] => [...pv.manifest.contributingRecordIds];

/** Diferencias entre dos versiones de un producto: registros, filas e indicadores. */
export function diffProducts(a: ProductVersion, b: ProductVersion): ProductDiff {
  const ia = new Set(idsOf(a)); const ib = new Set(idsOf(b));
  const da = new Map(a.rows.filter((r): r is GoldDetailRow => r.kind === 'detail').map((r) => [r.recordId, r]));
  const db = new Map(b.rows.filter((r): r is GoldDetailRow => r.kind === 'detail').map((r) => [r.recordId, r]));
  const ca = new Map(a.rows.filter((r): r is GoldCityRow => r.kind === 'city').map((r) => [r.city, r]));
  const cb = new Map(b.rows.filter((r): r is GoldCityRow => r.kind === 'city').map((r) => [r.city, r]));
  const pick = (r: GoldCityRow | undefined) => (r ? { transactions: r.transactions, total: r.total } : null);
  const rows = [...new Set([...ca.keys(), ...cb.keys()])].sort().flatMap((key) => {
    const from = pick(ca.get(key)); const to = pick(cb.get(key));
    const change = !from ? 'added' as const : !to ? 'removed' as const : from.total !== to.total || from.transactions !== to.transactions ? 'modified' as const : null;
    return change ? [{ key, change, from, to }] : [];
  });
  const detailFields = (r: GoldDetailRow): Record<string, string | number | null> => ({ txnId: r.txnId, city: r.city, amountCop: r.amountCop, saleDate: r.saleDate });
  const indicatorIds = [...new Set([...a.indicators, ...b.indicators].map((i) => i.id))];
  return {
    addedRecordIds: [...ib].filter((x) => !ia.has(x)), excludedRecordIds: [...ia].filter((x) => !ib.has(x)),
    modifiedRecords: [...db.entries()].filter(([k]) => da.has(k)).map(([k, r]) => ({ recordId: k, changes: diffFields(detailFields(da.get(k)!), detailFields(r)) })).filter((m) => m.changes.length > 0),
    rows,
    indicators: indicatorIds.map((id) => ({ id, from: a.indicators.find((i) => i.id === id)?.value ?? null, to: b.indicators.find((i) => i.id === id)?.value ?? null })).filter((d) => d.from !== d.to),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Retención
// ---------------------------------------------------------------------------------------------------------------

/**
 * Retención simple `keepLast`: conserva el contenido de las últimas N versiones de Silver y de cada producto Gold; las
 * anteriores quedan purgadas (se conservan su manifiesto y su identidad, no el contenido). La versión publicada
 * vigente nunca se purga. Bronze no se toca: su eliminación es una operación de gobernanza explícita.
 */
export function applyRetention(state: LakeState, keepLast: number | null): LakeState {
  const retention = { keepLast };
  if (keepLast === null) return { ...state, retention };
  const maxS = Math.max(0, ...state.silverVersions.map((s) => s.version));
  const keepSilver = new Set(state.silverVersions.filter((s) => s.version > maxS - keepLast).map((s) => s.version));
  const liveSilver = new Set(PUBLISHED_IDS.map((p) => publishedOf(state, p)?.manifest.silverVersion).filter((v): v is number => v !== undefined));
  const silverVersions = state.silverVersions.map((s): SilverVersion => keepSilver.has(s.version) || liveSilver.has(s.version) || s.purged ? s
    : { ...s, rows: [], quarantine: [], checks: [], purged: true });
  const goldVersions = state.goldVersions.map((g): ProductVersion => {
    const max = Math.max(0, ...state.goldVersions.filter((x) => x.productId === g.productId).map((x) => x.version));
    if (g.version > max - keepLast || state.published[g.productId] === g.version || g.purged) return g;
    return { ...g, rows: [], summary: null, indicators: g.productId === 'ventas_por_ciudad' ? nullIndicators('Contenido purgado por la política de retención') : [], purged: true };
  });
  return { ...state, retention, silverVersions, goldVersions };
}
const PUBLISHED_IDS: readonly ProductId[] = ['ventas_por_ciudad', 'ventas_detalle'];
