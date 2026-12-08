import { deepFreeze } from './freeze';
import { classificationRank, PSEUDONYM_SALT, PSEUDONYMIZATION_NOTE, pseudonymize } from './classification';
import { canonicalJson, hashText, hasOwn } from './safe';
import { applyRetentionLayers } from './versions';
import type { BronzeRow, CatalogVersion, Classification, LakeAction, LakeState, LayerId, ProductId } from './types';

/**
 * Gobernanza (Anexo D.1): clasificación de atributos, minimización y seudonimización SIMULADA en Silver, roles y acceso por
 * capa, retención por capa con eliminación controlada registrada y condición `GC-CLASIFICACION`.
 * Todo son datos ficticios: `cliente01@ejemplo.test`, `CC-0000001`. La seudonimización es simulada y NO es anonimización.
 */

// ---------------------------------------------------------------------------------------------------------------
// Clasificación de atributos
// ---------------------------------------------------------------------------------------------------------------

/** Atributos restringidos ficticios del catálogo del CRM. */
export const RESTRICTED_ATTRIBUTES: readonly string[] = ['email', 'documento'];

/**
 * Clasificación por atributo. Un atributo desconocido se trata como `restricted` (falla cerrado).
 * Decisión a validar por Opus: `cliente`/`customerId` se clasifican `internal` (clave de negocio); el dato personal es `email`/`documento`.
 */
export const ATTRIBUTE_CLASSIFICATION: Readonly<Record<string, Classification>> = deepFreeze({
  email: 'restricted', documento: 'restricted',
  city: 'internal', cityRaw: 'internal', catalogVersion: 'internal', customerId: 'internal', cliente: 'internal',
  customerToken: 'internal', txn: 'internal', txnId: 'internal', recordId: 'internal', silverRowId: 'internal',
  importe: 'internal', amountCop: 'internal', total: 'internal', transactions: 'internal',
  fecha: 'internal', saleDate: 'internal', canal: 'internal',
  correctionId: 'internal', targetRecordId: 'internal', field: 'internal', value: 'internal', evidence: 'internal', authorizedBy: 'internal',
});

export { classificationRank };
export const maxClassification = (cs: readonly Classification[]): Classification => cs.reduce<Classification>((m, c) => (classificationRank(c) > classificationRank(m) ? c : m), 'public');
export const classify = (attribute: string): Classification => (hasOwn(ATTRIBUTE_CLASSIFICATION, attribute) ? ATTRIBUTE_CLASSIFICATION[attribute] : 'restricted');

/** Columnas por dataset (catálogo de gobernanza). */
export const DATASET_COLUMNS: Readonly<Record<string, readonly string[]>> = deepFreeze({
  'bronze.ventas_raw': ['txn', 'cliente', 'importe', 'fecha', 'canal'],
  'bronze.clientes_raw': ['customerId', 'cityRaw', 'catalogVersion', 'email', 'documento'],
  'bronze.correcciones': ['correctionId', 'targetRecordId', 'field', 'value', 'evidence', 'authorizedBy'],
  'silver.ventas': ['silverRowId', 'txnId', 'recordId', 'customerId', 'customerToken', 'amountCop', 'saleDate', 'city', 'canal'],
  'gold.ventas_por_ciudad': ['city', 'transactions', 'total'],
  'gold.ventas_detalle': ['txnId', 'recordId', 'silverRowId', 'customerToken', 'city', 'amountCop', 'saleDate'],
});

/** Columnas que expone cada producto de Gold por defecto (el agregado no expone clientes; el detalle expone el token). */
export const PRODUCT_COLUMNS: Readonly<Record<ProductId, readonly string[]>> = deepFreeze({
  ventas_por_ciudad: DATASET_COLUMNS['gold.ventas_por_ciudad'],
  ventas_detalle: DATASET_COLUMNS['gold.ventas_detalle'],
});

/** Clasificación más alta entre las columnas expuestas por los productos (insumo de `GC-CLASIFICACION`). */
export function exposedClassification(columns: Readonly<Partial<Record<ProductId, readonly string[]>>>, products: readonly ProductId[]): { highest: Classification; offenders: readonly string[] } {
  const offenders: string[] = []; const classes: Classification[] = [];
  for (const p of products) for (const c of columns[p] ?? PRODUCT_COLUMNS[p]) {
    const k = classify(c); classes.push(k);
    if (k === 'restricted') offenders.push(`${p}.${c}`);
  }
  return { highest: maxClassification(classes), offenders };
}

// ---------------------------------------------------------------------------------------------------------------
// Minimización y seudonimización simulada
// ---------------------------------------------------------------------------------------------------------------

export { PSEUDONYM_SALT, PSEUDONYMIZATION_NOTE, pseudonymize };

/** Minimización: separa los atributos restringidos (que Silver descarta) del resto. */
export function minimize<T extends Readonly<Record<string, string>>>(payload: T): { kept: Record<string, string>; dropped: string[] } {
  const kept: Record<string, string> = {}; const dropped: string[] = [];
  for (const [k, v] of Object.entries(payload)) (classify(k) === 'restricted' ? dropped.push(k) : (kept[k] = v));
  return { kept, dropped };
}

// ---------------------------------------------------------------------------------------------------------------
// Roles y acceso
// ---------------------------------------------------------------------------------------------------------------

export const ROLES = ['data-owner', 'data-steward', 'data-engineer', 'data-custodian', 'data-quality-analyst', 'data-scientist', 'auditor', 'consumidor'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Readonly<Record<Role, string>> = {
  'data-owner': 'Data Owner', 'data-steward': 'Data Steward', 'data-engineer': 'Data Engineer', 'data-custodian': 'Data Custodian',
  'data-quality-analyst': 'Data Quality Analyst', 'data-scientist': 'Data Scientist', auditor: 'Auditor', consumidor: 'Consumidor',
};
export type AccessLevel = 'allow' | 'masked' | 'deny';
export interface AccessDecision { readonly access: AccessLevel; readonly reason: string }
type PayloadLayer = 'bronze' | 'silver' | 'gold';

/** Capas de cuyo payload puede leer cada rol. El acceso a Gold NO concede acceso a Bronze. */
const LAYERS: Readonly<Record<Role, readonly PayloadLayer[]>> = {
  'data-owner': ['bronze', 'silver', 'gold'], 'data-steward': ['bronze', 'silver', 'gold'], 'data-engineer': ['bronze', 'silver', 'gold'],
  'data-custodian': ['bronze', 'silver', 'gold'], 'data-quality-analyst': ['bronze', 'silver', 'gold'], 'data-scientist': ['silver', 'gold'],
  auditor: ['bronze', 'silver', 'gold'], consumidor: ['gold'],
};
/** Trato de los atributos restringidos por rol, en cualquier capa donde exista una copia. */
const CLEARANCE: Readonly<Record<Role, AccessLevel>> = {
  'data-owner': 'allow', 'data-steward': 'masked', 'data-engineer': 'masked', 'data-custodian': 'allow',
  'data-quality-analyst': 'masked', 'data-scientist': 'deny', auditor: 'deny', consumidor: 'deny',
};
/** Quién puede leer el detalle por transacción (consumidor autorizado). */
const DETAIL_ROLES: ReadonlySet<Role> = new Set<Role>(['data-owner', 'data-steward', 'data-engineer', 'data-custodian', 'data-quality-analyst', 'data-scientist', 'auditor']);
/** Conjuntos de metadatos (no son payload): recepciones, manifiestos y metadatos de cada capa. */
export const METADATA_DATASETS: readonly string[] = ['metadata', 'receipts', 'manifest'];

const label = (r: Role) => ROLE_LABEL[r];

function columnAccess(role: Role, layer: PayloadLayer, column: string): AccessDecision {
  const cls = classify(column);
  if (cls !== 'restricted') return { access: 'allow', reason: `${column} es ${cls}: ${label(role)} puede leerlo en ${layer}` };
  const level = CLEARANCE[role];
  const why = `${column} es restricted: la política sigue al atributo, también en la copia de ${layer}`;
  if (level === 'allow') return { access: 'allow', reason: `${why}; ${label(role)} tiene autorización explícita` };
  if (level === 'masked') return { access: 'masked', reason: `${why}; ${label(role)} solo ve el valor enmascarado` };
  return { access: 'deny', reason: `${why}; ${label(role)} no está autorizado` };
}

/** `allow` / `masked` / `deny` con motivo para un rol sobre una capa, un dataset y (opcional) una columna. */
export function canAccess(role: Role, layer: LayerId, dataset: string, column?: string): AccessDecision {
  if (!(ROLES as readonly string[]).includes(role)) return { access: 'deny', reason: 'Rol desconocido: se deniega por defecto' };
  if (layer !== 'bronze' && layer !== 'silver' && layer !== 'gold') return { access: 'deny', reason: `La capa ${layer} no es una capa de datos con payload` };
  if (METADATA_DATASETS.includes(dataset)) {
    const ok = role === 'consumidor' ? layer === 'gold' && dataset !== 'receipts' : role === 'data-scientist' ? layer !== 'bronze' : true;
    return ok ? { access: 'allow', reason: `${label(role)} puede leer metadatos, recepciones y manifiestos de ${layer} (no incluyen payload restringido)` }
      : { access: 'deny', reason: `${label(role)} no accede a los metadatos de ${layer}: el acceso a una capa no concede acceso a las anteriores` };
  }
  if (!LAYERS[role].includes(layer)) {
    return { access: 'deny', reason: `${label(role)} no tiene acceso a ${layer}: el acceso a Gold no concede acceso a Bronze, y la existencia de una copia no elimina la política` };
  }
  if (!hasOwn(DATASET_COLUMNS, dataset)) return { access: 'deny', reason: `Dataset ${dataset} no catalogado: se deniega por defecto` };
  if (!dataset.startsWith(`${layer}.`)) return { access: 'deny', reason: `El dataset ${dataset} no pertenece a la capa ${layer}` };
  if (dataset === 'gold.ventas_detalle' && !DETAIL_ROLES.has(role)) return { access: 'deny', reason: `${label(role)} no es un consumidor autorizado del detalle por transacción` };
  if (column !== undefined) {
    if (!DATASET_COLUMNS[dataset].includes(column)) return { access: 'deny', reason: `La columna ${column} no existe en ${dataset}` };
    return columnAccess(role, layer, column);
  }
  const per = DATASET_COLUMNS[dataset].map((c) => columnAccess(role, layer, c).access);
  if (per.every((a) => a === 'allow')) return { access: 'allow', reason: `${label(role)} puede leer todas las columnas de ${dataset}` };
  if (per.every((a) => a === 'deny')) return { access: 'deny', reason: `${label(role)} no puede leer ninguna columna de ${dataset}` };
  return { access: 'masked', reason: `${label(role)} lee ${dataset} con las columnas restringidas ocultas o enmascaradas` };
}

/** Valor enmascarado (simulado) de un atributo restringido. */
export const maskValue = (value: string): string => (value.length <= 2 ? '**' : `${value.slice(0, 1)}***${value.slice(-1)}`);

// ---------------------------------------------------------------------------------------------------------------
// Retención por capa con eliminación controlada
// ---------------------------------------------------------------------------------------------------------------

export interface GovernanceActor { readonly by: string; readonly reason: string; readonly at?: number }
export interface GovernanceResult { readonly state: LakeState; readonly action: LakeAction | null; readonly error?: string }

const nextActionId = (s: LakeState): string => `ACT-${String((s.actions?.length ?? 0) + 1).padStart(3, '0')}`;
const invalidActor = (a: GovernanceActor): string | null =>
  typeof a.by !== 'string' || a.by.trim() === '' ? 'Falta el responsable de la operación' : typeof a.reason !== 'string' || a.reason.trim() === '' ? 'Falta el motivo de la operación' : null;

/**
 * Bronze conserva los payloads durante `keepVersions` versiones; después **elimina de forma controlada** los atributos restringidos.
 * La eliminación es una operación registrada (responsable, motivo, instante): la fila conserva identidad y el hash del payload original
 * como evidencia; no se borra ninguna fila ni se toca ninguna cifra de Silver/Gold. La copia del catálogo se depura igual.
 */
export function applyBronzeRetention(state: LakeState, keepVersions: number, actor: GovernanceActor): GovernanceResult {
  const bad = invalidActor(actor);
  if (bad) return { state, action: null, error: bad };
  if (!Number.isInteger(keepVersions) || keepVersions < 0) return { state, action: null, error: 'keepVersions debe ser un entero no negativo' };
  const maxV = Math.max(0, ...state.bronzeVersions.map((v) => v.version));
  const cutoff = maxV - keepVersions;
  const versionOfIndex = (i: number): number => state.bronzeVersions.find((v) => v.rowCount > i)?.version ?? maxV + 1;
  const actionId = nextActionId(state);
  const evidence: { id: string; hash: string; attributes: string[] }[] = [];
  const redactedVersions = new Set<string>();
  const bronze = state.bronze.map((row, i): BronzeRow => {
    const attrs = RESTRICTED_ATTRIBUTES.filter((a) => hasOwn(row.payload, a));
    if (attrs.length === 0 || row.redaction || versionOfIndex(i) > cutoff) return row;
    const payloadHash = hashText(canonicalJson(row.payload));
    const payload = Object.fromEntries(Object.entries(row.payload).filter(([k]) => !attrs.includes(k)));
    evidence.push({ id: row.rowId, hash: payloadHash, attributes: attrs });
    if (typeof row.payload.catalogVersion === 'string') redactedVersions.add(row.payload.catalogVersion);
    return deepFreeze({ ...row, payload, redaction: { attributes: attrs, payloadHash, actionId } });
  });
  if (evidence.length === 0) return { state, action: null };
  const catalogs = state.catalogs.map((c): CatalogVersion => (redactedVersions.has(c.version)
    ? deepFreeze({ ...c, rows: c.rows.map(({ customerId, cityRaw }) => ({ customerId, cityRaw })) }) : c));
  const at = actor.at ?? state.clock;
  const action: LakeAction = deepFreeze({
    actionId, kind: 'retention-delete-attributes', at, by: actor.by, reason: actor.reason, layer: 'bronze',
    details: { keepVersions, rows: evidence.length, attributes: RESTRICTED_ATTRIBUTES.join(',') }, evidence,
  });
  return { state: { ...state, bronze, catalogs, actions: [...(state.actions ?? []), action] }, action };
}

/** Retención de Silver y Gold por `keepLast` (por capa); registrada como acción. La publicación vigente nunca se purga. */
export function applyLayerRetention(state: LakeState, keep: { readonly silverKeepLast: number | null; readonly goldKeepLast: number | null }, actor: GovernanceActor): GovernanceResult {
  const bad = invalidActor(actor);
  if (bad) return { state, action: null, error: bad };
  const next = applyRetentionLayers(state, keep.silverKeepLast, keep.goldKeepLast);
  const evidence = [
    ...next.silverVersions.filter((s, i) => s.purged && !state.silverVersions[i].purged).map((s) => ({ id: `silver@${s.version}`, hash: hashText(s.contentKey) })),
    ...next.goldVersions.filter((g, i) => g.purged && !state.goldVersions[i].purged).map((g) => ({ id: `gold:${g.productId}@${g.version}`, hash: hashText(g.contentKey) })),
  ];
  if (evidence.length === 0) return { state: next, action: null };
  const action: LakeAction = deepFreeze({
    actionId: nextActionId(state), kind: 'retention-purge', at: actor.at ?? state.clock, by: actor.by, reason: actor.reason, layer: 'silver',
    details: { silverKeepLast: keep.silverKeepLast, goldKeepLast: keep.goldKeepLast, purged: evidence.length }, evidence,
  });
  return { state: { ...next, actions: [...(next.actions ?? []), action] }, action };
}
