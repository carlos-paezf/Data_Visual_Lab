/**
 * Cifras derivadas del dominio para los textos de los capítulos (conclusiones, respuestas de las preguntas). Nunca se escriben a mano en la
 * prosa: salen de las ejecuciones reales (`buildScenarioRun`) con la misma configuración que ve el estudiante.
 */
import type { Json, ProfileId, Run } from '../domain';
import { PROFILES, resolveOptimizations, S2_STATS_VARIANTS, type S2StatsVariant } from '../domain';
import { S2_OPTIMIZATIONS, type S2Optimization } from '../integration/scenarios-run';
import { asNum, queriesOf, resultOf, runFor, runsOf, totalsOf, verdictOf, type QueryRecord, type TotalKey, type Verdict } from './runs';

export type S2Format = 'parquet' | 'csv';
export type StatsPolicy = 'safe' | 'trust-stale';
export const S2_FORMATS: readonly S2Format[] = ['parquet', 'csv'];
export const S2_OPTIMIZATION_IDS: readonly S2Optimization[] = ['none', 'partition', 'projection', 'stats', 'all'];
export { S2_STATS_VARIANTS };

export interface S2Config {
  readonly profile: ProfileId;
  readonly format: S2Format;
  readonly optimization: S2Optimization;
  readonly stats: S2StatsVariant;
  readonly policy: StatsPolicy;
}
export const S2_DEFAULT: S2Config = { profile: 'lake', format: 'parquet', optimization: 'all', stats: 'complete', policy: 'safe' };

/** Formato efectivo de los archivos: el Lake elige; los perfiles con tabla fijan el suyo (segmentos del Warehouse, Parquet del Lakehouse). */
export const effectiveFormat = (cfg: Pick<S2Config, 'profile' | 'format'>): string => (cfg.profile === 'warehouse' ? 'segment' : cfg.profile === 'lakehouse' ? 'parquet' : cfg.format);

export function s2Run(cfg: S2Config): Run {
  return runFor('S2-read', { profile: cfg.profile, variant: cfg.stats, optimization: cfg.optimization, statsPolicy: cfg.policy, format: cfg.format });
}

export interface S2Facts {
  readonly cfg: S2Config;
  readonly run: Run;
  readonly query: QueryRecord;
  readonly totals: Readonly<Record<TotalKey, number>>;
  readonly rows: readonly Readonly<Record<string, Json>>[];
  readonly verdict: Verdict;
  /** Optimizaciones pedidas que el perfil o el formato no admiten, con su motivo (no se ignoran en silencio). */
  readonly ignored: readonly { readonly optimization: string; readonly reason: string }[];
  readonly bytes: number;
}

export function s2Facts(cfg: S2Config): S2Facts {
  const run = s2Run(cfg);
  const query = queriesOf(run)[0];
  const format = effectiveFormat(cfg) as Parameters<typeof resolveOptimizations>[1];
  const ignored = resolveOptimizations(cfg.profile, format, { ...S2_OPTIMIZATIONS[cfg.optimization], statsPolicy: cfg.policy }).ignored;
  const totals = totalsOf(query.operators);
  return { cfg, run, query, totals, rows: resultOf(query)?.rows ?? [], verdict: verdictOf(query) ?? { kind: 'not-evaluable', reason: 'sin veredicto', keys: [] }, ignored, bytes: totals.bytesSimulated };
}

/** Ciudad → importe del resultado, para textos y pruebas. */
export function cityTotals(rows: readonly Readonly<Record<string, Json>>[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const city = r['ciudad'];
    const sum = Object.entries(r).find(([k]) => k.startsWith('sum('))?.[1];
    if (typeof city === 'string' && typeof sum === 'number') out[city] = sum;
  }
  return out;
}

/* ───────────── Capítulo 1: S0 y S1 en los tres perfiles ───────────── */

export interface ProfileFacts {
  readonly profile: ProfileId;
  readonly run: Run;
  readonly queries: readonly QueryRecord[];
  /** Consultas con resultado y veredicto, sin las lecturas intermedias. */
  readonly final: readonly { readonly query: QueryRecord; readonly total: number | null; readonly rows: readonly Readonly<Record<string, Json>>[]; readonly verdict: Verdict }[];
  readonly intermediate: readonly { readonly query: QueryRecord; readonly total: number | null; readonly verdict: Verdict }[];
  readonly valid: number | null;
  readonly rejected: number | null;
  readonly duplicates: number | null;
}

function totalOf(q: QueryRecord): number | null {
  const rows = resultOf(q)?.rows ?? [];
  if (rows.length !== 1) return null;
  const v = Object.values(rows[0]).find((x) => typeof x === 'number');
  return typeof v === 'number' ? v : null;
}

export function profileFacts(run: Run): ProfileFacts {
  const queries = queriesOf(run);
  const row = (q: QueryRecord) => ({ query: q, total: totalOf(q), rows: resultOf(q)?.rows ?? [], verdict: verdictOf(q) ?? ({ kind: 'not-evaluable', reason: 'sin veredicto', keys: [] } as Verdict) });
  const validate = run.steps.filter((s) => s.kind === 'validate').at(-1);
  return {
    profile: run.profile, run, queries,
    final: queries.filter((q) => !q.intermediate).map(row),
    intermediate: queries.filter((q) => q.intermediate).map((q) => ({ query: q, total: totalOf(q), verdict: row(q).verdict })),
    valid: validate ? asNum(validate.metrics['validSoFar'] ?? null) : null,
    rejected: validate ? asNum(validate.metrics['rejectedSoFar'] ?? null) : null,
    duplicates: validate ? asNum(validate.metrics['duplicatesSoFar'] ?? null) : null,
  };
}

export function scenarioFacts(scenario: 'S0-load' | 'S1-evolution'): Readonly<Record<ProfileId, ProfileFacts>> {
  const runs = runsOf(scenario, {});
  return Object.fromEntries(PROFILES.map((p) => [p, profileFacts(runs[p])])) as Record<ProfileId, ProfileFacts>;
}
