/**
 * Política de consulta: validación del contexto (nunca lanza), clasificación efectiva por columna con propagación por
 * aristas `value` (A6) y visibilidad según el rol. La política es pedagógica, no una medida de seguridad.
 */
import { CLASSIFICATIONS, CLASSIFICATION_RANK, isRole, visibilityFor } from '../contract';
import type { Classification, DatasetId, PipelineConfig, Role, Visibility } from '../contract';
import { DEFAULT_QUERY_LIMITS, resolveQueryLimits } from '../limits';
import { getGraphIndex, isCacheable } from '../graph/adjacency';
import type { PipelineResult, PipelineRun, QueryHooks, QueryLimits } from '../types';

export interface ResolvedContext {
  readonly role: Role;
  readonly limits: QueryLimits;
  readonly resolution: 'run-recorded' | 'naive-latest';
  readonly rerun?: (config: PipelineConfig) => PipelineResult;
  readonly hooks: QueryHooks;
}

/** Valida y normaliza el contexto. `limits` inválidos se IGNORAN (se conserva el valor por defecto), no se interpretan. */
export function resolveContext(ctx: unknown): { readonly ok: true; readonly value: ResolvedContext } | { readonly ok: false; readonly reason: string } {
  if (typeof ctx !== 'object' || ctx === null) return { ok: false, reason: 'falta el contexto de consulta' };
  const c = ctx as { role?: unknown; resolution?: unknown; rerun?: unknown; limits?: unknown; hooks?: unknown };
  if (!isRole(c.role)) return { ok: false, reason: 'el rol no es válido' };
  if (c.resolution !== undefined && c.resolution !== 'run-recorded' && c.resolution !== 'naive-latest') return { ok: false, reason: 'la resolución de versiones no es válida' };
  if (c.rerun !== undefined && typeof c.rerun !== 'function') return { ok: false, reason: 'la reejecución inyectada no es una función' };
  const hooks: QueryHooks = typeof c.hooks === 'object' && c.hooks !== null ? (c.hooks as QueryHooks) : {};
  const limits = resolveQueryLimits(typeof c.limits === 'object' && c.limits !== null ? (c.limits as Partial<QueryLimits>) : undefined, DEFAULT_QUERY_LIMITS);
  return {
    ok: true,
    value: {
      role: c.role,
      limits,
      resolution: hooks.ignoreRecordedVersions === true ? 'naive-latest' : (c.resolution ?? 'run-recorded'),
      ...(typeof c.rerun === 'function' ? { rerun: c.rerun as ResolvedContext['rerun'] } : {}),
      hooks,
    },
  };
}

const isClass = (v: unknown): v is Classification => typeof v === 'string' && (CLASSIFICATIONS as readonly string[]).includes(v);

function computeEffective(run: PipelineRun): ReadonlyMap<string, Classification> {
  const cls = new Map<string, Classification>();
  const raise = (key: string, c: Classification): boolean => {
    const cur = cls.get(key);
    if (cur !== undefined && CLASSIFICATION_RANK[cur] >= CLASSIFICATION_RANK[c]) return false;
    cls.set(key, c);
    return true;
  };
  for (const v of run.versions) for (const [col, c] of Object.entries(v.classification)) if (isClass(c)) raise(`${v.dataset}.${col}`, c);
  for (const [k, c] of Object.entries(run.catalog.classification)) if (isClass(c)) raise(k, c);
  // Propagación por aristas `value` de columna hasta un punto fijo (el retículo es finito: termina aunque haya ciclos).
  const layer = getGraphIndex(run).structural;
  const succ = new Map<string, string[]>();
  for (const e of layer.edges) {
    if (e.kind !== 'value' || e.level !== 'column') continue;
    const a = e.from.slice(4);
    const list = succ.get(a);
    if (list) list.push(e.to.slice(4));
    else succ.set(a, [e.to.slice(4)]);
  }
  const work: string[] = [...cls.keys()];
  while (work.length > 0) {
    const k = work.pop() as string;
    const c = cls.get(k) as Classification;
    for (const t of succ.get(k) ?? []) if (raise(t, c)) work.push(t);
  }
  return cls;
}

const effCache = new WeakMap<PipelineRun, ReadonlyMap<string, Classification>>();
/** Clasificación efectiva por `<dataset>.<columna>`: la declarada o la máxima de las entradas por aristas `value`. */
export function effectiveClassification(run: PipelineRun): ReadonlyMap<string, Classification> {
  if (!isCacheable(run)) return computeEffective(run);
  let m = effCache.get(run);
  if (!m) {
    m = computeEffective(run);
    effCache.set(run, m);
  }
  return m;
}

export function classificationOf(run: PipelineRun, dataset: DatasetId, column: string): Classification {
  return effectiveClassification(run).get(`${dataset}.${column}`) ?? 'internal';
}
export function visibilityOfColumn(run: PipelineRun, dataset: DatasetId, column: string, role: Role): Visibility {
  return visibilityFor(classificationOf(run, dataset, column), role);
}
