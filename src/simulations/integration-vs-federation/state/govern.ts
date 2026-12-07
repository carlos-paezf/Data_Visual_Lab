import type { PushdownId } from '../content/chapters';
import { baseCatalog, sourceOf } from '../domain/catalog';
import { EXPLAIN_DIALECT, explainFor, PYTHON_DIALECT, pythonFor, SQL_DIALECT, sqlFor, type CodeView } from '../domain/code';
import { cacheKey, type CachePolicy } from '../domain/cache';
import { DEFAULT_COST, run } from '../domain/execute';
import { lineageOf, type Lineage } from '../domain/lineage';
import { NO_PUSHDOWN, plan } from '../domain/planner';
import { generateLab, LAB_DEFAULTS, LAB_VARIANTS, runLab, sanitizeLab, type LabParams, type LabRun, type LabVariantId, type SanitizedLab } from '../domain/pushdownLab';
import { referenceResult } from '../domain/reference';
import { authorize, exposureOf, ROLE_LABEL, secureExecute, type Principal, type Request, type Role, type SecureOutcome } from '../domain/security';
import { totalsOf, type Totals } from '../domain/summary';
import type { ChangeEvent, RunResult, Strategy } from '../domain/types';
import { cacheFor, costsFor, DEFAULT_COST_REQUEST, freshnessPair, incidentFor, materializationFor, routeMetrics, sanitizeCosts, type CostComparison } from './operate';
import { CATALOG, pushdownOf, queryFor, QUERY_AT, SYNC_AT } from './scenario';

/**
 * Cálculos de los capítulos 13 a 16. Todo sale del dominio (`secureExecute`, `exposureOf`, `lineageOf`, `simulateCache`,
 * `runLab`, `compareCosts`): aquí solo se eligen los parámetros y se ordenan sus cifras para mostrarlas.
 */

/* ── Capítulo 13: seguridad y privacidad ─────────────────────────────────────────────────────────────────────────── */

export const SEC_ROLES: readonly Role[] = ['analista', 'gestor-bogota', 'auditoria', 'administrador'];
export const SEC_PRINCIPALS: Readonly<Record<Role, Principal>> = {
  analista: { id: 'u-analista', role: 'analista', name: ROLE_LABEL.analista },
  'gestor-bogota': { id: 'u-gestor', role: 'gestor-bogota', name: ROLE_LABEL['gestor-bogota'] },
  auditoria: { id: 'u-auditoria', role: 'auditoria', name: ROLE_LABEL.auditoria },
  administrador: { id: 'u-admin', role: 'administrador', name: ROLE_LABEL.administrador },
};

export interface SecRequestDef { id: string; label: string; request: Request }
export const SEC_REQUESTS: readonly SecRequestDef[] = [
  { id: 'ventas', label: 'Ventas por ciudad (agregado)', request: { kind: 'aggregate', query: queryFor('left') } },
  { id: 'clientes', label: 'Clientes con nombre y correo (detalle)', request: { kind: 'detail', source: 'crm', table: 'customers', columns: ['customer_id', 'name', 'email'] } },
  { id: 'ciudades', label: 'Clientes y ciudad (detalle sin datos personales)', request: { kind: 'detail', source: 'crm', table: 'customers', columns: ['customer_id', 'city'] } },
];
export const SEC_REQUEST_IDS: readonly string[] = SEC_REQUESTS.map((r) => r.id);

export interface SecurityResult {
  outcome: SecureOutcome;
  /** Columnas personales presentes en el motor (fuera de la fuente) durante la ejecución. */
  exposure: { node: string; location: string; columns: string[] }[];
  /** Filtro y join que la política inyectó en la consulta efectiva (null si no añadió ninguno). */
  effectiveFilter: string | null;
  effectiveJoin: string | null;
  /** El resultado del motor coincide con el de la referencia independiente evaluada con la consulta efectiva. */
  matchesReference: boolean | null;
  total: Totals | null;
}

const secMemo = new Map<string, SecurityResult>();
/** Ejecuta la solicitud con las políticas del rol. La ruta y la delegación son las del capítulo. */
export function securityFor(role: Role, requestId: string, strategy: Strategy, pushdown: PushdownId): SecurityResult {
  const key = `${role}|${requestId}|${strategy}|${pushdown}`;
  let r = secMemo.get(key);
  if (r) return r;
  const def = SEC_REQUESTS.find((x) => x.id === requestId) ?? SEC_REQUESTS[0];
  const outcome = secureExecute(CATALOG, SEC_PRINCIPALS[role], def.request, { strategy, pushdown: pushdownOf(pushdown) }, { queryAt: QUERY_AT, syncAt: SYNC_AT, cost: DEFAULT_COST });
  const q = outcome.decision.query;
  const df = q?.dimFilter;
  let matchesReference: boolean | null = null;
  if (q && outcome.run) {
    const ref = referenceResult(CATALOG, q, QUERY_AT);
    const label = q.groupBy ?? '';
    const rows = outcome.run.result.rows;
    matchesReference = rows.length === ref.size && rows.every((x) => { const e = ref.get(x[label] ?? null); return !!e && e.transacciones === x.transacciones && e.ventas === x.ventas; });
  }
  r = {
    outcome, exposure: outcome.run ? exposureOf(outcome.run) : [],
    effectiveFilter: df ? `${df.column} ${df.op} ${df.value}` : null,
    effectiveJoin: q?.join ? q.join.type.toUpperCase() : null,
    matchesReference, total: outcome.run ? totalsOf(outcome.run.result) : null,
  };
  secMemo.set(key, r);
  return r;
}

export interface OptimizationRow { id: string; label: string; strategy: Strategy; pushdown: PushdownId; result: SecurityResult }
const OPTIMIZATIONS: readonly { id: string; label: string; strategy: Strategy; pushdown: PushdownId }[] = [
  { id: 'integration', label: 'Integración (copia en el DWH)', strategy: 'integration', pushdown: 'none' },
  { id: 'none', label: 'Federación sin delegación', strategy: 'federation', pushdown: 'none' },
  { id: 'predicate', label: 'Federación con filtro delegado', strategy: 'federation', pushdown: 'predicate' },
  { id: 'full', label: 'Federación con delegación completa', strategy: 'federation', pushdown: 'full' },
];
/** La misma solicitud del mismo rol con cada optimización: las políticas se aplican antes de planificar, así que no cambian. */
export const optimizationRows = (role: Role, requestId: string): OptimizationRow[] => OPTIMIZATIONS.map((o) => ({ ...o, result: securityFor(role, requestId, o.strategy, o.pushdown) }));

export interface SecurityCode { sql: CodeView; python: CodeView; explain: CodeView }
const secCode = new Map<string, SecurityCode>();
/**
 * Código ilustrativo del capítulo 13: se genera con la CONSULTA EFECTIVA (`authorize(...).query`: con el filtro y el join que la
 * política inyectó) y anota la política aplicada. Una solicitud denegada no genera consulta. Las líneas del SQL y del pandas
 * salen de `sqlFor` / `pythonFor` del dominio; el EXPLAIN, del plan de la ejecución autorizada.
 */
export function securityCode(role: Role, requestId: string, strategy: Strategy, pushdown: PushdownId): SecurityCode {
  const key = `${role}|${requestId}|${strategy}|${pushdown}`;
  let c = secCode.get(key);
  if (c) return c;
  const def = SEC_REQUESTS.find((x) => x.id === requestId) ?? SEC_REQUESTS[0];
  const res = securityFor(role, def.id, strategy, pushdown);
  const d = res.outcome.decision;
  const head = (mark: string): string[] => [
    `${mark} Rol: ${SEC_PRINCIPALS[role].name} · contexto ${d.authContext}`,
    `${mark} Políticas: ${d.policies.join('; ')}`,
    ...(res.effectiveFilter ? [`${mark} La política añadió el filtro ${res.effectiveFilter} y ${res.effectiveJoin} JOIN antes de planificar`] : []),
    ...(d.masked.length ? [`${mark} Se enmascaran al salir: ${d.masked.join(', ')}`] : []),
  ];
  const view = (dialect: string, mark: string, body: string[]): CodeView => ({ dialect, lines: [...head(mark), ...body], marks: {} });
  const none = (mark: string): string[] => [`${mark} ${d.allowed ? `No se generó consulta: ${res.outcome.error ?? 'sin resultado'}` : `Denegada antes de planificar: no se genera consulta.`}`];
  const q = d.query;
  if (d.allowed && q) {
    const sql = sqlFor(q, strategy); const py = pythonFor(q);
    const ex = res.outcome.run ? explainFor(res.outcome.run.plan) : null;
    c = { sql: view(sql.dialect, '--', sql.lines), python: view(py.dialect, '#', py.lines), explain: ex ? view(ex.dialect, '·', ex.lines) : view(EXPLAIN_DIALECT, '·', none('·')) };
  } else if (d.allowed && def.request.kind === 'detail') {
    const r = def.request;
    const cols = r.columns.map((x) => (d.masked.includes(x) ? `mask(${x}) AS ${x}` : x)).join(', ');
    c = {
      sql: view(SQL_DIALECT, '--', [`SELECT ${cols}`, `FROM ${r.source}.${r.table};`]),
      python: view(PYTHON_DIALECT, '#', [`df = ${r.source}.${r.table}[${JSON.stringify(r.columns)}]`, ...(d.masked.length ? [`# columnas enmascaradas: ${d.masked.join(', ')}`] : [])]),
      explain: view(EXPLAIN_DIALECT, '·', ['Lectura de detalle: sin plan de agregación.']),
    };
  } else {
    c = { sql: view(SQL_DIALECT, '--', none('--')), python: view(PYTHON_DIALECT, '#', none('#')), explain: view(EXPLAIN_DIALECT, '·', none('·')) };
  }
  secCode.set(key, c);
  return c;
}

export interface CacheKeyRow { role: Role; name: string; authContext: string; effectiveQuery: string; key: string }
/** Clave de caché de la consulta de ventas para el analista y el gestor: incluye el contexto de autorización. */
export function cacheKeyRows(): CacheKeyRow[] {
  return (['analista', 'gestor-bogota'] as const).map((role) => {
    const p = SEC_PRINCIPALS[role];
    const d = authorize(p, { kind: 'aggregate', query: queryFor('left') }, 0);
    const q = d.query!;
    return { role, name: p.name, authContext: d.authContext, effectiveQuery: q.id, key: cacheKey(q, { strategy: 'federation', pushdown: NO_PUSHDOWN }, d.authContext) };
  });
}

/** Resultados de la caché (capítulo 10) con TTL de 100 s: lo que hace con el gestor y con el acceso revocado. */
export const securityCache = () => cacheFor('ttl', 100);

/* ── Capítulo 14: gobernanza y linaje ────────────────────────────────────────────────────────────────────────────── */

export type LineageScenario = 'base' | 'cambio';
export const LINEAGE_SCENARIOS: readonly { id: LineageScenario; label: string }[] = [
  { id: 'base', label: 'Estado inicial de las fuentes' },
  { id: 'cambio', label: 'C02 se muda a Bogotá en t = 10 s (CRM v2); se consulta en t = 20 s' },
];
export const LINEAGE_COLUMNS = [{ id: 'transacciones', label: 'Transacciones' }, { id: 'ventas', label: 'Ventas' }] as const;
export type LineageColumn = (typeof LINEAGE_COLUMNS)[number]['id'];
export const LINEAGE_GROUPS: readonly string[] = ['Bogotá', 'Medellín', 'Cali', 'Barranquilla', 'Sin correspondencia'];

const MOVE: ChangeEvent = {
  at: 10_000, source: 'crm', table: 'customers', note: 'C02 se muda a Bogotá',
  update: [{ customer_id: 'C02', city: 'Bogotá', name: 'Luis Gil', email: 'luis@ejemplo.test' }],
};
const MOVED = baseCatalog([MOVE]);

export interface LineageResult { lineage: Lineage; run: RunResult; groups: string[]; sum: number }
const linMemo = new Map<string, LineageResult>();
export function lineageFor(strategy: Strategy, join: 'left' | 'inner', scenario: LineageScenario, group: string): LineageResult {
  const key = `${strategy}|${join}|${scenario}|${group}`;
  let r = linMemo.get(key);
  if (r) return r;
  const catalog = scenario === 'cambio' ? MOVED : CATALOG;
  const q = queryFor(join);
  const result = run(plan(catalog, q, { strategy, pushdown: NO_PUSHDOWN }), { catalog, queryAt: scenario === 'cambio' ? 20_000 : QUERY_AT, syncAt: SYNC_AT, cost: DEFAULT_COST });
  const lineage = lineageOf(catalog, q, result, group);
  r = { lineage, run: result, groups: result.result.rows.map((x) => String(x[q.groupBy ?? ''])), sum: lineage.provenance.reduce((a, c) => a + (typeof c.amount === 'number' ? c.amount : 0), 0) };
  linMemo.set(key, r);
  return r;
}

/* ── Capítulo 15: arquitecturas híbridas ─────────────────────────────────────────────────────────────────────────── */

/**
 * La disponibilidad con una fuente caída NO es un criterio: cada fila se probó con un incidente y una política distintos
 * (la integración con la carga fallida y copia anterior; la federación con el ERP caído y política «fallar»), de modo que
 * las cifras no son comparables entre filas. Se muestra por fila con su política, sin marcar una mejor.
 */
export type HybridCriterion = 'bytes' | 'stale' | 'latency' | 'cost';
export const HYBRID_CRITERIA: readonly { id: HybridCriterion; label: string; rule: string }[] = [
  { id: 'bytes', label: 'Menos bytes por consulta', rule: 'la cifra más baja de bytes por consulta' },
  { id: 'stale', label: 'Menos datos viejos', rule: 'la menor proporción de consultas con datos viejos' },
  { id: 'latency', label: 'Menor latencia', rule: 'la menor latencia estimada por consulta; la integración no entra porque su carga se paga aparte' },
  { id: 'cost', label: 'Menor costo', rule: 'el menor costo ilustrativo en el horizonte por defecto' },
];
export const HYBRID_CRITERION_IDS: readonly string[] = HYBRID_CRITERIA.map((c) => c.id);

export interface HybridOption {
  id: string;
  label: string;
  /** Cómo se obtiene cada cifra (del dominio) y qué combina. */
  description: string;
  /** Consultas de la secuencia usada para esta opción. */
  queries: number;
  loadBytes: number | null;
  bytesPerQuery: number | null;
  staleQueries: number | null;
  latencyMs: number | null;
  /** Latencia estimada de la carga (solo integración): se paga aparte de la consulta y no entra en la comparación de latencia. */
  loadLatencyMs: number | null;
  cost: number | null;
  /** Qué entrega ante una fuente caída (incidentes del dominio). null: el simulador no lo evalúa para esta opción. */
  availability: { answers: boolean; text: string } | null;
}

/** Lo que entrega ante una fuente caída, según los incidentes del dominio: el ERP no responde (1) o la carga de sincronización falla (14). */
const fromIncident = (id: number, policy: string, what: string): { answers: boolean; text: string } => {
  const o = incidentFor(id, policy);
  return { answers: o.completeness !== 'fallido' && o.completeness !== 'denegado' && o.completeness !== 'cancelado', text: `${o.completeness} (${what})` };
};

let hybridMemo: HybridOption[] | null = null;
export function hybridOptions(): HybridOption[] {
  if (hybridMemo) return hybridMemo;
  const accepted = sanitizeCosts(DEFAULT_COST_REQUEST).accepted;
  const none = routeMetrics('left', 'none');
  const full = routeMetrics('left', 'full');
  const costNone = costsFor(accepted, 'none');
  const costFull = costsFor(accepted, 'full');
  const old = freshnessPair('copia-vieja', 'left');
  const live = freshnessPair('federada', 'left');
  const avg = (xs: number[]): number => Math.round(xs.reduce((a, x) => a + x, 0) / Math.max(1, xs.length));
  const cacheOpt = (policy: CachePolicy, id: string, label: string, description: string): HybridOption => {
    const s = cacheFor(policy, 100);
    const answered = s.events.length - s.denied;
    return { id, label, description, queries: answered, loadBytes: null, bytesPerQuery: Math.round(s.totalBytes / Math.max(1, answered)), staleQueries: s.staleServed, latencyMs: Math.round((s.totalLatencyMs / Math.max(1, answered)) * 100) / 100, loadLatencyMs: null, cost: null, availability: null };
  };
  const matOpt = (mode: 'parcial' | 'completa', id: string, label: string, description: string): HybridOption => {
    const ev = materializationFor(mode);
    return { id, label, description, queries: ev.length, loadBytes: null, bytesPerQuery: avg(ev.map((e) => e.queryBytes)), staleQueries: ev.filter((e) => e.stale).length, latencyMs: null, loadLatencyMs: null, cost: null, availability: null };
  };
  hybridMemo = [
    {
      id: 'integration', label: 'Integración (copia en el DWH)', description: 'Se consulta la copia; la lectura de las fuentes ocurre en la carga. Datos viejos: consulta en t = 120 s con T007 llegado en t = 60 s.',
      queries: 1, loadBytes: none.integration.observed.loadBytes, bytesPerQuery: none.integration.observed.queryBytes, staleQueries: old.staleIntegration.length ? 1 : 0,
      latencyMs: none.integration.estimated.latencyMs, loadLatencyMs: none.integration.estimated.loadLatencyMs, cost: costNone.integration.total, availability: fromIncident(14, 'version-anterior', 'falla la carga y se conserva la copia anterior'),
    },
    {
      id: 'federation', label: 'Federación sin delegación', description: 'Cada consulta lee las fuentes en origen; no hay copia que envejezca.',
      queries: 1, loadBytes: null, bytesPerQuery: none.federation.observed.queryBytes, staleQueries: live.staleFederation.length ? 1 : 0,
      latencyMs: none.federation.estimated.latencyMs, loadLatencyMs: null, cost: costNone.federation.total, availability: fromIncident(1, 'fallar', 'el ERP no responde, política fallar'),
    },
    {
      id: 'federation-full', label: 'Federación con delegación', description: 'Cada fuente filtra, proyecta y agrega lo que su conector admite antes de enviar.',
      queries: 1, loadBytes: null, bytesPerQuery: full.federation.observed.queryBytes, staleQueries: live.staleFederation.length ? 1 : 0,
      latencyMs: full.federation.estimated.latencyMs, loadLatencyMs: null, cost: costFull.federation.total, availability: fromIncident(1, 'fallar', 'el ERP no responde, política fallar'),
    },
    cacheOpt('ttl', 'cache-ttl', 'Caché con TTL sobre federación', 'Las solicitudes del capítulo 10 con TTL de 100 s; las denegadas no cuentan como respondidas.'),
    cacheOpt('ttl-invalidate', 'cache-invalidate', 'Caché con TTL e invalidación sobre federación', 'Igual secuencia; una versión nueva en origen descarta la entrada.'),
    matOpt('parcial', 'mat-partial', 'Materialización parcial', 'Se materializan los hechos (tienda y ERP) y el CRM se lee en vivo; refrescos en t = 0 s y t = 80 s.'),
    matOpt('completa', 'mat-full', 'Materialización completa del resultado', 'Se sirve el resultado materializado sin tocar las fuentes; refrescos en t = 0 s y t = 80 s.'),
  ];
  return hybridMemo;
}

/** Opciones con la mejor cifra según un criterio (las opciones sin cifra se omiten; un empate marca todas). */
export function bestFor(criterion: HybridCriterion, options: readonly HybridOption[] = hybridOptions()): string[] {
  const value = (o: HybridOption): number | null => {
    switch (criterion) {
      case 'bytes': return o.bytesPerQuery;
      case 'stale': return o.staleQueries === null ? null : o.staleQueries / Math.max(1, o.queries);
      // La latencia de consulta de la integración no incluye su carga: no se premia (la carga se muestra aparte).
      case 'latency': return o.loadLatencyMs === null ? o.latencyMs : null;
      default: return o.cost;
    }
  };
  const have = options.map((o) => ({ id: o.id, v: value(o) })).filter((x): x is { id: string; v: number } => x.v !== null);
  const min = Math.min(...have.map((x) => x.v));
  return have.filter((x) => x.v === min).map((x) => x.id);
}

/* ── Capítulo 16: laboratorio ────────────────────────────────────────────────────────────────────────────────────── */

export const LAB_PUSHDOWNS: readonly { id: PushdownId; label: string }[] = [
  { id: 'none', label: 'Sin delegación' }, { id: 'predicate', label: 'Filtro delegado' }, { id: 'projection', label: 'Filtro y proyección' }, { id: 'full', label: 'Delegación completa' },
];
export const LAB_STRATEGIES: readonly { id: Strategy; label: string }[] = [{ id: 'federation', label: 'Federación' }, { id: 'integration', label: 'Integración' }];
export const LAB_CACHES: readonly { id: CachePolicy; label: string }[] = [{ id: 'none', label: 'Sin caché' }, { id: 'ttl', label: 'TTL' }, { id: 'ttl-invalidate', label: 'TTL con invalidación' }];
export const LAB_SOURCES = ['ecommerce', 'erp', 'crm'] as const;
export const LAB_VARIANT_LABEL: Readonly<Record<LabVariantId, string>> = Object.fromEntries(LAB_VARIANTS.map((v) => [v.id, v.label])) as Record<LabVariantId, string>;

export type LabNumber = 'records' | 'selectivityPct' | 'projectedColumns' | 'seed' | 'queries';
export type LabRequestValues = Record<LabNumber, number>;
export const LAB_NUMBERS: readonly { key: LabNumber; label: string }[] = [
  { key: 'records', label: 'Registros de la fuente de laboratorio' }, { key: 'selectivityPct', label: 'Selectividad del filtro (%)' },
  { key: 'projectedColumns', label: 'Columnas proyectadas' }, { key: 'seed', label: 'Semilla del generador' }, { key: 'queries', label: 'Consultas en el horizonte de costos' },
];
export const DEFAULT_LAB_REQUEST: LabRequestValues = {
  records: LAB_DEFAULTS.records, selectivityPct: LAB_DEFAULTS.selectivityPct, projectedColumns: LAB_DEFAULTS.projectedColumns, seed: LAB_DEFAULTS.seed, queries: 1_000,
};

export interface LabScenario { strategy: Strategy; pushdown: PushdownId; down: readonly string[]; cache: CachePolicy }
export const DEFAULT_LAB_SCENARIO: LabScenario = { strategy: 'federation', pushdown: 'none', down: [], cache: 'ttl' };

export interface LabParamRow { key: LabNumber; label: string; requested: number; accepted: number; adjusted: boolean }
export interface LabAccepted { lab: SanitizedLab; params: LabParams; queries: number; queriesAdjusted: boolean; rows: LabParamRow[] }
/** Parámetros pedidos → aceptados (saneados por el dominio): el motor nunca recibe un valor fuera de rango. */
export function labAccept(req: LabRequestValues): LabAccepted {
  const lab = sanitizeLab({ records: req.records, selectivityPct: req.selectivityPct, projectedColumns: req.projectedColumns, seed: req.seed });
  const q = sanitizeCosts({ ...DEFAULT_COST_REQUEST, queries: req.queries });
  const queries = q.accepted.queries;
  const rows = LAB_NUMBERS.map((n): LabParamRow => {
    const accepted = n.key === 'queries' ? queries : lab.accepted[n.key];
    return { key: n.key, label: n.label, requested: req[n.key], accepted, adjusted: req[n.key] !== accepted };
  });
  return { lab, params: lab.accepted, queries, queriesAdjusted: q.adjustments.find((a) => a.key === 'queries')?.adjusted ?? false, rows };
}

export interface LabExecution {
  accepted: LabAccepted;
  lab: LabRun;
  /** Lo que generó el motor con la semilla: filas, las que cumplen el filtro y las primeras cifras. */
  generated: { rows: number; passing: number; sample: number[] };
  scenario: { status: RunResult['status']; total: Totals | null; queryBytes: number; operators: number; delegated: number; missing: readonly string[] };
  cache: { hits: number; stale: number; bytes: number };
  costs: CostComparison;
  predicateTransferred: number;
}

const execMemo = new Map<string, LabExecution>();
/** Ejecuta el laboratorio completo. Mismos parámetros (y semilla) → mismo resultado: el motor es determinista. */
export function labExecute(req: LabRequestValues, scenario: LabScenario): LabExecution {
  const accepted = labAccept(req);
  const key = `${JSON.stringify(accepted.params)}|${accepted.queries}|${JSON.stringify(scenario)}`;
  let e = execMemo.get(key);
  if (e) return e;
  const lab = runLab(accepted.params);
  const rows = generateLab(accepted.params).sources[0].tables[0].rows;
  const planned = plan(CATALOG, queryFor('left'), { strategy: scenario.strategy, pushdown: pushdownOf(scenario.pushdown) });
  const r = run(planned, { catalog: CATALOG, queryAt: QUERY_AT, syncAt: SYNC_AT, cost: DEFAULT_COST, unavailable: new Set(scenario.down), onUnavailable: 'fail' });
  const c = cacheFor(scenario.cache, 100);
  const costs = costsFor(sanitizeCosts({ ...DEFAULT_COST_REQUEST, queries: accepted.queries }).accepted, scenario.pushdown);
  e = {
    accepted, lab, generated: { rows: rows.length, passing: rows.filter((x) => typeof x.amount === 'number' && x.amount >= 1000).length, sample: rows.slice(0, 3).map((x) => Number(x.amount)) },
    scenario: { status: r.status, total: r.status === 'failed' ? null : totalsOf(r.result), queryBytes: r.metrics.observed.queryBytes, operators: planned.nodes.length, delegated: planned.nodes.filter((n) => n.pushed).length, missing: r.missing },
    cache: { hits: c.hits, stale: c.staleServed, bytes: c.totalBytes }, costs,
    predicateTransferred: lab.variants.find((v) => v.id === 'predicate')!.transferred,
  };
  execMemo.set(key, e);
  return e;
}

/** Fuentes del catálogo que el laboratorio puede marcar como caídas (las que existen en el catálogo del escenario). */
export const labSourceNames = (): Record<string, string> => Object.fromEntries(LAB_SOURCES.map((id) => [id, sourceOf(CATALOG, id).name]));
