import type { JoinChoice, PushdownId } from '../content/chapters';
import { baseCatalog, salesByCity, sourceOf, T007_EVENT, tableOf } from '../domain/catalog';
import { simulateCache, simulateMaterialization, type CachePolicy, type CacheSimulation, type MaterializationEvent, type MaterializationMode } from '../domain/cache';
import { compareCosts, DEFAULT_PRICES, type CostBreakdown } from '../domain/costs';
import { DEFAULT_COST, run } from '../domain/execute';
import { FRESHNESS_VARIANTS, runFreshness, type FreshnessReport, type FreshnessVariant } from '../domain/freshness';
import { INCIDENTS, runIncident, type IncidentDef, type IncidentOutcome, type Policy } from '../domain/incidents';
import { NO_PUSHDOWN, plan } from '../domain/planner';
import { referenceResult } from '../domain/reference';
import type { Principal } from '../domain/security';
import { totalsOf, type Totals } from '../domain/summary';
import type { RunMetrics, RunResult, Strategy, UnavailablePolicy } from '../domain/types';
import { CATALOG, pushdownOf, queryFor, QUERY_AT, runFor, SEMANTIC_CATALOG } from './scenario';

/**
 * Cálculos de los exploradores de los capítulos 6 (variante semántica) y 9 a 12. Todo sale del dominio (`runFreshness`,
 * `simulateCache`, `compareCosts`, `run`, `runIncident`): aquí solo se ordenan sus cifras para mostrarlas.
 */

/* ── Capítulo 6: diferencia semántica que impide delegar ─────────────────────────────────────────────────────────── */

export interface SemanticRow {
  city: string;
  transacciones: number | null;
  ventas: number | null;
  refTransacciones: number | null;
  refVentas: number | null;
  /** coincide: igual que la referencia; difiere: mismo grupo con otras cifras; sobra: grupo que la referencia no tiene; falta: grupo que no llegó. */
  state: 'coincide' | 'difiere' | 'sobra' | 'falta';
}

export interface SemanticComparison {
  rows: SemanticRow[];
  matches: boolean;
  pushedFilter: boolean;
  unsafe: boolean;
  decisions: readonly string[];
  total: Totals;
  refTotal: Totals;
  crmCollation: string;
  crmCities: { customer: string; city: string }[];
}

const semantic = new Map<PushdownId, SemanticComparison>();
/** Resultado de la consulta «ventas de Bogotá» con la delegación pedida, grupo a grupo frente a la referencia independiente. */
export function semanticFor(pushdown: PushdownId): SemanticComparison {
  let c = semantic.get(pushdown);
  if (c) return c;
  const r = runFor('federation', 'left', pushdown, 'bogota');
  const q = queryFor('left', 'bogota');
  const ref = referenceResult(SEMANTIC_CATALOG, q, QUERY_AT);
  const label = q.groupBy ?? '';
  const got = new Map(r.result.rows.map((row) => [String(row[label] ?? ''), row]));
  const keys = [...new Set([...got.keys(), ...[...ref.keys()].map(String)])];
  const rows = keys.map((city): SemanticRow => {
    const g = got.get(city);
    const e = ref.get(city);
    const t = g ? Number(g.transacciones) : null;
    const v = g ? Number(g.ventas) : null;
    const rt = e ? Number(e.transacciones) : null;
    const rv = e ? Number(e.ventas) : null;
    const state: SemanticRow['state'] = !e ? 'sobra' : !g ? 'falta' : t === rt && v === rv ? 'coincide' : 'difiere';
    return { city, transacciones: t, ventas: v, refTransacciones: rt, refVentas: rv, state };
  });
  const crm = sourceOf(SEMANTIC_CATALOG, 'crm');
  const refTotal = [...ref.values()].reduce<Totals>((a, x) => ({ transacciones: a.transacciones + Number(x.transacciones), ventas: a.ventas + Number(x.ventas) }), { transacciones: 0, ventas: 0 });
  c = {
    rows, matches: rows.every((x) => x.state === 'coincide'), pushedFilter: r.plan.nodes.some((n) => n.op === 'filter' && n.pushed), unsafe: pushdown === 'unsafe',
    decisions: r.plan.decisions, total: totalsOf(r.result), refTotal, crmCollation: crm.capabilities.collation ?? 'binary',
    crmCities: tableOf(crm, 'customers').rows.map((x) => ({ customer: String(x.customer_id), city: String(x.city) })),
  };
  semantic.set(pushdown, c);
  return c;
}

/* ── Capítulo 9: vigencia y consistencia ─────────────────────────────────────────────────────────────────────────── */

export const FRESHNESS_IDS: readonly string[] = FRESHNESS_VARIANTS.map((v) => v.id);

export interface FreshnessRoute { variant: FreshnessVariant; run: RunResult; report: FreshnessReport }
export interface FreshnessPair {
  variant: FreshnessVariant;
  integration: FreshnessRoute;
  federation: FreshnessRoute;
  /** Federación menos integración. */
  diff: Totals;
  differ: boolean;
  /** Tablas que la integración lee en una versión anterior a la vigente al consultar. */
  staleIntegration: string[];
  staleFederation: string[];
}

const pairs = new Map<string, FreshnessPair>();
/**
 * La variante elegida y, con los mismos cambios y el mismo instante de consulta, la otra ruta (para ver por qué difieren).
 * La ruta de la variante conserva sus lecturas; la otra lee coordinada y sin desfase.
 */
export function freshnessPair(id: string, join: JoinChoice): FreshnessPair {
  const v = FRESHNESS_VARIANTS.find((x) => x.id === id) ?? FRESHNESS_VARIANTS[0];
  const key = `${v.id}|${join}`;
  let p = pairs.get(key);
  if (p) return p;
  const route = (variant: FreshnessVariant): FreshnessRoute => { const r = runFreshness(variant, join); return { variant, run: r.run, report: r.report }; };
  const other = (s: Strategy): FreshnessVariant => {
    const { readAt: _readAt, ...rest } = v;
    void _readAt;
    return { ...rest, strategy: s, coordinated: true };
  };
  const integration = route(v.strategy === 'integration' ? v : other('integration'));
  const federation = route(v.strategy === 'federation' ? v : other('federation'));
  const a = integration.report.total;
  const b = federation.report.total;
  p = {
    variant: v, integration, federation, diff: { transacciones: b.transacciones - a.transacciones, ventas: b.ventas - a.ventas },
    differ: a.transacciones !== b.transacciones || a.ventas !== b.ventas,
    staleIntegration: integration.report.reads.filter((x) => x.stale).map((x) => x.table), staleFederation: federation.report.reads.filter((x) => x.stale).map((x) => x.table),
  };
  pairs.set(key, p);
  return p;
}

/* ── Capítulo 10: caché y materialización ────────────────────────────────────────────────────────────────────────── */

export const CACHE_POLICIES: readonly { id: CachePolicy; label: string }[] = [
  { id: 'none', label: 'Sin caché' }, { id: 'ttl', label: 'TTL' }, { id: 'ttl-invalidate', label: 'TTL + invalidación' },
];
export const MATERIALIZATIONS: readonly { id: MaterializationMode; label: string }[] = [
  { id: 'ninguna', label: 'Ninguna' }, { id: 'parcial', label: 'Parcial' }, { id: 'completa', label: 'Completa' },
];
export const TTL_RANGE = { min: 10, max: 300, step: 10, default: 100 } as const;

/** La tienda en línea recibe T007 en t = 60 s: toda la línea de tiempo comparte ese cambio. */
export const CACHE_CATALOG = baseCatalog([T007_EVENT]);
const ANALISTA: Principal = { id: 'u-analista', role: 'analista', name: 'Analista comercial' };
const GESTOR: Principal = { id: 'u-gestor', role: 'gestor-bogota', name: 'Gestor regional (Bogotá)' };
/** Solicitudes del escenario (reloj simulado, ms). La última es del analista con el acceso revocado desde t = 140 s. */
export const CACHE_REQUESTS: readonly { at: number; principal: Principal }[] = [
  { at: 0, principal: ANALISTA }, { at: 30_000, principal: ANALISTA }, { at: 45_000, principal: GESTOR },
  { at: 70_000, principal: ANALISTA }, { at: 130_000, principal: ANALISTA }, { at: 150_000, principal: { ...ANALISTA, revokedAt: 140_000 } },
];
export const MATERIALIZATION_REFRESH: readonly number[] = [0, 80_000];
export const MATERIALIZATION_QUERIES: readonly number[] = [30_000, 70_000, 100_000, 130_000];

const caches = new Map<string, CacheSimulation>();
export function cacheFor(policy: CachePolicy, ttlSeconds: number): CacheSimulation {
  const key = `${policy}|${ttlSeconds}`;
  let s = caches.get(key);
  if (!s) {
    s = simulateCache(CACHE_CATALOG, salesByCity(), { strategy: 'federation', pushdown: NO_PUSHDOWN }, { policy, ttlMs: ttlSeconds * 1000, hitMs: 1 }, DEFAULT_COST, CACHE_REQUESTS);
    caches.set(key, s);
  }
  return s;
}

const mats = new Map<MaterializationMode, MaterializationEvent[]>();
export function materializationFor(mode: MaterializationMode): MaterializationEvent[] {
  let m = mats.get(mode);
  if (!m) { m = simulateMaterialization(CACHE_CATALOG, salesByCity(), mode, MATERIALIZATION_REFRESH, MATERIALIZATION_QUERIES, DEFAULT_COST); mats.set(mode, m); }
  return m;
}

/* ── Capítulo 11: rendimiento y costos ───────────────────────────────────────────────────────────────────────────── */

export type CostKey = 'queries' | 'syncs' | 'hours' | 'cacheHitPct' | 'perMB' | 'perRequest' | 'perKRows' | 'perMBHour';
export interface CostField { key: CostKey; label: string; unit: string; min: number; max: number; integer: boolean; kind: 'horizonte' | 'precio'; default: number }

export const COST_FIELDS: readonly CostField[] = [
  { key: 'queries', label: 'Consultas en el horizonte', unit: 'consultas', min: 0, max: 1_000_000, integer: true, kind: 'horizonte', default: 1_000 },
  { key: 'syncs', label: 'Sincronizaciones del DWH', unit: 'cargas', min: 0, max: 10_000, integer: true, kind: 'horizonte', default: 24 },
  { key: 'hours', label: 'Horas del horizonte', unit: 'h', min: 1, max: 8_760, integer: true, kind: 'horizonte', default: 24 },
  { key: 'cacheHitPct', label: 'Consultas federadas servidas desde caché', unit: '%', min: 0, max: 100, integer: true, kind: 'horizonte', default: 0 },
  { key: 'perMB', label: 'Precio por MB transferido', unit: 'u/MB', min: 0, max: 1_000, integer: false, kind: 'precio', default: DEFAULT_PRICES.perMB },
  { key: 'perRequest', label: 'Precio por solicitud a una fuente', unit: 'u', min: 0, max: 1_000, integer: false, kind: 'precio', default: DEFAULT_PRICES.perRequest },
  { key: 'perKRows', label: 'Precio por 1.000 filas procesadas', unit: 'u', min: 0, max: 1_000, integer: false, kind: 'precio', default: DEFAULT_PRICES.perKRows },
  { key: 'perMBHour', label: 'Precio por MB almacenado y hora', unit: 'u/MB·h', min: 0, max: 1_000, integer: false, kind: 'precio', default: DEFAULT_PRICES.perMBHour },
];
export type CostRequest = Record<CostKey, number>;
export const DEFAULT_COST_REQUEST: CostRequest = Object.fromEntries(COST_FIELDS.map((f) => [f.key, f.default])) as CostRequest;

export interface CostAdjustment { key: CostKey; label: string; requested: number; accepted: number; adjusted: boolean }

/** Valor aceptado de un parámetro: no finito → el de referencia; dentro del rango; entero o con dos decimales. */
export function acceptCost(f: CostField, requested: unknown): number {
  if (typeof requested !== 'number' || !Number.isFinite(requested)) return f.default;
  const v = Math.min(f.max, Math.max(f.min, requested));
  return f.integer ? Math.round(v) : Math.round(v * 100) / 100;
}

/** Saneado de los parámetros pedidos: lo que se acepta y qué se ajustó (el modelo nunca recibe un valor fuera de rango). */
export function sanitizeCosts(requested: Partial<Record<CostKey, unknown>>): { accepted: CostRequest; adjustments: CostAdjustment[] } {
  const adjustments = COST_FIELDS.map((f): CostAdjustment => {
    const req = requested[f.key];
    const accepted = acceptCost(f, req);
    return { key: f.key, label: f.label, requested: typeof req === 'number' ? req : f.default, accepted, adjusted: typeof req !== 'number' || req !== accepted };
  });
  return { accepted: Object.fromEntries(adjustments.map((a) => [a.key, a.accepted])) as CostRequest, adjustments };
}

export interface CostComparison { integration: CostBreakdown; federation: CostBreakdown; assumptions: string[] }
const costMemo = new Map<string, CostComparison>();
/** Costos ilustrativos de las dos rutas: volúmenes observados del motor por precios supuestos (parámetros ya aceptados). */
export function costsFor(a: CostRequest, pushdown: PushdownId): CostComparison {
  const key = `${JSON.stringify(a)}|${pushdown}`;
  let c = costMemo.get(key);
  if (!c) {
    c = compareCosts(CATALOG, DEFAULT_COST, { queries: a.queries, syncs: a.syncs, hours: a.hours, cacheHitRate: a.cacheHitPct / 100 },
      { perMB: a.perMB, perRequest: a.perRequest, perKRows: a.perKRows, perMBHour: a.perMBHour }, queryFor('left'), pushdownOf(pushdown));
    costMemo.set(key, c);
  }
  return c;
}

export const COST_SWEEP: readonly number[] = [1, 10, 100, 1_000, 10_000];
export interface CostSweepRow { queries: number; integration: number; federation: number }
export const costSweep = (a: CostRequest, pushdown: PushdownId): CostSweepRow[] => COST_SWEEP.map((queries) => {
  const c = costsFor({ ...a, queries }, pushdown);
  return { queries, integration: c.integration.total, federation: c.federation.total };
});

/** Métricas observadas y estimadas de cada ruta con la consulta del escenario (las que sirven de base al costo). */
export function routeMetrics(join: JoinChoice, pushdown: PushdownId): { integration: RunMetrics; federation: RunMetrics } {
  return { integration: runFor('integration', join, 'none').metrics, federation: runFor('federation', join, pushdown).metrics };
}

/* ── Capítulo 12: disponibilidad ─────────────────────────────────────────────────────────────────────────────────── */

export const AVAIL_SOURCES = ['ecommerce', 'erp', 'crm'] as const;
export const AVAIL_FACTOR = { min: 1, max: 50 } as const;
export const AVAIL_TIMEOUT = { min: 0, max: 1_000, step: 50 } as const;
/** Incidentes del catálogo de disponibilidad que se ofrecen en el capítulo (los demás pertenecen a otros capítulos). */
export const AVAIL_INCIDENTS: readonly number[] = [1, 2, 12, 17];

export interface AvailParams { down: readonly string[]; policy: UnavailablePolicy; slow: string; factor: number; timeoutMs: number }
export const DEFAULT_AVAIL: AvailParams = { down: [], policy: 'fail', slow: '', factor: 1, timeoutMs: 0 };

export interface AvailRun {
  run: RunResult;
  /** La misma consulta sin ningún fallo: lo que habría entregado. */
  reference: RunResult;
  /** Fuentes que sí respondieron (de las que la consulta necesita). */
  answered: string[];
  needed: string[];
}

const availMemo = new Map<string, AvailRun>();
export function availabilityRun(p: AvailParams, join: JoinChoice): AvailRun {
  const key = `${JSON.stringify(p)}|${join}`;
  let r = availMemo.get(key);
  if (r) return r;
  const planned = plan(CATALOG, queryFor(join), { strategy: 'federation', pushdown: NO_PUSHDOWN });
  const base = { catalog: CATALOG, queryAt: QUERY_AT, syncAt: 0, cost: DEFAULT_COST } as const;
  const failing = run(planned, {
    ...base, unavailable: new Set(p.down), onUnavailable: p.policy,
    ...(p.slow && p.factor > 1 ? { latencyFactor: { [p.slow]: p.factor } } : {}), ...(p.timeoutMs > 0 ? { timeoutMs: p.timeoutMs } : {}),
  });
  const needed = [...new Set(planned.nodes.filter((n) => n.op === 'scan' && n.location === 'source').map((n) => String(n.params.source)))];
  r = { run: failing, reference: runFor('federation', join, 'none'), needed, answered: needed.filter((s) => failing.steps.some((st) => st.node.id === `scan:${s}` && st.status === 'ok')) };
  availMemo.set(key, r);
  return r;
}

export const availIncidents = (): readonly IncidentDef[] => INCIDENTS.filter((i) => AVAIL_INCIDENTS.includes(i.id));

const incidentMemo = new Map<string, IncidentOutcome>();
/** Incidente con la política elegida (la que no admita el incidente se sustituye por la predeterminada del dominio). */
export function incidentFor(id: number, policy: string): IncidentOutcome {
  const key = `${id}|${policy}`;
  let o = incidentMemo.get(key);
  if (!o) { o = runIncident(id, (policy || undefined) as Policy | undefined); incidentMemo.set(key, o); }
  return o;
}
