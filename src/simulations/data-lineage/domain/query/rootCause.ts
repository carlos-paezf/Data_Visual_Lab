/**
 * Causa raíz (E8): dada una celda con un valor erróneo, qué filas de ORIGEN explican el desvío y a qué se propagó.
 *
 * Necesita una referencia: una línea base (`baseline`, una consulta histórica de la misma celda) o un valor `expected`.
 * Sin ninguna de las dos devuelve `not-evaluable` (no adivina). Con línea base, los candidatos son las filas de origen cuyo
 * valor cambió (comparadas por clave de negocio y ocurrencia, no por ordinal); `explainsDelta` indica que ese cambio, por su
 * multiplicidad, explica EXACTAMENTE el desvío. Solo con `expected`, un candidato explica el desvío si corregir su valor
 * lo dejaría en un entero ≥ 0.
 */
import { DATASET_KIND_OF } from '../contract';
import { formatRecordId, formatTableId } from '../ids';
import { getGraphIndex } from '../graph/adjacency';
import { nodeFor } from '../graph/nodes';
import type { GraphResult, LineageNode, LineageQuery, LineageResult, NodeId, PipelineRun, RootCauseCandidate, RootCauseResult } from '../types';
import { checkedMul } from '../../../../shared/numeric';
import { buildChain, resolveCell, sourceValue } from './contributions';
import type { Chain, SourceAgg } from './contributions';
import { lookupOf, rowIdentities, rowKeys } from './datasets';
import { resolveAsOf } from './asOf';
import { edgePredicate, invalid, truncationOf, walk } from './graphQueries';
import type { ResolvedContext } from './policy';

const MAX_CANDIDATES = 20;
const PROPAGATE_TOP = 5;

function identity(run: PipelineRun, s: SourceAgg): string {
  const v = lookupOf(run).versionByKey.get(`${s.dataset}@${s.version}`);
  return v ? `${s.dataset}|${rowIdentities(rowKeys(run, v))[s.ordinal - 1]}` : `${s.dataset}|${s.ordinal}`;
}

function propagate(run: PipelineRun, rec: NodeId, ctx: ResolvedContext): GraphResult | null {
  const idx = getGraphIndex(run);
  const layer = idx.full();
  const start = layer.nodeIndex.get(rec);
  if (start === undefined) return null;
  const base = walk({ layer, start, direction: 'out', maxDepth: ctx.limits.maxDepth, limits: ctx.limits, allowed: edgePredicate(layer, { kinds: new Set(['value']), levels: null, statuses: null, includeInformative: false }, null), unguarded: false });
  // Consumidores: tablas de consumo que leen un indicador alcanzado (aristas de valor de tabla).
  const s = idx.structural;
  const nodes: LineageNode[] = [...base.nodes];
  const edges = [...base.edges];
  const reached = [...base.reached];
  const have = new Set(nodes.map((n) => n.id as string));
  for (const n of base.nodes) {
    if (!n.dataset || n.id.startsWith('rec:') === false) continue;
    const t = s.nodeIndex.get(formatTableId(n.dataset));
    if (t === undefined) continue;
    const depth = base.reached.find((r) => r.node.id === n.id)?.depth ?? 0;
    for (let k = s.csr.outStart[t]; k < s.csr.outStart[t + 1]; k++) {
      const e = s.edges[s.csr.outEdges[k]];
      const target = s.nodes[s.csr.edgeTo[s.csr.outEdges[k]]];
      if (e.kind !== 'value' || e.level !== 'table' || !target.dataset || DATASET_KIND_OF[target.dataset] !== 'consumer') continue;
      if (!edges.some((x) => x.id === e.id)) edges.push(e);
      if (!have.has(target.id)) {
        have.add(target.id);
        nodes.push(target);
        reached.push({ node: target, depth: depth + 1, pathKinds: ['value'], weakestStatus: e.status });
      }
    }
  }
  const tr = base.truncation;
  const added = nodes.length - base.nodes.length;
  return { ...base, nodes, edges, reached, truncation: truncationOf({ totalNodes: tr.totalNodes + added, totalEdges: tr.totalEdges + (edges.length - base.edges.length), hiddenNodes: tr.hiddenNodes, hiddenEdges: tr.hiddenEdges, atDepth: tr.atDepth }) };
}

export function runRootCause(run: PipelineRun, q: Extract<LineageQuery, { kind: 'rootCause' }>, ctx: ResolvedContext): LineageResult<RootCauseResult> {
  if (q.expected !== undefined && !Number.isSafeInteger(q.expected)) return invalid('`expected` debe ser un entero seguro');
  if (q.expected === undefined && q.baseline === undefined) return { status: 'not-evaluable', reason: 'falta una línea base (baseline) o un valor esperado (expected): la causa raíz no se adivina' };
  const naive = ctx.resolution === 'naive-latest';
  const cur = resolveAsOf(run, undefined, ctx.resolution);
  if (!cur.ok) return invalid(cur.reason);
  const cell = resolveCell(run, q.cell, cur.plan);
  if (!cell.ok) return cell.status === 'invalid' ? invalid(cell.reason) : { status: 'not-evaluable', reason: cell.reason };
  if (cell.cell.state.kind !== 'value') return { status: 'not-evaluable', reason: 'la celda no tiene un valor numérico que explicar' };
  const observed = cell.cell.state.value;

  let baseValue: number | null = null;
  let baseChain: Chain | null = null;
  let baseCell: ReturnType<typeof resolveCell> | null = null;
  if (q.baseline !== undefined) {
    const bp = resolveAsOf(run, q.baseline, ctx.resolution);
    if (!bp.ok) return invalid(bp.reason);
    baseCell = resolveCell(run, { ...q.cell, version: undefined }, bp.plan);
    if (!baseCell.ok) return baseCell.status === 'invalid' ? invalid(baseCell.reason) : { status: 'not-evaluable', reason: 'la línea base no contiene la celda' };
    if (baseCell.cell.state.kind !== 'value') return { status: 'not-evaluable', reason: 'la celda no tiene valor en la línea base' };
    baseValue = baseCell.cell.state.value;
    const bc = buildChain(run, baseCell.cell, 'source', bp.plan, { naive, includeInformative: false });
    if (!bc.ok) return { status: 'not-evaluable', reason: `la línea base no es reconstruible: ${bc.reason}` };
    baseChain = bc.chain;
  }
  const expected = q.expected ?? baseValue;
  if (expected === null) return { status: 'not-evaluable', reason: 'no hay valor de referencia' };
  const delta = observed - expected;
  const chainOut = buildChain(run, cell.cell, 'source', cur.plan, { naive, includeInformative: ctx.hooks.includeInformativeInContributions === true });
  if (!chainOut.ok) return { status: 'not-evaluable', reason: `la cadena hasta el origen no es reconstruible: ${chainOut.reason}` };
  const chain = chainOut.chain;
  const emptyProp: GraphResult = { nodes: [], edges: [], reached: [], truncation: { totalNodes: 0, shownNodes: 0, hiddenNodes: 0, totalEdges: 0, shownEdges: 0, hiddenEdges: 0, atDepth: null }, cycles: [] };
  if (delta === 0) return { status: 'ok', query: q, data: { candidates: [], propagation: emptyProp } };

  const before = new Map<string, number>();
  if (baseChain) for (const s of baseChain.sources) before.set(identity(run, s), sourceValue(run, baseChain, s) ?? 0);
  const out: RootCauseCandidate[] = [];
  for (const s of chain.sources) {
    const after = sourceValue(run, chain, s);
    if (after === null) continue;
    const b = baseChain ? (before.get(identity(run, s)) ?? null) : null;
    if (baseChain && b === after) continue;
    let explains: boolean;
    if (baseChain) {
      const p = checkedMul(after - (b ?? 0), s.mult);
      explains = p.ok && p.value === delta;
    } else {
      const corrected = after - delta / s.mult;
      explains = Number.isInteger(corrected) && corrected >= 0;
    }
    const v = lookupOf(run).versionByKey.get(`${s.dataset}@${s.version}`);
    out.push({ source: { dataset: s.dataset, version: s.version, ordinal: s.ordinal, key: v ? rowKeys(run, v)[s.ordinal - 1] : '' }, column: chain.srcColumn, before: b, after, explainsDelta: explains, propagatedTo: [] });
  }
  out.sort((a, b) => Number(b.explainsDelta) - Number(a.explainsDelta) || Math.abs(b.after - (b.before ?? 0)) - Math.abs(a.after - (a.before ?? 0)) || (a.source.ordinal - b.source.ordinal));
  const top = out.slice(0, MAX_CANDIDATES);
  let propagation: GraphResult = emptyProp;
  const withProp = top.map((c, i) => {
    if (i >= PROPAGATE_TOP) return c;
    const g = propagate(run, formatRecordId(c.source), ctx);
    if (g === null) return c;
    if (i === 0) propagation = g;
    return { ...c, propagatedTo: g.reached.map((r) => r.node.id) };
  });
  void nodeFor;
  return { status: 'ok', query: q, data: { candidates: withProp, propagation } };
}
