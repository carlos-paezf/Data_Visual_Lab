/**
 * Data Profiling: estadística descriptiva por columna y por tabla.
 *
 * El perfilamiento DESCRIBE; no emite veredictos. Un valor «potencialmente atípico» según Tukey no es un error:
 * solo queda marcado para que una persona decida. La validación (reglas, severidad) vive en otro módulo.
 *
 * Convenciones (también expuestas en `PROFILING_METHODS`):
 * - Cuartiles: interpolación lineal, tipo 7 de Hyndman–Fan (el de R por defecto y `numpy.percentile`).
 * - Desviación típica: muestral (divisor n − 1); `null` con menos de 2 valores.
 * - Cercas de Tukey: [Q1 − 1,5·IQR, Q3 + 1,5·IQR].
 * - Histograma: k intervalos de igual ancho entre mínimo y máximo; cerrados por la izquierda salvo el último.
 * - Estadísticos sin datos: `null`, nunca `NaN` ni `Infinity`.
 */
import { dayNumber, type ColumnKind, type Row, type Table, type Value } from './table';

export const PROFILING_METHODS = {
  quantiles: 'Interpolación lineal tipo 7 de Hyndman–Fan: h = (n − 1)·p sobre los datos ordenados.',
  standardDeviation: 'Muestral, divisor n − 1 (null si n < 2).',
  tukeyFences: 'Cercas de Tukey: Q1 − 1,5·IQR y Q3 + 1,5·IQR; fuera de ellas = potencialmente atípico (no es un error).',
  histogram: 'Intervalos de igual ancho entre mínimo y máximo; cerrados a la izquierda salvo el último, que incluye el máximo.',
  patterns: 'Letra → a, dígito → 9, otros caracteres se conservan; las repeticiones solo se colapsan si collapsePatterns = true.',
  numericAsText: 'Una cadena como «1250» o «1.250,5» se cuenta como texto y como número guardado como texto; no entra en los estadísticos numéricos.',
} as const;

export type DetectedType = 'integer' | 'decimal' | 'nonFinite' | 'text' | 'date' | 'boolean' | 'null';

export interface ProfileOptions {
  /** Cuántos valores/patrones frecuentes devolver. Por defecto 5. */
  topK?: number;
  /** Número de intervalos del histograma (1–100). Por defecto 10. */
  bins?: number;
  /** Colapsa repeticiones consecutivas de `a` y `9` en los patrones de forma. Por defecto false. */
  collapsePatterns?: boolean;
}

export interface FrequencyEntry {
  value: Value;
  /** Representación en texto (la usada para desempatar). */
  label: string;
  count: number;
  /** Proporción sobre los valores no nulos. */
  share: number;
}

export interface HistogramBin {
  from: number;
  to: number;
  count: number;
}

export interface OutlierPoint {
  /** Índice de la fila en el arreglo de valores recibido. */
  index: number;
  value: number;
}

export interface NumericStats {
  /** Cantidad de números finitos usados. */
  n: number;
  min: number | null;
  max: number | null;
  mean: number | null;
  median: number | null;
  q1: number | null;
  q3: number | null;
  iqr: number | null;
  sd: number | null;
  fenceLow: number | null;
  fenceHigh: number | null;
  /** Valores fuera de las cercas de Tukey. Marcan, no juzgan. */
  potentialOutliers: OutlierPoint[];
  histogram: HistogramBin[];
}

export interface PatternEntry {
  pattern: string;
  count: number;
}

export interface TextStats {
  n: number;
  minLength: number | null;
  maxLength: number | null;
  meanLength: number | null;
  distinctPatterns: number;
  topPatterns: PatternEntry[];
  collapsed: boolean;
}

export interface DateStats {
  /** Cantidad de fechas `AAAA-MM-DD` válidas. */
  n: number;
  /** Cadenas no nulas que no son una fecha válida. */
  invalid: number;
  min: string | null;
  max: string | null;
  spanDays: number | null;
}

export interface ColumnProfile {
  kind: ColumnKind;
  /** Total de valores recibidos (filas). */
  count: number;
  nulls: number;
  /** Cadenas de longitud 0. */
  empty: number;
  /** Cadenas no vacías formadas solo por espacios. */
  blank: number;
  /** Valores distintos entre los no nulos (distingue tipo: 1 y «1» son distintos). */
  distinct: number;
  /** Valores que aparecen exactamente una vez. */
  unique: number;
  /** distinct / no nulos; null si no hay no nulos. */
  cardinality: number | null;
  topValues: FrequencyEntry[];
  types: Record<DetectedType, number>;
  /** Cadenas que contienen un número (p. ej. «1250»): señal de tipo mal guardado. */
  numericAsText: number;
  /** Números no finitos (NaN, ±Infinity) hallados; se excluyen de los estadísticos. */
  nonFinite: number;
  numeric: NumericStats | null;
  text: TextStats | null;
  date: DateStats | null;
}

// ───────────────────────── utilidades numéricas ─────────────────────────

/** Cuantil tipo 7 sobre un arreglo YA ORDENADO ascendente. `null` si está vacío o p no es válido. */
export function quantileSorted(sorted: readonly number[], p: number): number | null {
  const n = sorted.length;
  if (n === 0 || !Number.isFinite(p) || p < 0 || p > 1) return null;
  const h = (n - 1) * p;
  const lo = Math.floor(h);
  const hi = Math.min(lo + 1, n - 1);
  return sorted[lo] + (h - lo) * (sorted[hi] - sorted[lo]);
}

const finiteOrNull = (x: number): number | null => (Number.isFinite(x) ? x : null);

function numericStats(points: readonly OutlierPoint[], bins: number): NumericStats {
  const n = points.length;
  if (n === 0) {
    return { n: 0, min: null, max: null, mean: null, median: null, q1: null, q3: null, iqr: null, sd: null, fenceLow: null, fenceHigh: null, potentialOutliers: [], histogram: [] };
  }
  const sorted = points.map((p) => p.value).sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[n - 1];
  const mean = finiteOrNull(sorted.reduce((s, v) => s + v, 0) / n);
  const q1 = quantileSorted(sorted, 0.25);
  const median = quantileSorted(sorted, 0.5);
  const q3 = quantileSorted(sorted, 0.75);
  const iqr = q1 !== null && q3 !== null ? q3 - q1 : null;
  let sd: number | null = null;
  if (n >= 2 && mean !== null) {
    const ss = sorted.reduce((s, v) => s + (v - mean) * (v - mean), 0);
    sd = finiteOrNull(Math.sqrt(ss / (n - 1)));
  }
  const fenceLow = q1 !== null && iqr !== null ? q1 - 1.5 * iqr : null;
  const fenceHigh = q3 !== null && iqr !== null ? q3 + 1.5 * iqr : null;
  const potentialOutliers =
    fenceLow === null || fenceHigh === null ? [] : points.filter((p) => p.value < fenceLow || p.value > fenceHigh).map((p) => ({ index: p.index, value: p.value }));
  return { n, min, max, mean, median, q1, q3, iqr, sd, fenceLow, fenceHigh, potentialOutliers, histogram: histogramOf(sorted, bins) };
}

/** Histograma con bordes deterministas: from_i = min + i·ancho; el último borde es exactamente el máximo. */
function histogramOf(sorted: readonly number[], bins: number): HistogramBin[] {
  const n = sorted.length;
  if (n === 0) return [];
  const min = sorted[0];
  const max = sorted[n - 1];
  if (min === max) return [{ from: min, to: max, count: n }];
  const width = (max - min) / bins;
  // Rango que desborda (p. ej. ±1,7e308): un solo intervalo en lugar de índices no finitos (DS-06).
  if (!Number.isFinite(width) || width <= 0) return [{ from: min, to: max, count: n }];
  const out: HistogramBin[] = [];
  for (let i = 0; i < bins; i++) out.push({ from: min + i * width, to: i === bins - 1 ? max : min + (i + 1) * width, count: 0 });
  for (const v of sorted) out[Math.min(bins - 1, Math.floor((v - min) / width))].count++;
  return out;
}

// ───────────────────────── tipos y patrones ─────────────────────────

const NUMERIC_TEXT = [/^\s*[+-]?(\d+([.,]\d+)?|[.,]\d+)\s*$/, /^\s*[+-]?\d{1,3}(\.\d{3})+(,\d+)?\s*$/];

function detectType(v: Value): DetectedType {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean') return 'boolean';
  if (typeof v === 'number') return !Number.isFinite(v) ? 'nonFinite' : Number.isInteger(v) ? 'integer' : 'decimal';
  return dayNumber(v) !== null ? 'date' : 'text';
}

/** Patrón de forma: letra → a, dígito → 9, el resto se conserva. */
export function shapeOf(text: string, collapse = false): string {
  let out = '';
  for (const ch of text) {
    const c = /\p{L}/u.test(ch) ? 'a' : /\p{Nd}/u.test(ch) ? '9' : ch;
    if (collapse && (c === 'a' || c === '9') && out.endsWith(c)) continue;
    out += c;
  }
  return out;
}

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function topEntries<T>(counts: Map<string, { item: T; count: number }>, k: number, labelOf: (item: T) => string): { item: T; count: number }[] {
  return [...counts.values()].sort((x, y) => y.count - x.count || compareText(labelOf(x.item), labelOf(y.item))).slice(0, k);
}

// ───────────────────────── perfil de columna ─────────────────────────

export function profileColumn(values: readonly Value[], kind: ColumnKind, options: ProfileOptions = {}): ColumnProfile {
  const topK = Math.max(0, Math.min(1000, Math.floor(Number.isFinite(options.topK) ? (options.topK as number) : 5)));
  const bins = Math.max(1, Math.min(100, Math.floor(Number.isFinite(options.bins) ? (options.bins as number) : 10)));
  const collapse = options.collapsePatterns === true;

  const types: Record<DetectedType, number> = { integer: 0, decimal: 0, nonFinite: 0, text: 0, date: 0, boolean: 0, null: 0 };
  const freq = new Map<string, { item: Value; count: number }>();
  const numericPoints: OutlierPoint[] = [];
  const strings: string[] = [];
  let nulls = 0, empty = 0, blank = 0, numericAsText = 0, nonFinite = 0, nonNull = 0;

  values.forEach((v, index) => {
    types[detectType(v)]++;
    if (v === null || v === undefined) { nulls++; return; }
    nonNull++;
    const key = `${typeof v}:${String(v)}`;
    const e = freq.get(key);
    if (e) e.count++; else freq.set(key, { item: v, count: 1 });
    if (typeof v === 'string') {
      strings.push(v);
      if (v.length === 0) empty++;
      else if (v.trim().length === 0) blank++;
      else if (NUMERIC_TEXT.some((re) => re.test(v))) numericAsText++;
    } else if (typeof v === 'number') {
      if (Number.isFinite(v)) { if (kind === 'integer' || kind === 'decimal') numericPoints.push({ index, value: v }); }
      else nonFinite++;
    }
  });

  let unique = 0;
  for (const e of freq.values()) if (e.count === 1) unique++;
  const topValues: FrequencyEntry[] = topEntries(freq, topK, (v) => String(v)).map((e) => ({ value: e.item, label: String(e.item), count: e.count, share: nonNull === 0 ? 0 : e.count / nonNull }));

  const numeric = kind === 'integer' || kind === 'decimal' ? numericStats(numericPoints, bins) : null;

  let text: TextStats | null = null;
  if (kind === 'string') {
    const lengths = strings.map((s) => Array.from(s).length);
    const patterns = new Map<string, { item: string; count: number }>();
    for (const s of strings) {
      const p = shapeOf(s, collapse);
      const e = patterns.get(p);
      if (e) e.count++; else patterns.set(p, { item: p, count: 1 });
    }
    text = {
      n: strings.length,
      minLength: lengths.length ? Math.min(...lengths) : null,
      maxLength: lengths.length ? Math.max(...lengths) : null,
      meanLength: lengths.length ? lengths.reduce((s, x) => s + x, 0) / lengths.length : null,
      distinctPatterns: patterns.size,
      topPatterns: topEntries(patterns, topK, (p) => p).map((e) => ({ pattern: e.item, count: e.count })),
      collapsed: collapse,
    };
  }

  let date: DateStats | null = null;
  if (kind === 'date') {
    const valid = strings.map((s) => ({ s, d: dayNumber(s) })).filter((x): x is { s: string; d: number } => x.d !== null);
    valid.sort((a, b) => a.d - b.d);
    date = {
      n: valid.length,
      invalid: strings.length - valid.length,
      min: valid.length ? valid[0].s : null,
      max: valid.length ? valid[valid.length - 1].s : null,
      spanDays: valid.length ? valid[valid.length - 1].d - valid[0].d : null,
    };
  }

  return {
    kind, count: values.length, nulls, empty, blank, distinct: freq.size, unique,
    cardinality: nonNull === 0 ? null : freq.size / nonNull,
    topValues, types, numericAsText, nonFinite, numeric, text, date,
  };
}

// ───────────────────────── perfil de tabla ─────────────────────────

export interface TableProfile {
  tableId: string;
  rowCount: number;
  columns: { name: string; kind: ColumnKind; profile: ColumnProfile }[];
}

export function profileTable(table: Table, options: ProfileOptions = {}): TableProfile {
  return {
    tableId: table.id,
    rowCount: table.rows.length,
    columns: table.columns.map((c) => ({ name: c.name, kind: c.kind, profile: profileColumn(table.rows.map((r) => r[c.name] ?? null), c.kind, options) })),
  };
}

// ───────────────────────── comparación antes / después ─────────────────────────

export interface ProfileDifference {
  metric: 'n' | 'nulls' | 'mean' | 'median' | 'sd' | 'q1' | 'q3' | 'min' | 'max';
  before: number | null;
  after: number | null;
  /** after − before; null si falta alguno de los dos. */
  delta: number | null;
}

/** Compara dos perfiles de la misma columna (p. ej. antes y después de imputar o eliminar). */
export function compareProfiles(before: ColumnProfile, after: ColumnProfile): ProfileDifference[] {
  const pairs: [ProfileDifference['metric'], number | null, number | null][] = [
    ['n', before.count, after.count],
    ['nulls', before.nulls, after.nulls],
    ['mean', before.numeric?.mean ?? null, after.numeric?.mean ?? null],
    ['median', before.numeric?.median ?? null, after.numeric?.median ?? null],
    ['sd', before.numeric?.sd ?? null, after.numeric?.sd ?? null],
    ['q1', before.numeric?.q1 ?? null, after.numeric?.q1 ?? null],
    ['q3', before.numeric?.q3 ?? null, after.numeric?.q3 ?? null],
    ['min', before.numeric?.min ?? null, after.numeric?.min ?? null],
    ['max', before.numeric?.max ?? null, after.numeric?.max ?? null],
  ];
  return pairs.map(([metric, b, a]) => ({ metric, before: b, after: a, delta: b !== null && a !== null ? a - b : null }));
}

// ───────────────────────── tratamientos puros para la demostración ─────────────────────────

export type ImputeStrategy = 'median' | 'mean' | 'constant';

export interface ImputeResult {
  /** Filas nuevas (copias superficiales); la entrada no se muta. */
  rows: Row[];
  imputed: number;
  /** Valor usado para rellenar; null si no se pudo calcular (sin datos o sin constante) y no se tocó nada. */
  fillValue: Value;
}

const isMissing = (v: Value | undefined): boolean => v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v));

/**
 * Imputa los ausentes de una columna con mediana, media (ambas sobre los números finitos presentes) o una constante.
 * Con `mean` en una columna entera el resultado puede ser decimal: es parte de lo que la demostración quiere mostrar.
 */
export function imputeColumn(rows: readonly Row[], column: string, strategy: ImputeStrategy, value?: Value): ImputeResult {
  const copy = rows.map((r) => ({ ...r }));
  let fill: Value = null;
  if (strategy === 'constant') {
    fill = value === undefined ? null : value;
  } else {
    const nums = rows.map((r) => r[column]).filter((v): v is number => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
    if (nums.length > 0) fill = strategy === 'median' ? quantileSorted(nums, 0.5) : nums.reduce((s, v) => s + v, 0) / nums.length;
  }
  if (fill === null || (typeof fill === 'number' && !Number.isFinite(fill))) return { rows: copy, imputed: 0, fillValue: null };
  let imputed = 0;
  const out = copy.map((r) => {
    if (!isMissing(r[column])) return r;
    imputed++;
    return { ...r, [column]: fill };
  });
  return { rows: out, imputed, fillValue: fill };
}

export interface DropResult {
  rows: Row[];
  dropped: number;
}

/** Elimina las filas para las que `predicate` devuelve true. No muta la entrada. */
export function dropRows(rows: readonly Row[], predicate: (row: Row, index: number) => boolean): DropResult {
  const kept: Row[] = [];
  rows.forEach((r, i) => { if (!predicate(r, i)) kept.push({ ...r }); });
  return { rows: kept, dropped: rows.length - kept.length };
}
