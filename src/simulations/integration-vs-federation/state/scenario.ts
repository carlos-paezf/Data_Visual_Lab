import { baseCatalog, bogotaSales, salesByCity, semanticCatalog, sourceOf, tableOf } from '../domain/catalog';
import { explainFor, pythonFor, sqlFor, type CodeView } from '../domain/code';
import { DEFAULT_COST, run } from '../domain/execute';
import { FULL_PUSHDOWN, NO_PUSHDOWN, plan } from '../domain/planner';
import { referenceResult } from '../domain/reference';
import { totalsOf, type Totals } from '../domain/summary';
import type { Catalog, PushdownConfig, Query, Relation, RunResult, Source, Strategy, Value } from '../domain/types';
import type { JoinChoice, PushdownId, QueryShape } from '../content/chapters';

/**
 * Escenario base del módulo: catálogo en memoria, consulta tipada y ejecuciones memorizadas del dominio.
 * La interfaz no recalcula nada: pide la traza al motor y la recorre. Sin cambios en las fuentes, la sincronización y la
 * consulta ocurren en el mismo instante simulado y las dos rutas leen exactamente la misma instantánea.
 */
export const CATALOG = baseCatalog();
/** Variante «diferencia semántica»: el CRM compara texto sin mayúsculas ni tildes y C03 quedó capturado como «bogota». */
export const SEMANTIC_CATALOG = semanticCatalog();
/** Catálogo con el que se ejecuta una forma de consulta (solo `bogota` usa el catálogo semántico). */
export const catalogFor = (shape: QueryShape = 'base'): Catalog => (shape === 'bogota' ? SEMANTIC_CATALOG : CATALOG);
export const SYNC_AT = 0;
export const QUERY_AT = 0;
/** Fuentes del escenario (el almacén es el destino de la integración, no una fuente). */
export const SCENARIO_SOURCES = ['ecommerce', 'erp', 'crm', 'segments'] as const;

/** Umbral del filtro de la forma `filtered` (importes de al menos 60.000: la tienda y el ERP lo admiten). */
export const FILTER_THRESHOLD = 60_000;
/**
 * Formas de la consulta del escenario. `base`: ventas y transacciones por ciudad. `filtered`: lo mismo con `amount >= umbral`.
 * `avg` y `distinct` añaden un promedio (descomponible en SUM y COUNT) y un conteo de clientes distintos (no descomponible).
 * Siguen siendo consultas tipadas del dominio: no se escribe SQL a mano.
 */
export function queryFor(join: JoinChoice, shape: QueryShape = 'base'): Query {
  // `bogota`: consulta fija de la variante semántica (INNER JOIN con filtro de texto sobre el CRM); el tipo de join no la cambia.
  if (shape === 'bogota') return bogotaSales();
  const base = salesByCity(join);
  switch (shape) {
    case 'filtered': return { ...base, id: `${base.id}-filtrada`, filter: { column: 'amount', op: '>=', value: FILTER_THRESHOLD } };
    case 'avg': return { ...base, id: `${base.id}-promedio`, aggregates: [...base.aggregates, { fn: 'avg', column: 'amount', as: 'promedio' }] };
    case 'distinct': return { ...base, id: `${base.id}-distintos`, aggregates: [...base.aggregates, { fn: 'count_distinct', column: 'customer_id', as: 'clientes' }] };
    default: return base;
  }
}
const PUSHDOWNS: Record<PushdownId, PushdownConfig> = {
  none: NO_PUSHDOWN,
  predicate: { predicate: true, projection: false, aggregation: false },
  projection: { predicate: true, projection: true, aggregation: false },
  full: FULL_PUSHDOWN,
  /** Delega el filtro aunque cambie el significado (solo para mostrar el error). */
  unsafe: { predicate: true, projection: false, aggregation: false, ignoreSemantics: true },
};
export const pushdownOf = (id: PushdownId): PushdownConfig => PUSHDOWNS[id];

const runs = new Map<string, RunResult>();
/** Ejecución de la consulta del escenario con una estrategia, un tipo de join y una delegación (memorizada: el motor es determinista). */
export function runFor(strategy: Strategy, join: JoinChoice, pushdown: PushdownId, shape: QueryShape = 'base'): RunResult {
  const key = `${strategy}|${join}|${pushdown}|${shape}`;
  let r = runs.get(key);
  if (!r) {
    const catalog = catalogFor(shape);
    const p = plan(catalog, queryFor(join, shape), { strategy, pushdown: pushdownOf(pushdown) });
    r = run(p, { catalog, queryAt: QUERY_AT, syncAt: SYNC_AT, cost: DEFAULT_COST });
    runs.set(key, r);
  }
  return r;
}

export interface CodeSet { sql: CodeView; python: CodeView; explain: ReturnType<typeof explainFor> }
const codes = new Map<string, CodeSet>();
/** SQL, pandas y plan tipo EXPLAIN del mismo plan, generados por el dominio. */
export function codeFor(strategy: Strategy, join: JoinChoice, pushdown: PushdownId, shape: QueryShape = 'base'): CodeSet {
  const key = `${strategy}|${join}|${pushdown}|${shape}`;
  let c = codes.get(key);
  if (!c) {
    const q = queryFor(join, shape);
    c = { sql: sqlFor(q, strategy), python: pythonFor(q), explain: explainFor(runFor(strategy, join, pushdown, shape).plan) };
    codes.set(key, c);
  }
  return c;
}

type Row = Readonly<Record<string, Value>>;
const groupsOf = (rel: Relation, label: string): Map<Value, Row> => new Map(rel.rows.map((r) => [r[label] ?? null, r]));

/** ¿El resultado de una ejecución coincide, grupo a grupo, con la referencia independiente (`referenceResult`)? */
export function matchesReference(r: RunResult, join: JoinChoice, shape: QueryShape = 'base'): boolean {
  const q = queryFor(join, shape);
  const ref = referenceResult(catalogFor(shape), q, QUERY_AT);
  const got = groupsOf(r.result, q.groupBy ?? '');
  if (got.size !== ref.size) return false;
  for (const [k, rec] of ref) {
    const row = got.get(k);
    if (!row) return false;
    for (const a of q.aggregates) if (row[a.as] !== rec[a.as]) return false;
  }
  return true;
}

export interface Equivalence {
  integration: RunResult;
  federation: RunResult;
  /** Mismas versiones leídas por las dos rutas. */
  sameSnapshot: boolean;
  integrationMatches: boolean;
  federationMatches: boolean;
  /** Misma instantánea, resultado de cada ruta igual a la referencia (y, por tanto, entre sí). */
  equal: boolean;
}

/** JSON con las claves ordenadas: dos objetos con las mismas claves y valores comparan igual aunque difiera el orden de inserción. */
function canonical(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canonical).join(',')}]`;
  if (x !== null && typeof x === 'object') return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${canonical((x as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(x) ?? 'null';
}
export const sameJson = canonical;

/** Comparador integración ↔ federación sobre la misma instantánea, verificado contra la referencia independiente. */
export function equivalenceFor(join: JoinChoice, federationPushdown: PushdownId, shape: QueryShape = 'base'): Equivalence {
  const integration = runFor('integration', join, 'none', shape);
  const federation = runFor('federation', join, federationPushdown, shape);
  const sameSnapshot = canonical(integration.snapshot.versions) === canonical(federation.snapshot.versions);
  const integrationMatches = matchesReference(integration, join, shape);
  const federationMatches = matchesReference(federation, join, shape);
  return { integration, federation, sameSnapshot, integrationMatches, federationMatches, equal: sameSnapshot && integrationMatches && federationMatches };
}

export interface JoinDifference {
  left: Totals;
  inner: Totals;
  /** Lo que INNER descarta respecto de LEFT. */
  dropped: Totals;
  /** Clientes de las transacciones que no tienen fila en la dimensión (p. ej. C99). */
  unmatchedCustomers: string[];
  unmatchedLabel: string;
}

/** Diferencia entre LEFT e INNER con la misma estrategia: sale de dos ejecuciones del motor y del catálogo. */
export function joinDifference(strategy: Strategy, pushdown: PushdownId, shape: QueryShape = 'base'): JoinDifference {
  const left = totalsOf(runFor(strategy, 'left', pushdown, shape).result);
  const inner = totalsOf(runFor(strategy, 'inner', pushdown, shape).result);
  const q = queryFor('left', shape);
  const dim = q.dimension!;
  const known = new Set(tableOf(sourceOf(catalogFor(shape), dim.source), dim.table).rows.map((r) => r[dim.map[q.join!.dimKey]]));
  const unmatched = new Set<string>();
  for (const f of q.facts) {
    for (const r of tableOf(sourceOf(catalogFor(shape), f.source), f.table).rows) {
      const c = r[f.map[q.join!.factKey]];
      if (typeof c === 'string' && !known.has(c)) unmatched.add(c);
    }
  }
  return {
    left, inner, dropped: { transacciones: left.transacciones - inner.transacciones, ventas: left.ventas - inner.ventas },
    unmatchedCustomers: [...unmatched].sort(), unmatchedLabel: q.unmatchedLabel,
  };
}

/** Fuentes del escenario con su motor simulado, capacidades y tablas (estado inicial del catálogo). */
export const scenarioSources = (): Source[] => SCENARIO_SOURCES.map((id) => sourceOf(CATALOG, id));
