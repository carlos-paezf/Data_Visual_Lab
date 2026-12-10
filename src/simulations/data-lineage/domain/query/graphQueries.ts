/**
 * Consultas de grafo: `upstream`, `downstream` y `explainPath`. Todo recorrido es por niveles, con presupuesto, seguro ante
 * ciclos y con el invariante `shown + hidden = total` (I18). Los ciclos del subgrafo alcanzado se informan con camino testigo.
 */
import { EDGE_KINDS, LEVELS, LINK_STATUSES } from '../contract';
import type { EdgeKind, Level, LinkStatus } from '../contract';
import { isPositiveInt, parseNodeId } from '../ids';
import { getGraphIndex } from '../graph/adjacency';
import type { LayerIndex } from '../graph/adjacency';
import { countPaths, shortestPaths } from '../graph/paths';
import { findCycles } from '../graph/scc';
import { traverse } from '../graph/traverse';
import type { Direction } from '../graph/csr';
import type { CycleReport, EdgeId, GraphResult, LineageEdge, LineageNode, LineageQuery, LineageResult, NodeId, PathsResult, PipelineRun, QueryLimits, Reached, Truncation } from '../types';
import type { ResolvedContext } from './policy';
import { resolveAsOf } from './asOf';

type Fail = { readonly status: 'invalid'; readonly reason: string };
export const invalid = (reason: string): Fail => ({ status: 'invalid', reason });
const bad = (reason: string): { ok: false; fail: Fail } => ({ ok: false, fail: invalid(reason) });

const STATUS_RANK: Readonly<Record<LinkStatus, number>> = { unknown: 0, inferred: 1, declared: 2, confirmed: 3 };
const kindBit = (k: EdgeKind): number => 1 << EDGE_KINDS.indexOf(k);
const kindsOfMask = (m: number): EdgeKind[] => EDGE_KINDS.filter((k) => (m & kindBit(k)) !== 0);
const isRecordNode = (id: string): boolean => id.startsWith('rec:') || id.startsWith('dec:');

function listOf<T>(v: unknown, allowed: readonly T[]): { ok: true; set: ReadonlySet<T> | null } | { ok: false } {
  if (v === undefined) return { ok: true, set: null };
  if (!Array.isArray(v) || v.length > allowed.length * 2 || !v.every((x) => (allowed as readonly unknown[]).includes(x))) return { ok: false };
  return { ok: true, set: new Set(v as T[]) };
}

export interface GraphFilters {
  readonly kinds: ReadonlySet<EdgeKind> | null;
  readonly levels: ReadonlySet<Level> | null;
  readonly statuses: ReadonlySet<LinkStatus> | null;
  readonly includeInformative: boolean;
}

export function parseFilters(q: { kinds?: unknown; levels?: unknown; statuses?: unknown; includeInformative?: unknown }): { ok: true; filters: GraphFilters } | { ok: false; fail: Fail } {
  const kinds = listOf<EdgeKind>(q.kinds, EDGE_KINDS);
  const levels = listOf<Level>(q.levels, LEVELS);
  const statuses = listOf<LinkStatus>(q.statuses, LINK_STATUSES);
  if (!kinds.ok) return bad('`kinds` contiene un tipo de arista desconocido');
  if (!levels.ok) return bad('`levels` contiene un nivel desconocido');
  if (!statuses.ok) return bad('`statuses` contiene un estado desconocido');
  if (q.includeInformative !== undefined && typeof q.includeInformative !== 'boolean') return bad('`includeInformative` debe ser booleano');
  return { ok: true, filters: { kinds: kinds.set, levels: levels.set, statuses: statuses.set, includeInformative: q.includeInformative === true || (kinds.set?.has('informative') ?? false) } };
}

/** Predicado de arista: filtros + visibilidad histórica. Las informativas solo entran si se piden. */
export function edgePredicate(layer: LayerIndex, f: GraphFilters, runIds: ReadonlySet<string> | null): (e: number) => boolean {
  return (e) => {
    const edge = layer.edges[e];
    if (edge.kind === 'informative' ? !f.includeInformative : false) return false;
    if (f.kinds && !f.kinds.has(edge.kind)) return false;
    if (f.levels && !f.levels.has(edge.level)) return false;
    if (f.statuses && !f.statuses.has(edge.status)) return false;
    if (runIds && edge.evidence.length > 0 && !edge.evidence.some((ev) => runIds.has(ev.runId))) return false;
    return true;
  };
}

function layerFor(run: PipelineRun, needsFull: boolean): LayerIndex {
  const idx = getGraphIndex(run);
  return needsFull ? idx.full() : idx.structural;
}

export function truncationOf(t: { totalNodes: number; totalEdges: number; hiddenNodes: number; hiddenEdges: number; atDepth: number | null }): Truncation {
  return { totalNodes: t.totalNodes, shownNodes: t.totalNodes - t.hiddenNodes, hiddenNodes: t.hiddenNodes, totalEdges: t.totalEdges, shownEdges: t.totalEdges - t.hiddenEdges, hiddenEdges: t.hiddenEdges, atDepth: t.atDepth };
}

export interface WalkSpec {
  readonly layer: LayerIndex;
  readonly start: number;
  readonly direction: Direction;
  readonly maxDepth: number;
  readonly limits: QueryLimits;
  readonly allowed: (e: number) => boolean;
  readonly unguarded: boolean;
}

/** Recorre desde `start` y arma el `GraphResult` (nodos, aristas, alcanzados con su camino y estado más débil, ciclos). */
export function walk(spec: WalkSpec): GraphResult {
  const { layer, start, direction, maxDepth, limits, allowed, unguarded } = spec;
  const r = traverse(layer.csr, start, { direction, maxDepth, maxNodes: limits.maxNodes, maxEdges: limits.maxEdges, edgeAllowed: allowed, revisit: unguarded });
  const mask: number[] = new Array(r.nodes.length).fill(0);
  const weakest: number[] = new Array(r.nodes.length).fill(3);
  for (let i = 1; i < r.nodes.length; i++) {
    const e = layer.edges[r.parentEdge[i]];
    const p = r.parentPos[i];
    mask[i] = (p >= 0 ? mask[p] : 0) | kindBit(e.kind);
    weakest[i] = Math.min(p >= 0 ? weakest[p] : 3, STATUS_RANK[e.status]);
  }
  const nodes: LineageNode[] = r.nodes.map((n) => layer.nodes[n]);
  const reached: Reached[] = [];
  for (let i = 1; i < r.nodes.length; i++) {
    reached.push({ node: nodes[i], depth: r.depth[i], pathKinds: kindsOfMask(mask[i]), weakestStatus: (Object.keys(STATUS_RANK) as LinkStatus[]).find((s) => STATUS_RANK[s] === weakest[i]) as LinkStatus });
  }
  let cycles: CycleReport[] = [];
  if (!unguarded) {
    const shown = new Uint8Array(layer.csr.n);
    for (const n of r.nodes) shown[n] = 1;
    const found = findCycles(layer.csr, limits.maxCycleReports, { edgeAllowed: allowed, nodeAllowed: (v) => shown[v] === 1 });
    cycles = found.cycles.map((c) => ({ witness: c.witness.map((v) => layer.nodes[v].id), size: c.size }));
  }
  const edges: LineageEdge[] = r.edges.map((e) => layer.edges[e]);
  return { nodes, edges, reached, truncation: truncationOf(r), cycles };
}

export function runGraphQuery(run: PipelineRun, q: Extract<LineageQuery, { kind: 'upstream' | 'downstream' }>, ctx: ResolvedContext): LineageResult<GraphResult> {
  if (typeof q.from !== 'string' || parseNodeId(q.from) === null) return invalid('el nodo de partida no es un id canónico');
  const f = parseFilters(q);
  if (!f.ok) return f.fail;
  if (q.maxDepth !== undefined && !isPositiveInt(q.maxDepth)) return invalid('`maxDepth` debe ser un entero ≥ 1');
  const needsFull = isRecordNode(q.from) || (f.filters.levels?.has('record') ?? false) || q.includeInformative === true;
  const layer = layerFor(run, needsFull);
  const start = layer.nodeIndex.get(q.from);
  if (start === undefined) return invalid('el nodo de partida no existe en el grafo');
  const asOf = resolveAsOf(run, q.asOf, ctx.resolution);
  if (!asOf.ok) return invalid(asOf.reason);
  const maxDepth = Math.min(q.maxDepth ?? ctx.limits.maxDepth, ctx.limits.maxDepth);
  const data = walk({
    layer,
    start,
    direction: q.kind === 'upstream' ? 'in' : 'out',
    maxDepth,
    limits: ctx.limits,
    allowed: edgePredicate(layer, f.filters, asOf.plan.runIds),
    unguarded: ctx.hooks.skipCycleGuard === true,
  });
  return { status: 'ok', query: q, data };
}

export function runExplainPath(run: PipelineRun, q: Extract<LineageQuery, { kind: 'explainPath' }>, ctx: ResolvedContext): LineageResult<PathsResult> {
  if (typeof q.from !== 'string' || typeof q.to !== 'string' || parseNodeId(q.from) === null || parseNodeId(q.to) === null) return invalid('los extremos no son ids canónicos');
  if (q.maxPaths !== undefined && !isPositiveInt(q.maxPaths)) return invalid('`maxPaths` debe ser un entero ≥ 1');
  const layer = layerFor(run, isRecordNode(q.from) || isRecordNode(q.to));
  const a = layer.nodeIndex.get(q.from);
  const b = layer.nodeIndex.get(q.to);
  if (a === undefined || b === undefined) return invalid('un extremo no existe en el grafo');
  const allowed = edgePredicate(layer, { kinds: null, levels: null, statuses: null, includeInformative: false }, null);
  const k = Math.min(q.maxPaths ?? ctx.limits.maxPaths, ctx.limits.maxPaths);
  const sp = shortestPaths(layer.csr, a, b, k, ctx.limits.maxDepth, allowed);
  const count = countPaths(layer.csr, a, b, allowed);
  const paths: EdgeId[][] = sp.paths.map((p) => p.map((e) => layer.edges[e].id));
  // Subgrafo entre los extremos y lo que se muestra de él.
  const reachFrom = reachSet(layer, a, 'out', allowed);
  const reachTo = reachSet(layer, b, 'in', allowed);
  let totalNodes = 0;
  for (let v = 0; v < layer.csr.n; v++) if (reachFrom[v] === 1 && reachTo[v] === 1) totalNodes++;
  let totalEdges = 0;
  for (let e = 0; e < layer.csr.m; e++) if (allowed(e) && reachFrom[layer.csr.edgeFrom[e]] === 1 && reachTo[layer.csr.edgeTo[e]] === 1) totalEdges++;
  const shownEdges = new Set<number>();
  const shownNodes = new Set<number>([a]);
  for (const p of sp.paths) {
    for (const e of p) {
      shownEdges.add(e);
      shownNodes.add(layer.csr.edgeFrom[e]);
      shownNodes.add(layer.csr.edgeTo[e]);
    }
  }
  const truncated = 'value' in count ? count.value > paths.length || !sp.complete : false;
  const truncation: Truncation = {
    totalNodes: Math.max(totalNodes, shownNodes.size),
    shownNodes: shownNodes.size,
    hiddenNodes: Math.max(totalNodes, shownNodes.size) - shownNodes.size,
    totalEdges: Math.max(totalEdges, shownEdges.size),
    shownEdges: shownEdges.size,
    hiddenEdges: Math.max(totalEdges, shownEdges.size) - shownEdges.size,
    atDepth: truncated && sp.paths.length > 0 ? sp.paths[sp.paths.length - 1].length : null,
  };
  return { status: 'ok', query: q, data: { paths, pathCount: count, truncation } };
}

function reachSet(layer: LayerIndex, start: number, dir: Direction, allowed: (e: number) => boolean): Uint8Array {
  const g = layer.csr;
  const seen = new Uint8Array(g.n);
  const queue = [start];
  seen[start] = 1;
  for (let qi = 0; qi < queue.length; qi++) {
    const u = queue[qi];
    const from = dir === 'out' ? g.outStart[u] : g.inStart[u];
    const to = dir === 'out' ? g.outStart[u + 1] : g.inStart[u + 1];
    for (let i = from; i < to; i++) {
      const e = dir === 'out' ? g.outEdges[i] : g.inEdges[i];
      if (!allowed(e)) continue;
      const v = dir === 'out' ? g.edgeTo[e] : g.edgeFrom[e];
      if (seen[v] === 0) {
        seen[v] = 1;
        queue.push(v);
      }
    }
  }
  return seen;
}

export type { NodeId };
