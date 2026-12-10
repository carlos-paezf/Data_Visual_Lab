/**
 * Límites del dominio (A12). TODOS son PROVISIONALES: valores iniciales de la coplanificación (O14, O15) que se calibran
 * con los benchmarks del motor y de la interfaz de producción (sin medir aciertos de caché). No son capacidad oficial
 * hasta que el benchmark los fije; ningún texto de interfaz debe citarlos como capacidad.
 */
import type { QueryLimits } from './types';

/** Profundidad máxima de un recorrido (spec: expansión de 1–3 en la UI; 12 es la cota dura del dominio). */
export const MAX_DEPTH = 12;
/** Nodos por consulta en la interfaz. */
export const MAX_NODES_PER_QUERY_UI = 400;
/** Nodos por consulta en el motor y las pruebas. */
export const MAX_NODES_PER_QUERY_ENGINE = 2_000;
export const MAX_EDGES_PER_QUERY = 1_200;
/** Caminos que `explainPath` lista (el conteo total se calcula aparte). */
export const MAX_PATHS_LISTED = 20;
/** Ciclos informados con camino testigo; no se promete enumerarlos todos (I8). */
export const MAX_CYCLE_REPORTS = 5;
/** Aristas máximas de un catálogo declarado (`parseCatalog` rechaza con motivo). */
export const MAX_CATALOG_EDGES = 2_000;

/**
 * Filas de origen. EXPERIMENTAL = cota del laboratorio (O15, provisional). OFICIAL = marcador SIN medición, solo para que
 * B1 tenga una cota de validación; el benchmark lo sustituye.
 */
export const MAX_SOURCE_ROWS_EXPERIMENTAL = 10_000;
export const MAX_SOURCE_ROWS_OFFICIAL = 1_000;

/** Reejecuciones completas máximas para calcular el impacto efectivo de una hipótesis (O15). */
export const MAX_EFFECTIVE_RERUNS = 3;
/** Umbrales del estimador de costo del laboratorio, en ms (arranque igual a WLL; se calibran). */
export const LAB_WARN_MS = 1_000;
export const LAB_REJECT_MS = 3_000;

export const DEFAULT_QUERY_LIMITS: Readonly<QueryLimits> = Object.freeze({
  maxDepth: MAX_DEPTH,
  maxNodes: MAX_NODES_PER_QUERY_UI,
  maxEdges: MAX_EDGES_PER_QUERY,
  maxPaths: MAX_PATHS_LISTED,
  maxCycleReports: MAX_CYCLE_REPORTS,
});

export const ENGINE_QUERY_LIMITS: Readonly<QueryLimits> = Object.freeze({
  ...DEFAULT_QUERY_LIMITS,
  maxNodes: MAX_NODES_PER_QUERY_ENGINE,
});

/**
 * Combina cotas parciales con las de `base`. Un valor que no es un entero seguro ≥ 1 se IGNORA (no se redondea ni se
 * interpreta): se conserva el de `base`. Nunca lanza.
 */
export function resolveQueryLimits(partial: Partial<QueryLimits> | undefined, base: Readonly<QueryLimits> = DEFAULT_QUERY_LIMITS): QueryLimits {
  const pick = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 ? v : fallback);
  return {
    maxDepth: pick(partial?.maxDepth, base.maxDepth),
    maxNodes: pick(partial?.maxNodes, base.maxNodes),
    maxEdges: pick(partial?.maxEdges, base.maxEdges),
    maxPaths: pick(partial?.maxPaths, base.maxPaths),
    maxCycleReports: pick(partial?.maxCycleReports, base.maxCycleReports),
  };
}
