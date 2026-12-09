/**
 * `E14-cost` (capítulo 14): rendimiento y costos. Todo sale del motor real: la demanda por consulta son los contadores de ejecución de la consulta
 * S2 en cada perfil (`profileDemand`), la cola es `simulateQueue` (`domain/compute.ts`) y los costos son `evaluateWorkload` (`domain/cost.ts`, una
 * sola fórmula para los tres perfiles). Ninguna cifra se escribe a mano; las decisiones del escenario (clientes de la ráfaga, supuesto que se altera)
 * son entradas declaradas, no resultados. Unidades de costo ILUSTRATIVAS en milli-uc enteras; tiempos en milisegundos SIMULADOS.
 *
 * Variantes (todas con el perfil conductor `lakehouse`; el capítulo compara los tres):
 *  - `separacion-computo`: la misma ráfaga contra 1, 2 y 4 unidades (cola FIFO, plazas, rechazo por sobrecarga), el escalado fuera de 1/2/4 y dos
 *    motores (Lake y Lakehouse) sobre el mismo almacenamiento.
 *  - `cargas-de-trabajo`: parámetros de costo y las cinco cargas normativas con su ganador, que emerge de la fórmula.
 *  - `sensibilidad-supuesto`: las cinco cargas con los supuestos por defecto, un supuesto declarado cambia (`withPrice`) y se evalúan de nuevo.
 */
import type { ProfileId } from '../domain/contract';
import { burst, DEFAULT_COMPUTE, scaleTo, simulateQueue, type ComputeConfig, type QueueReport } from '../domain/compute';
import {
  COST_FORMULA, COST_PARAMS, DEFAULT_COST_MODEL, evaluateWorkload, profileDemand, PROFILE_COMPUTE, withPrice,
  type CostModel, type CostParamId, type Workload, type WorkloadEvaluation,
} from '../domain/cost';
import { createRunBuilder, toJson, type Json, type JsonObject, type RunBuilder } from '../domain/run';
import { WORKLOADS } from '../domain/workloads';
import { prepare, stepOf } from './scenarios-d-a-kit';
import type { EBuilders } from './scenarios-e';
import type { RunResult, ScenarioOptions } from './scenarios-run';
import { guard } from './scenarios-run';

export const E14_VARIANTS = { 'separacion-computo': 'lakehouse', 'cargas-de-trabajo': 'lakehouse', 'sensibilidad-supuesto': 'lakehouse' } as const;
export type E14Variant = keyof typeof E14_VARIANTS;

/** Decisiones del escenario (entradas, no resultados). */
export const E14_BURST_CLIENTS = 40;
export const E14_QUEUE_LIMIT = DEFAULT_COMPUTE.queueLimit as number;
export const E14_UNIT_STEPS = [1, 2, 4] as const;
export const E14_SCALE_REQUEST = 8;
/** Supuesto que se altera en la variante de sensibilidad: el motor integrado deja de amortizar la apertura de segmentos (precio por segmento abierto en el Warehouse). */
export const E14_ASSUMPTION: { readonly id: CostParamId; readonly profile: ProfileId; readonly value: number } = { id: 'filesOpened', profile: 'warehouse', value: 2 };

const LIMIT_COST = 'Los costos son ILUSTRATIVOS (milli-uc enteras, milésimas de unidad de costo): no son precios de ningún proveedor ni de ningún producto, y los supuestos de cada perfil son decisiones del módulo. Los tiempos son SIMULADOS.';
const LIMIT_QUEUE = 'La cola es un modelo educativo: cada consulta usa el ancho de banda de una unidad y escalar solo añade plazas de ejecución; no se afirma escalabilidad ilimitada (solo 1, 2 o 4 unidades). Los tiempos son SIMULADOS, no medidos.';

/* ───────────── Forma publicada en `metadata` (la lee `state/models-e-cost.ts`) ───────────── */

const nullable = (n: number | null): Json => n;

export function queueJson(r: QueueReport, profile: ProfileId): JsonObject {
  return {
    profile, units: r.config.units, slots: r.slots, queueLimit: r.config.queueLimit, completed: r.completed, rejected: r.rejected, maxQueueDepth: r.maxQueueDepth,
    maxWaitMs: nullable(r.maxWaitMs), maxResponseMs: nullable(r.maxResponseMs), makespanMs: nullable(r.makespanMs), overloaded: r.overloaded, overloadReason: r.overloadReason,
    config: { fixedMs: r.config.fixedMs, openMs: r.config.openMs, bandwidthBytesPerMs: r.config.bandwidthBytesPerMs, slotsPerUnit: r.config.slotsPerUnit },
    outcomes: r.outcomes.map((o) => [o.id, o.status, o.startMs, o.finishMs, o.waitMs, o.serviceMs, o.responseMs, o.queueDepthOnArrival, o.reason] as Json),
  };
}

const requirementsOf = (w: Workload): JsonObject => ({
  id: w.id, title: w.title, description: w.description, budgetMilli: w.budgetMilli,
  components: w.components.map((c) => ({
    id: c.id, label: c.label, storedKB: c.storedKB, writtenKB: c.writtenKB, queries: c.queries, queryClass: c.queryClass, peakClients: c.peakClients, sloMs: c.sloMs,
    needs: [c.needsUnstructured ? 'no estructurados' : null, c.needsUpdates ? 'actualizaciones' : null, c.needsTimeTravel ? 'time travel' : null, c.needsMultiEngine ? 'varios motores' : null].filter((x): x is string => x !== null),
  })),
  flows: w.flows.map((f) => ({ from: f.from, to: f.to, kb: f.kb })),
});

export function evaluationJson(w: Workload, ev: WorkloadEvaluation): JsonObject {
  return {
    ...requirementsOf(w), winner: ev.winner, reason: ev.reason,
    options: ev.options.map((o) => ({
      option: o.option, feasible: o.feasible, blockers: [...o.blockers], assignment: { ...o.assignment }, totalMilli: nullable(o.totalMilli), totalReason: o.totalReason, transferMilli: nullable(o.transferMilli), overBudget: o.overBudget,
      components: o.components.map((c) => ({
        id: c.componentId, profile: c.profile, feasible: c.feasible, units: nullable(c.units), worstResponseMs: nullable(c.worstResponseMs), totalMilli: nullable(c.totalMilli),
        lines: c.lines.map((l) => ({ id: l.id, quantity: l.quantity, priceMilli: l.priceMilli, milli: l.milli })),
      })),
    })),
  };
}

const evalAll = (model: CostModel): readonly { readonly w: Workload; readonly ev: WorkloadEvaluation }[] => WORKLOADS.map((w) => ({ w, ev: evaluateWorkload(w, model) }));
const winnerTotal = (ev: WorkloadEvaluation): number | null => ev.options.find((o) => o.option === ev.winner)?.totalMilli ?? null;
const summaryRow = (w: Workload, ev: WorkloadEvaluation): JsonObject => ({
  workloadId: w.id, title: w.title, winner: ev.winner, winnerTotalMilli: nullable(winnerTotal(ev)),
  totals: Object.fromEntries(ev.options.map((o) => [o.option, { totalMilli: nullable(o.totalMilli), feasible: o.feasible }])),
});

const paramsJson = (): JsonObject => ({
  formula: COST_FORMULA,
  params: COST_PARAMS.map((p) => ({ id: p.id, label: p.label, unit: p.unit, scope: p.scope, assumption: p.assumption, formula: p.formula, values: { ...p.values } })),
});

/* ───────────── Pasos ───────────── */

function addStep(b: RunBuilder, spec: Parameters<typeof stepOf>[0], patch: Record<string, Json>): void {
  b.add(stepOf(spec), { metadata: { ...b.current().metadata, ...patch } });
}

const engineConfig = (profile: ProfileId, units: 1 | 2 | 4): ComputeConfig => ({ ...PROFILE_COMPUTE[profile], units, queueLimit: E14_QUEUE_LIMIT });

function buildSeparation(b: RunBuilder): void {
  const profile: ProfileId = 'lakehouse';
  const demand = profileDemand(profile, 'selective');
  const queries = burst(E14_BURST_CLIENTS, demand);
  const one = simulateQueue([queries[0]], engineConfig(profile, 1));
  const single = one.outcomes[0]?.serviceMs ?? null;
  addStep(b, {
    kind: 'compute', location: 'engine', component: 'DemandProbe',
    input: { query: 'Q-S2 (ventas ≥ 100000 en 2026-12 por ciudad)', profile, optimizations: 'todas' },
    output: { filesOpened: demand.filesOpened, bytesSimulated: demand.bytesSimulated, metadataOps: demand.metadataOps, serviceMs: single, clients: E14_BURST_CLIENTS, queueLimit: E14_QUEUE_LIMIT },
    metadataUsed: ['manifiesto de tabla', 'estadísticas por archivo'],
    metrics: { filesOpened: demand.filesOpened, bytesSimulated: demand.bytesSimulated, serviceMs: single }, metricReasons: single === null ? { serviceMs: 'la demanda no es válida' } : {},
    code: { demand, computeProfile: PROFILE_COMPUTE[profile], burst: { clients: E14_BURST_CLIENTS, arrivalMs: 0 } },
    explanation: 'La demanda de cada consulta es la que midió el motor al ejecutar la consulta representativa con todas las optimizaciones: archivos abiertos y bytes simulados. El tiempo de servicio de una consulta aislada es costo fijo + archivos × apertura + bytes ÷ ancho de banda de UNA unidad.',
    limitation: LIMIT_QUEUE,
  }, { burst: { clients: E14_BURST_CLIENTS, queueLimit: E14_QUEUE_LIMIT, demand: { filesOpened: demand.filesOpened, bytesSimulated: demand.bytesSimulated, serviceMs: nullable(single) }, units: {} } });

  for (const units of E14_UNIT_STEPS) {
    const report = simulateQueue(queries, engineConfig(profile, units));
    const cur = (b.current().metadata['burst'] ?? {}) as JsonObject;
    const prevUnits = (cur['units'] ?? {}) as JsonObject;
    addStep(b, {
      kind: 'compute', location: 'compute', component: 'QueueSimulator',
      input: { clients: E14_BURST_CLIENTS, units, slotsPerUnit: report.config.slotsPerUnit, queueLimit: E14_QUEUE_LIMIT },
      output: { slots: report.slots, completed: report.completed, rejected: report.rejected, maxQueueDepth: report.maxQueueDepth, maxWaitMs: report.maxWaitMs, maxResponseMs: report.maxResponseMs, makespanMs: report.makespanMs, overloaded: report.overloaded, overloadReason: report.overloadReason },
      metadataUsed: [],
      metrics: { slots: report.slots, completed: report.completed, rejected: report.rejected, maxWaitMs: report.maxWaitMs, maxResponseMs: report.maxResponseMs },
      metricReasons: report.maxResponseMs === null ? { maxWaitMs: 'ninguna consulta se completó', maxResponseMs: 'ninguna consulta se completó' } : {},
      code: { config: report.config, slots: report.slots, completed: report.completed, rejected: report.rejected, maxQueueDepth: report.maxQueueDepth, maxWaitMs: report.maxWaitMs, maxResponseMs: report.maxResponseMs },
      explanation: `La ráfaga llega a la vez y se atiende por orden de llegada (FIFO) en ${report.slots} plaza(s) de ejecución (${units} unidad(es)). Escalar añade plazas, no acelera una consulta individual: la espera baja porque hay más consultas en paralelo. Con la cola llena una consulta nueva se rechaza con su motivo.`,
      limitation: LIMIT_QUEUE,
    }, { burst: { ...cur, units: { ...prevUnits, [String(units)]: queueJson(report, profile) } } });
  }

  const scale = scaleTo(engineConfig(profile, 1), E14_SCALE_REQUEST);
  addStep(b, {
    kind: 'compute', location: 'compute', component: 'ManualScaling',
    input: { requestedUnits: E14_SCALE_REQUEST, allowed: [...E14_UNIT_STEPS] },
    output: { accepted: scale.ok, reason: scale.ok ? null : scale.reason },
    metadataUsed: [], metrics: { requestedUnits: E14_SCALE_REQUEST }, code: { requestedUnits: E14_SCALE_REQUEST, result: scale.ok ? { ok: true } : scale },
    explanation: 'El escalado es manual y acotado a 1, 2 o 4 unidades: una petición fuera de ese conjunto se rechaza con motivo. El módulo no afirma que añadir cómputo escale sin límite.',
    limitation: LIMIT_QUEUE,
  }, { scaling: { requested: E14_SCALE_REQUEST, accepted: scale.ok, reason: scale.ok ? null : scale.reason } });

  // Varios motores leyendo el mismo almacenamiento: Lake y Lakehouse (cada uno con su propia configuración de cómputo).
  const engines: Json[] = [];
  for (const p of ['lakehouse', 'lake'] as const) {
    const d = profileDemand(p, 'selective');
    const r = simulateQueue(burst(E14_BURST_CLIENTS, d), engineConfig(p, 1));
    engines.push({ ...queueJson(r, p), demand: { filesOpened: d.filesOpened, bytesSimulated: d.bytesSimulated } });
  }
  const summary = (engines as JsonObject[]).map((e) => ({ profile: e['profile'], slots: e['slots'], completed: e['completed'], rejected: e['rejected'], maxWaitMs: e['maxWaitMs'], maxResponseMs: e['maxResponseMs'] }));
  addStep(b, {
    kind: 'compute', location: 'compute', component: 'SharedStorageEngines',
    input: { storage: 'misma carpeta de objetos Parquet', engines: ['lakehouse', 'lake'], clients: E14_BURST_CLIENTS, units: 1 },
    output: { engines: summary },
    metadataUsed: ['manifiesto de tabla (Lakehouse)', 'listado de la carpeta (Lake)'],
    metrics: { enginesCompared: engines.length }, code: { engines: summary },
    explanation: 'Dos motores independientes pueden leer el mismo almacenamiento: cada uno trae su propia configuración de cómputo (plazas, costo fijo, apertura, ancho de banda) y su propia demanda por consulta. El almacenamiento no cambia; cambia quién lo lee y cuánto cuesta en tiempo.',
    limitation: `${LIMIT_QUEUE} Los parámetros de cada motor son supuestos declarados del módulo, no mediciones de ningún producto.`,
  }, { engines });
}

function buildLoads(b: RunBuilder): void {
  addStep(b, {
    kind: 'cost', location: 'engine', component: 'CostModel',
    input: { unit: 'milli-uc (milésimas de unidad de costo ilustrativa)', parameters: COST_PARAMS.length },
    output: { formula: COST_FORMULA, parameters: COST_PARAMS.length },
    metadataUsed: [], metrics: { parameters: COST_PARAMS.length }, code: paramsJson(),
    explanation: 'Una sola fórmula para los tres perfiles: la suma de precio × cantidad por cada parámetro. Los precios difieren por perfil solo donde el supuesto declarado de cada parámetro lo justifica; las cantidades salen del motor (contadores de ejecución) y de la simulación de cola.',
    limitation: LIMIT_COST,
  }, { costParams: paramsJson() });
  for (const { w, ev } of evalAll(DEFAULT_COST_MODEL)) {
    const cur = ((b.current().metadata['loads'] ?? {}) as JsonObject);
    const feasible = ev.options.filter((o) => o.feasible).length;
    addStep(b, {
      kind: 'cost', location: 'engine', component: 'WorkloadEvaluator',
      input: { workload: w.id, components: w.components.length, options: ev.options.length, budgetMilli: w.budgetMilli },
      output: { workload: w.id, optionsEvaluated: ev.options.length, feasibleOptions: feasible, reason: ev.reason },
      metadataUsed: [],
      metrics: { optionsEvaluated: ev.options.length, feasibleOptions: feasible, winnerTotalMilli: winnerTotal(ev) }, metricReasons: winnerTotal(ev) === null ? { winnerTotalMilli: 'ninguna opción cumple las restricciones' } : {},
      code: evaluationJson(w, ev),
      explanation: `Se evalúa la carga ${w.id} en cada perfil (toda la carga en uno) y, si hay componentes con necesidades distintas, en una combinación híbrida. Cada opción debe cumplir las necesidades de la carga, el objetivo de latencia (con la menor cantidad de unidades que lo logra) y el presupuesto; entre las factibles gana la de menor costo.`,
      limitation: LIMIT_COST,
    }, { loads: { ...cur, [w.id]: evaluationJson(w, ev) } });
  }
}

function buildSensitivity(b: RunBuilder): void {
  const base = evalAll(DEFAULT_COST_MODEL);
  addStep(b, {
    kind: 'cost', location: 'engine', component: 'WorkloadEvaluator',
    input: { model: 'supuestos por defecto', workloads: WORKLOADS.length },
    output: { rows: base.map(({ w, ev }) => summaryRow(w, ev)) },
    metadataUsed: [], metrics: { workloads: WORKLOADS.length }, code: { model: 'DEFAULT_COST_MODEL', rows: base.map(({ w, ev }) => summaryRow(w, ev)) },
    explanation: 'Se evalúan las cinco cargas normativas con los supuestos por defecto: el ganador de cada una emerge de la fórmula única.',
    limitation: LIMIT_COST,
  }, { sensitivityBefore: base.map(({ w, ev }) => summaryRow(w, ev)) });

  const a = E14_ASSUMPTION;
  const before = DEFAULT_COST_MODEL.prices[a.id][a.profile];
  const model = withPrice(DEFAULT_COST_MODEL, a.id, a.profile, a.value);
  const label = COST_PARAMS.find((p) => p.id === a.id)?.label ?? a.id;
  addStep(b, {
    kind: 'cost', location: 'engine', component: 'AssumptionChange',
    input: { parameter: a.id, profile: a.profile, from: before, to: a.value },
    output: { parameter: a.id, label, profile: a.profile, from: before, to: a.value },
    metadataUsed: [], metrics: { priceBefore: before, priceAfter: a.value },
    code: { call: `withPrice(modelo, '${a.id}', '${a.profile}', ${a.value})`, assumption: COST_PARAMS.find((p) => p.id === a.id)?.assumption ?? '' },
    explanation: 'Se cambia UN supuesto declarado (el precio de un parámetro en un perfil) y nada más: la fórmula, las cargas y los demás precios no se tocan.',
    limitation: LIMIT_COST,
  }, { assumption: { parameter: a.id, label, profile: a.profile, from: before, to: a.value, text: COST_PARAMS.find((p) => p.id === a.id)?.assumption ?? '' } });

  const after = evalAll(model);
  const flips = after.filter(({ ev }, i) => ev.winner !== (base[i] as { ev: WorkloadEvaluation }).ev.winner).map(({ w }) => w.id);
  addStep(b, {
    kind: 'cost', location: 'engine', component: 'WorkloadEvaluator',
    input: { model: 'supuesto alterado', parameter: a.id, profile: a.profile, workloads: WORKLOADS.length },
    output: { rows: after.map(({ w, ev }) => summaryRow(w, ev)), changedWinners: flips },
    metadataUsed: [], metrics: { workloads: WORKLOADS.length, changedWinners: flips.length }, code: { model: `withPrice(modelo, '${a.id}', '${a.profile}', ${a.value})`, rows: after.map(({ w, ev }) => summaryRow(w, ev)), changedWinners: flips },
    explanation: 'Se vuelven a evaluar las mismas cinco cargas con la fórmula única y el supuesto alterado. Si el ganador de alguna carga cambia, la decisión dependía de ese supuesto.',
    limitation: LIMIT_COST,
  }, { sensitivityAfter: after.map(({ w, ev }) => summaryRow(w, ev)), sensitivityDetail: Object.fromEntries(after.map(({ w, ev }) => [w.id, evaluationJson(w, ev)])), changedWinners: flips });
}

export function buildE14(opts: ScenarioOptions): RunResult {
  return guard(() => {
    const p = prepare(opts, E14_VARIANTS);
    if (typeof p === 'string') return { status: 'rejected', reason: p };
    const variant = p.variant as E14Variant;
    const b = createRunBuilder({ scenarioId: 'E14-cost', profile: 'lakehouse', seed: p.seed, params: toJson({ variantId: variant }), keyframeEvery: opts.keyframeEvery });
    if (variant === 'separacion-computo') buildSeparation(b);
    else if (variant === 'cargas-de-trabajo') buildLoads(b);
    else buildSensitivity(b);
    return { status: 'ok', run: b.build() };
  });
}

export const E_BUILDERS_14: EBuilders = { 'E14-cost': buildE14 };
