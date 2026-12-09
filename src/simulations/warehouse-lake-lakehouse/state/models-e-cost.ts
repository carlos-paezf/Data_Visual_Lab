/**
 * Modelo tipado que la vista del capítulo 14 (Workload & Cost Comparator) lee del estado reproducible (`RunState.metadata`): cola de la ráfaga
 * por unidades de cómputo, motores sobre el mismo almacenamiento, parámetros de costo, evaluación de las cargas y sensibilidad a un supuesto. Es una
 * función pura de lo que `integration/scenarios-e14.ts` publicó con el motor real: ninguna regla se recalcula aquí (K2).
 */
import type { Json, JsonObject, RunState } from '../domain';
import { asNum, asObject, asText } from './runs';

const list = (v: Json | undefined): readonly Json[] => (Array.isArray(v) ? (v as readonly Json[]) : []);
const objs = (v: Json | undefined): readonly JsonObject[] => list(v).map((x) => asObject(x));

export interface JobRow {
  readonly id: string; readonly status: string; readonly startMs: number | null; readonly finishMs: number | null; readonly waitMs: number | null;
  readonly serviceMs: number | null; readonly responseMs: number | null; readonly depth: number; readonly reason: string | null;
}
export interface QueueModel {
  readonly profile: string; readonly units: number; readonly slots: number; readonly queueLimit: number | null; readonly completed: number; readonly rejected: number;
  readonly maxQueueDepth: number; readonly maxWaitMs: number | null; readonly maxResponseMs: number | null; readonly makespanMs: number | null;
  readonly overloaded: boolean; readonly overloadReason: string | null;
  readonly config: { readonly fixedMs: number; readonly openMs: number; readonly bandwidthBytesPerMs: number; readonly slotsPerUnit: number };
  readonly jobs: readonly JobRow[];
  readonly demand: { readonly filesOpened: number; readonly bytesSimulated: number } | null;
}
export interface BurstModel {
  readonly clients: number; readonly queueLimit: number | null;
  readonly demand: { readonly filesOpened: number; readonly bytesSimulated: number; readonly serviceMs: number | null };
  readonly units: readonly QueueModel[];
}
export interface ScalingModel { readonly requested: number; readonly accepted: boolean; readonly reason: string | null }

export interface CostParamModel {
  readonly id: string; readonly label: string; readonly unit: string; readonly scope: string; readonly assumption: string; readonly formula: string; readonly values: Readonly<Record<string, number>>;
}
export interface LineModel { readonly id: string; readonly quantity: number; readonly priceMilli: number; readonly milli: number }
export interface OptionComponentModel {
  readonly id: string; readonly profile: string; readonly feasible: boolean; readonly units: number | null; readonly worstResponseMs: number | null; readonly totalMilli: number | null; readonly lines: readonly LineModel[];
}
export interface OptionModel {
  readonly option: string; readonly feasible: boolean; readonly blockers: readonly string[]; readonly assignment: Readonly<Record<string, string>>;
  readonly totalMilli: number | null; readonly totalReason: string | null; readonly transferMilli: number | null; readonly overBudget: boolean; readonly components: readonly OptionComponentModel[];
}
export interface RequirementModel {
  readonly id: string; readonly label: string; readonly storedKB: number; readonly writtenKB: number; readonly queries: number; readonly queryClass: string;
  readonly peakClients: number; readonly sloMs: number | null; readonly needs: readonly string[];
}
export interface LoadModel {
  readonly id: string; readonly title: string; readonly description: string; readonly budgetMilli: number | null; readonly winner: string; readonly reason: string;
  readonly components: readonly RequirementModel[]; readonly flows: readonly { readonly from: string; readonly to: string; readonly kb: number }[]; readonly options: readonly OptionModel[];
}
export interface SummaryRow {
  readonly workloadId: string; readonly title: string; readonly winner: string; readonly winnerTotalMilli: number | null;
  readonly totals: Readonly<Record<string, { readonly totalMilli: number | null; readonly feasible: boolean }>>;
}
export interface AssumptionModel { readonly parameter: string; readonly label: string; readonly profile: string; readonly from: number; readonly to: number; readonly text: string }

export interface CostViewModel {
  readonly burst: BurstModel | null;
  readonly scaling: ScalingModel | null;
  readonly engines: readonly QueueModel[];
  readonly formula: string | null;
  readonly params: readonly CostParamModel[];
  readonly loads: readonly LoadModel[];
  readonly before: readonly SummaryRow[];
  readonly after: readonly SummaryRow[];
  readonly assumption: AssumptionModel | null;
  readonly changed: readonly string[];
}

const jobOf = (v: Json): JobRow => {
  const a = list(v);
  return { id: asText(a[0]), status: asText(a[1]), startMs: asNum(a[2]), finishMs: asNum(a[3]), waitMs: asNum(a[4]), serviceMs: asNum(a[5]), responseMs: asNum(a[6]), depth: asNum(a[7]) ?? 0, reason: typeof a[8] === 'string' ? a[8] : null };
};

export function queueOf(o: JsonObject): QueueModel {
  const c = asObject(o['config']);
  const d = o['demand'] === undefined ? null : asObject(o['demand']);
  return {
    profile: asText(o['profile']), units: asNum(o['units']) ?? 0, slots: asNum(o['slots']) ?? 0, queueLimit: asNum(o['queueLimit']), completed: asNum(o['completed']) ?? 0, rejected: asNum(o['rejected']) ?? 0,
    maxQueueDepth: asNum(o['maxQueueDepth']) ?? 0, maxWaitMs: asNum(o['maxWaitMs']), maxResponseMs: asNum(o['maxResponseMs']), makespanMs: asNum(o['makespanMs']), overloaded: o['overloaded'] === true,
    overloadReason: typeof o['overloadReason'] === 'string' ? o['overloadReason'] : null,
    config: { fixedMs: asNum(c['fixedMs']) ?? 0, openMs: asNum(c['openMs']) ?? 0, bandwidthBytesPerMs: asNum(c['bandwidthBytesPerMs']) ?? 0, slotsPerUnit: asNum(c['slotsPerUnit']) ?? 0 },
    jobs: list(o['outcomes']).map(jobOf),
    demand: d ? { filesOpened: asNum(d['filesOpened']) ?? 0, bytesSimulated: asNum(d['bytesSimulated']) ?? 0 } : null,
  };
}

export function loadOf(o: JsonObject): LoadModel {
  return {
    id: asText(o['id']), title: asText(o['title']), description: asText(o['description']), budgetMilli: asNum(o['budgetMilli']), winner: asText(o['winner']), reason: asText(o['reason']),
    components: objs(o['components']).map((c): RequirementModel => ({
      id: asText(c['id']), label: asText(c['label']), storedKB: asNum(c['storedKB']) ?? 0, writtenKB: asNum(c['writtenKB']) ?? 0, queries: asNum(c['queries']) ?? 0, queryClass: asText(c['queryClass']),
      peakClients: asNum(c['peakClients']) ?? 0, sloMs: asNum(c['sloMs']), needs: list(c['needs']).map(asText),
    })),
    flows: objs(o['flows']).map((f) => ({ from: asText(f['from']), to: asText(f['to']), kb: asNum(f['kb']) ?? 0 })),
    options: objs(o['options']).map((p): OptionModel => ({
      option: asText(p['option']), feasible: p['feasible'] === true, blockers: list(p['blockers']).map(asText), assignment: Object.fromEntries(Object.entries(asObject(p['assignment'])).map(([k, v]) => [k, asText(v)])),
      totalMilli: asNum(p['totalMilli']), totalReason: typeof p['totalReason'] === 'string' ? p['totalReason'] : null, transferMilli: asNum(p['transferMilli']), overBudget: p['overBudget'] === true,
      components: objs(p['components']).map((c): OptionComponentModel => ({
        id: asText(c['id']), profile: asText(c['profile']), feasible: c['feasible'] === true, units: asNum(c['units']), worstResponseMs: asNum(c['worstResponseMs']), totalMilli: asNum(c['totalMilli']),
        lines: objs(c['lines']).map((l) => ({ id: asText(l['id']), quantity: asNum(l['quantity']) ?? 0, priceMilli: asNum(l['priceMilli']) ?? 0, milli: asNum(l['milli']) ?? 0 })),
      })),
    })),
  };
}

const summaryOf = (o: JsonObject): SummaryRow => ({
  workloadId: asText(o['workloadId']), title: asText(o['title']), winner: asText(o['winner']), winnerTotalMilli: asNum(o['winnerTotalMilli']),
  totals: Object.fromEntries(Object.entries(asObject(o['totals'])).map(([k, v]) => { const x = asObject(v); return [k, { totalMilli: asNum(x['totalMilli']), feasible: x['feasible'] === true }]; })),
});

export function costModel(state: RunState): CostViewModel {
  const m = state.metadata;
  const b = asObject(m['burst']);
  const hasBurst = Object.keys(b).length > 0;
  const demand = asObject(b['demand']);
  const units = Object.entries(asObject(b['units'])).sort((x, y) => Number(x[0]) - Number(y[0])).map(([, v]) => queueOf(asObject(v)));
  const sc = asObject(m['scaling']);
  const p = asObject(m['costParams']);
  const a = asObject(m['assumption']);
  return {
    burst: hasBurst ? { clients: asNum(b['clients']) ?? 0, queueLimit: asNum(b['queueLimit']), demand: { filesOpened: asNum(demand['filesOpened']) ?? 0, bytesSimulated: asNum(demand['bytesSimulated']) ?? 0, serviceMs: asNum(demand['serviceMs']) }, units } : null,
    scaling: Object.keys(sc).length > 0 ? { requested: asNum(sc['requested']) ?? 0, accepted: sc['accepted'] === true, reason: typeof sc['reason'] === 'string' ? sc['reason'] : null } : null,
    engines: objs(m['engines']).map(queueOf),
    formula: typeof p['formula'] === 'string' ? p['formula'] : null,
    params: objs(p['params']).map((x): CostParamModel => ({ id: asText(x['id']), label: asText(x['label']), unit: asText(x['unit']), scope: asText(x['scope']), assumption: asText(x['assumption']), formula: asText(x['formula']), values: Object.fromEntries(Object.entries(asObject(x['values'])).map(([k, v]) => [k, asNum(v) ?? 0])) })),
    loads: Object.values(asObject(m['loads'])).map((v) => loadOf(asObject(v))),
    before: objs(m['sensitivityBefore']).map(summaryOf),
    after: objs(m['sensitivityAfter']).map(summaryOf),
    assumption: Object.keys(a).length > 0 ? { parameter: asText(a['parameter']), label: asText(a['label']), profile: asText(a['profile']), from: asNum(a['from']) ?? 0, to: asNum(a['to']) ?? 0, text: asText(a['text']) } : null,
    changed: list(m['changedWinners']).map(asText),
  };
}
