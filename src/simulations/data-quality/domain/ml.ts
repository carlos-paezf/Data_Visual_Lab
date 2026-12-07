/**
 * Experimento local de clasificación (predicción de abandono de clientes) para mostrar cómo la calidad de los datos
 * afecta a un modelo. Determinista y reproducible: todo el azar sale de `createRng` con semillas derivadas; sin red,
 * sin reloj, sin IA en ejecución.
 *
 * Tuberías:
 * - reference: datos limpios, imputación por mediana + estandarización (ajustadas con entrenamiento).
 * - contaminated: datos con las contaminaciones pedidas y el MISMO preprocesamiento mínimo que la referencia
 *   (hace falta imputar para poder entrenar). No deduplica ni winsoriza.
 * - treated: lo mismo que contaminated + deduplicación ANTES de partir + winsorización por percentiles 1/99 de
 *   entrenamiento. No hay tratamiento para etiquetas invertidas, cambio de distribución, subrepresentación ni
 *   variables irrelevantes: lo que salga se informa, sin retocar nada para que el tratamiento «gane».
 * - leakage: variante EXPERIMENTAL E INCORRECTA (invalid: true) sobre datos limpios con una variable derivada de la
 *   etiqueta. No es una evaluación válida y debe mostrarse separada.
 */
import { createRng, deriveSeed, type Rng } from './rng';
import { quantileSorted } from './profiling';

// ───────────────────────── tipos ─────────────────────────

export type Region = 'Andina' | 'Caribe' | 'Pacífica';
export const REGIONS: readonly Region[] = ['Andina', 'Caribe', 'Pacífica'];
export const NUMERIC_FEATURES = ['tenure_months', 'monthly_spend', 'support_tickets', 'days_since_last_purchase'] as const;
export type NumericFeature = (typeof NUMERIC_FEATURES)[number];
export type Label = 0 | 1;
export const LEAK_FEATURE = 'account_closure_notice';

export interface ChurnRow {
  id: number;
  tenure_months: number | null;
  /** Miles de COP. */
  monthly_spend: number | null;
  support_tickets: number | null;
  days_since_last_purchase: number | null;
  region: Region;
  /** Etiqueta observada (puede estar invertida por contaminación). */
  churn: Label;
  /** Etiqueta generada por el modelo verdadero; solo para diagnóstico, nunca es variable de entrada. */
  trueChurn: Label;
  /** Variables adicionales: irrelevantes (`irrelevant_k`) o la variable de fuga. */
  extras: Readonly<Record<string, number | null>>;
}

export interface TrueCoefficients {
  /** Intercepto en escala original de las variables. */
  intercept: number;
  numeric: Record<NumericFeature, number>;
  /** Efecto aditivo por región sobre el logit. */
  region: Record<Region, number>;
  /** Multiplicador de la pendiente de antigüedad por región (la minoritaria se comporta distinto). */
  tenureSlopeMultiplier: Record<Region, number>;
  logitNoiseSd: number;
}

export interface ChurnData {
  rows: ChurnRow[];
  trueCoefficients: TrueCoefficients;
}

// ───────────────────────── generador de datos ─────────────────────────

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-Math.max(-40, Math.min(40, z))));

const TRUE_BASE = {
  b0: -0.9,
  centers: { tenure_months: 36, monthly_spend: 120, support_tickets: 1.5, days_since_last_purchase: 30 } as Record<NumericFeature, number>,
  slopes: { tenure_months: -0.04, monthly_spend: -0.008, support_tickets: 0.5, days_since_last_purchase: 0.02 } as Record<NumericFeature, number>,
  region: { Andina: 0, Caribe: 0.3, Pacífica: 0.8 } as Record<Region, number>,
  tenureMult: { Andina: 1, Caribe: 1, Pacífica: 0.3 } as Record<Region, number>,
  noiseSd: 0.5,
};

function poisson(rng: Rng, lambda: number): number {
  const limit = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do { k++; p *= rng.random(); } while (p > limit);
  return k - 1;
}

/**
 * Datos sintéticos limpios. Etiqueta ~ Bernoulli(sigmoid(logit + ruido sembrado)) con un logit conocido.
 * Pacífica es minoritaria (15 %) y se comporta distinto (efecto propio y menor sensibilidad a la antigüedad).
 */
export function makeChurnData(seed: number, n: number): ChurnData {
  const rng = createRng(deriveSeed(seed, 1));
  const size = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  const rows: ChurnRow[] = [];
  for (let i = 0; i < size; i++) {
    const tenure = rng.int(1, 72);
    const spend = Math.round(Math.max(15, 120 + 45 * rng.normal()) * 10) / 10;
    const tickets = poisson(rng, 1.5);
    const days = Math.min(365, Math.round(-30 * Math.log(1 - rng.random())));
    const r = rng.random();
    const region: Region = r < 0.5 ? 'Andina' : r < 0.85 ? 'Caribe' : 'Pacífica';
    const c = TRUE_BASE.centers;
    const s = TRUE_BASE.slopes;
    const logit =
      TRUE_BASE.b0 + TRUE_BASE.region[region] +
      s.tenure_months * TRUE_BASE.tenureMult[region] * (tenure - c.tenure_months) +
      s.monthly_spend * (spend - c.monthly_spend) +
      s.support_tickets * (tickets - c.support_tickets) +
      s.days_since_last_purchase * (days - c.days_since_last_purchase) +
      TRUE_BASE.noiseSd * rng.normal();
    const churn: Label = rng.random() < sigmoid(logit) ? 1 : 0;
    rows.push({ id: i + 1, tenure_months: tenure, monthly_spend: spend, support_tickets: tickets, days_since_last_purchase: days, region, churn, trueChurn: churn, extras: {} });
  }
  const interceptRaw = TRUE_BASE.b0 - NUMERIC_FEATURES.reduce((acc, f) => acc + TRUE_BASE.slopes[f] * TRUE_BASE.centers[f], 0);
  return {
    rows,
    trueCoefficients: { intercept: interceptRaw, numeric: { ...TRUE_BASE.slopes }, region: { ...TRUE_BASE.region }, tenureSlopeMultiplier: { ...TRUE_BASE.tenureMult }, logitNoiseSd: TRUE_BASE.noiseSd },
  };
}

// ───────────────────────── contaminaciones (independientes, sembradas) ─────────────────────────

const isCore = (name: string): name is NumericFeature => (NUMERIC_FEATURES as readonly string[]).includes(name);

/** Valor numérico de una variable (núcleo o extra); `null` si falta. */
export function featureValue(row: ChurnRow, name: string): number | null {
  return isCore(name) ? row[name] : (row.extras[name] ?? null);
}

function columnMoments(rows: readonly ChurnRow[], name: NumericFeature): { mean: number; sd: number } {
  const v = rows.map((r) => r[name]).filter((x): x is number => x !== null);
  if (v.length === 0) return { mean: 0, sd: 0 };
  const mean = v.reduce((s, x) => s + x, 0) / v.length;
  const sd = v.length > 1 ? Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / v.length) : 0;
  return { mean, sd };
}

const withCore = (row: ChurnRow, name: NumericFeature, value: number | null): ChurnRow => ({ ...row, [name]: value });

/** Añade `count` variables irrelevantes N(0,1) (`irrelevant_1…`). */
export function addIrrelevant(rows: readonly ChurnRow[], count: number, seed: number): ChurnRow[] {
  if (count <= 0) return rows.slice();
  const rng = createRng(deriveSeed(seed, 11));
  return rows.map((r) => {
    const extras: Record<string, number | null> = { ...r.extras };
    for (let k = 1; k <= count; k++) extras[`irrelevant_${k}`] = Math.round(rng.normal() * 1000) / 1000;
    return { ...r, extras };
  });
}

/** Data Leakage: variable derivada de la propia etiqueta (aviso de cierre de cuenta). */
export function addLeakage(rows: readonly ChurnRow[], seed: number): ChurnRow[] {
  const rng = createRng(deriveSeed(seed, 12));
  return rows.map((r) => {
    const u = rng.random();
    const flag = r.churn === 1 ? (u < 0.97 ? 1 : 0) : u < 0.02 ? 1 : 0;
    return { ...r, extras: { ...r.extras, [LEAK_FEATURE]: flag } };
  });
}

function injectOutliers(rows: readonly ChurnRow[], rate: number, seed: number): { rows: ChurnRow[]; cells: number } {
  const k = Math.round(rate * rows.length);
  if (k <= 0) return { rows: rows.slice(), cells: 0 };
  const rng = createRng(deriveSeed(seed, 13));
  const moments = Object.fromEntries(NUMERIC_FEATURES.map((f) => [f, columnMoments(rows, f)])) as Record<NumericFeature, { mean: number; sd: number }>;
  const picked = new Map<number, NumericFeature>();
  for (const idx of rng.shuffle(rows.map((_, i) => i)).slice(0, k)) picked.set(idx, rng.pick(NUMERIC_FEATURES));
  const out = rows.map((r, i) => {
    const f = picked.get(i);
    if (!f) return r;
    return withCore(r, f, Math.round((moments[f].mean + 10 * moments[f].sd) * 10) / 10);
  });
  return { rows: out, cells: picked.size };
}

function addNoise(rows: readonly ChurnRow[], noiseSd: number, seed: number): { rows: ChurnRow[]; cells: number } {
  if (noiseSd <= 0) return { rows: rows.slice(), cells: 0 };
  const rng = createRng(deriveSeed(seed, 14));
  const moments = Object.fromEntries(NUMERIC_FEATURES.map((f) => [f, columnMoments(rows, f)])) as Record<NumericFeature, { mean: number; sd: number }>;
  let cells = 0;
  const out = rows.map((r) => {
    let next = r;
    for (const f of NUMERIC_FEATURES) {
      const v = r[f];
      if (v === null) continue;
      cells++;
      next = withCore(next, f, Math.max(0, v + noiseSd * moments[f].sd * rng.normal()));
    }
    return next;
  });
  return { rows: out, cells };
}

function injectNulls(rows: readonly ChurnRow[], rate: number, seed: number): { rows: ChurnRow[]; cells: number } {
  if (rate <= 0) return { rows: rows.slice(), cells: 0 };
  const rng = createRng(deriveSeed(seed, 15));
  let cells = 0;
  const out = rows.map((r) => {
    let next = r;
    for (const f of NUMERIC_FEATURES) {
      if (rng.random() < rate && next[f] !== null) { next = withCore(next, f, null); cells++; }
    }
    return next;
  });
  return { rows: out, cells };
}

function flipLabels(rows: readonly ChurnRow[], rate: number, seed: number): { rows: ChurnRow[]; flipped: number } {
  if (rate <= 0) return { rows: rows.slice(), flipped: 0 };
  const rng = createRng(deriveSeed(seed, 16));
  let flipped = 0;
  const out = rows.map((r) => {
    if (rng.random() >= rate) return r;
    flipped++;
    return { ...r, churn: (r.churn === 1 ? 0 : 1) as Label };
  });
  return { rows: out, flipped };
}

function duplicateRows(rows: readonly ChurnRow[], rate: number, seed: number): { rows: ChurnRow[]; added: number } {
  const k = Math.round(Math.min(1, rate) * rows.length);
  if (k <= 0) return { rows: rows.slice(), added: 0 };
  const rng = createRng(deriveSeed(seed, 17));
  const copies = rng.shuffle(rows.map((_, i) => i)).slice(0, k).sort((a, b) => a - b).map((i) => ({ ...rows[i], extras: { ...rows[i].extras } }));
  return { rows: [...rows, ...copies], added: copies.length };
}

/** Clave de fila para duplicado EXACTO (todos los campos, incluido el identificador). */
export function rowKey(r: ChurnRow): string {
  return JSON.stringify([r.id, r.tenure_months, r.monthly_spend, r.support_tickets, r.days_since_last_purchase, r.region, r.churn, Object.keys(r.extras).sort().map((k) => [k, r.extras[k]])]);
}

/** Conserva la primera aparición de cada fila exacta. */
export function dedupeRows(rows: readonly ChurnRow[]): { rows: ChurnRow[]; removed: number } {
  const seen = new Set<string>();
  const out: ChurnRow[] = [];
  for (const r of rows) {
    const k = rowKey(r);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return { rows: out, removed: rows.length - out.length };
}

// ───────────────────────── partición estratificada ─────────────────────────

export interface Split {
  train: number[];
  test: number[];
}

/** Partición sembrada y estratificada por etiqueta; devuelve índices disjuntos y ordenados. */
export function splitStratified(labels: readonly number[], seed: number, trainFraction = 0.7): Split {
  const rng = createRng(deriveSeed(seed, 21));
  const frac = Number.isFinite(trainFraction) ? Math.min(0.99, Math.max(0.01, trainFraction)) : 0.7;
  const train: number[] = [];
  const test: number[] = [];
  for (const cls of [0, 1]) {
    const idx = labels.map((l, i) => (l === cls ? i : -1)).filter((i) => i >= 0);
    const shuffled = rng.shuffle(idx);
    let nTrain = Math.round(frac * shuffled.length);
    if (shuffled.length >= 2) nTrain = Math.min(shuffled.length - 1, Math.max(1, nTrain));
    train.push(...shuffled.slice(0, nTrain));
    test.push(...shuffled.slice(nTrain));
  }
  return { train: train.sort((a, b) => a - b), test: test.sort((a, b) => a - b) };
}

// ───────────────────────── preprocesamiento (solo entrenamiento) ─────────────────────────

export interface PreprocessingParams {
  numericNames: string[];
  medians: Record<string, number>;
  means: Record<string, number>;
  sds: Record<string, number>;
  /** Límites de winsorización (percentiles de entrenamiento); vacío si no se winsoriza. */
  lower: Record<string, number>;
  upper: Record<string, number>;
  winsorized: boolean;
  /** Categorías de región vistas en entrenamiento (one-hot). */
  regions: string[];
  /** Nombres de columna de la matriz de diseño, en orden. */
  featureNames: string[];
}

export const WINSOR_LOWER = 0.01;
export const WINSOR_UPPER = 0.99;

/**
 * Ajusta el preprocesamiento SOLO con filas de entrenamiento: mediana (imputación), límites de winsorización y
 * media/desviación (poblacional) tras imputar y recortar. Desviación nula → 1.
 */
export function fitPreprocessor(train: readonly ChurnRow[], numericNames: readonly string[], winsorize: boolean): PreprocessingParams {
  const medians: Record<string, number> = {};
  const means: Record<string, number> = {};
  const sds: Record<string, number> = {};
  const lower: Record<string, number> = {};
  const upper: Record<string, number> = {};
  for (const name of numericNames) {
    const present = train.map((r) => featureValue(r, name)).filter((v): v is number => v !== null && Number.isFinite(v)).sort((a, b) => a - b);
    const med = quantileSorted(present, 0.5) ?? 0;
    medians[name] = med;
    if (winsorize) { lower[name] = quantileSorted(present, WINSOR_LOWER) ?? 0; upper[name] = quantileSorted(present, WINSOR_UPPER) ?? 0; }
    const vals = train.map((r) => clipValue(featureValue(r, name) ?? med, lower[name], upper[name]));
    const mean = vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 0;
    const variance = vals.length ? vals.reduce((s, v) => s + (v - mean) ** 2, 0) / vals.length : 0;
    const sd = Math.sqrt(variance);
    means[name] = mean;
    sds[name] = Number.isFinite(sd) && sd > 1e-12 ? sd : 1;
  }
  const regions = [...new Set(train.map((r) => r.region))].sort();
  return { numericNames: [...numericNames], medians, means, sds, lower, upper, winsorized: winsorize, regions, featureNames: [...numericNames, ...regions.map((g) => `region=${g}`)] };
}

const clipValue = (v: number, lo: number | undefined, hi: number | undefined): number => {
  let x = v;
  if (lo !== undefined && x < lo) x = lo;
  if (hi !== undefined && x > hi) x = hi;
  return x;
};

/** Aplica los parámetros ya ajustados: imputa, recorta, estandariza y codifica región. Una región no vista → ceros. */
export function transformRows(params: PreprocessingParams, rows: readonly ChurnRow[]): number[][] {
  return rows.map((r) => {
    const x: number[] = [];
    for (const name of params.numericNames) {
      const v = clipValue(featureValue(r, name) ?? params.medians[name], params.lower[name], params.upper[name]);
      x.push((v - params.means[name]) / params.sds[name]);
    }
    for (const g of params.regions) x.push(r.region === g ? 1 : 0);
    return x;
  });
}

// ───────────────────────── regresión logística ─────────────────────────

export const MODEL_HYPERPARAMS = { learningRate: 0.3, epochs: 500, l2: 0.001, threshold: 0.5 } as const;

export interface LogisticModel {
  weights: number[];
  intercept: number;
}

/** Descenso de gradiente por lotes completos, pesos iniciales cero, L2 sobre los pesos (no el intercepto). */
export function trainLogistic(X: readonly (readonly number[])[], y: readonly number[], h: { learningRate: number; epochs: number; l2: number } = MODEL_HYPERPARAMS): LogisticModel {
  const n = X.length;
  const d = n > 0 ? X[0].length : 0;
  const w = new Array<number>(d).fill(0);
  let b = 0;
  if (n === 0) return { weights: w, intercept: b };
  const gw = new Array<number>(d).fill(0);
  for (let epoch = 0; epoch < h.epochs; epoch++) {
    gw.fill(0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      const xi = X[i];
      let z = b;
      for (let j = 0; j < d; j++) z += w[j] * xi[j];
      const err = sigmoid(z) - y[i];
      for (let j = 0; j < d; j++) gw[j] += err * xi[j];
      gb += err;
    }
    for (let j = 0; j < d; j++) w[j] -= h.learningRate * (gw[j] / n + h.l2 * w[j]);
    b -= (h.learningRate * gb) / n;
  }
  return { weights: w, intercept: b };
}

export const predictProba = (m: LogisticModel, x: readonly number[]): number => sigmoid(m.weights.reduce((z, w, j) => z + w * x[j], m.intercept));

// ───────────────────────── métricas ─────────────────────────

export interface Confusion {
  tp: number;
  fp: number;
  tn: number;
  fn: number;
}

export interface ClassificationMetrics {
  accuracy: number | null;
  precision: number | null;
  recall: number | null;
  f1: number | null;
  errorRate: number | null;
}

/** Clase positiva = 1 (abandona). */
export function confusionMatrix(yTrue: readonly number[], yPred: readonly number[]): Confusion {
  const c: Confusion = { tp: 0, fp: 0, tn: 0, fn: 0 };
  const m = Math.min(yTrue.length, yPred.length);
  for (let i = 0; i < m; i++) {
    if (yTrue[i] === 1) { if (yPred[i] === 1) c.tp++; else c.fn++; }
    else if (yPred[i] === 1) c.fp++; else c.tn++;
  }
  return c;
}

const ratio = (num: number, den: number): number | null => (den > 0 ? num / den : null);

/** Cada métrica es `null` si su denominador es 0 (nunca NaN). F1 = 2TP / (2TP + FP + FN). */
export function metricsFromConfusion(c: Confusion): ClassificationMetrics {
  const total = c.tp + c.fp + c.tn + c.fn;
  const acc = ratio(c.tp + c.tn, total);
  return { accuracy: acc, precision: ratio(c.tp, c.tp + c.fp), recall: ratio(c.tp, c.tp + c.fn), f1: ratio(2 * c.tp, 2 * c.tp + c.fp + c.fn), errorRate: acc === null ? null : 1 - acc };
}

export interface GroupMetrics {
  group: string;
  n: number;
  confusion: Confusion;
  metrics: ClassificationMetrics;
}

// ───────────────────────── configuración ─────────────────────────

export interface ExperimentConfig {
  seed: number;
  n: number;
  /** Proporción de celdas numéricas puestas a nulo (MCAR). */
  missingRate: number;
  /** Ruido gaussiano añadido a las variables numéricas, en desviaciones típicas de cada columna. */
  noiseSd: number;
  /** Proporción de etiquetas invertidas (train y test). */
  labelFlipRate: number;
  /** Proporción de filas duplicadas exactamente (antes de partir). */
  duplicateRate: number;
  /** Proporción de filas con un valor extremo (media + 10 σ) en una variable. */
  outlierRate: number;
  /** Desfase de medición SOLO en prueba (monthly_spend y days_since_last_purchase), en desviaciones típicas. Las etiquetas no se recalculan. */
  shiftMagnitude: number;
  /** Fracción de filas de la región minoritaria (Pacífica) eliminadas SOLO del entrenamiento. */
  underrepresentation: number;
  /** Número de variables irrelevantes añadidas. */
  irrelevantCount: number;
  /** Activa la variante experimental con Data Leakage (inválida). */
  leakage: boolean;
}

export const DEFAULT_CONFIG: ExperimentConfig = {
  seed: 42, n: 2000, missingRate: 0.1, noiseSd: 0.3, labelFlipRate: 0.05, duplicateRate: 0.1, outlierRate: 0.03,
  shiftMagnitude: 0.5, underrepresentation: 0.7, irrelevantCount: 5, leakage: false,
};

export const NO_CONTAMINATION: ExperimentConfig = {
  ...DEFAULT_CONFIG, missingRate: 0, noiseSd: 0, labelFlipRate: 0, duplicateRate: 0, outlierRate: 0, shiftMagnitude: 0, underrepresentation: 0, irrelevantCount: 0, leakage: false,
};

type NumericConfigKey = Exclude<keyof ExperimentConfig, 'leakage'>;
const LIMITS: Record<NumericConfigKey, { min: number; max: number; integer: boolean }> = {
  seed: { min: 0, max: 4294967295, integer: true },
  // QA-09: 20.000 bloqueaba la interfaz ~1,5 s por cambio; 10.000 cuesta ~0,5–0,7 s.
  n: { min: 200, max: 10000, integer: true },
  missingRate: { min: 0, max: 0.6, integer: false },
  noiseSd: { min: 0, max: 3, integer: false },
  labelFlipRate: { min: 0, max: 0.4, integer: false },
  duplicateRate: { min: 0, max: 1, integer: false },
  outlierRate: { min: 0, max: 0.2, integer: false },
  shiftMagnitude: { min: 0, max: 3, integer: false },
  underrepresentation: { min: 0, max: 0.95, integer: false },
  irrelevantCount: { min: 0, max: 20, integer: true },
};

export interface ConfigAdjustment {
  field: keyof ExperimentConfig;
  requested: unknown;
  accepted: number | boolean;
  reason: string;
}

/** Sanea una configuración parcial sin lanzar: no finitos → valor por defecto; fuera de rango → acotado. */
export function sanitizeConfig(input: Partial<ExperimentConfig> | null | undefined): { accepted: ExperimentConfig; adjustments: ConfigAdjustment[] } {
  const src: Record<string, unknown> = input !== null && typeof input === 'object' ? { ...input } : {};
  const accepted: ExperimentConfig = { ...DEFAULT_CONFIG };
  const adjustments: ConfigAdjustment[] = [];
  for (const key of Object.keys(LIMITS) as NumericConfigKey[]) {
    const req = src[key];
    if (req === undefined) continue;
    const { min, max, integer } = LIMITS[key];
    if (typeof req !== 'number' || !Number.isFinite(req)) {
      adjustments.push({ field: key, requested: req, accepted: DEFAULT_CONFIG[key], reason: 'Valor no numérico o no finito: se usa el valor por defecto.' });
      continue;
    }
    let v = integer ? Math.round(req) : req;
    let reason = '';
    if (v < min) { v = min; reason = `Por debajo del mínimo (${min}): se acota.`; }
    else if (v > max) { v = max; reason = `Por encima del máximo (${max}): se acota.`; }
    else if (integer && v !== req) reason = 'Se redondea al entero más cercano.';
    accepted[key] = v;
    if (reason) adjustments.push({ field: key, requested: req, accepted: v, reason });
  }
  const leak = src.leakage;
  if (leak !== undefined) {
    if (typeof leak === 'boolean') accepted.leakage = leak;
    else adjustments.push({ field: 'leakage', requested: leak, accepted: false, reason: 'Debe ser booleano: se usa false.' });
  }
  return { accepted, adjustments };
}

// ───────────────────────── tubería ─────────────────────────

export type PipelineName = 'reference' | 'contaminated' | 'treated' | 'leakage';

export interface PipelineResult {
  name: PipelineName;
  /** true = variante experimental incorrecta (fuga); no es una evaluación válida. */
  invalid: boolean;
  note: string;
  datasetRows: number;
  trainSize: number;
  testSize: number;
  positiveRateTrain: number | null;
  positiveRateTest: number | null;
  /** Filas de prueba con un duplicado exacto en entrenamiento (tras partir, antes de otras modificaciones). */
  duplicateTestRowsInTrain: number;
  /** Filas eliminadas por deduplicación previa a la partición (0 si la tubería no deduplica). */
  duplicatesRemoved: number;
  minorityTrainRowsRemoved: number;
  testRowsShifted: number;
  trainRegionCounts: Record<Region, number>;
  preprocessing: PreprocessingParams;
  /** Coeficientes del modelo sobre variables estandarizadas (comparables entre sí). */
  coefficients: Record<string, number>;
  intercept: number;
  confusion: Confusion;
  metrics: ClassificationMetrics;
  /** Exactitud frente a la etiqueta verdadera (sin inversiones), para ver el efecto del ruido de etiquetas. */
  accuracyVsTrueLabels: number | null;
  byRegion: GroupMetrics[];
}

interface PipelineOptions {
  name: PipelineName;
  invalid: boolean;
  note: string;
  dedupe: boolean;
  winsorize: boolean;
  underrepresentation: number;
  shiftMagnitude: number;
  seed: number;
}

function runPipeline(rowsIn: readonly ChurnRow[], o: PipelineOptions): PipelineResult {
  let rows = rowsIn.slice();
  let duplicatesRemoved = 0;
  if (o.dedupe) { const d = dedupeRows(rows); rows = d.rows; duplicatesRemoved = d.removed; }

  // 1) Partición ANTES de ajustar nada.
  const split = splitStratified(rows.map((r) => r.churn), o.seed);
  let train = split.train.map((i) => rows[i]);
  let test = split.test.map((i) => rows[i]);

  const trainKeys = new Set(train.map(rowKey));
  const duplicateTestRowsInTrain = test.filter((r) => trainKeys.has(rowKey(r))).length;

  // 2) Subrepresentación (solo entrenamiento).
  let minorityRemoved = 0;
  if (o.underrepresentation > 0) {
    const rng = createRng(deriveSeed(o.seed, 31));
    const minorityIdx = train.map((r, i) => (r.region === 'Pacífica' ? i : -1)).filter((i) => i >= 0);
    const drop = new Set(rng.shuffle(minorityIdx).slice(0, Math.round(o.underrepresentation * minorityIdx.length)));
    minorityRemoved = drop.size;
    train = train.filter((_, i) => !drop.has(i));
  }

  // 3) Cambio de distribución (solo prueba): desfase de medición, magnitud en σ del conjunto de la tubería.
  let testRowsShifted = 0;
  if (o.shiftMagnitude > 0) {
    const shiftBy: Partial<Record<NumericFeature, number>> = {
      monthly_spend: o.shiftMagnitude * columnMoments(rows, 'monthly_spend').sd,
      days_since_last_purchase: o.shiftMagnitude * columnMoments(rows, 'days_since_last_purchase').sd,
    };
    test = test.map((r) => {
      let next = r;
      let touched = false;
      for (const f of ['monthly_spend', 'days_since_last_purchase'] as const) {
        const v = next[f];
        if (v !== null) { next = withCore(next, f, v + (shiftBy[f] ?? 0)); touched = true; }
      }
      if (touched) testRowsShifted++;
      return next;
    });
  }

  // 4) Preprocesamiento ajustado solo con entrenamiento y modelo.
  const extraNames = rows.length > 0 ? Object.keys(rows[0].extras).sort() : [];
  const pre = fitPreprocessor(train, [...NUMERIC_FEATURES, ...extraNames], o.winsorize);
  const Xtrain = transformRows(pre, train);
  const model = trainLogistic(Xtrain, train.map((r) => r.churn));
  const Xtest = transformRows(pre, test);
  const pred = Xtest.map((x) => (predictProba(model, x) >= MODEL_HYPERPARAMS.threshold ? 1 : 0));

  const yTest = test.map((r) => r.churn);
  const confusion = confusionMatrix(yTest, pred);
  const metrics = metricsFromConfusion(confusion);
  const trueMetrics = metricsFromConfusion(confusionMatrix(test.map((r) => r.trueChurn), pred));
  const byRegion: GroupMetrics[] = REGIONS.map((g) => {
    const idx = test.map((r, i) => (r.region === g ? i : -1)).filter((i) => i >= 0);
    const c = confusionMatrix(idx.map((i) => yTest[i]), idx.map((i) => pred[i]));
    return { group: g, n: idx.length, confusion: c, metrics: metricsFromConfusion(c) };
  });
  const coefficients: Record<string, number> = {};
  pre.featureNames.forEach((name, j) => { coefficients[name] = model.weights[j]; });
  const trainRegionCounts: Record<Region, number> = { Andina: 0, Caribe: 0, Pacífica: 0 };
  for (const r of train) trainRegionCounts[r.region]++;
  const rate = (rs: readonly ChurnRow[]): number | null => (rs.length ? rs.filter((r) => r.churn === 1).length / rs.length : null);

  return {
    name: o.name, invalid: o.invalid, note: o.note, datasetRows: rows.length, trainSize: train.length, testSize: test.length,
    positiveRateTrain: rate(train), positiveRateTest: rate(test), duplicateTestRowsInTrain, duplicatesRemoved,
    minorityTrainRowsRemoved: minorityRemoved, testRowsShifted, trainRegionCounts, preprocessing: pre, coefficients,
    intercept: model.intercept, confusion, metrics, accuracyVsTrueLabels: trueMetrics.accuracy, byRegion,
  };
}

// ───────────────────────── experimento completo ─────────────────────────

export interface EffectiveContamination {
  cleanRows: number;
  rowsAfterContamination: number;
  irrelevantColumns: number;
  outlierCells: number;
  noisyCells: number;
  nullCells: number;
  labelsFlipped: number;
  duplicatesAdded: number;
}

export interface ExperimentResult {
  /** Lo que pidió quien llama, tal cual. */
  requested: Readonly<Record<string, unknown>>;
  /** Configuración saneada y acotada que realmente se usó. */
  accepted: ExperimentConfig;
  adjustments: ConfigAdjustment[];
  /** Efectos reales medidos (p. ej. celdas realmente anuladas), no los porcentajes pedidos. */
  effective: EffectiveContamination;
  trueCoefficients: TrueCoefficients;
  hyperparameters: typeof MODEL_HYPERPARAMS;
  reference: PipelineResult;
  contaminated: PipelineResult;
  treated: PipelineResult;
  /** Variante inválida (fuga). null si no se pidió. Mantener separada de las evaluaciones válidas. */
  leakage: PipelineResult | null;
}

export function runExperiment(config: Partial<ExperimentConfig> | null | undefined = {}): ExperimentResult {
  const { accepted, adjustments } = sanitizeConfig(config);
  const requested: Readonly<Record<string, unknown>> = config !== null && typeof config === 'object' ? { ...config } : {};
  const seed = accepted.seed;
  const clean = makeChurnData(seed, accepted.n);

  // Contaminaciones previas a la partición, cada una con su propio flujo aleatorio (independientes entre sí).
  let rows = addIrrelevant(clean.rows, accepted.irrelevantCount, seed);
  const outliers = injectOutliers(rows, accepted.outlierRate, seed); rows = outliers.rows;
  const noise = addNoise(rows, accepted.noiseSd, seed); rows = noise.rows;
  const nulls = injectNulls(rows, accepted.missingRate, seed); rows = nulls.rows;
  const flips = flipLabels(rows, accepted.labelFlipRate, seed); rows = flips.rows;
  const dups = duplicateRows(rows, accepted.duplicateRate, seed); rows = dups.rows;

  const splitSeed = seed;
  const common = { seed: splitSeed, underrepresentation: 0, shiftMagnitude: 0 };
  const reference = runPipeline(clean.rows, { ...common, name: 'reference', invalid: false, note: 'Datos limpios, sin contaminación.', dedupe: false, winsorize: false });
  const post = { seed: splitSeed, underrepresentation: accepted.underrepresentation, shiftMagnitude: accepted.shiftMagnitude };
  const contaminated = runPipeline(rows, { ...post, name: 'contaminated', invalid: false, note: 'Datos contaminados; solo imputación por mediana y estandarización.', dedupe: false, winsorize: false });
  const treated = runPipeline(rows, { ...post, name: 'treated', invalid: false, note: 'Deduplicación previa a la partición + winsorización 1/99 de entrenamiento + imputación por mediana + estandarización.', dedupe: true, winsorize: true });
  const leakage = accepted.leakage
    ? runPipeline(addLeakage(clean.rows, seed), { ...common, name: 'leakage', invalid: true, note: 'EXPERIMENTAL E INCORRECTO: incluye una variable derivada de la etiqueta (Data Leakage). Su métrica no es válida.', dedupe: false, winsorize: false })
    : null;

  return {
    requested, accepted, adjustments,
    effective: {
      cleanRows: clean.rows.length, rowsAfterContamination: rows.length, irrelevantColumns: accepted.irrelevantCount,
      outlierCells: outliers.cells, noisyCells: noise.cells, nullCells: nulls.cells, labelsFlipped: flips.flipped, duplicatesAdded: dups.added,
    },
    trueCoefficients: clean.trueCoefficients, hyperparameters: MODEL_HYPERPARAMS, reference, contaminated, treated, leakage,
  };
}
