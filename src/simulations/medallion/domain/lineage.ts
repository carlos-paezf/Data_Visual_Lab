import { isProblem } from './gate';
import { cityRowsOf } from './gold';
import { RELATED_RELATIONS } from './types';
import type { LakeAction, LakeState, LineageEdge, LineageGraph, LineageNode, LineageNodeKind, LineageRelation, SilverRow, SilverVersion } from './types';

/**
 * Grafo de linaje entre capas. Las aristas van del origen al derivado. Nodos: registro Bronze, fila Silver, fila Gold,
 * indicador, regla, transformación, ejecución y versión. `confirmed` indica si la arista está respaldada por evidencia
 * registrada (`false` cuando se reconstruye a partir del manifiesto de una versión purgada).
 */

export const nodeId = {
  bronze: (rowId: string) => `bronze:${rowId}`,
  silver: (version: number, silverRowId: string) => `silver@${version}:${silverRowId}`,
  goldCity: (product: string, version: number, city: string) => `gold:${product}@${version}:${city}`,
  goldDetail: (product: string, version: number, recordId: string) => `gold:${product}@${version}:${recordId}`,
  indicator: (product: string, version: number, id: string) => `indicator:${product}@${version}:${id}`,
  rule: (ruleId: string, version: string) => `rule:${ruleId}@${version}`,
  run: (runId: string) => `run:${runId}`,
  catalog: (version: string) => `version:catalog:${version}`,
  silverVersion: (version: number) => `version:silver@${version}`,
  goldVersion: (product: string, version: number) => `version:gold:${product}@${version}`,
  /** R2-08: entrada de cuarentena de una versión de Silver. */
  quarantine: (silverVersion: number, entryId: string) => `quarantine:silver@${silverVersion}:${entryId}`,
  /** R2-08: registro válido retenido por un gate en una versión de Silver. */
  held: (silverVersion: number, rowId: string) => `held:silver@${silverVersion}:${rowId}`,
  /** R2-12: acción de gobernanza (restauración, rollback). */
  action: (actionId: string) => `action:${actionId}`,
};

/** Versión de cada regla con la que se produjo un Silver: la declarada por la ejecución; si no existe (versiones antiguas), la de sus comprobaciones; si no, «1». */
function ruleVersionsOf(sv: SilverVersion): ReadonlyMap<string, string> {
  const m = new Map<string, string>();
  for (const c of sv.checks) if (!m.has(c.ruleId)) m.set(c.ruleId, c.ruleVersion);
  for (const r of sv.ruleVersions ?? []) m.set(r.ruleId, r.version);
  return m;
}

export function buildLineage(state: LakeState): LineageGraph {
  const nodes = new Map<string, LineageNode>();
  const edges = new Map<string, LineageEdge>();
  const node = (id: string, kind: LineageNodeKind, label: string) => { if (!nodes.has(id)) nodes.set(id, { id, kind, label }); return id; };
  const edge = (from: string, to: string, relation: LineageRelation, cardinality: LineageEdge['cardinality'], confirmed = true) => {
    const key = `${from}|${to}|${relation}`;
    if (!edges.has(key)) edges.set(key, { from, to, relation, cardinality, confirmed, role: RELATED_RELATIONS.includes(relation) ? 'related' : 'contributor' });
  };
  const bronzeOf = new Map<string, string[]>(); // recordId → ids de nodos Bronze
  for (const b of state.bronze) {
    const id = node(nodeId.bronze(b.rowId), 'bronze-record', `${b.recordId} (${b.dataset})`);
    bronzeOf.set(b.recordId, [...(bronzeOf.get(b.recordId) ?? []), id]);
  }
  const bronzeByRowId = new Map(state.bronze.map((b) => [b.rowId, b] as const));
  // R2-12: acciones que crean versiones (restauración) o mueven el puntero (rollback), para atribuir la versión a la acción y no a la ejecución original.
  const restoredBy = new Map<string, LakeAction>();
  for (const a of state.actions ?? []) {
    if (a.kind === 'restore' && a.productId !== undefined) restoredBy.set(`${a.productId}@${a.details.to}`, a);
  }
  // N5: fila de Bronze de cada corrección (la primera), en lugar de buscarla por cada fila de Silver corregida.
  const correctionRow = new Map<string, string>();
  for (const b of state.bronze) if (b.dataset === 'bronze.correcciones' && !correctionRow.has(b.payload.correctionId)) correctionRow.set(b.payload.correctionId, b.rowId);

  for (const sv of state.silverVersions) {
    const vId = node(nodeId.silverVersion(sv.version), 'version', `Silver@${sv.version}`);
    const run = node(nodeId.run(sv.runId), 'run', sv.runId);
    if (sv.catalogVersion) node(nodeId.catalog(sv.catalogVersion), 'version', `Catálogo ${sv.catalogVersion}`);
    edge(run, vId, 'produced-by', '1:N');
    if (sv.purged) {
      // Contenido purgado: el vínculo con Bronze se reconstruye del manifiesto de Gold (no está confirmado por la propia versión).
      continue;
    }
    const rulesOf = ruleVersionsOf(sv);
    for (const r of sv.rows) {
      const sId = node(nodeId.silver(sv.version, r.silverRowId), 'silver-row', `${r.txnId} (${r.recordId})`);
      for (const rowId of r.sourceRowIds) edge(nodeId.bronze(rowId), sId, 'derived-from', '1:1');
      for (const rule of r.appliedRules) edge(node(nodeId.rule(rule, rulesOf.get(rule) ?? '1'), 'rule', rule), sId, 'validated-by', '1:N');
      if (sv.catalogVersion && r.cityRaw !== null) edge(nodeId.catalog(sv.catalogVersion), sId, 'transformed-by', '1:N');
      for (const c of r.correctionIds) {
        const cid = node(`transform:correction:${c}`, 'transformation', `Corrección ${c}`);
        const cRowId = correctionRow.get(c);
        if (cRowId !== undefined) edge(nodeId.bronze(cRowId), cid, 'derived-from', '1:1');
        edge(cid, sId, 'corrected-by', '1:1');
      }
      edge(run, sId, 'produced-by', '1:N');
      edge(sId, vId, 'version-of', 'N:1');
    }
    // R2-08: cada entrada de cuarentena y cada registro retenido tienen nodo y arista `rejected-by` hacia la regla (o condición) que lo rechazó o retuvo.
    const ruleNode = (ruleId: string, version: string) => node(nodeId.rule(ruleId, version), 'rule', ruleId);
    for (const q of sv.quarantine) {
      const qId = node(nodeId.quarantine(sv.version, q.entryId), 'quarantine-entry', `${q.recordId} en cuarentena (${q.category === 'duplicate-excess' ? 'duplicado excedente' : 'rechazado'}, Silver@${sv.version})`);
      if (bronzeByRowId.has(q.rowId)) edge(nodeId.bronze(q.rowId), qId, 'derived-from', '1:1');
      edge(qId, vId, 'version-of', 'N:1');
      for (const v of q.violations.length > 0 ? q.violations : [{ ruleId: q.ruleId, ruleVersion: q.ruleVersion }]) edge(qId, ruleNode(v.ruleId, v.ruleVersion), 'rejected-by', 'N:1');
    }
    const covered = new Set<string>([...sv.rows.flatMap((r) => r.sourceRowIds), ...sv.quarantine.map((q) => q.rowId)]);
    const heldRows = sv.processedRowIds.filter((id) => !covered.has(id) && bronzeByRowId.has(id));
    if (heldRows.length > 0) {
      const blockers = sv.gate.checks.filter((c) => isProblem(c) && c.severity === 'blocking');
      const reasons = blockers.length > 0 ? blockers : sv.gate.checks.filter((c) => isProblem(c) && c.recordId === undefined);
      const rulesHeld = [...new Map(reasons.map((c) => [`${c.ruleId}@${c.ruleVersion}`, c] as const)).values()];
      for (const rowId of heldRows) {
        const hId = node(nodeId.held(sv.version, rowId), 'held', `${bronzeByRowId.get(rowId)!.recordId} retenido (${sv.gate.decision}, Silver@${sv.version})`);
        edge(nodeId.bronze(rowId), hId, 'derived-from', '1:1'); edge(hId, vId, 'version-of', 'N:1');
        for (const c of rulesHeld) edge(hId, ruleNode(c.ruleId, c.ruleVersion), 'rejected-by', 'N:1');
      }
    }
    let winners: Map<string, SilverRow> | undefined;
    for (const q of sv.quarantine.filter((x) => x.category === 'duplicate-excess' && x.duplicateOf)) {
      if (!winners) { winners = new Map(); for (const r of sv.rows) if (!winners.has(r.recordId)) winners.set(r.recordId, r); }
      const win = winners.get(q.duplicateOf!);
      if (win) edge(nodeId.bronze(q.rowId), nodeId.silver(sv.version, win.silverRowId), 'duplicate-of', 'N:1');
    }
  }

  for (const g of state.goldVersions) {
    const vId = node(nodeId.goldVersion(g.productId, g.version), 'version', `${g.productId}@${g.version}`);
    const restored = g.manifest.restoredFrom !== undefined ? restoredBy.get(`${g.productId}@${g.version}`) : undefined;
    // R2-12: una versión restaurada la produce la acción de restauración (copia de otra versión), no la ejecución que creó el original.
    const run = restored
      ? node(nodeId.action(restored.actionId), 'action', `${restored.actionId} restauración de ${g.productId}@${restored.details.from} (${restored.by})`)
      : node(nodeId.run(g.manifest.runId), 'run', g.manifest.runId);
    if (restored) edge(nodeId.goldVersion(g.productId, Number(restored.details.from)), run, 'restored-from', '1:1');
    edge(run, vId, 'produced-by', '1:N');
    if (g.purged) {
      // Reconstrucción desde el manifiesto: Bronze → versión, sin evidencia de fila (confirmed = false).
      for (const rid of g.manifest.contributingRecordIds) for (const b of bronzeOf.get(rid) ?? []) edge(b, vId, 'derived-from', 'N:1', false);
      continue;
    }
    const sv = g.manifest.silverVersion;
    if (g.productId === 'ventas_por_ciudad') {
      const tId = node(`transform:aggregate-by-city@${g.version}`, 'transformation', 'Agregación por ciudad');
      const cities = cityRowsOf(g);
      for (const r of cities) {
        const gId = node(nodeId.goldCity(g.productId, g.version, r.city), 'gold-row', `${r.city}@${g.version}`);
        for (const sr of r.contributingSilverRowIds) edge(nodeId.silver(sv, sr), gId, 'aggregated-into', 'N:1');
        edge(tId, gId, 'transformed-by', '1:N'); edge(run, gId, 'produced-by', '1:N'); edge(gId, vId, 'version-of', 'N:1');
      }
      for (const i of g.indicators) {
        const iId = node(nodeId.indicator(g.productId, g.version, i.id), 'indicator', `${i.id}@${g.version}`);
        if (i.value !== null) for (const r of cities) edge(nodeId.goldCity(g.productId, g.version, r.city), iId, 'aggregated-into', 'N:1');
        edge(iId, vId, 'version-of', 'N:1');
      }
      const ind = (id: string) => nodeId.indicator(g.productId, g.version, id);
      if (g.indicators.some((i) => i.id === 'promedio' && i.value !== null)) {
        edge(ind('total'), ind('promedio'), 'derived-from', 'N:1'); edge(ind('transacciones'), ind('promedio'), 'derived-from', 'N:1');
      }
    } else {
      for (const r of g.rows) {
        if (r.kind !== 'detail') continue;
        const gId = node(nodeId.goldDetail(g.productId, g.version, r.recordId), 'gold-row', `${r.txnId}@${g.version}`);
        edge(nodeId.silver(sv, r.silverRowId), gId, 'derived-from', '1:1'); edge(run, gId, 'produced-by', '1:N'); edge(gId, vId, 'version-of', 'N:1');
      }
    }
  }
  // R2-12: los rollbacks no crean versión: la acción apunta a la versión a la que se movió el puntero.
  for (const a of state.actions ?? []) {
    if (a.kind !== 'rollback' || a.productId === undefined) continue;
    const act = node(nodeId.action(a.actionId), 'action', `${a.actionId} rollback de ${a.productId} a @${a.details.to} (${a.by})`);
    edge(act, nodeId.goldVersion(a.productId, Number(a.details.to)), 'rolled-back-to', '1:1');
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

/** Índices del grafo (N5): nodos por id y aristas por extremo, para recorrer solo los vecinos de cada nodo en lugar de todas las aristas. */
interface GraphIndex { readonly nodes: number; readonly edges: number; readonly byId: Map<string, LineageNode>; readonly out: Map<string, LineageEdge[]>; readonly into: Map<string, LineageEdge[]> }
const INDEXES = new WeakMap<LineageGraph, GraphIndex>();
function indexOf(graph: LineageGraph): GraphIndex {
  const cached = INDEXES.get(graph);
  if (cached && cached.nodes === graph.nodes.length && cached.edges === graph.edges.length) return cached;
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const out = new Map<string, LineageEdge[]>(); const into = new Map<string, LineageEdge[]>();
  const add = (m: Map<string, LineageEdge[]>, k: string, e: LineageEdge) => { const g = m.get(k); if (g) g.push(e); else m.set(k, [e]); };
  for (const e of graph.edges) { add(out, e.from, e); add(into, e.to, e); }
  const idx: GraphIndex = { nodes: graph.nodes.length, edges: graph.edges.length, byId, out, into };
  INDEXES.set(graph, idx);
  return idx;
}

function reach(graph: LineageGraph, start: string, direction: 'up' | 'down', confirmedOnly: boolean, includeRelated: boolean): LineageNode[] {
  const { byId, out, into } = indexOf(graph);
  const next = direction === 'up' ? into : out;
  const seen = new Set<string>([start]); const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    for (const e of next.get(queue[head]) ?? []) {
      if (confirmedOnly && !e.confirmed) continue;
      // R2-07 / R2-08: duplicados, correcciones y rechazos son relaciones informativas: no son contribuyentes de valor ni impacto salvo que se pidan.
      if (!includeRelated && e.role === 'related') continue;
      const to = direction === 'up' ? e.from : e.to;
      if (!seen.has(to)) { seen.add(to); queue.push(to); }
    }
  }
  seen.delete(start);
  return [...seen].sort().map((id) => byId.get(id)).filter((n): n is LineageNode => n !== undefined);
}

/** Todo lo que contribuyó al nodo (ascendientes transitivos): registros Bronze, filas Silver, reglas, catálogo, ejecuciones. */
export const contributorsOf = (graph: LineageGraph, id: string, opts: { confirmedOnly?: boolean; includeRelated?: boolean } = {}): LineageNode[] => reach(graph, id, 'up', opts.confirmedOnly === true, opts.includeRelated === true);
/** Todo lo que se ve afectado por el nodo (descendientes transitivos). */
export const impactOf = (graph: LineageGraph, id: string, opts: { confirmedOnly?: boolean; includeRelated?: boolean } = {}): LineageNode[] => reach(graph, id, 'down', opts.confirmedOnly === true, opts.includeRelated === true);
/** Nodos unidos al nodo por una arista «relacionado» (duplicado, corrección, rechazo; en cualquier sentido). No son contribuyentes de valor. */
export function relatedOf(graph: LineageGraph, id: string): LineageNode[] {
  const { byId, out, into } = indexOf(graph);
  const ids = new Set<string>();
  for (const e of out.get(id) ?? []) if (e.role === 'related') ids.add(e.to);
  for (const e of into.get(id) ?? []) if (e.role === 'related') ids.add(e.from);
  return [...ids].sort().map((x) => byId.get(x)).filter((n): n is LineageNode => n !== undefined);
}
