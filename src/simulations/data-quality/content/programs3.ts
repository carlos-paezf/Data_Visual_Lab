import type { Variant } from './chapters';
import { num, type BandField, type ProgramBand, type ProgramHistoryEntry } from './programs';
import type { ProgramCode } from './programs2';
import { compareDetections, type ComparisonUnit, type DetectionComparison } from '../domain/detection';
import { evaluate } from '../domain/evaluate';
import { generateDataset, type GeneratedDataset, type GeneratorParams } from '../domain/generator';
import { pct } from '../domain/metrics';
import { LEAK_FEATURE, runExperiment, sanitizeConfig, type ExperimentConfig, type ExperimentResult, type PipelineName, type PipelineResult } from '../domain/ml';
import { BASE_RULE_IDS, rulesById } from '../domain/rules';
import type { Evaluation } from '../domain/types';

/**
 * Programas del bloque 3: calidad para ML (capítulo 14) y laboratorio del generador (capítulo 16). Todas las cifras
 * salen de `runExperiment`, `generateDataset` y `compareDetections`; aquí solo se redactan y se ordenan. Los campos
 * marcados `secret` son resultados y desaparecen con el candado de evaluación.
 */

/** Caché de resultados con un máximo de entradas: los datasets grandes no se acumulan. */
function memo<T>(max: number): (key: string, make: () => T) => T {
  const store = new Map<string, T>();
  return (key, make) => {
    const hit = store.get(key);
    if (hit !== undefined) return hit;
    const value = make();
    if (store.size >= max) store.delete(store.keys().next().value as string);
    store.set(key, value);
    return value;
  };
}
const keyOf = (o: object): string => JSON.stringify(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));

/* ── ML ──────────────────────────────────────────────────────────────── */

export const PIPELINE_LABEL: Record<PipelineName, string> = {
  reference: 'Referencia', contaminated: 'Contaminado', treated: 'Tratado', leakage: 'Variante experimental',
};

/** Rótulo neutro de la tubería adicional: el de la variante experimental delata la respuesta de la pregunta de fuga. */
export const NEUTRAL_LEAK_LABEL = 'Cuarta tubería';
export const pipelineLabel = (name: PipelineName, concealed: boolean): string => (concealed && name === 'leakage' ? NEUTRAL_LEAK_LABEL : PIPELINE_LABEL[name]);
/** Clave declarativa (en `reveals` de q-dq-ml-fuga) del rótulo de la variante. */
export const LEAK_LABEL_KEY = 'cap14:rotulo-variante';

const experiments = memo<ExperimentResult>(4);
/** Experimento completo para una configuración (memorizado: es determinista y la partida de 10.000 filas (el máximo) tarda segundos). */
export const experimentOf = (requested: Partial<ExperimentConfig>): ExperimentResult => experiments(keyOf(requested), () => runExperiment(requested));

/** Pasos del programa de ML: tres tuberías válidas y, si se pidió, la variante experimental con fuga. */
export const mlSteps = (requested: Partial<ExperimentConfig>): number => (sanitizeConfig(requested).accepted.leakage ? 4 : 3);

export interface MlFacts {
  result: ExperimentResult;
  /** Tuberías en orden de pasos; la variante con fuga, si existe, va siempre al final y separada de las válidas. */
  pipelines: readonly PipelineResult[];
  /** Cuántas tuberías se han recorrido. */
  shown: number;
  current: PipelineResult | null;
}

const EPS = 0.005;
const pts = (d: number): string => (Math.abs(d) * 100).toFixed(1).replace('.', ',');
const metric = (v: number | null): string => pct(v);

/**
 * Lectura honesta de la comparación: el tratamiento no se supone mejor; se dice lo que las cifras muestran y lo que
 * el tratamiento no corrige. Las tres pruebas no son idénticas, y se avisa.
 */
export function mlComparison(r: ExperimentResult): string[] {
  const out: string[] = [];
  const ref = r.reference.metrics.f1;
  const con = r.contaminated.metrics.f1;
  const tre = r.treated.metrics.f1;
  if (ref !== null && con !== null && tre !== null) {
    out.push(`F1: referencia ${pct(ref)}, contaminado ${pct(con)}, tratado ${pct(tre)}.`);
    const dc = con - ref;
    out.push(Math.abs(dc) <= EPS ? 'La contaminación configurada no cambia el F1 de forma apreciable.' : dc < 0 ? `La contaminación reduce el F1 en ${pts(dc)} puntos respecto a la referencia.` : `La contaminación aumenta el F1 en ${pts(dc)} puntos: con esta configuración no perjudica a esa métrica.`);
    const dt = tre - con;
    if (Math.abs(dt) <= EPS) out.push(`El tratamiento no cambia el F1 de forma apreciable (${dt < 0 ? '−' : '+'}${pts(dt)} puntos respecto al contaminado).`);
    else if (dt > 0) out.push(`El tratamiento mejora el F1 en ${pts(dt)} puntos respecto al contaminado${tre >= ref - EPS ? ' y alcanza la referencia' : ' pero no alcanza la referencia'}.`);
    else out.push(`Con esta semilla el tratamiento no mejora el F1: lo reduce ${pts(dt)} puntos respecto al contaminado. Con otras semillas suele mejorarlo: cambie la semilla antes de generalizar.`);
  } else {
    out.push('Alguna métrica no es calculable con esta configuración: no se compara.');
  }
  const unfixed: string[] = [];
  if (r.treated.testRowsShifted > 0) unfixed.push(`el desfase de medición de la prueba (${r.treated.testRowsShifted} filas)`);
  if (r.treated.minorityTrainRowsRemoved > 0) unfixed.push(`la subrepresentación de la región Pacífica (${r.treated.minorityTrainRowsRemoved} filas menos en el entrenamiento)`);
  if (r.effective.labelsFlipped > 0) unfixed.push(`las etiquetas invertidas (${r.effective.labelsFlipped})`);
  if (r.effective.noisyCells > 0) unfixed.push('el ruido de medición');
  if (unfixed.length) out.push(`Lo que este tratamiento no corrige: ${unfixed.join(', ')}.`);
  out.push(`Las pruebas no son idénticas (${r.reference.testSize}, ${r.contaminated.testSize} y ${r.treated.testSize} filas): la deduplicación y la contaminación cambian el conjunto, así que la comparación es orientativa.`);
  return out;
}

export function mlFacts(result: ExperimentResult, position: number): MlFacts {
  const pipelines = [result.reference, result.contaminated, result.treated, ...(result.leakage ? [result.leakage] : [])];
  const shown = Math.max(0, Math.min(pipelines.length, Math.round(position)));
  return { result, pipelines, shown, current: shown > 0 ? pipelines[shown - 1] : null };
}

const ML_ROLE: Record<PipelineName, string> = {
  reference: 'Datos limpios, sin contaminación: el mejor caso que el modelo puede ver.',
  contaminated: 'Datos contaminados con solo imputación por mediana y estandarización: lo que ocurre si no se hace nada.',
  treated: 'Deduplicación previa a la partición, winsorización 1/99 con el entrenamiento, imputación por mediana y estandarización.',
  leakage: 'Variante con una variable adicional respecto a la referencia.',
};

export function mlBand(variant: Variant | undefined, result: ExperimentResult, position: number): { band: ProgramBand | null; facts: MlFacts; history: ProgramHistoryEntry[] } {
  void variant;
  const facts = mlFacts(result, position);
  const history = facts.pipelines.slice(0, facts.shown).map((p) => ({ label: PIPELINE_LABEL[p.name], note: `F1 ${metric(p.metrics.f1)}${p.invalid ? ' · inválida' : ''}`, source: PIPELINE_LABEL[p.name], bad: p.invalid, lockedLabel: pipelineLabel(p.name, true) }));
  const p = facts.current;
  if (!p) return { band: null, facts, history };
  const ref = result.reference.metrics;
  const delta = (v: number | null, base: number | null): string => (v === null || base === null ? 'no calculable' : `${v - base >= 0 ? '+' : '−'}${pts(v - base)} puntos`);
  const valid = !p.invalid;
  const comparison = valid ? mlComparison(result) : [];
  const fields: BandField[] = [
    { id: 'entrada', label: 'Entrada', concealKey: LEAK_LABEL_KEY, lockedText: `${pipelineLabel(p.name, true)} · ${num(p.datasetRows)} filas · entrenamiento ${num(p.trainSize)} · prueba ${num(p.testSize)}`, text: `${PIPELINE_LABEL[p.name]} · ${num(p.datasetRows)} filas · entrenamiento ${num(p.trainSize)} · prueba ${num(p.testSize)}` },
    { id: 'regla', label: 'Tubería', concealKey: LEAK_LABEL_KEY, lockedText: pipelineLabel(p.name, true), text: p.invalid ? 'Variante experimental' : PIPELINE_LABEL[p.name] },
    { id: 'condicion', label: 'Condición', text: ML_ROLE[p.name] },
    { id: 'observado', label: 'Valor observado', text: `Positivos: entrenamiento ${pct(p.positiveRateTrain)}, prueba ${pct(p.positiveRateTest)} · duplicados de prueba presentes en el entrenamiento: ${p.duplicateTestRowsInTrain} · filas de prueba desplazadas: ${p.testRowsShifted}` },
    { id: 'resultado', label: 'Resultado', secret: true, text: `${p.invalid ? 'INVÁLIDA, no es una evaluación: ' : ''}exactitud ${metric(p.metrics.accuracy)} · precisión ${metric(p.metrics.precision)} · recall ${metric(p.metrics.recall)} · F1 ${metric(p.metrics.f1)}` },
    { id: 'evidencia', label: 'Evidencia', secret: true, text: `Matriz de confusión en prueba: VP ${p.confusion.tp} · FP ${p.confusion.fp} · VN ${p.confusion.tn} · FN ${p.confusion.fn} · exactitud frente a las etiquetas verdaderas ${metric(p.accuracyVsTrueLabels)}` },
    { id: 'impacto', label: 'Impacto en métricas', secret: true, text: p.invalid ? 'No se compara con las tuberías válidas.' : `F1 frente a la referencia: ${delta(p.metrics.f1, ref.f1)} · recall: ${delta(p.metrics.recall, ref.recall)}` },
    { id: 'codigo', label: 'Código (línea activa)', text: ML_CODE[ML_ACTIVE[p.name].pandas] },
    { id: 'explicacion', label: 'Explicación', secret: true, wide: true, text: p.invalid ? `${p.note} Una métrica alta aquí no es un buen resultado: la variable ${LEAK_FEATURE} no existe en el momento de predecir.` : p.note },
    { id: 'tratamiento', label: 'Lectura', secret: true, wide: true, text: p.name === 'treated' ? comparison.slice(1, 3).join(' ') : p.name === 'contaminated' ? comparison[1] ?? '—' : p.invalid ? 'Se muestra por separado y no cuenta como mejor resultado.' : 'Punto de comparación de las demás tuberías.' },
  ];
  const short = pipelineLabel(p.name, true);
  return {
    band: {
      unit: 'Tubería', fields, short, full: `${PIPELINE_LABEL[p.name]} · F1 ${metric(p.metrics.f1)}${p.invalid ? ' · inválida' : ''}`, tone: p.invalid ? 'bad' : 'info',
      metrics: [['Tubería', PIPELINE_LABEL[p.name]], ['F1', metric(p.metrics.f1)], ['Exactitud', metric(p.metrics.accuracy)], ['Filas de prueba', num(p.testSize)], ['Duplicados retirados', String(p.duplicatesRemoved)]],
    },
    facts, history,
  };
}

const ML_CODE: readonly string[] = [
  'df = leer("clientes_churn")                       # seudocódigo: conector de lectura',
  'df = df.drop_duplicates()                          # solo la tubería tratada, antes de partir',
  'train, test = train_test_split(df, test_size=0.3, stratify=df["churn"], random_state=42)',
  'lo, hi = train[X].quantile([0.01, 0.99])           # winsorización con estadísticos del entrenamiento',
  'esc = StandardScaler().fit(train[X].fillna(train[X].median()))   # imputar y estandarizar',
  'modelo = LogisticRegression().fit(esc.transform(train[X]), train["churn"])',
  'confusion_matrix(test["churn"], modelo.predict(esc.transform(test[X])))   # VP, FP, VN, FN',
  'df["aviso_cierre"] = leer_aviso(df)               # variable adicional de la variante experimental',
];
const ML_SQL: readonly string[] = [
  'SELECT * FROM clientes_churn;',
  'SELECT DISTINCT * FROM clientes_churn;   -- deduplicación exacta',
  'SELECT * FROM clientes_churn WHERE hash(cliente) % 10 < 7;   -- partición ilustrativa',
  'SELECT percentile_cont(ARRAY[0.01, 0.99]) WITHIN GROUP (ORDER BY monthly_spend) FROM entrenamiento;',
  'SELECT coalesce(monthly_spend, mediana) FROM entrenamiento;   -- imputación',
  'SELECT region, avg(churn) FROM prueba GROUP BY region;',
  'SELECT sum((pred = 1 AND churn = 1)::int) AS vp, sum((pred = 1 AND churn = 0)::int) AS fp FROM predicciones;',
  'ALTER TABLE clientes_churn ADD COLUMN aviso_cierre int;   -- variable adicional de la variante experimental',
];
/** Línea ilustrativa que resume el paso de cada tubería. */
const ML_ACTIVE: Record<PipelineName, { pandas: number; sql: number }> = {
  reference: { pandas: 2, sql: 2 }, contaminated: { pandas: 4, sql: 4 }, treated: { pandas: 1, sql: 1 }, leakage: { pandas: 7, sql: 7 },
};

export function mlCode(f: MlFacts): ProgramCode {
  const a = f.current ? ML_ACTIVE[f.current.name] : null;
  return { pandas: [...ML_CODE], sql: [...ML_SQL], pandasActive: a ? a.pandas : -1, sqlActive: a ? a.sql : -1 };
}

/* ── Generador y detección ───────────────────────────────────────────── */

export interface GeneratorRun {
  generated: GeneratedDataset;
  evaluation: Evaluation;
  pair: DetectionComparison;
  record: DetectionComparison;
}

const runs = memo<GeneratorRun>(3);
/** Genera, evalúa con las siete reglas base y compara con el manifiesto (memorizado: determinista). */
export function generatorRunOf(requested: Partial<GeneratorParams>): GeneratorRun {
  return runs(keyOf(requested), () => {
    const generated = generateDataset(requested);
    const evaluation = evaluate(generated.dataset, rulesById(BASE_RULE_IDS));
    return { generated, evaluation, pair: compareDetections(evaluation, generated.manifest, 'pair'), record: compareDetections(evaluation, generated.manifest, 'record') };
  });
}

export const GENERATOR_STEPS = 5;
export const UNIT_LABEL: Record<ComparisonUnit, string> = { pair: 'par registro–regla', record: 'registro' };
export const ANOMALY_LABEL: Record<string, string> = {
  missing: 'correo faltante', invalid: 'importe inválido', duplicate: 'duplicado', 'contradictory-duplicate': 'duplicado contradictorio', inconsistent: 'ciudad inconsistente',
  referential: 'cliente inexistente', stale: 'dato desactualizado', outlier: 'importe atípico', inexact: 'importe inexacto', 'schema-change': 'cambio de esquema',
};

export interface GeneratorFacts {
  run: GeneratorRun;
  params: GeneratorParams;
  unit: ComparisonUnit;
  comparison: DetectionComparison;
  /** Etapa del programa (0 = sin empezar … 5). */
  stage: number;
}

export function generatorFacts(run: GeneratorRun, unit: ComparisonUnit, position: number): GeneratorFacts {
  return { run, params: run.generated.params.accepted, unit, comparison: unit === 'pair' ? run.pair : run.record, stage: Math.max(0, Math.min(GENERATOR_STEPS, Math.round(position))) };
}

const STAGES = ['Generar el dataset', 'Evaluar con las siete reglas', 'Leer la verdad de referencia', 'Comparar detectado y esperado', 'Casos difíciles'] as const;
export const GENERATOR_STAGES = STAGES;

const stateCounts = (ev: Evaluation): Record<string, number> => {
  const c: Record<string, number> = {};
  for (const cell of ev.cells) c[cell.state] = (c[cell.state] ?? 0) + 1;
  return c;
};

export function generatorBand(variant: Variant | undefined, requested: Partial<GeneratorParams>, unit: ComparisonUnit, position: number): { band: ProgramBand | null; facts: GeneratorFacts; history: ProgramHistoryEntry[] } {
  void variant;
  const facts = generatorFacts(generatorRunOf(requested), unit, position);
  const { run, comparison: c, stage } = facts;
  const eff = run.generated.params.effective;
  const adj = run.generated.params.adjustments;
  const capacity = adj.filter((a) => a.source === 'capacity');
  const entries = run.generated.manifest.entries;
  const cells = run.evaluation.cells.length;
  const history = STAGES.slice(0, stage).map((label, i) => ({ label: `${i + 1}. ${label}`, note: '✓', source: '', bad: false }));
  if (stage === 0) return { band: null, facts, history };
  const sc = stateCounts(run.evaluation);
  const f = (id: string, label: string, text: string, extra: Partial<BandField> = {}): BandField => ({ id, label, text, ...extra });
  let fields: BandField[];
  let short: string;
  let fullText = '';
  let tone: ProgramBand['tone'] = 'info';
  if (stage === 1) {
    short = STAGES[0];
    fields = [
      f('entrada', 'Entrada', `Semilla ${facts.params.seed} · ${facts.params.n} registros base`),
      f('regla', 'Etapa', '1. Generar el dataset'),
      f('condicion', 'Condición', 'Las anomalías se siembran con las tasas pedidas; las copias duplicadas se añaden encima de los registros base.'),
      f('observado', 'Valor observado', `${eff.totalRecords} registros (${eff.baseRecords} base + ${eff.duplicateCopies} duplicados + ${eff.contradictoryCopies} contradictorios) · ${eff.customers} clientes · ${eff.invoices} facturas`),
      f('resultado', 'Resultado', adj.length === 0 ? 'Sin ajustes: se aplicó todo lo pedido.' : `${adj.length} ajustes, ${capacity.length} por capacidad del dataset.`, { secret: true }),
      f('evidencia', 'Evidencia', `Aplicadas: ${Object.entries(eff.applied).filter(([, v]) => v > 0).map(([k, v]) => `${v} ${ANOMALY_LABEL[k] ?? k}`).join(', ') || 'ninguna'}.`, { secret: true }),
      f('impacto', 'Impacto en métricas', `${entries.length} anomalías sembradas en el manifiesto.`, { secret: true }),
      f('codigo', 'Código (línea activa)', GEN_PANDAS[0]),
      f('explicacion', 'Explicación', adj.length === 0 ? 'El manifiesto se construye solo con lo que el generador hizo: no consulta al motor ni a ninguna regla.' : `${adj.map((a) => a.reason).join(' ')} El manifiesto refleja lo aplicado, no lo pedido.`, { secret: true, wide: true }),
      f('tratamiento', 'Lectura', 'Un ajuste por capacidad no es un error del generador: el dataset no admite ese recuento sin repetir anomalías en un mismo registro.', { secret: true, wide: true }),
    ];
  } else if (stage === 2) {
    const incidents = run.evaluation.incidents.length;
    short = STAGES[1];
    fields = [
      f('entrada', 'Entrada', `${run.evaluation.records.length} registros × ${run.evaluation.rules.length} reglas = ${cells} celdas`),
      f('regla', 'Etapa', '2. Evaluar con las siete reglas'),
      f('condicion', 'Condición', 'Cada celda es un par registro–regla con su estado; «falla» es una incidencia.'),
      f('observado', 'Valor observado', `Volumen lógico: ${cells} celdas. La matriz dibuja como máximo 50 filas por página.`),
      f('resultado', 'Resultado', `${incidents} incidencias · ${sc.PASS ?? 0} cumplen · ${sc.UNKNOWN ?? 0} desconocidos · ${sc.NOT_APPLICABLE ?? 0} no aplican · ${sc.ERROR ?? 0} errores`, { secret: true }),
      f('evidencia', 'Evidencia', `Registros con al menos una incidencia: ${new Set(run.evaluation.incidents.map((i) => i.recordId)).size}`, { secret: true }),
      f('impacto', 'Impacto en métricas', 'Las incidencias aún no se comparan con la verdad de referencia.', { secret: true }),
      f('codigo', 'Código (línea activa)', GEN_PANDAS[1]),
      f('explicacion', 'Explicación', 'El motor evalúa sin conocer el manifiesto: lo que detecta no depende de lo que el generador sembró.', { secret: true, wide: true }),
      f('tratamiento', 'Lectura', 'Un estado desconocido o «no aplica» no es una incidencia: una anomalía sembrada puede quedar sin marcar.', { secret: true, wide: true }),
    ];
  } else if (stage === 3) {
    short = STAGES[2];
    fields = [
      f('entrada', 'Entrada', 'Manifiesto de verdad de referencia del generador'),
      f('regla', 'Etapa', '3. Leer la verdad de referencia'),
      f('condicion', 'Condición', 'Cada anomalía guarda su registro, su columna, su tipo y las reglas que deberían marcarla.'),
      f('observado', 'Valor observado', `${entries.length} anomalías sembradas.`),
      f('resultado', 'Resultado', `${c.coverage.withRule} con alguna regla esperada · ${c.coverage.withoutRule} que ninguna regla base cubre.`, { secret: true }),
      f('evidencia', 'Evidencia', `Pares registro–regla esperados: ${entries.filter((e) => e.recordId !== null).reduce((n, e) => n + e.expectedRules.length, 0)}`, { secret: true }),
      f('impacto', 'Impacto en métricas', 'Las anomalías sin regla bajan el recall por registro aunque ningún detector pueda verlas.', { secret: true }),
      f('codigo', 'Código (línea activa)', GEN_PANDAS[2]),
      f('explicacion', 'Explicación', 'La verdad de referencia es independiente del motor: por eso puede medirse cuánto detecta.', { secret: true, wide: true }),
      f('tratamiento', 'Lectura', 'Una anomalía sin regla no es un fallo del motor: falta una regla que la describa.', { secret: true, wide: true }),
    ];
  } else if (stage === 4) {
    short = STAGES[3];
    fullText = `${UNIT_LABEL[facts.unit]}: VP ${c.tp} · FP ${c.fp} · FN ${c.fn}`;
    tone = c.fp + c.fn > 0 ? 'bad' : 'ok';
    fields = [
      f('entrada', 'Entrada', `Unidad de comparación: ${UNIT_LABEL[facts.unit]}`),
      f('regla', 'Etapa', '4. Comparar detectado y esperado'),
      f('condicion', 'Condición', facts.unit === 'pair' ? 'Positivo real: el manifiesto espera esa regla en ese registro. Positivo detectado: la celda dio «falla».' : 'Positivo real: el registro tiene alguna anomalía. Positivo detectado: alguna regla dio «falla» sobre él.'),
      f('observado', 'Valor observado', `Universo: ${num(c.universe)} ${facts.unit === 'pair' ? 'pares' : 'registros'}${c.excludedError.cells ? ` · ${c.excludedError.cells} celdas con error, excluidas` : ''}`),
      f('resultado', 'Resultado', `VP ${c.tp} · FP ${c.fp} · FN ${c.fn} · VN ${c.tn}`, { secret: true }),
      f('evidencia', 'Evidencia', `Precisión ${pct(c.precision)} · recall ${pct(c.recall)} · F1 ${pct(c.f1)}`, { secret: true }),
      f('impacto', 'Impacto en métricas', `Anomalías detectadas: ${c.coverage.detected} de ${c.coverage.entries} (${pct(c.coverage.rate)})`, { secret: true }),
      f('codigo', 'Código (línea activa)', GEN_PANDAS[3]),
      f('explicacion', 'Explicación', 'Precisión = VP / (VP + FP); recall = VP / (VP + FN); F1 = 2VP / (2VP + FP + FN). Con denominador cero la métrica no es calculable.', { secret: true, wide: true }),
      f('tratamiento', 'Lectura', c.fp + c.fn === 0 ? 'No hay falsos positivos ni negativos en esta unidad; otra unidad o otra regla pueden dar otra lectura.' : `${c.fn} anomalías esperadas no se marcaron y ${c.fp} marcas no estaban en la verdad.`, { secret: true, wide: true }),
    ];
  } else {
    const sch = c.schemaChange;
    short = STAGES[4];
    fullText = `Enmascaradas ${c.masked} · sin regla ${c.unruled.entries}`;
    tone = c.masked > 0 || c.unruled.entries > 0 ? 'bad' : 'ok';
    fields = [
      f('entrada', 'Entrada', 'Casos difíciles de la comparación'),
      f('regla', 'Etapa', '5. Casos difíciles'),
      f('condicion', 'Condición', 'Se revisan las anomalías sembradas que no terminan en una marca «falla» y las celdas que no pudieron ejecutarse.'),
      f('observado', 'Valor observado', sch ? `Columna renombrada: ${sch.column}.` : 'Sin cambio de esquema.'),
      f('resultado', 'Resultado', `Enmascaradas: ${c.masked} · sin regla: ${c.unruled.entries} anomalías (${c.unruled.records} registros)${sch ? ` · esquema: ${sch.detected ? 'detectado como error' : 'no detectado'}` : ''}`, { secret: true }),
      f('evidencia', 'Evidencia', `${c.maskedExamples.length ? `Ejemplos: ${c.maskedExamples.slice(0, 3).map((m) => `${m.recordId} · ${m.ruleId}`).join('; ')}.` : 'Sin ejemplos enmascarados.'}${sch ? ` Reglas que debían dar error: ${sch.expectedErrorRules.join(', ') || '—'}.` : ''}`, { secret: true }),
      f('impacto', 'Impacto en métricas', `Las enmascaradas cuentan como falsos negativos (${c.fn} en total); las celdas con error quedan fuera del universo.`, { secret: true }),
      f('codigo', 'Código (línea activa)', GEN_PANDAS[4]),
      f('explicacion', 'Explicación', 'Enmascarada: se esperaba «falla» y el motor dio «desconocido» o «no aplica»; un registro con dos anomalías puede ocultar una. Sin regla: ninguna regla base la cubre.', { secret: true, wide: true }),
      f('tratamiento', 'Lectura', sch ? 'Un cambio de esquema produce error y no incidencias: la regla no se pudo ejecutar, no que el dato esté mal.' : 'Cada caso difícil pide una acción distinta: más reglas, más referencias o corregir el dato del que depende la regla.', { secret: true, wide: true }),
    ];
  }
  return {
    band: {
      unit: 'Etapa', fields, short, full: fullText || short, tone,
      metrics: [['Registros', num(eff.totalRecords)], ['Celdas evaluadas', num(cells)], ['Anomalías sembradas', String(entries.length)], ['Ajustes', `${adj.length} (${capacity.length} por capacidad)`]],
    },
    facts, history,
  };
}

const GEN_PANDAS: readonly string[] = [
  'ventas, manifiesto = generar(n, semilla, tasas)   # seudocódigo: generador sintético',
  'fallas = evaluar(ventas, reglas)                  # una fila por par con «falla»',
  'esperado = set(zip(manifiesto.registro, manifiesto.regla))',
  'tp = len(esperado & detectado); fp = len(detectado - esperado); fn = len(esperado - detectado)',
  'sin_marca = esperado - detectado   # esperado y no marcado',
];
const GEN_SQL: readonly string[] = [
  'CREATE TABLE ventas AS SELECT * FROM generar_ventas(:n, :semilla);   -- seudocódigo',
  'CREATE TABLE detectado AS SELECT registro, regla FROM resultados WHERE estado = \'FAIL\';',
  'CREATE TABLE esperado AS SELECT registro, unnest(reglas) AS regla FROM manifiesto;',
  'SELECT count(*) FILTER (WHERE e.registro IS NOT NULL AND d.registro IS NOT NULL) AS vp FROM esperado e FULL JOIN detectado d USING (registro, regla);',
  'SELECT e.registro, e.regla FROM esperado e LEFT JOIN detectado d USING (registro, regla) WHERE d.registro IS NULL;   -- esperado y no marcado',
];

export function generatorCode(f: GeneratorFacts): ProgramCode {
  const i = f.stage > 0 ? f.stage - 1 : -1;
  return { pandas: [...GEN_PANDAS], sql: [...GEN_SQL], pandasActive: i, sqlActive: i };
}
