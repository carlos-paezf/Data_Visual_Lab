/**
 * Reconciliación (O9, I4, I20): función PURA que une lo que EMITIERON las ejecuciones con lo que DECLARA el catálogo y
 * lo que INFIERE el registro de reglas, y asigna a cada arista su estado y su motivo.
 *
 *  1. Con evidencia de una ejecución que la conserva → `confirmed` (`run-evidence`). Una arista con evidencia vacía o
 *     solo de ejecuciones sin evidencia NUNCA es `confirmed`, diga lo que diga su campo `status` (I4).
 *  2. Sin evidencia pero declarada → `declared` (`catalog-only`, o `evidence-lost` si la ejecución perdió su evidencia).
 *  3. Sin catálogo pero con regla de inferencia → `inferred` (`inference:*`), solo si `options.inference`.
 *  4. Ni una ni otra → `unknown` (`no-evidence`), hacia un nodo centinela `unk:`.
 *
 * Discrepancias: `not-in-catalog` (confirmada y ausente del catálogo: incidente 1), `contradicted-by-run` (declarada,
 * pero la última ejecución completa del destino no la emitió: incidente 2) y `unverifiable` (la ejecución perdió su
 * evidencia, E6, o no declara exhaustivamente lo que leyó).
 *
 * E6 / I20: una ejecución con `evidencePresent = false` no emite aristas. Aquí se RECONSTRUYEN desde el catálogo (declaradas)
 * y desde su `RunRecord` (aristas de ejecución, declaradas por el registro que sobrevivió) para que el número de aristas
 * se conserve y solo cambien `status` y `reason`. Los pares de tablas que el catálogo no cubre quedan `unknown`.
 */
import { isRoleValidForKind } from '../contract';
import type { CatalogEdge, EvidenceRef, LineageEdge, LineageNode, NodeId, PipelineRun, RunRecord } from '../types';
import { formatEdgeId, formatRunNodeId, formatTableId, formatUnknownId, formatVersionNodeId, parseNodeId } from '../ids';
import { inferEdges } from './infer';
import { datasetOfNode, nodeFor } from './nodes';

export interface ReconcileStats {
  readonly confirmed: number;
  readonly declared: number;
  readonly inferred: number;
  readonly unknown: number;
  readonly notInCatalog: number;
  readonly contradictedByRun: number;
  readonly unverifiable: number;
  /** Aristas emitidas descartadas por extremos no canónicos, rol inválido o repetición. */
  readonly dropped: number;
}
export interface ReconcileResult {
  readonly nodes: readonly LineageNode[];
  readonly edges: readonly LineageEdge[];
  readonly stats: ReconcileStats;
}
export interface ReconcileOptions {
  /** Anula `run.config.options.inference`. */
  readonly inference?: boolean;
}

const CATALOG_KINDS: ReadonlySet<string> = new Set(['value', 'control', 'filter', 'integration']);
/** Quita la versión de un nodo de regla (`rule:id@2` → `rule:id`): el catálogo declara la regla, no cada una de sus versiones. */
const withoutRuleVersion = (id: string): string => (id.startsWith('rule:') ? id.replace(/@\d+$/, '') : id);
const normKey = (from: string, kind: string, role: string, to: string): string => `${withoutRuleVersion(from)}|${kind}|${role}|${withoutRuleVersion(to)}`;
const levelEdge = (l: LineageEdge['level']): boolean => l === 'table' || l === 'column';

interface Draft {
  from: NodeId;
  to: NodeId;
  kind: LineageEdge['kind'];
  role: LineageEdge['role'];
  level: LineageEdge['level'];
  cardinality?: LineageEdge['cardinality'];
  conflict?: boolean;
  evidence: EvidenceRef[];
}

export function reconcile(run: PipelineRun, options: ReconcileOptions = {}): ReconcileResult {
  const runById = new Map<string, RunRecord>();
  for (const r of run.runs) if (!runById.has(r.runId)) runById.set(r.runId, r);

  // Catálogo por clave normalizada (las reglas se comparan sin versión: E4 crea la versión 2).
  const catalogByKey = new Map<string, CatalogEdge>();
  for (const ce of run.catalog.edges) catalogByKey.set(normKey(ce.from, ce.kind, ce.role, ce.to), ce);
  const hasCatalog = catalogByKey.size > 0;

  // Última ejecución exitosa que produjo cada dataset.
  const lastProducer = new Map<string, RunRecord>();
  for (const r of run.runs) {
    if (r.status !== 'succeeded') continue;
    for (const o of r.outputs) {
      const prev = lastProducer.get(o.dataset);
      if (!prev || r.finishedAt >= prev.finishedAt) lastProducer.set(o.dataset, r);
    }
  }

  let dropped = 0;
  const drafts = new Map<string, Draft>();
  for (const e of run.emitted.edges) {
    if (parseNodeId(e.from) === null || parseNodeId(e.to) === null || !isRoleValidForKind(e.kind, e.role)) {
      dropped++;
      continue;
    }
    const id = formatEdgeId({ from: e.from, kind: e.kind, role: e.role, to: e.to });
    const d = drafts.get(id);
    if (d) {
      d.evidence.push(...e.evidence);
      dropped++;
      continue;
    }
    drafts.set(id, { from: e.from, to: e.to, kind: e.kind, role: e.role, level: e.level, cardinality: e.cardinality, conflict: e.conflict, evidence: [...e.evidence] });
  }

  const out = new Map<string, LineageEdge>();
  const put = (e: LineageEdge): void => {
    if (!out.has(e.id)) out.set(e.id, e);
  };
  const base = (d: Draft, id: string): Pick<LineageEdge, 'id' | 'from' | 'to' | 'kind' | 'role' | 'level'> & Partial<LineageEdge> => ({
    id: id as LineageEdge['id'],
    from: d.from,
    to: d.to,
    kind: d.kind,
    role: d.role,
    level: d.level,
    ...(d.cardinality ? { cardinality: d.cardinality } : {}),
    ...(d.conflict !== undefined ? { conflict: d.conflict } : {}),
  });

  const matched = new Set<string>(); // claves normalizadas de aristas confirmadas o declaradas
  for (const [id, d] of drafts) {
    const key = normKey(d.from, d.kind, d.role, d.to);
    const valid = d.evidence.filter((ev) => runById.get(ev.runId)?.evidencePresent === true);
    const catalogLevel = levelEdge(d.level) && CATALOG_KINDS.has(d.kind);
    const inCatalog = catalogByKey.has(key);
    if (valid.length > 0) {
      put({ ...base(d, id), status: 'confirmed', reason: 'run-evidence', evidence: valid, ...(catalogLevel && hasCatalog && !inCatalog ? { discrepancy: 'not-in-catalog' as const } : {}) } as LineageEdge);
      matched.add(key);
    } else if (inCatalog) {
      const lost = d.evidence.some((ev) => runById.has(ev.runId));
      put({ ...base(d, id), status: 'declared', reason: lost ? 'evidence-lost' : 'catalog-only', evidence: [], ...(lost ? { discrepancy: 'unverifiable' as const } : {}) } as LineageEdge);
      matched.add(key);
    } else {
      // Ni evidencia ni catálogo: desconocida, con el origen sustituido por el centinela de su dataset.
      const ds = datasetOfNode(d.from);
      const from = (ds !== null ? formatUnknownId(ds) : d.from) as NodeId;
      const nd: Draft = { ...d, from };
      const nid = formatEdgeId({ from, kind: d.kind, role: d.role, to: d.to });
      put({ ...base(nd, nid), status: 'unknown', reason: 'no-evidence', evidence: [] } as LineageEdge);
    }
  }

  // Aristas declaradas que ninguna ejecución emitió.
  for (const ce of run.catalog.edges) {
    const key = normKey(ce.from, ce.kind, ce.role, ce.to);
    if (matched.has(key)) continue;
    const id = formatEdgeId({ from: ce.from, kind: ce.kind, role: ce.role, to: ce.to });
    const targetDs = datasetOfNode(ce.to);
    const last = targetDs === null ? undefined : lastProducer.get(targetDs);
    let reason: LineageEdge['reason'] = 'catalog-only';
    let discrepancy: LineageEdge['discrepancy'];
    if (last) {
      if (!last.evidencePresent) {
        reason = 'evidence-lost';
        discrepancy = 'unverifiable';
      } else if (!last.readsComplete) discrepancy = 'unverifiable';
      else discrepancy = 'contradicted-by-run';
    }
    put({ id, from: ce.from, to: ce.to, kind: ce.kind, role: ce.role, level: ce.level, status: 'declared', reason, evidence: [], ...(discrepancy ? { discrepancy } : {}) });
    matched.add(key);
  }

  // Ejecuciones con evidencia perdida: aristas de ejecución desde el registro que sobrevivió y pares de tablas sin catálogo.
  const tablePairs = new Set<string>();
  for (const e of out.values()) if (e.level === 'table' && e.kind === 'value') tablePairs.add(`${e.from}|${e.to}`);
  for (const r of run.runs) {
    if (r.evidencePresent) continue;
    let runNode: NodeId;
    try {
      runNode = formatRunNodeId(r.runId);
    } catch {
      continue;
    }
    const decl = (from: NodeId, to: NodeId, role: 'consumed' | 'produced'): void => {
      const id = formatEdgeId({ from, kind: 'execution', role, to });
      put({ id, from, to, kind: 'execution', role, level: 'run', status: 'declared', reason: 'evidence-lost', discrepancy: 'unverifiable', evidence: [] });
    };
    for (const i of r.inputs) decl(formatVersionNodeId(i), runNode, 'consumed');
    for (const o of r.outputs) decl(runNode, formatVersionNodeId(o), 'produced');
    for (const i of r.inputs) {
      for (const o of r.outputs) {
        if (tablePairs.has(`${formatTableId(i.dataset)}|${formatTableId(o.dataset)}`)) continue;
        const from = formatUnknownId(i.dataset);
        const to = formatTableId(o.dataset);
        const id = formatEdgeId({ from, kind: 'value', role: 'copy', to });
        put({ id, from, to, kind: 'value', role: 'copy', level: 'table', status: 'unknown', reason: 'no-evidence', evidence: [] });
      }
    }
  }

  // Inferencia (solo si está activada): sugerencias sobre pares de columnas sin arista de valor conocida.
  if (options.inference ?? run.config.options.inference) {
    const existing = new Set<string>();
    for (const e of out.values()) if (e.level === 'column' && e.kind === 'value') existing.add(`${e.from.slice(4)}|${e.to.slice(4)}`);
    for (const ie of inferEdges(run, existing)) {
      const id = formatEdgeId({ from: ie.from, kind: 'value', role: ie.role, to: ie.to });
      put({ id, from: ie.from, to: ie.to, kind: 'value', role: ie.role, level: 'column', status: 'inferred', reason: ie.reason, evidence: [] });
    }
  }

  // Nodos: los emitidos válidos y los que aparecen en alguna arista.
  const nodes = new Map<string, LineageNode>();
  for (const n of run.emitted.nodes) if (parseNodeId(n.id) !== null && !nodes.has(n.id)) nodes.set(n.id, n);
  const edges = [...out.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const e of edges) {
    for (const id of [e.from, e.to]) {
      if (nodes.has(id)) continue;
      const n = nodeFor(id);
      if (n) nodes.set(id, n);
    }
  }
  const count = (f: (e: LineageEdge) => boolean): number => edges.reduce((a, e) => a + (f(e) ? 1 : 0), 0);
  return {
    nodes: [...nodes.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    edges,
    stats: {
      confirmed: count((e) => e.status === 'confirmed'),
      declared: count((e) => e.status === 'declared'),
      inferred: count((e) => e.status === 'inferred'),
      unknown: count((e) => e.status === 'unknown'),
      notInCatalog: count((e) => e.discrepancy === 'not-in-catalog'),
      contradictedByRun: count((e) => e.discrepancy === 'contradicted-by-run'),
      unverifiable: count((e) => e.discrepancy === 'unverifiable'),
      dropped,
    },
  };
}
