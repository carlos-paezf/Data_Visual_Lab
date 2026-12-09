/**
 * Escenarios del capítulo 16 (Incremento E): laboratorio e incidentes. Se construyen con el motor real:
 *  - `E16-lab`: `labExecute` (solicitado → aceptado → efectivo, estimación, ejecución, oráculo, costo) y `evaluateHypothesis` convertidos en un
 *    `Run` reproducible (un paso `lab-stage` por etapa de `LAB_STAGES`, más los pasos reales del plan ejecutado y del veredicto del oráculo);
 *  - `E16-incident`: `runIncident` (activación → evidencia → impacto → recuperación → resultado) convertido en pasos `incident`.
 * Los parámetros del laboratorio los fija quien llama (`LabSelection`); las variantes del capítulo traen valores por defecto pequeños y rápidos.
 * Nada de cifras escritas a mano: todo valor mostrado sale de `LabExecution`, `IncidentExecution` o de las trazas de consulta.
 */
import type { ProfileId } from '../domain/contract';
import { PROFILES } from '../domain/contract';
import {
  evaluateHypothesis, generateLabRows, INCIDENTS, labExecute, labQuery, LAB_CAPACITY, LAB_REJECT_MS, LAB_STAGES, LAB_WARN_MS, runIncident,
  type IncidentExecution, type LabExecution, type LabHypothesis, type LabMeasured, type HypothesisMetric,
} from '../domain';
import { createRunBuilder, toJson, type Json, type JsonObject, type StepSpec } from '../domain/run';
import { querySteps, verdictStep } from '../domain/steps';
import type { Verdict } from '../domain/reference';
import { stepOf, prepare, SIM_LIMIT, type StepParts } from './scenarios-d-a-kit';
import type { EBuilders } from './scenarios-e';
import type { RunResult, ScenarioOptions } from './scenarios-run';
import { DEFAULT_SEED, guard } from './scenarios-run';

/* ───────────── Selección del laboratorio ───────────── */

/** Parámetros SOLICITADOS (entrada hostil posible: el dominio los sanea) y la hipótesis registrada antes de ejecutar. */
export interface LabSelection {
  readonly params: Readonly<Record<string, unknown>>;
  readonly hypothesis: LabHypothesis | null;
  /** Incidente mostrado en la variante de incidentes (1–18). */
  readonly incidentId: number;
}

export const E16_LAB_VARIANTS = { laboratorio: 'lakehouse', hipotesis: 'lakehouse', limites: 'lakehouse' } as const;
export type E16LabVariant = keyof typeof E16_LAB_VARIANTS;
export const DEFAULT_INCIDENT_ID = 11;
export const incidentVariantId = (id: number): string => `incidente-${id}`;
export const E16_INCIDENT_VARIANTS: Readonly<Record<string, ProfileId>> = Object.fromEntries(INCIDENTS.map((i) => [incidentVariantId(i.id), 'lakehouse' as ProfileId]));

/** Decisiones del escenario (no resultados): valores por defecto de cada variante. Pequeños y rápidos, salvo `limites`, que se rechaza sin ejecutar. */
const CLEAN = { profile: 'lakehouse', records: 240, files: 6, partitioning: 'mes', versions: 1 } as const;
export const E16_DEFAULTS: Readonly<Record<E16LabVariant | 'incidentes', LabSelection>> = {
  laboratorio: { params: { ...CLEAN, format: 'csv', computeUnits: 3 }, hypothesis: null, incidentId: DEFAULT_INCIDENT_ID },
  hipotesis: { params: { ...CLEAN }, hypothesis: { metric: 'filesOpened', expect: 'lower' }, incidentId: DEFAULT_INCIDENT_ID },
  limites: { params: { profile: 'lakehouse', records: LAB_CAPACITY.experimental, versions: 20, concurrentWriters: 3 }, hypothesis: null, incidentId: DEFAULT_INCIDENT_ID },
  incidentes: { params: { ...CLEAN }, hypothesis: null, incidentId: DEFAULT_INCIDENT_ID },
};
export const defaultsOf = (variantId: string): LabSelection => {
  const hit = (E16_DEFAULTS as Readonly<Record<string, LabSelection | undefined>>)[variantId];
  if (hit) return hit;
  const m = /^incidente-(\d+)$/.exec(variantId);
  return m ? { ...E16_DEFAULTS.incidentes, incidentId: Number(m[1]) } : E16_DEFAULTS.laboratorio;
};

export const HYPOTHESIS_METRIC_LABEL: Readonly<Record<HypothesisMetric, string>> = {
  filesOpened: 'archivos abiertos', bytesSimulated: 'bytes SIMULADOS leídos', simulatedMs: 'tiempo SIMULADO (ms)', totalCostMilli: 'costo ilustrativo (milli-uc)',
};
export const HYPOTHESIS_EXPECT_LABEL: Readonly<Record<LabHypothesis['expect'], string>> = { lower: 'menor', higher: 'mayor', equal: 'igual' };
export const LAB_STAGE_LABEL: Readonly<Record<(typeof LAB_STAGES)[number], string>> = {
  generation: 'Generación de datos', physical: 'Organización física', metadata: 'Metadatos y estadísticas', planning: 'Planificación', execution: 'Ejecución de la consulta',
  oracle: 'Comparación con el oráculo', transactions: 'Transacciones', compaction: 'Compactación', versioning: 'Versionado y retención',
};

/** Mismos parámetros efectivos con las cuatro optimizaciones desactivadas: la referencia contra la que se evalúa una hipótesis. */
const unoptimized = (e: Readonly<Record<string, unknown>>): Record<string, unknown> => ({ ...e, partitionPruning: false, projectionPruning: false, dataSkipping: false, predicatePushdown: false });

const j = (v: unknown): Json => toJson(v);
const jo = (v: unknown): JsonObject => toJson(v) as JsonObject;
const profileOf = (v: unknown): ProfileId => (PROFILES.includes(v as ProfileId) ? (v as ProfileId) : 'lakehouse');
const num = (v: number | null): number | null => (typeof v === 'number' ? v : null);
const TABLE_FORMAT: Readonly<Record<ProfileId, string>> = { warehouse: 'gestionado por el motor', lake: 'ninguno (listado de carpeta)', lakehouse: 'educativo (manifiesto y versiones)' };

function optimizationsOf(p: { partitionPruning: boolean; projectionPruning: boolean; dataSkipping: boolean; predicatePushdown: boolean }): Record<string, boolean> {
  return { partitionPruning: p.partitionPruning, projectionPruning: p.projectionPruning, dataSkipping: p.dataSkipping, predicatePushdown: p.predicatePushdown };
}

/* ───────────── Laboratorio ───────────── */

type StageSpec = Omit<StepParts, 'kind' | 'location'> & { readonly location?: StepParts['location'] };

export function buildLabRun(sel: LabSelection, variantId: string): RunResult {
  return guard(() => {
    const exec: LabExecution = labExecute(sel.params);
    const res = exec.resolution;
    const requestedProfile = profileOf((sel.params as Record<string, unknown>)['profile']);
    const eff = exec.status === 'ok' ? exec.effective : res.effective;
    const profile = eff ? eff.profile : requestedProfile;
    const seed = eff ? eff.seed : DEFAULT_SEED;
    const extra = exec.status === 'ok'
      ? { query: labQuery(exec.effective, generateLabRows(exec.effective)), optimizations: optimizationsOf(exec.effective), format: profile === 'warehouse' ? 'segment' : exec.effective.format }
      : {};
    const b = createRunBuilder({ scenarioId: 'E16-lab', profile, seed, params: { variantId, requested: res.requested, effective: eff ? { ...eff } : null, ...extra } });
    let meta: Record<string, Json> = {};
    let analytic: Record<string, Json> = {};
    let counters: Record<string, Json> = { commits: 0, aborts: 0 };
    const add = (spec: StepSpec): void => { b.add(spec, { metadata: meta, analytic, counters }); };
    const capacity = { official: LAB_CAPACITY.official, experimental: LAB_CAPACITY.experimental };
    const limits = { warnMs: LAB_WARN_MS, rejectMs: LAB_REJECT_MS, ...capacity };

    // 1) Solicitado.
    meta = { lab: { phase: 'requested', variant: variantId, requested: j(res.requested), ...limits } };
    add(stepOf({
      kind: 'lab-stage', location: 'engine', component: 'solicitud',
      input: { parameters: Object.keys(res.requested).length }, output: { requested: j(res.requested), capacity },
      metrics: { parametersRequested: Object.keys(res.requested).length },
      code: res.requested, // ya normalizado a primitivos: un BigInt o un ciclo del borrador no rompe la serialización (R4-08)
      explanation: 'El estudiante pide valores; todavía no se ejecuta nada. Lo solicitado puede ser hostil o incoherente (fuera de rango, de otro tipo, desconocido): el dominio nunca lo ejecuta tal cual, primero lo sanea y lo hace coherente.',
      limitation: `La capacidad oficial del laboratorio es ${LAB_CAPACITY.official} registros y la experimental ${LAB_CAPACITY.experimental}; el cálculo ocurre en el navegador. ${SIM_LIMIT}`,
    }));

    // 2) Aceptado → efectivo, con estimación previa.
    meta = {
      lab: {
        phase: 'resolved', variant: variantId, requested: j(res.requested), accepted: j(res.accepted), effective: j(res.effective), adjustments: j(res.adjustments), reasons: j(res.reasons), status: res.status,
        estimate: res.cost ? { acceptedMs: res.cost.accepted.ms, effectiveMs: res.cost.effective.ms, warn: res.cost.warn, writes: res.cost.effective.writes } : null, seed, ...limits,
      },
    };
    add(stepOf({
      kind: 'lab-stage', location: 'engine', component: 'resolución',
      input: { requestedParameters: Object.keys(res.requested).length },
      output: { status: res.status, adjustments: j(res.adjustments), reasons: j(res.reasons), estimatedMs: res.cost ? res.cost.effective.ms : null, warn: res.cost ? res.cost.warn : null },
      metrics: { adjustments: res.adjustments.length, estimatedMs: res.cost ? res.cost.effective.ms : null },
      metricReasons: res.cost ? {} : { estimatedMs: 'el experimento se rechazó antes de estimar un plan ejecutable' },
      code: { status: res.status, adjustments: res.adjustments, reasons: res.reasons, estimate: res.cost },
      explanation: res.status === 'rejected'
        ? 'La estimación del costo previo supera el límite declarado: el experimento NO se ejecuta y el motivo queda visible. Reduzca registros, rondas o escritores.'
        : res.cost?.warn
          ? 'Los parámetros se aceptan y se hacen coherentes entre sí (cada ajuste lleva su motivo). La estimación supera el umbral de aviso: se ejecutará, pero el navegador puede tardar.'
          : 'Los parámetros se aceptan (saneados) y luego se hacen coherentes entre sí para el perfil elegido; cada ajuste lleva su motivo. Solo lo efectivo se ejecuta.',
      limitation: `La estimación es un modelo lineal del tiempo de CPU del cálculo (aviso desde ${LAB_WARN_MS} ms, rechazo desde ${LAB_REJECT_MS} ms); no es el tiempo SIMULADO de la consulta. ${SIM_LIMIT}`,
    }));

    // 3) Hipótesis registrada ANTES de ejecutar.
    const hyp = sel.hypothesis;
    if (hyp) {
      analytic = { ...analytic, hypothesis: { metric: hyp.metric, expect: hyp.expect, evaluated: false } };
      add(stepOf({
        kind: 'lab-stage', location: 'engine', component: 'hipótesis',
        input: { metric: hyp.metric, expect: hyp.expect }, output: { registered: true, metric: hyp.metric, expect: hyp.expect },
        metrics: {}, code: hyp,
        explanation: `Se registra la hipótesis antes de ejecutar: «con las optimizaciones, ${HYPOTHESIS_METRIC_LABEL[hyp.metric]} es ${HYPOTHESIS_EXPECT_LABEL[hyp.expect]} que en la misma ejecución sin optimizaciones». Se evaluará con aritmética sobre lo medido.`,
        limitation: 'La referencia es la misma carga y consulta con las cuatro optimizaciones desactivadas; la hipótesis compara una sola métrica y no explica por qué se cumple.',
      }));
    }

    if (exec.status !== 'ok') {
      const reason = exec.status === 'rejected' ? exec.reasons.join('; ') : exec.reason;
      analytic = { ...analytic, lab: { executed: false, outcome: exec.status, reason } };
      add(stepOf({
        kind: 'lab-stage', location: 'engine', component: exec.status === 'rejected' ? 'rechazo' : 'error',
        input: { status: exec.status }, output: { executed: false, reason },
        metrics: {}, code: { executed: false, reason },
        explanation: exec.status === 'rejected' ? 'No se ejecutó ninguna etapa: el rechazo ocurre antes de generar datos, de modo que la interfaz no se bloquea.' : 'El motor devolvió un error controlado: no hay resultado parcial.',
        limitation: 'Un rechazo no es un fallo del motor: es una decisión del estimador para proteger la interfaz.',
      }));
      return { status: 'ok', run: b.build() };
    }

    const m: LabMeasured = exec.measured;
    const p = exec.effective;
    const rows = generateLabRows(p);
    const stages: Record<string, Json> = {};
    const stage = (s: (typeof LAB_STAGES)[number], spec: StageSpec): void => {
      stages[s] = jo(spec.output);
      analytic = { ...analytic, lab: { executed: true, stages: { ...stages } } };
      add(stepOf({ ...spec, kind: 'lab-stage', location: spec.location ?? 'engine', input: { stage: s, ...spec.input } }));
    };
    stage('generation', {
      component: LAB_STAGE_LABEL.generation, input: { records: p.records, distribution: p.distribution, seed: p.seed }, output: { records: rows.length, distribution: p.distribution, seed: p.seed },
      metrics: { recordsGenerated: rows.length }, code: { records: p.records, distribution: p.distribution, seed: p.seed },
      explanation: 'Los registros salen de un generador con semilla: la misma semilla y los mismos parámetros reproducen exactamente los mismos datos (I20). La distribución sesgada concentra filas en una ciudad y un mes.',
      limitation: 'Datos sintéticos de ventas con las columnas del escenario; ningún dato real.',
    });
    stage('physical', {
      location: 'storage', component: LAB_STAGE_LABEL.physical, input: { partitioning: p.partitioning, files: p.files, format: p.format, targetFileBytes: p.targetFileBytes },
      output: { physicalFiles: m.physicalFiles, partitions: m.partitions, smallFiles: m.smallFiles, partitioning: p.partitioning, format: p.profile === 'warehouse' ? 'segmento gestionado' : p.format },
      metrics: { physicalFiles: num(m.physicalFiles), partitions: m.partitions, smallFiles: m.smallFiles }, metricReasons: m.physicalFiles === null ? { physicalFiles: 'no se pudo contar' } : {},
      code: { partitioning: p.partitioning, files: p.files, targetFileBytes: p.targetFileBytes },
      explanation: 'Los archivos se organizan según la partición pedida; los contadores de archivos, particiones y archivos pequeños son los del almacén simulado tras todas las escrituras del experimento.',
      limitation: 'Un archivo pequeño es un umbral del escenario, no un valor universal. Los tamaños son SIMULADOS.',
    });
    stage('metadata', {
      location: 'metadata', component: LAB_STAGE_LABEL.metadata, input: { statistics: p.statistics, profile: p.profile }, output: { statistics: p.statistics, tableFormat: TABLE_FORMAT[p.profile] },
      metrics: {}, code: { statistics: p.statistics, tableFormat: TABLE_FORMAT[p.profile] },
      explanation: 'Se aplica la variante de estadísticas pedida (completas, ausentes, incompletas o desactualizadas) sobre los metadatos o los pies de archivo; el formato de tabla depende del perfil.',
      limitation: 'En el Lake las estadísticas viajan en el pie del archivo; la variante «desactualizadas» solo existe con metadatos de tabla.',
    });
    const planOps = exec.plan.operators;
    stage('planning', {
      component: LAB_STAGE_LABEL.planning, input: { optimizations: j(optimizationsOf(p)) }, output: { operators: [...planOps], optimizations: j(optimizationsOf(p)) },
      metrics: { operators: planOps.length }, code: { operators: planOps, optimizations: optimizationsOf(p) },
      explanation: 'El planificador arma la lista de operadores según el perfil, el formato y las optimizaciones pedidas; el plan no lleva contadores (los contadores salen de la ejecución).',
      limitation: 'Una optimización que el perfil o el formato no admiten se ignora con motivo; no cambia el resultado.',
    });
    stage('execution', {
      component: LAB_STAGE_LABEL.execution, input: { operators: planOps.length },
      output: { filesCandidates: m.filesCandidates, filesOpened: m.filesOpened, bytesSimulated: m.bytesSimulated, rowsReturned: m.rowsReturned, simulatedMs: m.simulatedMs },
      metrics: { filesCandidates: num(m.filesCandidates), filesOpened: num(m.filesOpened), bytesSimulated: num(m.bytesSimulated), rowsReturned: num(m.rowsReturned), simulatedMs: num(m.simulatedMs) },
      metricReasons: m.simulatedMs === null ? { simulatedMs: m.simulatedMsReason ?? 'no disponible' } : {},
      code: { filesOpened: m.filesOpened, bytesSimulated: m.bytesSimulated, simulatedMs: m.simulatedMs },
      explanation: 'La consulta se ejecuta siguiendo el plan: los pasos siguientes son los operadores reales de esa ejecución, con los contadores de la traza. Los bytes y el tiempo son SIMULADOS con los anchos y el modelo de cómputo declarados.',
      limitation: `${SIM_LIMIT} El tiempo SIMULADO no es el tiempo real de cálculo del navegador.`,
    });
    // Pasos reales del plan ejecutado (los mismos que en el capítulo 9).
    const query = labQuery(p, rows);
    const label = 'consulta del laboratorio';
    for (const spec of querySteps({ queryId: 'q1', query, result: exec.result, label })) add(spec);
    stage('oracle', {
      component: LAB_STAGE_LABEL.oracle, input: { writes: m.commits + m.aborts }, output: { verdict: m.verdict, reason: m.verdictReason },
      metrics: {}, code: { verdict: m.verdict, reason: m.verdictReason },
      explanation: 'El oráculo reconstruye las filas lógicas desde los registros generados y los cambios confirmados, sin usar archivos, estadísticas ni el planificador, y compara con el resultado del motor.',
      limitation: 'El oráculo no valida permisos, costos ni rendimiento. Solo los cambios confirmados cuentan: una escritura abortada no entra en el estado lógico esperado.',
    });
    const verdict: Verdict = m.verdict === 'equivalent' ? { kind: 'equivalent' } : m.verdict === 'divergent' ? { kind: 'divergent', architecture: p.profile, reason: m.verdictReason ?? 'sin motivo', keys: [] } : { kind: 'not-evaluable', reason: m.verdictReason ?? 'sin motivo' };
    add(verdictStep({ queryId: 'q1', label, verdict, query }));
    counters = { ...counters, commits: m.commits, aborts: m.aborts, conflicts: m.conflicts };
    stage('transactions', {
      component: LAB_STAGE_LABEL.transactions, input: { versions: p.versions, concurrentWriters: p.concurrentWriters, writeStrategy: p.writeStrategy },
      output: { commits: m.commits, aborts: m.aborts, conflicts: m.conflicts, writeStrategy: p.writeStrategy },
      metrics: { commits: m.commits, aborts: m.aborts, conflicts: m.conflicts }, code: { writeStrategy: p.writeStrategy, versions: p.versions, concurrentWriters: p.concurrentWriters },
      explanation: 'Cada ronda de escritura prepara archivos candidatos y publica con compare-and-swap; con varios escritores sobre la misma base solo uno publica y los demás abortan por conflicto (política abort).',
      limitation: 'El Lake sin formato de tabla no tiene commits ni conflictos detectables: sus escrituras añaden lotes visibles al listar.',
    });
    stage('compaction', {
      component: LAB_STAGE_LABEL.compaction, input: { compaction: p.compaction, targetFileBytes: p.targetFileBytes }, output: { enabled: p.compaction, physicalFiles: m.physicalFiles, smallFiles: m.smallFiles },
      metrics: { smallFiles: m.smallFiles }, code: { compaction: p.compaction, targetFileBytes: p.targetFileBytes },
      explanation: p.compaction ? 'La compactación reescribe archivos pequeños en archivos de tamaño objetivo como una versión nueva; el conjunto lógico no cambia.' : 'La compactación no se pidió (o el perfil no la admite): los archivos pequeños quedan como están.',
      limitation: 'La compactación tiene costo de escritura y puede empeorar el descarte por estadísticas si mezcla rangos.',
    });
    stage('versioning', {
      location: 'metadata', component: LAB_STAGE_LABEL.versioning, input: { retentionKeepLast: p.retentionKeepLast, versions: p.versions },
      output: { versionsRetained: m.versionsRetained, timeTravelV1: m.timeTravelV1, retentionKeepLast: p.retentionKeepLast },
      metrics: { versionsRetained: num(m.versionsRetained) }, metricReasons: m.versionsRetained === null ? { versionsRetained: 'el perfil no versiona' } : {},
      code: { retentionKeepLast: p.retentionKeepLast, timeTravelV1: m.timeTravelV1 },
      explanation: 'La retención expira versiones antiguas; la consulta a la primera versión solo es posible mientras siga retenida. Sin retención se conservan todas.',
      limitation: 'Time travel no es una copia de seguridad.',
    });
    analytic = { ...analytic, lab: { executed: true, stages: { ...stages }, measured: j(m) } };
    add(stepOf({
      kind: 'cost', location: 'compute', component: 'costo ilustrativo',
      input: { computeUnits: p.computeUnits, storagePricePct: p.storagePricePct, readPricePct: p.readPricePct, computePricePct: p.computePricePct },
      output: { totalCostMilli: m.totalCostMilli, lines: j(m.costLines), reason: m.costReason },
      metrics: { totalCostMilli: num(m.totalCostMilli) }, metricReasons: m.totalCostMilli === null ? { totalCostMilli: m.costReason ?? 'no disponible' } : {},
      code: { lines: m.costLines, totalCostMilli: m.totalCostMilli },
      explanation: 'El costo es la suma de precio × cantidad por concepto (almacenado, leído, escrito, archivos abiertos, cómputo, metadatos…), con la misma fórmula para todos los perfiles y los porcentajes de precio pedidos.',
      limitation: 'Unidades de costo ILUSTRATIVAS en milli-uc: no son precios de ningún proveedor.',
    }));

    // Evaluación de la hipótesis contra la referencia sin optimizaciones.
    if (hyp) {
      const estimate = res.cost?.effective.ms ?? 0;
      let outcome: { holds: boolean | null; text: string; baseline: number | null; value: number | null };
      if (estimate > LAB_WARN_MS) {
        outcome = { holds: null, text: `no evaluable: la ejecución de referencia costaría otros ${estimate} ms estimados de CPU, por encima del aviso de ${LAB_WARN_MS} ms`, baseline: null, value: null };
      } else {
        const baseExec = labExecute(unoptimized(p as unknown as Record<string, unknown>));
        if (baseExec.status !== 'ok') outcome = { holds: null, text: `no evaluable: la ejecución de referencia no se pudo completar (${baseExec.status})`, baseline: null, value: null };
        else {
          const o = evaluateHypothesis(hyp, baseExec.measured, m);
          outcome = { holds: o.holds, text: o.text, baseline: num(baseExec.measured[hyp.metric]), value: num(m[hyp.metric]) };
        }
      }
      analytic = { ...analytic, hypothesis: { metric: hyp.metric, expect: hyp.expect, evaluated: true, holds: outcome.holds, text: outcome.text, baseline: outcome.baseline, value: outcome.value } };
      add(stepOf({
        kind: 'lab-stage', location: 'engine', component: 'evaluación de la hipótesis',
        input: { metric: hyp.metric, expect: hyp.expect }, output: { holds: outcome.holds, text: outcome.text, baseline: outcome.baseline, value: outcome.value },
        metrics: { baseline: outcome.baseline, value: outcome.value }, metricReasons: outcome.holds === null ? { baseline: outcome.text, value: outcome.text } : {},
        code: { hypothesis: hyp, outcome },
        explanation: outcome.holds === null ? 'La hipótesis no es evaluable con lo medido: falta un valor en alguna de las dos ejecuciones.' : `La hipótesis se evalúa con aritmética sobre dos ejecuciones reales (con y sin optimizaciones): ${outcome.holds ? 'se confirma' : 'se refuta'}.`,
        limitation: 'Confirmar una hipótesis para estos datos sintéticos no la generaliza a otros volúmenes ni a otros perfiles.',
      }));
    }
    return { status: 'ok', run: b.build() };
  });
}

/* ───────────── Incidentes ───────────── */

const INCIDENT_LIMIT = 'La activación y la recuperación son configuraciones del motor simulado; el incidente es una simulación, no la reproducción de una falla de un producto.';

export function buildIncidentRun(id: number, variantId: string = incidentVariantId(id)): RunResult {
  return guard(() => {
    const def = INCIDENTS.find((i) => i.id === id);
    if (!def) return { status: 'rejected', reason: `incidente desconocido (${String(id)})` };
    const exec: IncidentExecution = runIncident(id);
    const b = createRunBuilder({ scenarioId: 'E16-incident', profile: 'lakehouse', seed: DEFAULT_SEED, params: { variantId, incidentId: id, key: def.key } });
    let meta: Record<string, Json> = {};
    let analytic: Record<string, Json> = {};
    const counters: Record<string, Json> = { commits: 0, aborts: 0 };
    const add = (spec: StepSpec): void => { b.add(spec, { metadata: meta, analytic, counters }); };
    const head = { id: def.id, key: def.key, title: def.title, preconditions: def.preconditions, cause: def.cause };
    const mk = (component: string, input: Record<string, unknown>, output: Record<string, unknown>, metrics: Record<string, number | null>, code: unknown, explanation: string, limitation = INCIDENT_LIMIT): StepSpec =>
      stepOf({ kind: 'incident', location: 'engine', component, input: { incident: def.id, ...input }, output, metrics, code, explanation, limitation });
    meta = { incident: j(head) };
    add(mk('preparación', { key: def.key }, { title: def.title, preconditions: def.preconditions, cause: def.cause }, {}, head,
      'Se presenta el incidente: sus precondiciones (lo que debe cumplirse para que ocurra) y su causa. Todavía no se ha activado nada.'));
    if (exec.status !== 'ok') {
      analytic = { incident: { executed: false, reason: exec.reason } };
      add(mk('error', {}, { executed: false, reason: exec.reason }, {}, { reason: exec.reason }, 'El motor devolvió un error controlado al ejecutar el incidente: no hay evidencia que mostrar.'));
      return { status: 'ok', run: b.build() };
    }
    meta = { incident: j({ ...head, activation: def.activation }) };
    add(mk('activación', { configuration: j(def.activation.config) }, { summary: def.activation.summary, config: j(def.activation.config) }, {}, def.activation,
      'La activación es una configuración concreta del motor que provoca el incidente: se ejecuta de verdad sobre las APIs de almacenamiento, tabla y consulta.'));
    const numeric = (e: Readonly<Record<string, number | string | boolean | null>>): Record<string, number | null> => Object.fromEntries(Object.entries(e).filter(([, v]) => typeof v === 'number')) as Record<string, number | null>;
    analytic = { incident: { executed: true, activation: { evidence: j(exec.activation), checks: j(exec.activationChecks) } } };
    add(mk('evidencia', {}, { evidence: j(exec.activation), checks: j(exec.activationChecks), allHold: exec.activationChecks.every((c) => c.holds) }, numeric(exec.activation), exec.activation,
      'La evidencia son contadores y estados OBSERVADOS en el motor tras activar el incidente; cada afirmación declarada (lo que debía observarse) se comprueba contra el valor observado.'));
    meta = { incident: j({ ...head, activation: def.activation, impact: def.impact, outcome: def.outcome }) };
    add(mk('impacto', {}, { impact: def.impact, outcome: def.outcome }, {}, { impact: def.impact, outcome: def.outcome },
      'El impacto es lo que sufre quien consulta o escribe; el resultado sin intervención es lo que ocurre si nadie hace nada.'));
    meta = { incident: j({ ...head, activation: def.activation, impact: def.impact, outcome: def.outcome, recovery: def.recovery }) };
    add(mk('recuperación', { configuration: j(def.recovery.config) }, { summary: def.recovery.summary, config: j(def.recovery.config) }, {}, def.recovery,
      'La recuperación es otra configuración o acción del motor; se ejecuta y se observa, no se da por hecha.'));
    analytic = {
      incident: {
        executed: true, activation: { evidence: j(exec.activation), checks: j(exec.activationChecks) },
        recovery: { evidence: j(exec.recovery), checks: j(exec.recoveryChecks), observedOutcome: exec.observedOutcome, declaredOutcome: exec.declaredOutcome, consistent: exec.consistent, limits: def.limits },
      },
    };
    add(mk('resultado de la recuperación', {}, { evidence: j(exec.recovery), checks: j(exec.recoveryChecks), observedOutcome: exec.observedOutcome, declaredOutcome: exec.declaredOutcome, consistent: exec.consistent }, numeric(exec.recovery), exec.recovery,
      exec.observedOutcome === 'converges' ? 'La recuperación converge: tras actuar, el sistema vuelve a un estado correcto verificable contra el oráculo o los contadores.'
        : exec.observedOutcome === 'unavailable' ? 'El resultado sigue «no disponible» con su motivo: ninguna acción dentro del sistema devuelve lo que ya no existe, y no se sustituye por cero ni por el estado vigente.'
          : 'La recuperación requiere una acción externa al sistema: dentro de él no hay copia desde la que restaurar; el sistema lo informa en lugar de simular una solución.',
      def.limits));
    return { status: 'ok', run: b.build() };
  });
}

/* ───────────── Registro ───────────── */

// R4-01: leer `opts` puede lanzar (getter o Proxy hostil); el constructor nunca lanza, devuelve `rejected`.
function labBuilder(opts: ScenarioOptions): RunResult {
  return guard(() => {
    const p = prepare(opts, E16_LAB_VARIANTS);
    if (typeof p === 'string') return { status: 'rejected', reason: p };
    return buildLabRun(defaultsOf(p.variant), p.variant);
  });
}
function incidentBuilder(opts: ScenarioOptions): RunResult {
  return guard(() => {
    const p = prepare(opts, E16_INCIDENT_VARIANTS);
    if (typeof p === 'string') return { status: 'rejected', reason: p };
    return buildIncidentRun(Number(p.variant.slice('incidente-'.length)), p.variant);
  });
}

export const E_BUILDERS_16: EBuilders = { 'E16-lab': labBuilder, 'E16-incident': incidentBuilder };
