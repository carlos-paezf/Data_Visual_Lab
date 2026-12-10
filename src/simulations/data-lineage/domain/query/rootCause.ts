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
import { forwardKey, forwardMap } from '../graph/records';
import type { GraphResult, LineageNode, LineageQuery, LineageResult, NodeId, PipelineRun, RootCauseCandidate, RootCauseDisposition, RootCauseResult } from '../types';
import { checkedMul } from '../../../../shared/numeric';
import { buildChain, resolveCell, sourceValue } from './contributions';
import type { Chain, SourceAgg } from './contributions';
import { lookupOf, versionIdentities, versionKeys } from './datasets';
import type { VersionPlan } from './asOf';
import { resolveAsOf } from './asOf';
import { edgePredicate, invalid, truncationOf, walk } from './graphQueries';
import type { ResolvedContext } from './policy';

const MAX_CANDIDATES = 20;
const PROPAGATE_TOP = 5;

function identity(run: PipelineRun, s: SourceAgg): string {
  const v = lookupOf(run).versionByKey.get(`${s.dataset}@${s.version}`);
  return v ? `${s.dataset}|${versionIdentities(run, v)[s.ordinal - 1]}` : `${s.dataset}|${s.ordinal}`;
}

interface Cand {
  readonly s: SourceAgg;
  readonly before: number | null;
  readonly after: number;
  readonly explains: boolean;
  readonly disposition: RootCauseDisposition | undefined;
  /** Magnitud del cambio de la fuente (para ordenar). */
  readonly delta: number;
}

const positions = new WeakMap<readonly string[], Map<string, number>>();
function ordinalOfIdentity(ids: readonly string[], identityKey: string): number {
  let m = positions.get(ids);
  if (!m) {
    m = new Map();
    for (let i = ids.length - 1; i >= 0; i--) m.set(ids[i], i + 1);
    positions.set(ids, m);
  }
  return m.get(identityKey) ?? 0;
}

const MAX_FORWARD_HOPS = 12;
/**
 * Destino actual de una fila de la línea base que ya no contribuye. Si su identidad (clave#ocurrencia) ya no está en la
 * versión actual de la fuente, fue borrada (`removed`); si sigue en ella, se avanza por la procedencia de la ejecución actual
 * hasta la primera operación que la excluye (regla, duplicado, huérfana). Sin destino identificable: `unknown`.
 */
function dispositionOf(run: PipelineRun, plan: VersionPlan, s: SourceAgg): RootCauseDisposition {
  const lk = lookupOf(run);
  const old = lk.versionByKey.get(`${s.dataset}@${s.version}`);
  const curVersion = plan.versionOf.get(s.dataset);
  const cur = curVersion === undefined ? undefined : lk.versionByKey.get(`${s.dataset}@${curVersion}`);
  if (!old || !cur || curVersion === undefined) return { kind: 'unknown' };
  const idn = versionIdentities(run, old)[s.ordinal - 1];
  let o = idn === undefined ? 0 : ordinalOfIdentity(versionIdentities(run, cur), idn);
  if (o === 0) return { kind: 'removed' };
  const idx = getGraphIndex(run);
  let ds = s.dataset;
  let v = curVersion;
  for (let hop = 0; hop < MAX_FORWARD_HOPS; hop++) {
    let advanced = false;
    for (const P of idx.prov.byInput.get(`${ds}@${v}`) ?? []) {
      const slot = P.inputs.findIndex((i) => i.dataset === ds && i.version === v);
      if (slot < 0) continue;
      const wanted = plan.versionOf.get(P.output.dataset);
      if (wanted !== undefined && P.output.version !== wanted) continue;
      const d = P.dispositions[slot]?.[o - 1];
      if (d !== undefined && d.kind !== 'passed') {
        if (d.kind === 'rejected') return { kind: 'rejected', ruleId: d.ruleId, ruleVersion: d.ruleVersion };
        if (d.kind === 'duplicate') return { kind: 'duplicate', ofOrdinal: d.ofOrdinal };
        if (d.kind === 'orphan') return { kind: 'orphan' };
        return { kind: 'unknown' };
      }
      const outs = forwardMap(P, true).get(forwardKey(slot, o));
      if (outs !== undefined && outs.length > 0) {
        ds = P.output.dataset;
        v = P.output.version;
        o = outs[0];
        advanced = true;
        break;
      }
    }
    if (!advanced) return { kind: 'unknown' };
  }
  return { kind: 'unknown' };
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

  // Identidad (dataset|clave#ocurrencia) de cada fuente de la línea base y valor que aportaba. Memoizado por (ejecución, versión).
  const before = new Map<string, { s: SourceAgg; value: number }>();
  if (baseChain) for (const s of baseChain.sources) before.set(identity(run, s), { s, value: sourceValue(run, baseChain, s) ?? 0 });
  const raw: Cand[] = [];
  const present = new Set<string>();
  for (const s of chain.sources) {
    const after = sourceValue(run, chain, s);
    if (after === null) continue;
    const idn = identity(run, s);
    present.add(idn);
    const b = baseChain ? (before.get(idn)?.value ?? null) : null;
    if (baseChain && b === after) continue;
    let explains: boolean;
    if (baseChain) {
      const p = checkedMul(after - (b ?? 0), s.mult);
      explains = p.ok && p.value === delta;
    } else {
      const corrected = after - delta / s.mult;
      explains = Number.isInteger(corrected) && corrected >= 0;
    }
    raw.push({ s, before: b, after, explains, disposition: undefined, delta: Math.abs(after - (b ?? 0)) });
  }
  // Fuentes de la línea base que ya no contribuyen (borradas de la fuente, rechazadas por una regla, duplicadas o huérfanas):
  // son la causa de un desvío a la baja y no están en la cadena actual.
  if (baseChain && baseCell) {
    for (const [idn, { s, value }] of before) {
      if (present.has(idn)) continue;
      const p = checkedMul(0 - value, s.mult);
      raw.push({ s, before: value, after: 0, explains: p.ok && p.value === delta, disposition: dispositionOf(run, cur.plan, s), delta: Math.abs(value) });
    }
  }
  if (raw.length === 0) return { status: 'not-evaluable', reason: 'el desvío no se debe a ninguna fila de origen identificable: ninguna fuente de la cadena actual ni de la línea base cambió' };
  // Se ordena y se recorta ANTES de resolver claves (cada resolución de clave es de la versión, no de la fila: ya está memoizada).
  raw.sort((x, y) => Number(y.explains) - Number(x.explains) || y.delta - x.delta || x.s.ordinal - y.s.ordinal || (x.s.dataset < y.s.dataset ? -1 : x.s.dataset > y.s.dataset ? 1 : 0));
  const top: RootCauseCandidate[] = raw.slice(0, MAX_CANDIDATES).map((c) => {
    const v = lookupOf(run).versionByKey.get(`${c.s.dataset}@${c.s.version}`);
    return { source: { dataset: c.s.dataset, version: c.s.version, ordinal: c.s.ordinal, key: v ? (versionKeys(run, v)[c.s.ordinal - 1] ?? '') : '' }, column: chain.srcColumn, before: c.before, after: c.after, explainsDelta: c.explains, propagatedTo: [], ...(c.disposition ? { disposition: c.disposition } : {}) };
  });  let propagation: GraphResult = emptyProp;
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
