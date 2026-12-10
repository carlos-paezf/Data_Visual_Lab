/**
 * Límites del dominio (A12). Las cotas del motor y del laboratorio se calibraron con `bench/dl-engine.bench.ts` (semilla nueva
 * por repetición, sin aciertos de caché; método, máquina y medianas en docs/benchmarks.md, sección «Data Lineage»). La capacidad
 * de la interfaz de producción NO está medida: ningún texto de interfaz debe citar estos valores como capacidad oficial.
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

/**
 * Filas derivadas máximas de una operación (hoy, la salida de un join): se calcula Σ coincidencias ANTES de materializar y,
 * si se supera, la operación falla con el motivo `fan-out-limit` (nunca se trunca ni se agota la memoria). Es también la cota
 * por dataset del impacto efectivo. Calibrada con `bench/dl-engine.bench.ts` (véase docs/benchmarks.md).
 */
export const MAX_DERIVED_ROWS = 200_000;

/** Reejecuciones completas máximas para calcular el impacto efectivo de una hipótesis (O15). */
export const MAX_EFFECTIVE_RERUNS = 3;
/** Umbrales del estimador de costo del laboratorio, en ms (arranque igual a WLL; el estimador se ajustó a `labExecute` medido, véase el benchmark). */
export const LAB_WARN_MS = 1_000;
export const LAB_REJECT_MS = 3_000;

/**
 * Cotas de validación de la configuración del motor (hostilidad): todo lo que excede una cota se RECHAZA con motivo, nunca
 * se trunca en silencio. El motor y el laboratorio sanean con las mismas constantes.
 */
/** Valor absoluto máximo de un entero de entrada: garantiza que SUM de 10 000 filas queda en el rango seguro (I14). */
export const MAX_ABS = 1_000_000_000;
export const MAX_COLUMNS = 32;
export const MAX_EPOCHS = 8;
export const MAX_CHANGES_PER_EPOCH = 64;
/** Longitud máxima de un texto de entrada (motor). */
export const MAX_STRING = 256;
/** Longitud máxima de un texto de celda en una hipótesis del laboratorio (más estricta que la del motor). */
export const MAX_LAB_STRING = 64;
export const MAX_SELECTORS = 64;
export const MAX_REASONS = 24;
export const MAX_TIME = 1_000_000_000_000;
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
 * interpreta): se conserva el de `base`. Un valor válido se RECORTA por arriba con `MAX_DEPTH` y `ENGINE_QUERY_LIMITS`: ninguna
 * llamada puede pedir un recorrido o un resultado mayor que la cota dura del dominio. Nunca lanza.
 */
export function resolveQueryLimits(partial: Partial<QueryLimits> | undefined, base: Readonly<QueryLimits> = DEFAULT_QUERY_LIMITS): QueryLimits {
  const pick = (v: unknown, fallback: number, ceiling: number): number => Math.min(typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 ? v : fallback, ceiling);
  return {
    maxDepth: pick(partial?.maxDepth, base.maxDepth, MAX_DEPTH),
    maxNodes: pick(partial?.maxNodes, base.maxNodes, ENGINE_QUERY_LIMITS.maxNodes),
    maxEdges: pick(partial?.maxEdges, base.maxEdges, ENGINE_QUERY_LIMITS.maxEdges),
    maxPaths: pick(partial?.maxPaths, base.maxPaths, ENGINE_QUERY_LIMITS.maxPaths),
    maxCycleReports: pick(partial?.maxCycleReports, base.maxCycleReports, ENGINE_QUERY_LIMITS.maxCycleReports),
  };
}