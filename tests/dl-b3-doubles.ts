/**
 * Dobles de B3: una `queryLineage` DE PRUEBA (no es B2) que contesta lo que los detectores, el laboratorio y los
 * invariantes necesitan, reconstruyendo el grafo conciliado a partir del `PipelineRun` real (o del fixture `miniRun`) y
 * usando el oráculo para contribuciones y causa raíz. Es una ESPECIFICACIÓN POR EJEMPLO del contrato que B2 debe cumplir
 * (estados `declared`/`unknown` por pérdida de evidencia, discrepancias, ciclos, multiplicidad, impacto potencial y efectivo).
 *
 * Reglas del doble, deliberadamente simples:
 *  - Una arista emitida es `confirmed`; una arista del catálogo que no se emitió es `declared` (`evidence-lost` +
 *    `unverifiable` si alguna ejecución perdió su evidencia; si no, `catalog-only` + `contradicted-by-run`).
 *  - Una arista emitida que el catálogo no declara lleva `discrepancy: 'not-in-catalog'`.
 *  - La clasificación `restricted` se propaga por aristas `value` de columna (confirmadas o declaradas).
 */
import { formatEdgeId, formatTableId, parseNodeId } from '../src/simulations/data-lineage/domain/ids';
import { lastOkEpoch } from '../src/simulations/data-lineage/domain/incidents';
import { readCell } from '../src/simulations/data-lineage/domain/metrics';
import { cellKey, oracleCells, oracleStateAt, oracleSummary } from '../src/simulations/data-lineage/domain/reference';
import type { Change, EdgeKind, Level, LinkStatus, PipelineConfig } from '../src/simulations/data-lineage/domain/contract';
import type { LineageEdge, LineageNode, LineageQuery, LineageResult, NodeId, PipelineRun, QueryContext, QueryLineageFn, Truncation } from '../src/simulations/data-lineage/domain/types';

const keyOf = (e: { from: string; to: string; level: string }): string => `${e.level}|${e.from}|${e.to}`;
const DATA_KINDS: readonly EdgeKind[] = ['value', 'control', 'filter', 'integration'];

/** Grafo conciliado del doble. */
export function reconciled(run: PipelineRun): readonly LineageEdge[] {
  const catalogKeys = new Set(run.catalog.edges.map(keyOf));
  const out: LineageEdge[] = run.emitted.edges.map((e) => (DATA_KINDS.includes(e.kind) && (e.level === 'table' || e.level === 'column') && !catalogKeys.has(keyOf(e)) ? { ...e, discrepancy: 'not-in-catalog' as const } : e));
  const emitted = new Set(run.emitted.edges.map(keyOf));
  const lost = run.runs.some((r) => !r.evidencePresent);
  for (const c of run.catalog.edges) {
    if (emitted.has(keyOf(c))) continue;
    out.push({
      id: formatEdgeId({ from: c.from, kind: c.kind, role: c.role, to: c.to }),
      from: c.from,
      to: c.to,
      kind: c.kind,
      role: c.role,
      level: c.level,
      status: 'declared',
      reason: lost ? 'evidence-lost' : 'catalog-only',
      discrepancy: lost ? 'unverifiable' : 'contradicted-by-run',
      evidence: [],
    });
  }
  return out;
}

function restrictedColumns(run: PipelineRun, edges: readonly LineageEdge[]): ReadonlySet<string> {
  const set = new Set<string>();
  for (const [col, cls] of Object.entries(run.catalog.classification)) if (cls === 'restricted') set.add(`col:${col}`);
  let grew = true;
  while (grew) {
    grew = false;
    for (const e of edges) if (e.kind === 'value' && e.level === 'column' && set.has(e.from) && !set.has(e.to)) (set.add(e.to), (grew = true));
  }
  return set;
}

function nodeOf(run: PipelineRun, id: NodeId, restricted: ReadonlySet<string>): LineageNode {
  const found = run.emitted.nodes.find((n) => n.id === id);
  const base: LineageNode = found ?? ((): LineageNode => {
    const p = parseNodeId(id);
    const level: Level = p?.kind === 'col' ? 'column' : p?.kind === 'tbl' ? 'table' : 'record';
    return { id, level, label: id, ...(p && 'dataset' in p ? { dataset: p.dataset } : {}), ...(p?.kind === 'col' ? { column: p.column } : {}) };
  })();
  if (base.level !== 'column') return base;
  return { ...base, classification: restricted.has(id) ? 'restricted' : 'internal' };
}

const truncation = (nodes: number, edges: number): Truncation => ({ totalNodes: nodes, shownNodes: nodes, hiddenNodes: 0, totalEdges: edges, shownEdges: edges, hiddenEdges: 0, atDepth: null });

interface Walk {
  readonly edges: readonly LineageEdge[];
  readonly reached: readonly { node: LineageNode; depth: number; pathKinds: readonly EdgeKind[]; weakestStatus: LinkStatus }[];
  readonly cycles: readonly { witness: readonly NodeId[]; size: number }[];
}

function walk(run: PipelineRun, from: NodeId, dir: 'upstream' | 'downstream', f: { kinds?: readonly EdgeKind[]; levels?: readonly Level[]; statuses?: readonly LinkStatus[]; maxDepth: number }): Walk {
  const all = reconciled(run);
  const restricted = restrictedColumns(run, all);
  const usable = all.filter((e) => e.kind !== 'informative' && (f.kinds ? f.kinds.includes(e.kind) : e.kind !== 'execution') && (!f.levels || f.levels.includes(e.level)) && (!f.statuses || f.statuses.includes(e.status)));
  const next = (n: NodeId): LineageEdge[] => usable.filter((e) => (dir === 'downstream' ? e.from : e.to) === n);
  const depthOf = new Map<NodeId, number>([[from, 0]]);
  const seenEdges = new Map<string, LineageEdge>();
  const reached: Walk['reached'][number][] = [];
  let frontier: NodeId[] = [from];
  for (let d = 1; d <= f.maxDepth && frontier.length > 0; d++) {
    const nxt: NodeId[] = [];
    for (const n of frontier) {
      for (const e of next(n)) {
        seenEdges.set(e.id, e);
        const m = dir === 'downstream' ? e.to : e.from;
        if (!depthOf.has(m)) {
          depthOf.set(m, d);
          nxt.push(m);
          reached.push({ node: nodeOf(run, m, restricted), depth: d, pathKinds: [e.kind], weakestStatus: e.status });
        }
      }
    }
    frontier = nxt;
  }
  // Ciclos: un nodo alcanzado que puede volver a sí mismo; camino testigo por búsqueda en anchura.
  const cycles: Walk['cycles'][number][] = [];
  for (const start of [from, ...reached.map((r) => r.node.id)]) {
    if (cycles.length >= 5) break;
    const parent = new Map<NodeId, NodeId>();
    let fr: NodeId[] = [start];
    let closed: NodeId | null = null;
    const seen = new Set<NodeId>();
    while (fr.length > 0 && closed === null) {
      const nx: NodeId[] = [];
      for (const n of fr) {
        for (const e of next(n)) {
          const m = dir === 'downstream' ? e.to : e.from;
          if (m === start) {
            closed = n;
            break;
          }
          if (!seen.has(m)) (seen.add(m), parent.set(m, n), nx.push(m));
        }
        if (closed !== null) break;
      }
      fr = nx;
    }
    if (closed !== null) {
      const path: NodeId[] = [closed];
      while (path[0] !== start) path.unshift(parent.get(path[0]) as NodeId);
      if (!cycles.some((c) => c.witness.includes(start))) cycles.push({ witness: [...path, start], size: path.length });
    }
  }
  return { edges: [...seenEdges.values()], reached, cycles };
}

/** Época cuyas fuentes produjeron la versión `version` de `dataset` (o la última sana si no se da versión). */
function epochOfVersion(run: PipelineRun, dataset: string, version: number | undefined): number | null {
  if (version === undefined) return lastOkEpoch(run);
  const v = run.versions.find((x) => x.dataset === dataset && x.version === version);
  const r = v ? run.runs.find((x) => x.runId === v.producedBy) : undefined;
  return r ? r.epoch : null;
}

function withEpoch(config: PipelineConfig, change: Change): PipelineConfig {
  const last = config.epochs.length === 0 ? 0 : config.epochs[config.epochs.length - 1].at;
  return { ...config, epochs: [...config.epochs, { label: 'hipótesis', at: last + 1000, changes: [change], reprocess: true }] };
}

const CHANGE_SOURCE_DATASET = { ventas: 'ventas.transacciones', clientes: 'crm.clientes' } as const;

function answer(run: PipelineRun, q: LineageQuery, ctx: QueryContext): unknown {
  switch (q.kind) {
    case 'upstream':
    case 'downstream': {
      const w = walk(run, q.from, q.kind, { kinds: q.kinds, levels: q.levels, statuses: q.statuses, maxDepth: Math.min(q.maxDepth ?? 12, 12) });
      return { nodes: w.reached.map((r) => r.node), edges: w.edges, reached: w.reached, truncation: truncation(w.reached.length, w.edges.length), cycles: w.cycles };
    }
    case 'contributions': {
      if (q.cell.dataset !== 'ind.total_ventas') return null;
      const naive = ctx.resolution === 'naive-latest';
      const version = q.asOf?.kind === 'version' ? q.asOf.version : q.cell.version;
      const recordedEpoch = epochOfVersion(run, q.cell.dataset, version);
      const epoch = naive ? lastOkEpoch(run) : recordedEpoch;
      const st = epoch === null ? null : oracleStateAt(run.config, epoch);
      if (!st) return null;
      const s = oracleSummary(st.sources, st.rule, run.config.options);
      if (s.status !== 'ok') return null;
      const sum = s.totalContributors.reduce((a, c) => a + c.contribution, 0);
      const recorded = readCell(run, q.cell);
      const contributions = s.totalContributors.map((c) => ({ source: { dataset: 'ventas.transacciones', version: 1, ordinal: c.ordinal, key: c.txn }, via: [] as NodeId[], value: c.amount, multiplicity: c.multiplicity, status: 'confirmed' as const }));
      const evidenceLost = run.runs.some((r) => !r.evidencePresent);
      const reconstruction = recorded.kind !== 'value' || evidenceLost ? { kind: 'not-evaluable', reason: evidenceLost ? 'evidencia incompleta' : 'sin valor registrado', brokenAt: null } : sum === recorded.value ? { kind: 'exact', sum, level: 'silver' } : { kind: 'mismatch', sum, expected: recorded.value };
      return { cell: q.cell, value: recorded, contributions, distinctSources: contributions.length, reconstruction, related: [], truncation: truncation(contributions.length, 0) };
    }
    case 'rootCause': {
      const latest = lastOkEpoch(run);
      if (latest === null) return null;
      const epochs = [...new Set(run.runs.map((r) => r.epoch))].filter((e) => e < latest).sort((a, b) => a - b);
      const prev = epochs.length === 0 ? null : epochs[epochs.length - 1];
      const a = prev === null ? null : oracleStateAt(run.config, prev);
      const b = oracleStateAt(run.config, latest);
      const observed = readCell(run, q.cell);
      if (!a || !b || observed.kind !== 'value') return null;
      const delta = q.expected === undefined ? null : observed.value - q.expected;
      const candidates = b.sources.ventas.rows.flatMap((row, i) => {
        const before = a.sources.ventas.rows[i];
        const after = row['importe_cop'];
        const was = before ? before['importe_cop'] : null;
        if (typeof after !== 'number' || was === after) return [];
        return [{ source: { dataset: 'ventas.transacciones', version: 1, ordinal: i + 1, key: String(row['txn']) }, column: 'importe_cop', before: typeof was === 'number' ? was : null, after, explainsDelta: delta !== null && typeof was === 'number' && after - was === delta, propagatedTo: [formatTableId('gold.ventas_ciudad'), formatTableId('ind.total_ventas'), formatTableId('consumer.tablero')] }];
      });
      return { candidates, propagation: { nodes: [], edges: [], reached: [], truncation: truncation(0, 0), cycles: [] } };
    }
    case 'impact': {
      if (q.mode !== 'effective' || !ctx.rerun) return null;
      const re = ctx.rerun(withEpoch(run.config, q.change));
      if (re.status !== 'ok') return null;
      const be = lastOkEpoch(run);
      const af = lastOkEpoch(re.run);
      const sa = be === null ? null : oracleStateAt(run.config, be);
      const sb = af === null ? null : oracleStateAt(re.run.config, af);
      if (!sa || !sb) return null;
      const ca = oracleCells(oracleSummary(sa.sources, sa.rule, run.config.options));
      const cb = oracleCells(oracleSummary(sb.sources, sb.rule, re.run.config.options));
      const effectiveDatasets = new Set<string>();
      for (const k of new Set([...Object.keys(ca), ...Object.keys(cb)])) if (ca[k] !== cb[k]) effectiveDatasets.add(k.split('|')[0]);
      // Potencial: cierre por aristas de datos desde la columna cambiada (a nivel de columna y de tabla).
      const start = q.change.kind === 'set-cell' || q.change.kind === 'rename-column' ? (`col:${CHANGE_SOURCE_DATASET[q.change.source]}.${q.change.kind === 'set-cell' ? q.change.column : q.change.from}` as NodeId) : null;
      const reachedDatasets = new Set<string>();
      if (start) {
        const edges = reconciled(run).filter((e) => e.level === 'column' && e.status === 'confirmed' && DATA_KINDS.includes(e.kind));
        const seen = new Set<NodeId>([start]);
        const queue: NodeId[] = [start];
        while (queue.length > 0) {
          const n = queue.shift() as NodeId;
          const p = parseNodeId(n);
          if (p && 'dataset' in p) {
            reachedDatasets.add(p.dataset);
          }
          for (const e of edges) if (e.from === n && !seen.has(e.to)) (seen.add(e.to), queue.push(e.to));
        }
      }
      const item = (dataset: string) => ({ node: { id: formatTableId(dataset as never), level: 'table' as const, label: dataset, dataset }, pathKinds: [] as EdgeKind[], narrowing: 'column-wide' as const });
      const potential = [...reachedDatasets].sort().map(item);
      const effective = [...effectiveDatasets].sort().map(item);
      const falseNegatives = effective.filter((x) => !reachedDatasets.has(x.node.dataset));
      return {
        mode: 'effective',
        potential,
        effective,
        reachableUnchanged: potential.filter((x) => !effectiveDatasets.has(x.node.dataset)),
        falseNegatives,
        precision: potential.length === 0 ? null : { effectiveInPotential: effective.length - falseNegatives.length, potential: potential.length },
        rowsToReprocess: potential.length,
        rowsTotal: run.versions.length,
        truncation: truncation(potential.length, 0),
      };
    }
    case 'explainPath':
      return null;
  }
}

/** `queryLineage` de prueba: nunca lanza; devuelve `not-evaluable` con motivo cuando el doble no cubre la consulta. */
export const fakeQueryLineage: QueryLineageFn = ((run: PipelineRun, query: LineageQuery, ctx: QueryContext): LineageResult => {
  try {
    const data = answer(run, query, ctx);
    if (data === null) return { status: 'not-evaluable', reason: 'el doble de pruebas no cubre esta consulta' };
    return { status: 'ok', query, data } as unknown as LineageResult;
  } catch {
    return { status: 'invalid', reason: 'fallo controlado del doble' };
  }
}) as unknown as QueryLineageFn;

/** Diff de celdas del oráculo como claves (ayuda para pruebas). */
export const cellsKey = cellKey;
