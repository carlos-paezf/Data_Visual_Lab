import { totalsOf } from './summary';
import { stateAt } from './catalog';
import { run } from './execute';
import { plan, type PlanConfig } from './planner';
import { authorize, type Principal } from './security';
import type { Catalog, CostModel, Query, Relation, RunContext } from './types';

/**
 * Caché y materialización con reloj simulado determinista (nunca el reloj real).
 * Clave de caché = consulta (estructura completa) + configuración del plan + contexto de autorización.
 * La entrada guarda las versiones leídas: con «TTL + invalidación» una versión nueva en origen la invalida.
 * Al leer, se vuelve a autorizar: una entrada nunca se sirve a quien no tiene permiso (p. ej., tras una revocación).
 */

export type CachePolicy = 'none' | 'ttl' | 'ttl-invalidate';
export type CacheOutcome = 'sin caché' | 'fallo' | 'acierto' | 'acierto desactualizado' | 'expirada' | 'invalidada' | 'denegada';

export interface CacheEvent {
  at: number;
  principal: string;
  outcome: CacheOutcome;
  key: string;
  total: { transacciones: number; ventas: number } | null;
  /** Versiones del resultado servido frente a las vigentes en ese instante. */
  servedVersions: Readonly<Record<string, number>>;
  currentVersions: Readonly<Record<string, number>>;
  stale: boolean;
  /** Costo de esta consulta en el modelo (ms estimados y bytes por la red). */
  latencyMs: number;
  bytes: number;
}

export interface CacheSimulation {
  events: CacheEvent[];
  hits: number; misses: number; staleServed: number; denied: number;
  totalLatencyMs: number; totalBytes: number;
}

export interface CacheConfig { policy: CachePolicy; ttlMs: number; /** Costo de leer de la caché (ms). */ hitMs: number }

interface Entry { storedAt: number; expiresAt: number; versions: Record<string, number>; result: Relation }

export const cacheKey = (q: Query, cfg: PlanConfig, authContext: string): string => `${JSON.stringify(q)}|${cfg.strategy}|${JSON.stringify(cfg.pushdown)}|${authContext}`;

const totalOf = totalsOf;

function currentVersions(catalog: Catalog, t: number, keys: readonly string[]): Record<string, number> {
  const now = stateAt(catalog, t);
  return Object.fromEntries(keys.map((k) => {
    const [sid, tn] = k.split('.');
    return [k, now.find((s) => s.id === sid)!.tables.find((x) => x.name === tn)!.version];
  }));
}

/** Simula una secuencia de consultas (instantes y usuarios) sobre una consulta federada con caché. */
export function simulateCache(catalog: Catalog, q: Query, planCfg: PlanConfig, cache: CacheConfig, cost: CostModel,
  requests: readonly { at: number; principal: Principal }[]): CacheSimulation {
  const store = new Map<string, Entry>();
  const events: CacheEvent[] = [];
  const ordered = [...requests].sort((a, b) => a.at - b.at);
  for (const { at, principal } of ordered) {
    const decision = authorize(principal, { kind: 'aggregate', query: q }, at);
    if (!decision.allowed) {
      events.push({ at, principal: principal.id, outcome: 'denegada', key: '', total: null, servedVersions: {}, currentVersions: {}, stale: false, latencyMs: 0, bytes: 0 });
      continue;
    }
    const eq = decision.query!;
    const key = cacheKey(eq, planCfg, decision.authContext);
    const ctx: RunContext = { catalog, queryAt: at, syncAt: 0, cost };
    const entry = store.get(key);
    let outcome: CacheOutcome = cache.policy === 'none' ? 'sin caché' : 'fallo';
    if (entry && cache.policy !== 'none') {
      const cur = currentVersions(catalog, at, Object.keys(entry.versions));
      const changed = Object.keys(entry.versions).some((k) => entry.versions[k] !== cur[k]);
      if (at >= entry.expiresAt) outcome = 'expirada';
      else if (cache.policy === 'ttl-invalidate' && changed) outcome = 'invalidada';
      else {
        events.push({ at, principal: principal.id, outcome: changed ? 'acierto desactualizado' : 'acierto', key, total: totalOf(entry.result), servedVersions: entry.versions, currentVersions: cur, stale: changed, latencyMs: cache.hitMs, bytes: 0 });
        continue;
      }
    }
    const r = run(plan(catalog, eq, planCfg), ctx);
    if (cache.policy !== 'none' && r.status === 'complete') store.set(key, { storedAt: at, expiresAt: at + cache.ttlMs, versions: { ...r.snapshot.versions }, result: r.result });
    events.push({ at, principal: principal.id, outcome, key, total: totalOf(r.result), servedVersions: r.snapshot.versions, currentVersions: r.snapshot.versions, stale: false, latencyMs: r.metrics.estimated.latencyMs, bytes: r.metrics.observed.queryBytes });
  }
  const hits = events.filter((e) => e.outcome === 'acierto' || e.outcome === 'acierto desactualizado').length;
  return {
    events, hits, misses: events.filter((e) => ['fallo', 'expirada', 'invalidada', 'sin caché'].includes(e.outcome)).length,
    staleServed: events.filter((e) => e.stale).length, denied: events.filter((e) => e.outcome === 'denegada').length,
    totalLatencyMs: Math.round(events.reduce((a, e) => a + e.latencyMs, 0) * 1000) / 1000, totalBytes: events.reduce((a, e) => a + e.bytes, 0),
  };
}

export type MaterializationMode = 'ninguna' | 'parcial' | 'completa';

export interface MaterializationEvent { at: number; refreshedAt: number | null; total: { transacciones: number; ventas: number }; queryBytes: number; stale: boolean; note: string }

/**
 * Materialización completa: el resultado se recalcula en cada refresco y se sirve tal cual (sin tocar fuentes).
 * Parcial: se materializan los hechos (tienda + ERP) en cada refresco; la dimensión del CRM se lee en vivo.
 * Ninguna: federación en cada consulta.
 */
export function simulateMaterialization(catalog: Catalog, q: Query, mode: MaterializationMode, refreshAt: readonly number[], queries: readonly number[], cost: CostModel): MaterializationEvent[] {
  const refreshes = [...refreshAt].sort((a, b) => a - b);
  return [...queries].sort((a, b) => a - b).map((at) => {
    const last = refreshes.filter((r) => r <= at).pop() ?? null;
    const live = run(plan(catalog, q, { strategy: 'federation', pushdown: { predicate: false, projection: true, aggregation: false } }), { catalog, queryAt: at, syncAt: 0, cost });
    if (mode === 'ninguna' || last === null) {
      return { at, refreshedAt: null, total: totalOf(live.result), queryBytes: live.metrics.observed.queryBytes, stale: false, note: last === null && mode !== 'ninguna' ? 'Aún no hay materialización publicada: se consulta en origen.' : 'Sin materialización: cada consulta va a las fuentes.' };
    }
    const factSources = q.facts.map((f) => f.source);
    const readAt = Object.fromEntries([...factSources.map((s) => [s, last]), ...(q.dimension ? [[q.dimension.source, mode === 'completa' ? last : at]] : [])]);
    const r = run(plan(catalog, q, { strategy: 'federation', pushdown: { predicate: false, projection: true, aggregation: false } }), { catalog, queryAt: at, syncAt: 0, cost, readAt });
    // Bytes en el momento de la consulta: completa = 0; parcial = solo la dimensión leída en vivo.
    const queryBytes = mode === 'completa' ? 0 : r.steps.filter((s) => s.node.op === 'transfer' && s.node.system === q.dimension?.source).reduce((a, s) => a + s.bytes, 0);
    // Desactualizada si alguna versión servida es anterior a la vigente (no se infiere de las cifras: podrían coincidir).
    const stale = Object.entries(r.snapshot.versions).some(([k, v]) => v < (live.snapshot.versions[k] ?? v));
    return { at, refreshedAt: last, total: totalOf(r.result), queryBytes, stale, note: `${mode === 'completa' ? 'Resultado completo' : 'Hechos'} materializados en t = ${last / 1000} s${mode === 'parcial' ? '; CRM leído en vivo' : ''}.` };
  });
}
