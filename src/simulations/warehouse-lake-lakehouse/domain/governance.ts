/**
 * Gobernanza simulada (D.10): roles, acceso a bruto vs. publicado, minimización, retención y auditoría. Toda decisión
 * se deriva de `classification.ts` (única fuente de verdad); aquí no se escribe ningún nivel de clasificación.
 * Los controles son SIMULADOS: no protegen nada real y no sustituyen a un sistema de gestión de identidades.
 * `authorizer` es compatible con `ExecContext.authorize` del ejecutor de consultas.
 */
import { checkBoundedInt } from '../../../shared/numeric';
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
  opaqueRetentionTicks,
  retentionTicksOfColumns,
} from './classification';
import type { Catalog } from './catalog';
import type { AccessDecisionLite as ExecAccessDecision, AccessRequest as ExecAccessRequest, ExecContext } from './query/executor';
import { baseColumnsOf } from './query/validate';
import type { Query } from './types';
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
  /** Columnas BASE tocadas (salida, agrupación y filtros): `fn(col)` = agregado real, nunca un alias. */
  readonly columns: readonly string[];
  /** Objeto no estructurado del Lake (documento o imagen): se clasifica por tipo. */
  readonly opaqueKind?: 'document' | 'image';
  /** `true` = consulta agrupada o agregada; `false` = filas sin agrupar. Omitido = fail-closed: filas sin agrupar salvo que alguna columna sea un agregado `fn(col)`. Los roles de solo agregados rechazan las filas. */
  readonly grouped?: boolean;
}

export interface AccessDecision {
  readonly allowed: boolean;
  readonly role: RoleId;
  readonly zone: Zone;
  readonly object: string;
  readonly columns: readonly string[];
  /** Columnas que se entregan enmascaradas (solo con `allowed`). */
  readonly masked: readonly string[];
  /** Tamaño mínimo de grupo para entregar una celda agregada (k); `null` = sin umbral. Solo con `allowed`. */
  readonly minGroupSize: number | null;
  readonly reason: string;
}

const UNKNOWN_ROLE_REASON = 'rol desconocido: se deniega por defecto';
/** Umbral mínimo de celda para los roles de solo agregados (R2-06): los grupos con menos filas se suprimen. */
export const MIN_GROUP_SIZE = 2;
/** Funciones que devuelven un valor concreto de una fila (no una cifra resumida): sobre identificadores reidentifican (R2-06). */
const VALUE_PICKING_FNS: readonly string[] = ['min', 'max', 'first', 'last', 'any', 'any_value', 'arbitrary', 'head', 'mode'];

/** Decisiones producidas por `decideAccess`: `AuditLog.record` solo acepta estas (R2-13). */
const PRODUCED = new WeakSet<object>();

const asText = (v: unknown): string => (typeof v === 'string' ? v : '(no válido)');
const safeColumns = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : '(no válido)')) : []);

function finish(d: AccessDecision): AccessDecision {
  const frozen = deepFreeze(d);
  PRODUCED.add(frozen);
  return frozen;
}

/** Lee sin lanzar (la solicitud puede ser un objeto hostil con propiedades que fallan al leerse). */
const peek = (get: () => unknown): unknown => {
  try {
    return get();
  } catch {
    return undefined;
  }
};

const deny = (a: Partial<AccessAttempt> | null | undefined, reason: string): AccessDecision =>
  finish({
    allowed: false, role: asText(peek(() => a?.role)) as RoleId, zone: asText(peek(() => a?.zone)) as Zone, object: asText(peek(() => a?.object)),
    columns: safeColumns(peek(() => a?.columns)), masked: [], minGroupSize: null, reason,
  });

const isTextList = (v: unknown): v is readonly string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** Decide un acceso. Pura y total, FAIL-CLOSED: nunca lanza; lo desconocido, mal formado o inesperado se deniega. */
export function decideAccess(a: AccessAttempt): AccessDecision {
  try {
    return decide(a);
  } catch (e) {
    return deny(a, `error interno al decidir el acceso (${e instanceof Error ? e.message : 'desconocido'}): se deniega por defecto`);
  }
}

function decide(a: AccessAttempt): AccessDecision {
  if (a === null || typeof a !== 'object') return deny(null, 'solicitud de acceso no válida: se deniega por defecto');
  if (typeof a.role !== 'string') return deny(a, UNKNOWN_ROLE_REASON);
  const p = policyOf(a.role);
  if (!p) return deny(a, UNKNOWN_ROLE_REASON);
  if (typeof a.zone !== 'string' || !Object.hasOwn(ZONE_LABEL, a.zone)) return deny(a, `zona desconocida «${asText(a.zone)}»: se deniega por defecto`);
  if (!p.zones.includes(a.zone)) return deny(a, `el rol ${p.label} no accede a la zona «${ZONE_LABEL[a.zone]}»`);
  if (!isTextList(a.columns)) return deny(a, 'las columnas de la solicitud no son una lista de textos: se deniega por defecto');
  const columns = a.columns;
  if (a.zone === 'audit-log' || a.zone === 'catalog') {
    return finish({ allowed: true, role: a.role, zone: a.zone, object: asText(a.object), columns: [...columns], masked: [], minGroupSize: null, reason: `${p.label} lee ${ZONE_LABEL[a.zone]}` });
  }
  const masked: string[] = [];
  const problems: string[] = [];
  if (a.opaqueKind !== undefined) {
    const lvl = typeof a.opaqueKind === 'string' && Object.hasOwn(OPAQUE_KIND_CLASSIFICATION, a.opaqueKind) ? OPAQUE_KIND_CLASSIFICATION[a.opaqueKind] : undefined;
    if (!lvl) return deny(a, 'tipo de objeto no estructurado desconocido: se deniega por defecto');
    if (lvl.rank > p.clearanceRank) problems.push(`los objetos ${a.opaqueKind === 'document' ? 'de tipo documento' : 'de tipo imagen'} están clasificados como ${lvl.label}`);
  }
  // N2 (fail-closed): si la solicitud no declara `grouped`, se trata como consulta de filas sin agrupar, salvo que ya incluya una
  // columna agregada (`fn(col)`), que solo puede salir de una consulta agregada. Una lista de columnas simples sin `grouped` se rechaza.
  // G01: un valor no booleano de `grouped` se trata como ausente (fail-closed), no como verdadero.
  const grouped = (typeof a.grouped === 'boolean' ? a.grouped : undefined) ?? columns.some((c) => baseAttribute(c) !== c);
  if (p.aggregatesOnly && !grouped) {
    problems.push(`minimización: el rol ${p.label} solo recibe agregados y dimensiones; una consulta de filas sin agrupar no se entrega`);
  }
  for (const c of columns) {
    const lvl = levelOfColumn(c);
    const base = baseAttribute(c);
    const aggregated = base !== c;
    if (p.aggregatesOnly && !aggregated && kindOfColumn(c) === 'identifier') {
      problems.push(`minimización: ${classificationText(base)}; el rol ${p.label} solo recibe agregados y dimensiones`);
      continue;
    }
    if (p.aggregatesOnly && aggregated && base !== '*' && kindOfColumn(c) === 'identifier') {
      const fn = c.slice(0, c.indexOf('('));
      if (VALUE_PICKING_FNS.includes(fn)) {
        problems.push(`minimización: ${fn}(${base}) devolvería un valor concreto del identificador (${classificationText(base)}); el rol ${p.label} solo recibe agregados y dimensiones`);
        continue;
      }
    }
    if (lvl.rank > p.clearanceRank) {
      if (p.aboveClearance === 'mask' && !aggregated) masked.push(c);
      else problems.push(`minimización: ${classificationText(base)}; supera la autorización del rol ${p.label}`);
    }
  }
  if (problems.length > 0) return deny(a, problems.join('; '));
  const where = ZONE_LABEL[a.zone];
  const note = masked.length > 0 ? `; se entregan enmascaradas: ${masked.join(', ')}` : '';
  const k = p.aggregatesOnly ? MIN_GROUP_SIZE : null;
  const kNote = k !== null ? `; los grupos con menos de ${k} filas se suprimen (umbral mínimo de celda)` : '';
  return finish({ allowed: true, role: a.role, zone: a.zone, object: asText(a.object), columns: [...columns], masked, minGroupSize: k, reason: `${p.label} accede a ${where}${note}${kNote}` });
}

/* ───────────── Auditoría ───────────── */

export interface AuditEntry {
  /** Orden de registro (1, 2, …): reloj lógico de la auditoría. */
  readonly seq: number;
  /** `error` = el intento fue válido para la política pero la consulta falló (inválida, versión o tabla desconocida…). */
  readonly decision: 'allowed' | 'denied' | 'error';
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
  /**
   * Registra una decisión. API INTERNA del módulo (R2-13): solo acepta decisiones producidas por `decideAccess`; una decisión
   * fabricada a mano lanza un error y no se registra.
   */
  readonly record: (d: AccessDecision) => AuditEntry;
  /** Registra un intento cuyo resultado fue un error de ejecución (no una decisión de la política). */
  readonly recordError: (a: AccessAttempt, detail: string) => AuditEntry;
  readonly summary: () => { readonly allowed: number; readonly denied: number; readonly errors: number; readonly total: number };
}

/** Registro de auditoría de solo anexado. No se puede desactivar desde esta API (declarado). */
export function createAuditLog(): AuditLog {
  const items: AuditEntry[] = [];
  const push = (e: Omit<AuditEntry, 'seq'>): AuditEntry => {
    const entry: AuditEntry = deepFreeze({ seq: items.length + 1, ...e });
    items.push(entry);
    return entry;
  };
  return {
    entries: () => deepFreeze(items.slice()),
    record(d) {
      if (d === null || typeof d !== 'object' || !PRODUCED.has(d)) throw new Error('la bitácora solo registra decisiones producidas por decideAccess');
      return push({ decision: d.allowed ? 'allowed' : 'denied', role: d.role, zone: d.zone, object: d.object, columns: [...d.columns], masked: [...d.masked], reason: d.reason });
    },
    recordError(a, detail) {
      return push({ decision: 'error', role: asText(a?.role) as RoleId, zone: asText(a?.zone) as Zone, object: asText(a?.object), columns: safeColumns(a?.columns), masked: [], reason: detail });
    },
    summary() {
      const denied = items.filter((e) => e.decision === 'denied').length;
      const errors = items.filter((e) => e.decision === 'error').length;
      return { allowed: items.length - denied - errors, denied, errors, total: items.length };
    },
  };
}

/** Decide Y audita (cada decisión de acceso queda registrada, permitida o rechazada). */
export function auditedDecision(a: AccessAttempt, audit: AuditLog): AccessDecision {
  const d = decideAccess(a);
  audit.record(d);
  return d;
}

/**
 * N1: `true` si el rol no ve en claro los valores de esa columna (supera su autorización o es un identificador para un rol de solo
 * agregados). Fail-closed: un rol desconocido lo restringe todo. Se usa para redactar los valores de partición de la traza.
 */
export function isRestrictedFor(roleId: RoleId, column: string): boolean {
  const p = policyOf(roleId);
  if (!p) return true;
  return levelOfColumn(column).rank > p.clearanceRank || (p.aggregatesOnly && kindOfColumn(column) === 'identifier');
}

/**
 * Autorizador compatible con `ExecContext.authorize`: fija rol y zona, audita cada decisión del ejecutor y devuelve con la decisión
 * las columnas a enmascarar y el umbral de celda (R2-05/R2-06). `onError` audita los intentos que fallan después de autorizarse (R2-04).
 */
export function authorizer(opts: { role: RoleId; zone: Zone; audit: AuditLog }): NonNullable<ExecContext['authorize']> {
  const attemptOf = (req: ExecAccessRequest): AccessAttempt => ({ role: opts.role, zone: opts.zone, object: req.table, columns: req.columns, ...(req.grouped !== undefined ? { grouped: req.grouped } : {}) });
  const authorize = (req: ExecAccessRequest): ExecAccessDecision => {
    try {
      const d = auditedDecision(attemptOf(req), opts.audit);
      return { allowed: d.allowed, reason: d.reason, masked: d.masked, minGroupSize: d.minGroupSize, isRestrictedColumn: (c: string) => isRestrictedFor(opts.role, c) };
    } catch (e) {
      return { allowed: false, reason: `error al autorizar (${e instanceof Error ? e.message : 'desconocido'}): se deniega por defecto`, masked: [], minGroupSize: null };
    }
  };
  authorize.onError = (req: ExecAccessRequest, detail: string): void => {
    try {
      opts.audit.recordError(attemptOf(req), detail);
    } catch {
      /* la bitácora nunca debe romper la consulta */
    }
  };
  return authorize;
}

/* ───────────── Minimización ───────────── */

/**
 * Consulta minimizada para un rol: si la pedida toca identificadores o atributos que superan su autorización, se
 * sustituye por el agregado por ciudad (suma de importe) con el mismo corte; los filtros sobre columnas no
 * autorizadas se descartan y se informa. Si ya es autorizada se devuelve intacta.
 */
export function minimizeQuery(roleId: RoleId, q: Query): { readonly query: Query; readonly minimized: boolean; readonly note: string } {
  const grouped = q.groupBy.length > 0 || q.aggregates.length > 0;
  const before = decideAccess({ role: roleId, zone: 'published', object: q.table, columns: baseColumnsOf(q), grouped });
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

export { maskRows } from './classification';

/* ───────────── Retención ───────────── */

export interface RetentionImpact {
  /** Objetos cuya antigüedad (reloj lógico) supera la retención de su clasificación. */
  readonly affected: readonly string[];
  readonly examined: number;
  /** Ventana aplicada por objeto (ticks). */
  readonly windows: Readonly<Record<string, number>>;
  readonly reason: null;
}

/** Entrada inválida (reloj o ventana): no hay resultado, solo el motivo (nunca un 0 ni una lista vacía engañosos). */
export interface RetentionRejected {
  readonly affected: null;
  readonly examined: null;
  readonly windows: null;
  readonly reason: string;
}

const MAX_TICKS = 1_000_000_000;
const rejectedRetention = (reason: string): RetentionRejected => deepFreeze({ affected: null, examined: null, windows: null, reason });

/**
 * Elementos afectados por la retención: la ventana de cada objeto es la de su atributo MÁS sensible (derivada de la
 * clasificación). `overrideTicks` permite reducirla para una demostración sin cambiar la clasificación.
 */
export function retentionImpact(store: ObjectStore, clock: number, overrideTicks?: number): RetentionImpact | RetentionRejected {
  // R2-10: entradas validadas; NaN, Infinity, negativos o no enteros no producen un resultado engañoso.
  const c = checkBoundedInt(clock, 0, MAX_TICKS);
  if (!c.ok) return rejectedRetention(`reloj lógico ${c.reason}`);
  if (overrideTicks !== undefined) {
    const o = checkBoundedInt(overrideTicks, 0, MAX_TICKS);
    if (!o.ok) return rejectedRetention(`ventana de retención ${o.reason}`);
  }
  const affected: string[] = [];
  const windows: Record<string, number> = {};
  let examined = 0;
  for (const o of store.objects.values()) {
    examined++;
    const window = overrideTicks ?? (isDataFile(o) ? retentionTicksOfColumns(o.fileSchema.map((f) => f.name)) : opaqueRetentionTicks(o.kind));
    windows[o.path] = window;
    if (clock - o.writtenAt > window) affected.push(o.path);
  }
  return deepFreeze({ affected: affected.sort(), examined, windows, reason: null });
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

export function governanceSummary(catalog: Catalog, audit: AuditLog, retention?: RetentionImpact | RetentionRejected): GovernanceSummary {
  const s = audit.summary();
  return {
    objectsCataloged: catalog.entries.length,
    attributesClassified: ATTRIBUTE_CLASSIFICATION.length,
    accessAllowed: s.allowed,
    accessDenied: s.denied,
    retentionAffected: retention && retention.affected ? retention.affected.length : null,
    retentionReason: retention ? retention.reason : 'no se evaluó la retención (sin almacén ni reloj lógico)',
  };
}
