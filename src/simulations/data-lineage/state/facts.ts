/**
 * Cifras derivadas del motor para los textos de los capítulos (estándar §13: ninguna cifra escrita a mano). Todo sale de la ejecución del
 * escenario y de consultas de linaje de tabla, que no tocan valores de celda: es seguro para cualquier rol.
 */
import { DATASET_KIND_OF, formatTableId, readCell, type DatasetId, type LinkStatus, type ScenarioId } from '../domain';
import { lineage, traceRunFor, type TraceRun } from './runs';
import { consumerNodes, tableNodes } from './model';

export const TOTAL_NODE = formatTableId('ind.total_ventas') as string;
export const CRM_NODE = formatTableId('crm.clientes') as string;
export const SILVER_NODE = formatTableId('silver.ventas') as string;

export interface EdgeFact { readonly from: string; readonly to: string; readonly status: LinkStatus; readonly reason: string }

export interface TraceFacts {
  readonly scenario: ScenarioId;
  /** Tablas del grafo (sin contar la regla). */
  readonly tables: number;
  readonly sources: readonly DatasetId[];
  readonly consumers: readonly DatasetId[];
  readonly tableEdges: number;
  readonly byStatus: Readonly<Record<LinkStatus, number>>;
  /** Recorrido ascendente desde el total de ventas. */
  readonly up: {
    readonly tables: readonly DatasetId[];
    readonly sources: readonly DatasetId[];
    readonly rules: number;
    readonly edges: number;
    readonly depth1: readonly DatasetId[];
    readonly hiddenAtDepth1: number;
  };
  /** Recorrido descendente desde CRM. */
  readonly down: { readonly tables: readonly DatasetId[]; readonly consumers: readonly DatasetId[]; readonly edges: number };
  readonly total: number | null;
  /** Qué ejecución produjo Silver y con qué (procedencia). */
  readonly silver: {
    readonly version: number;
    readonly runId: string;
    readonly process: string;
    readonly inputs: readonly string[];
    readonly rowsIn: number;
    readonly rowsOut: number;
    readonly columns: number;
    readonly restricted: readonly string[];
    readonly createdAt: number;
    readonly intoEdges: readonly EdgeFact[];
  };
  readonly runs: number;
  readonly steps: number;
}

const datasetOf = (id: string): DatasetId | null => (id.startsWith('tbl:') ? (id.slice(4) as DatasetId) : null);
const datasets = (ids: readonly string[]): DatasetId[] => ids.flatMap((id) => { const d = datasetOf(id); return d === null ? [] : [d]; });

const cache = new Map<ScenarioId, TraceFacts>();

function compute(t: TraceRun): TraceFacts {
  const { run } = t;
  const all = tableNodes(t);
  const up = lineage(t, { kind: 'upstream', from: TOTAL_NODE as never, levels: ['table'] }, 'analista');
  const up1 = lineage(t, { kind: 'upstream', from: TOTAL_NODE as never, levels: ['table'], maxDepth: 1 }, 'analista');
  const down = lineage(t, { kind: 'downstream', from: CRM_NODE as never, levels: ['table'] }, 'analista');
  const upNodes = up.status === 'ok' ? up.data.nodes.map((n) => n.id as string).filter((id) => id !== TOTAL_NODE) : [];
  const up1Nodes = up1.status === 'ok' ? up1.data.nodes.map((n) => n.id as string).filter((id) => id !== TOTAL_NODE) : [];
  const downNodes = down.status === 'ok' ? down.data.nodes.map((n) => n.id as string).filter((id) => id !== CRM_NODE) : [];
  const upTables = datasets(upNodes);
  const downTables = datasets(downNodes);
  const consumers = consumerNodes(t);
  const whole = consumers.flatMap((c) => { const r = lineage(t, { kind: 'upstream', from: c as never, levels: ['table'] }, 'analista'); return r.status === 'ok' ? r.data.edges : []; });
  const edgeById = new Map(whole.map((e) => [e.id as string, e]));
  const byStatus: Record<LinkStatus, number> = { confirmed: 0, declared: 0, inferred: 0, unknown: 0 };
  for (const e of edgeById.values()) byStatus[e.status]++;
  const v = run.versions.filter((x) => x.dataset === 'silver.ventas').sort((a, b) => b.version - a.version)[0];
  const producer = run.runs.find((r) => r.runId === v.producedBy);
  const join = producer?.ops.find((o) => o.op === 'join');
  const intoEdges = [...edgeById.values()].filter((e) => e.to === SILVER_NODE).map((e) => ({ from: e.from.slice(4), to: e.to.slice(4), status: e.status, reason: e.reason })).sort((a, b) => (a.from < b.from ? -1 : 1));
  const cell = readCell(run, { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' });
  return {
    scenario: t.scenario,
    tables: all.filter((id) => id.startsWith('tbl:')).length,
    sources: all.flatMap((id) => { const d = datasetOf(id); return d !== null && DATASET_KIND_OF[d] === 'source' ? [d] : []; }),
    consumers: datasets(consumers),
    tableEdges: edgeById.size, byStatus,
    up: {
      tables: upTables, sources: upTables.filter((d) => DATASET_KIND_OF[d] === 'source'), rules: upNodes.filter((id) => id.startsWith('rule:')).length,
      edges: up.status === 'ok' ? up.data.edges.length : 0, depth1: datasets(up1Nodes), hiddenAtDepth1: Math.max(0, upNodes.length - up1Nodes.length),
    },
    down: { tables: downTables, consumers: downTables.filter((d) => DATASET_KIND_OF[d] === 'consumer'), edges: down.status === 'ok' ? down.data.edges.length : 0 },
    total: cell.kind === 'value' ? cell.value : null,
    silver: {
      version: v.version, runId: v.producedBy, process: producer?.processId ?? '—', inputs: (producer?.inputs ?? []).map((i) => `${i.dataset} v${i.version}`),
      rowsIn: join?.inputRows ?? 0, rowsOut: join?.outputRows ?? 0, columns: v.schema.length,
      restricted: v.schema.filter((c) => v.classification[c] === 'restricted'), createdAt: v.createdAt, intoEdges,
    },
    runs: run.runs.length, steps: t.steps.length,
  };
}

/** Cifras del escenario (memorizadas). */
export function traceFacts(scenario: ScenarioId): TraceFacts {
  const hit = cache.get(scenario);
  if (hit) return hit;
  const f = compute(traceRunFor(scenario));
  cache.set(scenario, f);
  return f;
}
