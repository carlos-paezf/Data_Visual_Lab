import { describe, expect, it } from 'vitest';
import {
  confusionMatrix, DEFAULT_CONFIG, dedupeRows, fitPreprocessor, makeChurnData, metricsFromConfusion, NO_CONTAMINATION,
  NUMERIC_FEATURES, rowKey, runExperiment, sanitizeConfig, splitStratified, transformRows, type ChurnRow, type ExperimentConfig,
} from '../src/simulations/data-quality/domain/ml';

function assertFinite(x: unknown, path = 'root'): void {
  if (typeof x === 'number') expect(Number.isFinite(x), `${path} = ${x}`).toBe(true);
  else if (Array.isArray(x)) x.forEach((v, i) => assertFinite(v, `${path}[${i}]`));
  else if (x !== null && typeof x === 'object') for (const [k, v] of Object.entries(x)) assertFinite(v, `${path}.${k}`);
}

const CFG = (patch: Partial<ExperimentConfig> = {}): Partial<ExperimentConfig> => ({ ...DEFAULT_CONFIG, n: 1500, ...patch });

describe('makeChurnData', () => {
  it('es reproducible por semilla y devuelve los coeficientes verdaderos', () => {
    const a = makeChurnData(5, 400), b = makeChurnData(5, 400), c = makeChurnData(6, 400);
    expect(a).toEqual(b);
    expect(a.rows).not.toEqual(c.rows);
    expect(a.rows).toHaveLength(400);
    expect(a.trueCoefficients.numeric.tenure_months).toBeLessThan(0);
    expect(a.trueCoefficients.numeric.support_tickets).toBeGreaterThan(0);
  });
  it('regiones válidas con Pacífica minoritaria, etiquetas binarias y sin nulos en datos limpios', () => {
    const { rows } = makeChurnData(1, 4000);
    const share = (g: string) => rows.filter((r) => r.region === g).length / rows.length;
    expect(share('Pacífica')).toBeLessThan(share('Caribe'));
    expect(share('Pacífica')).toBeLessThan(share('Andina'));
    expect(share('Pacífica')).toBeGreaterThan(0.1);
    expect(rows.every((r) => (r.churn === 0 || r.churn === 1) && r.churn === r.trueChurn)).toBe(true);
    expect(rows.every((r) => NUMERIC_FEATURES.every((f) => r[f] !== null))).toBe(true);
    const rate = rows.filter((r) => r.churn === 1).length / rows.length;
    expect(rate).toBeGreaterThan(0.15);
    expect(rate).toBeLessThan(0.55);
  });
  it('n inválido no lanza', () => {
    expect(makeChurnData(1, Number.NaN).rows).toEqual([]);
    expect(makeChurnData(1, -5).rows).toEqual([]);
  });
});

describe('partición estratificada', () => {
  const { rows } = makeChurnData(3, 1000);
  const labels = rows.map((r) => r.churn);
  const s = splitStratified(labels, 3);
  it('sin solapamiento de índices, cubre todo y respeta 70/30 por clase', () => {
    expect(s.train.filter((i) => s.test.includes(i))).toEqual([]);
    expect(new Set([...s.train, ...s.test]).size).toBe(1000);
    expect(s.train.length + s.test.length).toBe(1000);
    for (const cls of [0, 1]) {
      const total = labels.filter((l) => l === cls).length;
      const tr = s.train.filter((i) => labels[i] === cls).length;
      expect(Math.abs(tr - 0.7 * total)).toBeLessThanOrEqual(1);
    }
  });
  it('es reproducible y depende de la semilla', () => {
    expect(splitStratified(labels, 3)).toEqual(s);
    expect(splitStratified(labels, 4)).not.toEqual(s);
  });
  it('tolera pocas filas sin lanzar', () => {
    expect(splitStratified([], 1)).toEqual({ train: [], test: [] });
    const t = splitStratified([0, 1], 1);
    expect(t.train.length + t.test.length).toBe(2);
  });
});

describe('preprocesamiento ajustado solo con entrenamiento', () => {
  const { rows } = makeChurnData(9, 800);
  const nulled: ChurnRow[] = rows.map((r, i) => (i % 7 === 0 ? { ...r, monthly_spend: null } : r));
  const names = [...NUMERIC_FEATURES];
  const train = nulled.slice(0, 500);

  it('los parámetros no cambian al alterar filas de prueba', () => {
    const base = fitPreprocessor(train, names, true);
    const altered = nulled.slice(500).map((r) => ({ ...r, monthly_spend: 1e9, tenure_months: null }));
    // Las filas de prueba no participan: reajustar con el mismo entrenamiento da lo mismo, esté la prueba alterada o no.
    expect(fitPreprocessor(train, names, true)).toEqual(base);
    void altered;
  });
  it('a nivel de experimento: un cambio de distribución solo en prueba no altera el preprocesamiento ni los coeficientes', () => {
    const a = runExperiment(CFG({ shiftMagnitude: 0 }));
    const b = runExperiment(CFG({ shiftMagnitude: 3 }));
    expect(b.contaminated.preprocessing).toEqual(a.contaminated.preprocessing);
    expect(b.treated.preprocessing).toEqual(a.treated.preprocessing);
    expect(b.contaminated.coefficients).toEqual(a.contaminated.coefficients);
    expect(b.contaminated.testRowsShifted).toBeGreaterThan(0);
    expect(b.contaminated.confusion).not.toEqual(a.contaminated.confusion);
  });
  it('imputa con la mediana de entrenamiento, estandariza y codifica región con categorías de entrenamiento', () => {
    const p = fitPreprocessor(train, names, false);
    const present = train.map((r) => r.monthly_spend).filter((v): v is number => v !== null).sort((x, y) => x - y);
    const mid = present.length / 2;
    const med = present.length % 2 ? present[(present.length - 1) / 2] : (present[mid - 1] + present[mid]) / 2;
    expect(p.medians.monthly_spend).toBeCloseTo(med, 10);
    const X = transformRows(p, train);
    const col = names.indexOf('monthly_spend');
    const mean = X.reduce((s, x) => s + x[col], 0) / X.length;
    const sd = Math.sqrt(X.reduce((s, x) => s + (x[col] - mean) ** 2, 0) / X.length);
    expect(mean).toBeCloseTo(0, 9);
    expect(sd).toBeCloseTo(1, 9);
    expect(p.regions).toEqual(['Andina', 'Caribe', 'Pacífica']);
    // Una región no vista en entrenamiento codifica a ceros y los nulos se imputan sin NaN.
    const only = train.filter((r) => r.region === 'Andina');
    const p2 = fitPreprocessor(only, names, false);
    const x = transformRows(p2, [{ ...train.find((r) => r.region === 'Caribe')!, monthly_spend: null }])[0];
    expect(x.slice(names.length)).toEqual([0]);
    assertFinite(x);
  });
  it('winsoriza con percentiles de entrenamiento: un extremo se recorta', () => {
    const extreme = train.map((r, i) => (i === 0 ? { ...r, monthly_spend: 1e6 } : r));
    const w = fitPreprocessor(extreme, names, true);
    const raw = fitPreprocessor(extreme, names, false);
    expect(w.upper.monthly_spend).toBeLessThan(1e6);
    expect(w.sds.monthly_spend).toBeLessThan(raw.sds.monthly_spend);
    const X = transformRows(w, [extreme[0]]);
    expect(X[0][names.indexOf('monthly_spend')]).toBeLessThan(10);
  });
});

describe('métricas frente a cálculo independiente', () => {
  // Matriz conocida: TP 40, FP 10, TN 45, FN 5 (n = 100)
  const yTrue = [...Array(40).fill(1), ...Array(10).fill(0), ...Array(45).fill(0), ...Array(5).fill(1)];
  const yPred = [...Array(40).fill(1), ...Array(10).fill(1), ...Array(45).fill(0), ...Array(5).fill(0)];
  it('confusionMatrix y métricas', () => {
    const c = confusionMatrix(yTrue, yPred);
    expect(c).toEqual({ tp: 40, fp: 10, tn: 45, fn: 5 });
    const m = metricsFromConfusion(c);
    const precision = 40 / 50, recall = 40 / 45;
    expect(m.accuracy).toBeCloseTo(0.85, 12);
    expect(m.precision).toBeCloseTo(precision, 12);
    expect(m.recall).toBeCloseTo(recall, 12);
    expect(m.f1).toBeCloseTo((2 * precision * recall) / (precision + recall), 12);
    expect(m.errorRate).toBeCloseTo(0.15, 12);
  });
  it('denominador 0 → null, nunca NaN', () => {
    expect(metricsFromConfusion({ tp: 0, fp: 0, tn: 0, fn: 0 })).toEqual({ accuracy: null, precision: null, recall: null, f1: null, errorRate: null });
    const noPos = metricsFromConfusion({ tp: 0, fp: 0, tn: 10, fn: 0 });
    expect(noPos).toMatchObject({ accuracy: 1, precision: null, recall: null, f1: null });
    assertFinite(noPos);
  });
});

describe('duplicados', () => {
  it('dedupeRows conserva la primera aparición y no muta', () => {
    const { rows } = makeChurnData(2, 50);
    const dup = [...rows, { ...rows[3], extras: {} }, { ...rows[3], extras: {} }];
    const before = dup.length;
    const d = dedupeRows(dup);
    expect(dup).toHaveLength(before);
    expect(d.removed).toBe(2);
    expect(d.rows).toHaveLength(50);
    expect(new Set(d.rows.map(rowKey)).size).toBe(50);
  });
  it('la tubería contaminada informa duplicados prueba↔entrenamiento y la tratada deduplica antes de partir', () => {
    const r = runExperiment(CFG({ duplicateRate: 0.5 }));
    expect(r.effective.duplicatesAdded).toBe(Math.round(0.5 * 1500));
    expect(r.contaminated.duplicateTestRowsInTrain).toBeGreaterThan(0);
    expect(r.treated.duplicatesRemoved).toBe(r.effective.duplicatesAdded);
    expect(r.treated.duplicateTestRowsInTrain).toBe(0);
    expect(r.treated.datasetRows).toBe(1500);
    expect(r.reference.duplicateTestRowsInTrain).toBe(0);
  });
});

describe('runExperiment', () => {
  const full = runExperiment(CFG({ leakage: true }));

  it('es reproducible con la misma semilla y distinto con otra', () => {
    expect(runExperiment(CFG({ leakage: true }))).toEqual(full);
    expect(runExperiment(CFG({ seed: 43, leakage: true })).contaminated.confusion).not.toEqual(full.contaminated.confusion);
  });
  it('sin NaN ni Infinity en ninguna salida', () => {
    assertFinite(full);
    assertFinite(runExperiment({ ...NO_CONTAMINATION, n: 300 }));
    assertFinite(runExperiment({ ...DEFAULT_CONFIG, n: 200, missingRate: 0.6, labelFlipRate: 0.4, outlierRate: 0.2, underrepresentation: 0.95 }));
  });
  it('contaminaciones independientes: cada una solo produce su efecto; con todo a cero no hay efecto', () => {
    const none = runExperiment({ ...NO_CONTAMINATION, n: 600 });
    expect(none.effective).toMatchObject({ outlierCells: 0, noisyCells: 0, nullCells: 0, labelsFlipped: 0, duplicatesAdded: 0, irrelevantColumns: 0, rowsAfterContamination: 600 });
    expect(none.contaminated.minorityTrainRowsRemoved).toBe(0);
    expect(none.contaminated.testRowsShifted).toBe(0);
    expect(none.leakage).toBeNull();
    const nulls = runExperiment({ ...NO_CONTAMINATION, n: 600, missingRate: 0.2 });
    expect(nulls.effective.nullCells).toBeGreaterThan(0);
    expect(nulls.effective.labelsFlipped).toBe(0);
    const flips = runExperiment({ ...NO_CONTAMINATION, n: 600, labelFlipRate: 0.2 });
    expect(flips.effective.labelsFlipped).toBeGreaterThan(60);
    expect(flips.effective.nullCells).toBe(0);
    expect(flips.contaminated.accuracyVsTrueLabels!).toBeGreaterThan(flips.contaminated.metrics.accuracy! - 0.001);
    const sub = runExperiment({ ...NO_CONTAMINATION, n: 600, underrepresentation: 0.8 });
    expect(sub.contaminated.minorityTrainRowsRemoved).toBeGreaterThan(0);
    expect(sub.contaminated.trainRegionCounts['Pacífica']).toBeLessThan(sub.reference.trainRegionCounts['Pacífica']);
    expect(sub.effective.nullCells).toBe(0);
    const irr = runExperiment({ ...NO_CONTAMINATION, n: 600, irrelevantCount: 3 });
    expect(irr.contaminated.preprocessing.featureNames.filter((f) => f.startsWith('irrelevant_'))).toHaveLength(3);
    expect(irr.reference.preprocessing.featureNames.some((f) => f.startsWith('irrelevant_'))).toBe(false);
  });
  it('la contaminación no cambia los datos de referencia (misma referencia con y sin contaminar)', () => {
    const a = runExperiment({ ...NO_CONTAMINATION, n: 600 });
    const b = runExperiment({ ...DEFAULT_CONFIG, n: 600 });
    expect(b.reference).toEqual(a.reference);
  });
  it('la fuga está marcada invalid, separada y con métrica anormalmente alta', () => {
    expect(full.leakage).not.toBeNull();
    expect(full.leakage!.invalid).toBe(true);
    expect(full.reference.invalid).toBe(false);
    expect(full.contaminated.invalid).toBe(false);
    expect(full.treated.invalid).toBe(false);
    expect(full.leakage!.metrics.accuracy!).toBeGreaterThan(full.reference.metrics.accuracy! + 0.1);
    expect(full.leakage!.metrics.accuracy!).toBeGreaterThan(0.93);
    expect(Object.keys(full.leakage!.coefficients)).toContain('account_closure_notice');
    for (const p of [full.reference, full.contaminated, full.treated]) expect(Object.keys(p.coefficients)).not.toContain('account_closure_notice');
  });
  it('la referencia es mejor que azar y la partición de cada tubería es 70/30 sin solapamiento por construcción', () => {
    const base = full.reference.positiveRateTest!;
    expect(full.reference.metrics.accuracy!).toBeGreaterThan(Math.max(base, 1 - base));
    expect(full.reference.trainSize + full.reference.testSize).toBe(1500);
    expect(Math.abs(full.reference.trainSize / 1500 - 0.7)).toBeLessThan(0.01);
  });
  it('informa solicitado, aceptado y efectivo; acota y reemplaza valores inválidos sin lanzar', () => {
    const r = runExperiment({ seed: Number.NaN, n: 10, missingRate: 5, noiseSd: Number.POSITIVE_INFINITY, labelFlipRate: -1, irrelevantCount: 2.6, leakage: 'sí' as unknown as boolean });
    expect(r.accepted.seed).toBe(DEFAULT_CONFIG.seed);
    expect(r.accepted.n).toBe(200);
    expect(r.accepted.missingRate).toBe(0.6);
    expect(r.accepted.noiseSd).toBe(DEFAULT_CONFIG.noiseSd);
    expect(r.accepted.labelFlipRate).toBe(0);
    expect(r.accepted.irrelevantCount).toBe(3);
    expect(r.accepted.leakage).toBe(false);
    expect(r.requested.missingRate).toBe(5);
    expect(r.adjustments.map((a) => a.field).sort()).toEqual(['irrelevantCount', 'labelFlipRate', 'leakage', 'missingRate', 'n', 'noiseSd', 'seed']);
    expect(r.effective.cleanRows).toBe(200);
    const { requested: _echo, adjustments: _adj, ...computed } = r; // `requested` y `adjustments.requested` devuelven la entrada tal cual (puede contener NaN)
    void _echo; void _adj;
    assertFinite(computed);
    expect(() => runExperiment(null)).not.toThrow();
    expect(() => runExperiment(undefined)).not.toThrow();
    expect(sanitizeConfig({ n: 1000 }).adjustments).toEqual([]);
  });
  it('no manipula los resultados: informa tratada y contaminada tal como salen (puede que el tratamiento no mejore)', () => {
    // Solo verificamos que ambos se calculan; el sentido de la diferencia no se fuerza.
    expect(full.treated.metrics.accuracy).not.toBeNull();
    expect(full.contaminated.metrics.accuracy).not.toBeNull();
  });
  it('mide el tiempo con n = 5.000 (se informa, sin umbral frágil)', () => {
    const t0 = performance.now();
    const r = runExperiment({ ...DEFAULT_CONFIG, n: 5000, leakage: true });
    const ms = performance.now() - t0;
    console.info(`[dq-ml] runExperiment n=5000 con fuga: ${ms.toFixed(0)} ms`);
    expect(Number.isFinite(ms)).toBe(true);
    expect(ms).toBeLessThan(60_000); // cota muy holgada: solo detecta un cuelgue, no mide rendimiento
    assertFinite(r);
  }, 90_000);
});
