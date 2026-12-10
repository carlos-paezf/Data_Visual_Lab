/**
 * Ejecuciones del motor por escenario, con lo que la interfaz necesita derivar UNA vez de cada una: guion de pasos, estados de la
 * reproducción, el instante (`seq`) en que cada operación aparece y la disposición del grafo de tablas. Todo es función pura del
 * escenario; las consultas de linaje se memorizan por (escenario, consulta, rol) y salen ya redactadas por el dominio.
 */
import {
  DATASET_KIND_OF, getGraphIndex, layoutLayers, queryLineage, replayAll, runPipeline, scenarioConfig, buildSteps, SCENARIO_IDS,
  INCIDENT4_CONFLICTING, INCIDENT4_JOIN_DUPLICATION, INCIDENT4_RECOVERED, incidentById,
  type DatasetKind, type LineageEdge, type LineageQuery, type LineageResult, type PipelineConfig, type PipelineRun, type ReplayState, type Change, type ImpactResult, type ResultOf, type Role, type Step,
} from '../domain';

/**
 * Incidentes del catálogo del dominio que el módulo sabe reproducir: la clave nombra los ids que se activan, EN ORDEN, sobre S0
 * (cada activación usa como sonda la ejecución resultante de las anteriores, como `runIncidentCombo`). Ninguna clave combina
 * incidentes incompatibles (`comboProblem`; lo comprueba `tests/dl-c-content`).
 */
export const INCIDENT_RUNS = {
  INC1: [1], INC2: [2], INC3: [3], INC4: [4], INC5: [5], INC6: [6], INC7: [7], INC8: [8], INC9: [9], INC10: [10], INC11: [11], INC12: [12],
  'INC1+4': [1, 4], 'INC5+9': [5, 9],
} as const satisfies Readonly<Record<string, readonly number[]>>;
export type IncidentRunKey = keyof typeof INCIDENT_RUNS;

/**
 * Ejecuciones que el módulo sabe construir: los escenarios S0 y E1–E8, las tres configuraciones del incidente 4 (dimensión de CRM con la clave C01
 * repetida: I4 inflada por el join, I4R recuperada con dimensionDedupe, I4C contradictoria), `RG` (Gold proyecta el atributo restringido,
 * incidente 10) y los incidentes de `INCIDENT_RUNS`.
 */
export const TRACE_KEYS = [...SCENARIO_IDS, 'I4', 'I4R', 'I4C', 'RG', ...(Object.keys(INCIDENT_RUNS) as IncidentRunKey[])] as const;
export type TraceKey = (typeof TRACE_KEYS)[number];
export const TRACE_TITLES: Readonly<Record<'I4' | 'I4R' | 'I4C' | 'RG' | IncidentRunKey, string>> = {
  I4: 'Incidente 4 · C01 repetido en CRM', I4R: 'Incidente 4 · recuperación con dimensionDedupe', I4C: 'Incidente 4 · fila repetida contradictoria',
  RG: 'Incidente 10 · Gold proyecta el atributo restringido',
  INC1: 'Incidente 1 · dependencia ausente del catálogo', INC2: 'Incidente 2 · linaje desactualizado',
  INC6: 'Incidente 6 · pérdida de evidencia', INC7: 'Incidente 7 · fuente retirada', INC8: 'Incidente 8 · dependencia cíclica', INC9: 'Incidente 9 · duplicado contradictorio', INC10: 'Incidente 10 · propagación de un atributo restringido',
  'INC1+4': 'Incidentes 1 y 4', 'INC5+9': 'Incidentes 5 y 9', INC3: 'Incidente 3 · reprocesamiento con T002 = 65 000', INC12: 'Incidente 12 · deriva de esquema con inferencia', INC4: 'Incidente 4 · duplicación por join', INC5: 'Incidente 5 · error propagado desde el origen', INC11: 'Incidente 11 · dependencia oculta',
};

/** Configuración de un incidente (o de varios) activado sobre S0. Nunca lanza para las claves de `INCIDENT_RUNS`. */
function incidentConfig(ids: readonly number[]): PipelineConfig {
  let config = scenarioConfig('S0');
  for (const id of ids) {
    const probe = runPipeline(config);
    const def = incidentById(id);
    if (probe.status !== 'ok' || !def) throw new Error(`el incidente ${id} no se pudo activar`);
    config = def.activation.apply(config, probe.run);
  }
  return config;
}
const isIncidentKey = (k: string): k is IncidentRunKey => Object.hasOwn(INCIDENT_RUNS, k);
const configOf = (key: TraceKey): PipelineConfig => {
  if (key === 'I4') return INCIDENT4_JOIN_DUPLICATION;
  if (key === 'I4R') return INCIDENT4_RECOVERED;
  if (key === 'I4C') return INCIDENT4_CONFLICTING;
  if (key === 'RG') { const s0 = scenarioConfig('S0'); return { ...s0, options: { ...s0.options, restrictedToGold: true } }; }
  if (isIncidentKey(key)) return incidentConfig(INCIDENT_RUNS[key]);
  return scenarioConfig(key);
};
/** Disposición estable del grafo de tablas: no cambia con la selección, así que los nodos no saltan al ampliar el recorrido. */
export interface GraphLayout {
  readonly layerOf: ReadonlyMap<string, number>;
  readonly rowOf: ReadonlyMap<string, number>;
  readonly layers: number;
  /** Máximo de filas en una capa. */
  readonly rows: number;
  /** Tipos de nodo presentes en cada capa (de más a menos frecuente). */
  readonly kindsOfLayer: readonly (readonly (DatasetKind | 'rule')[])[];
}

export interface TraceRun {
  readonly scenario: TraceKey;
  readonly run: PipelineRun;
  /** Un paso por evento de la traza (A10). */
  readonly steps: readonly Step[];
  /** `replay[k]` es el estado tras `k` eventos (pliegue de `applyEvent`). */
  readonly replay: readonly ReplayState[];
  /** `opId → seq` del evento de operación. */
  readonly opSeq: ReadonlyMap<string, number>;
  readonly layout: GraphLayout;
}

const cache = new Map<TraceKey, TraceRun>();

const toneOf = (id: string): DatasetKind | 'rule' => {
  if (id.startsWith('rule:')) return 'rule';
  return DATASET_KIND_OF[id.slice(4) as keyof typeof DATASET_KIND_OF] ?? 'raw';
};

function layoutOf(run: PipelineRun): GraphLayout {
  const idx = getGraphIndex(run).structural;
  const ids = idx.nodes.filter((n) => n.id.startsWith('tbl:') || n.id.startsWith('rule:')).map((n) => n.id as string);
  const at = new Map(ids.map((id, i) => [id, i]));
  const from: number[] = [];
  const to: number[] = [];
  for (const e of idx.edges) {
    const a = at.get(e.from);
    const b = at.get(e.to);
    if (e.level === 'table' && a !== undefined && b !== undefined) { from.push(a); to.push(b); }
  }
  const l = layoutLayers(ids, from, to);
  const layerOf = new Map<string, number>();
  const rowOf = new Map<string, number>();
  ids.forEach((id, i) => { layerOf.set(id, l.layerOf[i]); rowOf.set(id, l.rowOf[i]); });
  const kindsOfLayer = l.layers.map((members) => {
    const count = new Map<DatasetKind | 'rule', number>();
    for (const v of members) count.set(toneOf(ids[v]), (count.get(toneOf(ids[v])) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  });
  return { layerOf, rowOf, layers: l.layers.length, rows: Math.max(1, ...l.layers.map((m) => m.length)), kindsOfLayer };
}

/** Ejecución del escenario (memorizada). Los escenarios de `domain` son fijos y válidos: un rechazo sería un defecto, no un dato. */
export function traceRunFor(scenario: TraceKey): TraceRun {
  const hit = cache.get(scenario);
  if (hit) return hit;
  const result = runPipeline(configOf(scenario));
  if (result.status !== 'ok') throw new Error(`el escenario ${scenario} fue rechazado por el motor`);
  const run = result.run;
  const opSeq = new Map<string, number>();
  for (const e of run.events) if (e.kind === 'op') opSeq.set(e.opId, e.seq);
  const t: TraceRun = { scenario, run, steps: buildSteps(run), replay: replayAll(run), opSeq, layout: layoutOf(run) };
  cache.set(scenario, t);
  return t;
}

/** Posición (`seq`) a partir de la cual una arista es visible: 0 si no tiene evidencia (declarada) o el menor `seq` de sus operaciones. */
export function edgeSeq(t: TraceRun, e: Pick<LineageEdge, 'evidence'>): number {
  if (e.evidence.length === 0) return 0;
  let best = Infinity;
  for (const v of e.evidence) best = Math.min(best, t.opSeq.get(v.opId) ?? Infinity);
  return best;
}

const queries = new Map<string, LineageResult>();
const MAX_CACHED = 400;

/** Consulta memorizada por escenario, consulta y rol: función pura, así que la caché no cambia ningún resultado. */
export function lineage<Q extends LineageQuery>(t: TraceRun, query: Q, role: Role): LineageResult<ResultOf<Q>> {
  const key = `${t.scenario}|${role}|${JSON.stringify(query)}`;
  const hit = queries.get(key);
  if (hit) return hit as LineageResult<ResultOf<Q>>;
  const r = queryLineage(t.run, query, { role });
  if (queries.size >= MAX_CACHED) queries.clear();
  queries.set(key, r);
  return r;
}

/** Tipo de nodo de un id de tabla o de regla. */
export const nodeTone = toneOf;

const impacts = new Map<string, LineageResult<ImpactResult>>();
/**
 * Impacto de un cambio hipotético sobre la ejecución. El modo `effective` reejecuta el pipeline COMPLETO con el cambio (`ctx.rerun`, A5): la interfaz inyecta
 * `runPipeline` y el dominio compara las salidas. Memorizado por escenario, cambio, modo y rol (función pura).
 */
export function impactOf(t: TraceRun, change: Change, mode: 'potential' | 'effective', role: Role): LineageResult<ImpactResult> {
  const key = `${t.scenario}|${role}|${mode}|${JSON.stringify(change)}`;
  const hit = impacts.get(key);
  if (hit) return hit;
  const r = queryLineage(t.run, { kind: 'impact', change, mode }, { role, rerun: runPipeline });
  if (impacts.size >= 100) impacts.clear();
  impacts.set(key, r);
  return r;
}