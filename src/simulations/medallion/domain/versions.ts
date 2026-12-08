import { deepFreeze } from './freeze';
import { nullIndicators } from './gold';
import { TICK_ERROR, canPerform, isValidTick } from './authority';
import type { PrivilegedAction } from './authority';
import { hashText } from './safe';
import type { BronzeRow, CatalogVersion, GoldCityRow, GoldDetailRow, LakeAction, LakeState, ProductId, ProductVersion, SilverRow, SilverVersion } from './types';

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
  return { ...applyRetentionLayers(state, keepLast, keepLast), retention: { keepLast } };
}

/** Retención por capa: `silverKeepLast` para Silver y `goldKeepLast` para Gold (`null` = sin purga en esa capa). */
export function applyRetentionLayers(state: LakeState, silverKeepLast: number | null, goldKeepLast: number | null): LakeState {
  const silverOnly = silverKeepLast === null ? state : purgeSilver(state, silverKeepLast);
  return goldKeepLast === null ? silverOnly : purgeGold(silverOnly, goldKeepLast);
}

function purgeSilver(state: LakeState, keepLast: number): LakeState {
  const maxS = Math.max(0, ...state.silverVersions.map((s) => s.version));
  const keepSilver = new Set(state.silverVersions.filter((s) => s.version > maxS - keepLast).map((s) => s.version));
  const liveSilver = new Set(PUBLISHED_IDS.map((p) => publishedOf(state, p)?.manifest.silverVersion).filter((v): v is number => v !== undefined));
  const silverVersions = state.silverVersions.map((s): SilverVersion => keepSilver.has(s.version) || liveSilver.has(s.version) || s.purged ? s
    : { ...s, rows: [], quarantine: [], checks: [], purged: true });
  return { ...state, silverVersions };
}

function purgeGold(state: LakeState, keepLast: number): LakeState {
  const goldVersions = state.goldVersions.map((g): ProductVersion => {
    const max = Math.max(0, ...state.goldVersions.filter((x) => x.productId === g.productId).map((x) => x.version));
    if (g.version > max - keepLast || state.published[g.productId] === g.version || g.purged) return g;
    return { ...g, rows: [], summary: null, indicators: g.productId === 'ventas_por_ciudad' ? nullIndicators('Contenido purgado por la política de retención') : [], purged: true };
  });
  return { ...state, goldVersions };
}
const PUBLISHED_IDS: readonly ProductId[] = ['ventas_por_ciudad', 'ventas_detalle'];

// ---------------------------------------------------------------------------------------------------------------
// Consulta histórica, restauración y rollback (D.4): tres operaciones distintas sobre las versiones publicadas.
//  - consulta histórica (`goldAt`): solo lectura, no cambia nada;
//  - restauración: copia una versión antigua COMO VERSIÓN NUEVA y la publica (la versión copiada no se toca);
//  - rollback: mueve el puntero de publicación vigente a una versión anterior, sin crear versión, con motivo y responsable.
// Ninguna borra versiones; la retención decide qué contenido se purga.
// ---------------------------------------------------------------------------------------------------------------

export interface VersionActor { readonly by: string; readonly reason: string; readonly at?: number }
export interface VersionActionResult { readonly state: LakeState; readonly action: LakeAction | null; readonly version?: ProductVersion; readonly error?: string }

const nextActionId = (s: LakeState): string => `ACT-${String((s.actions?.length ?? 0) + 1).padStart(3, '0')}`;
/** R2-11 / R4-05: responsable con autoridad para la acción, motivo y un instante válido. */
const actorError = (a: VersionActor, action: Extract<PrivilegedAction, 'rollback' | 'restore'>): string | null => {
  if (typeof a?.by !== 'string' || a.by.trim() === '') return 'Falta el responsable';
  if (typeof a.reason !== 'string' || a.reason.trim() === '') return 'Falta el motivo';
  if (!isValidTick(a.at)) return TICK_ERROR;
  const d = canPerform(a.by, action);
  return d.allowed ? null : d.reason;
};
const setPublication = (gv: readonly ProductVersion[], productId: ProductId, version: number, publication: ProductVersion['publication']): ProductVersion[] =>
  gv.map((g) => (g.productId === productId && g.version === version ? Object.freeze({ ...g, publication }) : g));

/** Rollback: mueve el puntero a una versión que ya estuvo publicada (`superseded`) y conserva su contenido. No crea versiones. */
export function rollbackPublication(state: LakeState, productId: ProductId, toVersion: number, actor: VersionActor): VersionActionResult {
  const bad = actorError(actor, 'rollback');
  if (bad) return { state, action: null, error: bad };
  const target = goldAt(state, productId, toVersion);
  const current = state.published[productId];
  if (!target) return { state, action: null, error: `No existe ${productId}@${toVersion}` };
  if (current === toVersion) return { state, action: null, error: `${productId}@${toVersion} ya es la versión vigente` };
  if (target.purged) return { state, action: null, error: `${productId}@${toVersion} fue purgada por la retención: no se puede servir su contenido` };
  if (target.publication !== 'superseded') return { state, action: null, error: `${productId}@${toVersion} nunca se publicó (${target.publication}): no es un destino de rollback` };
  let gv = setPublication(state.goldVersions, productId, toVersion, 'published');
  if (current !== null) gv = setPublication(gv, productId, current, 'superseded');
  const action: LakeAction = deepFreeze({
    actionId: nextActionId(state), kind: 'rollback', at: actor.at ?? state.clock, by: actor.by, reason: actor.reason, layer: 'publish', productId,
    details: { from: current, to: toVersion }, evidence: [{ id: `gold:${productId}@${toVersion}`, hash: hashText(target.contentKey) }],
  });
  return { state: { ...state, goldVersions: gv, published: { ...state.published, [productId]: toVersion }, actions: [...(state.actions ?? []), action] }, action };
}

/** Restauración: copia el contenido de una versión antigua como versión NUEVA, la publica y deja la copiada intacta. */
export function restoreVersion(state: LakeState, productId: ProductId, fromVersion: number, actor: VersionActor): VersionActionResult {
  const bad = actorError(actor, 'restore');
  if (bad) return { state, action: null, error: bad };
  const src = goldAt(state, productId, fromVersion);
  if (!src) return { state, action: null, error: `No existe ${productId}@${fromVersion}` };
  if (src.purged) return { state, action: null, error: `${productId}@${fromVersion} fue purgada: no hay contenido que restaurar` };
  if (src.publication !== 'superseded' && src.publication !== 'published') return { state, action: null, error: `${productId}@${fromVersion} nunca se publicó (${src.publication})` };
  const at = actor.at ?? state.clock;
  const n = Math.max(0, ...state.goldVersions.filter((g) => g.productId === productId).map((g) => g.version)) + 1;
  const current = state.published[productId];
  const copy: ProductVersion = deepFreeze({
    ...src, version: n, publication: 'published' as const,
    manifest: { ...src.manifest, productVersion: n, publishedAt: at, restoredFrom: { productId, version: fromVersion }, ...(src.manifest.times ? { times: { ...src.manifest.times, publishedAt: at } } : {}) },
  });
  let gv: readonly ProductVersion[] = state.goldVersions;
  if (current !== null) gv = setPublication(gv, productId, current, 'superseded');
  const action: LakeAction = deepFreeze({
    actionId: nextActionId(state), kind: 'restore', at, by: actor.by, reason: actor.reason, layer: 'publish', productId,
    details: { from: fromVersion, to: n, supersedes: current }, evidence: [{ id: `gold:${productId}@${fromVersion}` }],
  });
  return { state: { ...state, goldVersions: [...gv, copy], published: { ...state.published, [productId]: n }, actions: [...(state.actions ?? []), action] }, action, version: copy };
}

export interface PublicationEvent { readonly at: number; readonly kind: 'publish' | 'restore' | 'rollback'; readonly version: number; readonly by?: string; readonly reason?: string }

/** Línea de tiempo del puntero de publicación de un producto (publicaciones, restauraciones y rollbacks), ordenada por instante. */
export function publicationTimeline(state: LakeState, productId: ProductId): readonly PublicationEvent[] {
  const published = state.goldVersions.filter((g) => g.productId === productId && g.manifest.publishedAt !== null)
    .map((g): PublicationEvent => ({ at: g.manifest.publishedAt!, kind: g.manifest.restoredFrom ? 'restore' : 'publish', version: g.version }));
  const rollbacks = (state.actions ?? []).filter((a) => a.kind === 'rollback' && a.productId === productId)
    .map((a): PublicationEvent => ({ at: a.at, kind: 'rollback', version: Number(a.details.to), by: a.by, reason: a.reason }));
  return [...published, ...rollbacks].map((e, i) => ({ e, i })).sort((x, y) => x.e.at - y.e.at || x.i - y.i).map((x) => x.e);
}

/** Versión que estaba vigente en un instante (consulta histórica del puntero; solo lectura). */
export function publishedAtTime(state: LakeState, productId: ProductId, tick: number): number | null {
  const evs = publicationTimeline(state, productId).filter((e) => e.at <= tick);
  return evs.length ? evs[evs.length - 1].version : null;
}
