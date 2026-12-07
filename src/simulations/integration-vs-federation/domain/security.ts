import { sourceOf, stateAt, tableOf } from './catalog';
import { run } from './execute';
import { project, scan } from './operators';
import { plan, type PlanConfig } from './planner';
import { IvfError, type Catalog, type Query, type Relation, type RunContext, type RunResult, type Value } from './types';

/**
 * Seguridad y gobernanza EDUCATIVAS y locales: no es una implementación de seguridad empresarial.
 * Las políticas se evalúan antes de planificar y se inyectan en el plan (filtro por fila, minimización de columnas),
 * de modo que la delegación no puede saltárselas. La caché incluye el contexto de autorización en su clave. La
 * materialización (`simulateMaterialization`) modela vigencia, no acceso: la autorización se aplica a la entrada de la
 * consulta (`secureExecute`), no dentro de ese simulador (R2-02, documentado en limitaciones.md).
 */

export type Role = 'analista' | 'gestor-bogota' | 'auditoria' | 'administrador';
export const ROLE_LABEL: Record<Role, string> = {
  analista: 'Analista comercial', 'gestor-bogota': 'Gestor regional (Bogotá)', auditoria: 'Auditoría', administrador: 'Administrador de datos',
};

export interface Principal { id: string; role: Role; name: string; /** Instante desde el que el acceso está revocado. */ revokedAt?: number }

export type Classification = 'pública' | 'interna' | 'confidencial' | 'personal';

/** Clasificación por columna («fuente.tabla.columna»). Lo no listado es «interna». */
export const CLASSIFICATION: Readonly<Record<string, Classification>> = {
  'crm.customers.name': 'personal', 'crm.customers.email': 'personal', 'crm.customers.city': 'interna',
  'ecommerce.orders.amount': 'confidencial', 'erp.facturas.valor': 'confidencial',
};
const PERSONAL_COLUMNS = new Set(Object.entries(CLASSIFICATION).filter(([, c]) => c === 'personal').map(([k]) => k.split('.')[2]));
export const classOf =(source: string, table: string, column: string): Classification => CLASSIFICATION[`${source}.${table}.${column}`] ?? 'interna';

/** Retención declarada (concepto; el simulador no borra datos por tiempo). */
export const RETENTION: Readonly<Record<string, string>> = {
  'crm.customers': 'Datos personales: mientras exista la relación comercial + 5 años (política simulada).',
  'cache': 'Resultados en caché: hasta su TTL o su invalidación.',
  'dwh.fact_sales': 'Hechos de venta: 10 años (política simulada).',
};

/** Dónde se aplica cada control. */
export const ENFORCEMENT_POINTS = [
  { point: 'Fuente', control: 'Permisos por tabla del sistema de origen; cifrado en reposo (concepto).' },
  { point: 'Conector', control: 'Credencial de servicio con privilegio mínimo; minimización de columnas (proyección).' },
  { point: 'Motor federado', control: 'Evalúa rol, tabla, columna y fila ANTES de planificar; puede convertirse en punto de exposición si consolida datos sin políticas.' },
  { point: 'Repositorio integrado', control: 'Los mismos permisos sobre la copia; clasificación heredada de la fuente.' },
  { point: 'Caché', control: 'La clave incluye el contexto de autorización; se vuelve a autorizar al leer.' },
  { point: 'Resultado', control: 'Enmascaramiento; solo agregados para quien no puede ver individuos.' },
] as const;

export type Request =
  | { kind: 'aggregate'; query: Query }
  | { kind: 'detail'; source: string; table: string; columns: readonly string[] };

export interface Decision {
  allowed: boolean;
  /** Consulta efectiva tras aplicar las políticas (solo agregados). */
  query?: Query;
  masked: readonly string[];
  policies: readonly string[];
  reasons: readonly string[];
  /** Contexto de autorización: forma parte de la clave de caché. */
  authContext: string;
}

export interface AuditEntry { at: number; principal: string; role: Role; request: string; allowed: boolean; policies: readonly string[] }

const PERSONAL = (source: string, table: string, cols: readonly string[]) => cols.filter((c) => classOf(source, table, c) === 'personal');

export function authorize(p: Principal, req: Request, at: number): Decision {
  const authContext = `${p.role}:${p.id}`;
  // R4-11: falla cerrado. Un instante de revocación no numérico (NaN) cuenta como revocado, no como vigente.
  if (p.revokedAt !== undefined && !(at < p.revokedAt)) {
    const since = Number.isFinite(p.revokedAt) ? `desde t = ${p.revokedAt / 1000} s` : '(instante de revocación no válido: se deniega por defecto)';
    return { allowed: false, masked: [], policies: ['Revocación'], reasons: [`El acceso de ${p.name} está revocado ${since}.`], authContext };
  }
  if (req.kind === 'detail') {
    const personal = PERSONAL(req.source, req.table, req.columns);
    if (p.role === 'administrador') return { allowed: true, masked: [], policies: ['RBAC: acceso completo'], reasons: [], authContext };
    if (p.role === 'auditoria') return { allowed: true, masked: personal, policies: ['RBAC: lectura auditada', 'Enmascaramiento de datos personales'], reasons: personal.length ? [`Se enmascaran: ${personal.join(', ')}.`] : [], authContext };
    if (personal.length) return { allowed: false, masked: [], policies: ['Permiso por columna', 'Minimización'], reasons: [`${ROLE_LABEL[p.role]} solo está autorizado para ventas agregadas, no para datos personales individuales (${personal.join(', ')}).`], authContext };
    if (p.role === 'gestor-bogota') return { allowed: false, masked: [], policies: ['Filtrado por fila'], reasons: ['El gestor regional solo consulta agregados de su región.'], authContext };
    return { allowed: false, masked: [], policies: ['RBAC'], reasons: ['La consulta de registros individuales requiere el rol de auditoría o administración.'], authContext };
  }
  const q = req.query;
  const policies = ['RBAC: ventas agregadas'];
  // Minimización: la consulta agregada nunca necesita columnas personales; si las pidiera, se rechaza.
  // R4-08: se revisan todas las tablas referenciadas (hechos y dimensión), no solo la dimensión.
  const usesPersonal = [...new Set([...q.facts, ...(q.dimension ? [q.dimension] : [])].flatMap((t) => PERSONAL(t.source, t.table, Object.values(t.map))))];
  if (usesPersonal.length && p.role !== 'administrador') return { allowed: false, masked: [], policies: ['Permiso por columna'], reasons: [`La consulta referencia columnas personales (${usesPersonal.join(', ')}).`], authContext };
  if (p.role === 'gestor-bogota') {
    if (!q.dimension || !('city' in q.dimension.map)) return { allowed: false, masked: [], policies: ['Filtrado por fila'], reasons: ['Sin la dimensión de ciudad no se puede aplicar el filtro por región.'], authContext };
    // R2-10: la política por fila no se combina con otro filtro de dimensión (el modelo admite uno): se deniega en vez de sustituirlo en silencio.
    const own = q.dimFilter;
    if (own && !(own.column === 'city' && own.op === '=' && own.value === 'Bogotá')) return { allowed: false, masked: [], policies: ['Filtrado por fila'], reasons: [`La consulta trae su propio filtro de dimensión (${own.column} ${own.op} ${String(own.value)}), incompatible con la política por fila.`], authContext };
    // Política por fila: solo Bogotá. INNER JOIN para que las ventas sin cliente no se filtren como «sin correspondencia».
    policies.push('Filtrado por fila: city = Bogotá');
    return { allowed: true, query: { ...q, id: `${q.id}@bogota`, join: q.join && { ...q.join, type: 'inner' }, dimFilter: { column: 'city', op: '=', value: 'Bogotá' } }, masked: [], policies, reasons: [], authContext };
  }
  return { allowed: true, query: q, masked: [], policies, reasons: [], authContext };
}

/** Enmascaramiento determinista: inicial + asteriscos; el correo conserva el dominio. */
export function mask(column: string, v: Value): Value {
  if (v === null) return null;
  const s = String(v);
  if (column === 'email') { const [u, d] = s.split('@'); return `${u.slice(0, 1)}***@${d ?? ''}`; }
  return `${s.slice(0, 1)}***`;
}

export interface SecureOutcome { decision: Decision; run: RunResult | null; detail: Relation | null; audit: AuditEntry; /** Autorizada pero no completada (fuente caída, timeout, consulta inválida). */ error?: string }

/** Ejecuta una solicitud con las políticas aplicadas. Toda solicitud queda en la auditoría, también las denegadas. */
export function secureExecute(catalog: Catalog, p: Principal, req: Request, cfg: PlanConfig, ctx: Omit<RunContext, 'catalog'>): SecureOutcome {
  const decision = authorize(p, req, ctx.queryAt);
  const audit: AuditEntry = {
    at: ctx.queryAt, principal: p.id, role: p.role, allowed: decision.allowed, policies: decision.policies,
    request: req.kind === 'aggregate' ? req.query.id : `detalle ${req.source}.${req.table}(${req.columns.join(', ')})`,
  };
  if (!decision.allowed) return { decision, run: null, detail: null, audit };
  // R2-04: con políticas de seguridad no se admite la delegación insegura que ignora la semántica de la fuente.
  const safeCfg: PlanConfig = { ...cfg, pushdown: { ...cfg.pushdown, ignoreSemantics: false } };
  try {
    if (req.kind === 'aggregate') return { decision, run: run(plan(catalog, decision.query!, safeCfg), { ...ctx, catalog }), detail: null, audit };
  } catch (e) {
    // R2-10: una consulta autorizada que no se puede planificar queda igualmente auditada, con su error.
    if (!(e instanceof IvfError)) throw e;
    return { decision, run: null, detail: null, audit, error: e.message };
  }
  // R2-03: la lectura de detalle respeta la disponibilidad y el timeout del contexto, como la consulta agregada.
  const src = sourceOf({ sources: stateAt(catalog, ctx.queryAt), events: [] }, req.source);
  const t = tableOf(src, req.table);
  if (ctx.unavailable?.has(req.source)) return { decision, run: null, detail: null, audit, error: `${src.name} no respondió. No es «cero filas»: el dato es desconocido.` };
  const wouldTake = (src.latency.connectMs + t.rows.length * src.latency.perRowMs) * Math.max(0, ctx.latencyFactor?.[req.source] ?? 1);
  if (ctx.timeoutMs !== undefined && wouldTake > ctx.timeoutMs) return { decision, run: null, detail: null, audit, error: `${src.name} no respondió en ${ctx.timeoutMs} ms (timeout).` };
  const rel = project(scan({ columns: t.columns, rows: t.rows }, req.columns), req.columns.map((c) => ({ from: c, as: c })));
  const detail = { ...rel, rows: rel.rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, decision.masked.includes(k) ? mask(k, v) : v]))) };
  return { decision, run: null, detail, audit };
}

/**
 * Exposición en el motor: columnas personales presentes en resultados intermedios fuera de la fuente.
 * Con minimización (proyección de las columnas necesarias) la lista queda vacía; sin ella, el motor federado
 * llega a tener nombres y correos en memoria aunque el resultado final no los muestre.
 */
export function exposureOf(r: RunResult): { node: string; location: string; columns: string[] }[] {
  const out: { node: string; location: string; columns: string[] }[] = [];
  for (const s of r.steps) {
    if (s.node.location === 'source' || s.status !== 'ok') continue;
    const personal = s.output.columns.map((c) => c.name).filter((c) => PERSONAL_COLUMNS.has(c));
    if (personal.length) out.push({ node: s.node.id, location: s.node.location, columns: personal });
  }
  return out;
}
