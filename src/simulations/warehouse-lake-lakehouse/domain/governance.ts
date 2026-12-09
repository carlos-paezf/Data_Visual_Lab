/**
 * Gobernanza simulada (D.10): roles, acceso a bruto vs. publicado, minimización, retención y auditoría. Toda decisión
 * se deriva de `classification.ts` (única fuente de verdad); aquí no se escribe ningún nivel de clasificación.
 * Los controles son SIMULADOS: no protegen nada real y no sustituyen a un sistema de gestión de identidades.
 * `authorizer` es compatible con `ExecContext.authorize` del ejecutor de consultas.
 */
import type { ObjectStore } from './contract';
import { isDataFile } from './contract';
import {
  ATTRIBUTE_CLASSIFICATION,
  LEVELS,
  OPAQUE_KIND_CLASSIFICATION,
  baseAttribute,
  classificationText,
  kindOfColumn,
  levelOfColumn,
  maskValue,
  opaqueRetentionTicks,
  retentionTicksOfColumns,
} from './classification';
import type { Catalog } from './catalog';
import type { AccessRequest as ExecAccessRequest } from './query/executor';
import type { Query, ResultRow } from './types';
import { deepFreeze } from './util';

/* ───────────── Roles y zonas ───────────── */

export type RoleId = 'data-owner' | 'data-steward' | 'platform-admin' | 'data-engineer' | 'analyst' | 'data-scientist' | 'auditor';
/** bruto = tal como llegó; publicado = curado y expuesto; catálogo = metadatos; registro de auditoría. */
export type Zone = 'raw' | 'published' | 'catalog' | 'audit-log';

export interface RolePolicy {
  readonly id: RoleId;
  readonly label: string;
  readonly zones: readonly Zone[];
  /** Rango máximo de clasificación que el rol ve en claro (0 = ninguno). Se compara con `level.rank`. */
  readonly clearanceRank: number;
  /** Qué pasa con lo que supera su autorización: se rechaza o se entrega enmascarado. */
  readonly aboveClearance: 'deny' | 'mask';
  /** Minimización: el rol solo recibe agregados y dimensiones, nunca identificadores. */
  readonly aggregatesOnly: boolean;
  readonly rationale: string;
}

const role = (p: RolePolicy): RolePolicy => p;

export const ROLE_POLICIES: readonly RolePolicy[] = deepFreeze([
  role({ id: 'data-owner', label: 'Data Owner', zones: ['raw', 'published', 'catalog', 'audit-log'], clearanceRank: LEVELS.restricted.rank, aboveClearance: 'deny', aggregatesOnly: false, rationale: 'responde por el dato: ve todo lo que posee y su auditoría' }),
  role({ id: 'data-steward', label: 'Data Steward', zones: ['raw', 'published', 'catalog'], clearanceRank: LEVELS.restricted.rank, aboveClearance: 'deny', aggregatesOnly: false, rationale: 'cura y documenta el dato: necesita ver el bruto para validarlo' }),
  role({ id: 'platform-admin', label: 'Administrador de plataforma', zones: ['catalog'], clearanceRank: 0, aboveClearance: 'deny', aggregatesOnly: true, rationale: 'opera la infraestructura, no el contenido: mínimo privilegio' }),
  role({ id: 'data-engineer', label: 'Data Engineer', zones: ['raw', 'published', 'catalog'], clearanceRank: LEVELS.restricted.rank, aboveClearance: 'deny', aggregatesOnly: false, rationale: 'construye y depura las canalizaciones: necesita el bruto' }),
  role({ id: 'analyst', label: 'Analista', zones: ['published', 'catalog'], clearanceRank: LEVELS.business.rank, aboveClearance: 'deny', aggregatesOnly: true, rationale: 'consume la capa publicada y recibe agregados, no registros ni identificadores' }),
  role({ id: 'data-scientist', label: 'Data Scientist', zones: ['published', 'catalog'], clearanceRank: LEVELS.business.rank, aboveClearance: 'mask', aggregatesOnly: false, rationale: 'necesita filas, pero los identificadores le llegan seudonimizados' }),
  role({ id: 'auditor', label: 'Auditor', zones: ['published', 'catalog', 'audit-log'], clearanceRank: LEVELS.business.rank, aboveClearance: 'deny', aggregatesOnly: true, rationale: 'verifica el cumplimiento: ve el registro de auditoría y agregados' }),
]);

export const ROLE_IDS: readonly RoleId[] = ROLE_POLICIES.map((r) => r.id);
export const policyOf = (id: RoleId): RolePolicy | undefined => ROLE_POLICIES.find((r) => r.id === id);

export const ZONE_LABEL: Readonly<Record<Zone, string>> = {
  raw: 'bruto (tal como llegó; disponible ≠ validado ≠ publicado)',
  published: 'publicado (curado y expuesto)',
  catalog: 'catálogo (metadatos)',
  'audit-log': 'registro de auditoría',
};

/* ───────────── Solicitud y decisión ───────────── */

export interface AccessAttempt {
  readonly role: RoleId;
  readonly zone: Zone;
  /** Tabla, ruta u objeto al que se accede. */
  readonly object: string;
  /** Columnas de salida y de filtro (`fn(col)` = agregado). */
  readonly columns: readonly string[];
  /** Objeto no estructurado del Lake (documento o imagen): se clasifica por tipo. */
  readonly opaqueKind?: 'document' | 'image';
}

export interface AccessDecision {
  readonly allowed: boolean;
  readonly role: RoleId;
  readonly zone: Zone;
  readonly object: string;
  readonly columns: readonly string[];
  /** Columnas que se entregan enmascaradas (solo con `allowed`). */
  readonly masked: readonly string[];
  readonly reason: string;
}

const UNKNOWN_ROLE_REASON = 'rol desconocido: se deniega por defecto';

const deny = (a: AccessAttempt, reason: string): AccessDecision => deepFreeze({ allowed: false, role: a.role, zone: a.zone, object: a.object, columns: [...a.columns], masked: [], reason });

/** Decide un acceso. Pura y total: nunca lanza; lo desconocido se deniega. */
export function decideAccess(a: AccessAttempt): AccessDecision {
  const p = policyOf(a.role);
  if (!p) return deny(a, UNKNOWN_ROLE_REASON);
  if (!p.zones.includes(a.zone)) return deny(a, `el rol ${p.label} no accede a la zona «${ZONE_LABEL[a.zone] ?? String(a.zone)}»`);
  if (a.zone === 'audit-log' || a.zone === 'catalog') {
    return deepFreeze({ allowed: true, role: a.role, zone: a.zone, object: a.object, columns: [...a.columns], masked: [], reason: `${p.label} lee ${ZONE_LABEL[a.zone]}` });
  }
  const columns = Array.isArray(a.columns) ? a.columns : [];
  const masked: string[] = [];
  const problems: string[] = [];
  if (a.opaqueKind !== undefined) {
    const lvl = OPAQUE_KIND_CLASSIFICATION[a.opaqueKind];
    if (!lvl) return deny(a, 'tipo de objeto no estructurado desconocido: se deniega por defecto');
    if (lvl.rank > p.clearanceRank) problems.push(`los objetos ${a.opaqueKind === 'document' ? 'de tipo documento' : 'de tipo imagen'} están clasificados como ${lvl.label}`);
  }
  for (const c of columns) {
    const lvl = levelOfColumn(c);
    const aggregated = baseAttribute(c) !== c;
    if (p.aggregatesOnly && !aggregated && kindOfColumn(c) === 'identifier') {
      problems.push(`minimización: ${classificationText(baseAttribute(c))}; el rol ${p.label} solo recibe agregados y dimensiones`);
      continue;
    }
    if (lvl.rank > p.clearanceRank) {
      if (p.aboveClearance === 'mask' && !aggregated) masked.push(c);
      else problems.push(`minimización: ${classificationText(baseAttribute(c))}; supera la autorización del rol ${p.label}`);
    }
  }
  if (problems.length > 0) return deny(a, problems.join('; '));
  const where = ZONE_LABEL[a.zone];
  const note = masked.length > 0 ? `; se entregan enmascaradas: ${masked.join(', ')}` : '';
  return deepFreeze({ allowed: true, role: a.role, zone: a.zone, object: a.object, columns: [...columns], masked, reason: `${p.label} accede a ${where}${note}` });
}

/* ───────────── Auditoría ───────────── */

export interface AuditEntry {
  /** Orden de registro (1, 2, …): reloj lógico de la auditoría. */
  readonly seq: number;
  readonly decision: 'allowed' | 'denied';
  readonly role: RoleId;
  readonly zone: Zone;
  readonly object: string;
  readonly columns: readonly string[];
  readonly masked: readonly string[];
  readonly reason: string;
}

export interface AuditLog {
  /** Copia inmutable del registro actual (solo se añade, nunca se borra ni se edita). */
  readonly entries: () => readonly AuditEntry[];
  readonly record: (d: AccessDecision) => AuditEntry;
  readonly summary: () => { readonly allowed: number; readonly denied: number; readonly total: number };
}

/** Registro de auditoría de solo anexado. No se puede desactivar desde esta API (declarado). */
export function createAuditLog(): AuditLog {
  const items: AuditEntry[] = [];
  return {
    entries: () => deepFreeze(items.slice()),
    record(d) {
      const e: AuditEntry = deepFreeze({ seq: items.length + 1, decision: d.allowed ? 'allowed' : 'denied', role: d.role, zone: d.zone, object: d.object, columns: [...d.columns], masked: [...d.masked], reason: d.reason });
      items.push(e);
      return e;
    },
    summary() {
      const denied = items.filter((e) => e.decision === 'denied').length;
      return { allowed: items.length - denied, denied, total: items.length };
    },
  };
}

/** Decide Y audita (cada decisión de acceso queda registrada, permitida o rechazada). */
export function auditedDecision(a: AccessAttempt, audit: AuditLog): AccessDecision {
  const d = decideAccess(a);
  audit.record(d);
  return d;
}

/** Autorizador compatible con `ExecContext.authorize`: fija rol y zona, audita cada decisión del ejecutor. */
export function authorizer(opts: { role: RoleId; zone: Zone; audit: AuditLog }): (req: ExecAccessRequest) => { readonly allowed: boolean; readonly reason: string } {
  return (req) => {
    const d = auditedDecision({ role: opts.role, zone: opts.zone, object: req.table, columns: req.columns }, opts.audit);
    return { allowed: d.allowed, reason: d.reason };
  };
}

/* ───────────── Minimización ───────────── */

/**
 * Consulta minimizada para un rol: si la pedida toca identificadores o atributos que superan su autorización, se
 * sustituye por el agregado por ciudad (suma de importe) con el mismo corte; los filtros sobre columnas no
 * autorizadas se descartan y se informa. Si ya es autorizada se devuelve intacta.
 */
export function minimizeQuery(roleId: RoleId, q: Query): { readonly query: Query; readonly minimized: boolean; readonly note: string } {
  const touched = [...q.select, ...q.groupBy, ...q.aggregates.map((a) => `${a.fn}(${a.column})`), ...q.filters.map((f) => f.column)];
  const before = decideAccess({ role: roleId, zone: 'published', object: q.table, columns: touched });
  if (before.allowed) return { query: q, minimized: false, note: 'la consulta ya cumple la minimización del rol' };
  const filters = q.filters.filter((f) => decideAccess({ role: roleId, zone: 'published', object: q.table, columns: [f.column] }).allowed);
  const minimized: Query = deepFreeze({
    table: q.table,
    ...(q.version !== undefined ? { version: q.version } : {}),
    select: ['ciudad'],
    filters,
    groupBy: ['ciudad'],
    aggregates: [{ fn: 'sum' as const, column: 'importe' }],
    join: { dim: 'dim_cliente' as const, on: 'cliente' as const },
  });
  const dropped = q.filters.length - filters.length;
  return { query: minimized, minimized: true, note: `se entrega el agregado por ciudad; motivo del rechazo original: ${before.reason}${dropped > 0 ? `; se descartaron ${dropped} filtro(s) sobre columnas no autorizadas` : ''}` };
}

/** Aplica las máscaras de una decisión a las filas de un resultado. */
export function maskRows(rows: readonly ResultRow[], masked: readonly string[]): readonly ResultRow[] {
  if (masked.length === 0) return rows;
  return rows.map((r) => {
    const out: Record<string, ResultRow[string]> = { ...r };
    for (const c of masked) {
      const v = out[c];
      if (v !== undefined && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || v === null)) out[c] = maskValue(baseAttribute(c), v);
    }
    return out;
  });
}

/* ───────────── Retención ───────────── */

export interface RetentionImpact {
  /** Objetos cuya antigüedad (reloj lógico) supera la retención de su clasificación. */
  readonly affected: readonly string[];
  readonly examined: number;
  /** Ventana aplicada por objeto (ticks). */
  readonly windows: Readonly<Record<string, number>>;
}

/**
 * Elementos afectados por la retención: la ventana de cada objeto es la de su atributo MÁS sensible (derivada de la
 * clasificación). `overrideTicks` permite reducirla para una demostración sin cambiar la clasificación.
 */
export function retentionImpact(store: ObjectStore, clock: number, overrideTicks?: number): RetentionImpact {
  const affected: string[] = [];
  const windows: Record<string, number> = {};
  let examined = 0;
  for (const o of store.objects.values()) {
    examined++;
    const window = overrideTicks ?? (isDataFile(o) ? retentionTicksOfColumns(o.fileSchema.map((f) => f.name)) : opaqueRetentionTicks(o.kind));
    windows[o.path] = window;
    if (clock - o.writtenAt > window) affected.push(o.path);
  }
  return deepFreeze({ affected: affected.sort(), examined, windows });
}

/* ───────────── Resumen para métricas (D.13) ───────────── */

export interface GovernanceSummary {
  readonly objectsCataloged: number;
  readonly attributesClassified: number;
  readonly accessAllowed: number;
  readonly accessDenied: number;
  readonly retentionAffected: number | null;
  readonly retentionReason: string | null;
}

export function governanceSummary(catalog: Catalog, audit: AuditLog, retention?: RetentionImpact): GovernanceSummary {
  const s = audit.summary();
  return {
    objectsCataloged: catalog.entries.length,
    attributesClassified: ATTRIBUTE_CLASSIFICATION.length,
    accessAllowed: s.allowed,
    accessDenied: s.denied,
    retentionAffected: retention ? retention.affected.length : null,
    retentionReason: retention ? null : 'no se evaluó la retención (sin almacén ni reloj lógico)',
  };
}
