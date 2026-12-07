import { cityRowsOf } from './gold';
import type { LakeState, LineageEdge, LineageGraph, LineageNode, LineageNodeKind, LineageRelation } from './types';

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
};

export function buildLineage(state: LakeState): LineageGraph {
  const nodes = new Map<string, LineageNode>();
  const edges = new Map<string, LineageEdge>();
  const node = (id: string, kind: LineageNodeKind, label: string) => { if (!nodes.has(id)) nodes.set(id, { id, kind, label }); return id; };
  const edge = (from: string, to: string, relation: LineageRelation, cardinality: LineageEdge['cardinality'], confirmed = true) => {
    const key = `${from}|${to}|${relation}`;
    if (!edges.has(key)) edges.set(key, { from, to, relation, cardinality, confirmed });
  };
  const bronzeOf = new Map<string, string[]>(); // recordId → ids de nodos Bronze
  for (const b of state.bronze) {
    const id = node(nodeId.bronze(b.rowId), 'bronze-record', `${b.recordId} (${b.dataset})`);
    bronzeOf.set(b.recordId, [...(bronzeOf.get(b.recordId) ?? []), id]);
  }
  const rulesOf = new Map(state.silverVersions.flatMap((s) => s.checks.map((c) => [c.ruleId, c.ruleVersion] as const)));

  for (const sv of state.silverVersions) {
    const vId = node(nodeId.silverVersion(sv.version), 'version', `Silver@${sv.version}`);
    const run = node(nodeId.run(sv.runId), 'run', sv.runId);
    if (sv.catalogVersion) node(nodeId.catalog(sv.catalogVersion), 'version', `Catálogo ${sv.catalogVersion}`);
    edge(run, vId, 'produced-by', '1:N');
    if (sv.purged) {
      // Contenido purgado: el vínculo con Bronze se reconstruye del manifiesto de Gold (no está confirmado por la propia versión).
      continue;
    }
    for (const r of sv.rows) {
      const sId = node(nodeId.silver(sv.version, r.silverRowId), 'silver-row', `${r.txnId} (${r.recordId})`);
      for (const rowId of r.sourceRowIds) edge(nodeId.bronze(rowId), sId, 'derived-from', '1:1');
      for (const rule of r.appliedRules) edge(node(nodeId.rule(rule, rulesOf.get(rule) ?? '1'), 'rule', rule), sId, 'validated-by', '1:N');
      if (sv.catalogVersion && r.cityRaw !== null) edge(nodeId.catalog(sv.catalogVersion), sId, 'transformed-by', '1:N');
      for (const c of r.correctionIds) {
        const cid = node(`transform:correction:${c}`, 'transformation', `Corrección ${c}`);
        const cRow = state.bronze.find((b) => b.dataset === 'bronze.correcciones' && b.payload.correctionId === c);
        if (cRow) edge(nodeId.bronze(cRow.rowId), cid, 'derived-from', '1:1');
        edge(cid, sId, 'corrected-by', '1:1');
      }
      edge(run, sId, 'produced-by', '1:N');
      edge(sId, vId, 'version-of', 'N:1');
    }
    for (const q of sv.quarantine.filter((x) => x.category === 'duplicate-excess' && x.duplicateOf)) {
      const win = sv.rows.find((r) => r.recordId === q.duplicateOf);
      if (win) edge(nodeId.bronze(q.rowId), nodeId.silver(sv.version, win.silverRowId), 'duplicate-of', 'N:1');
    }
  }

  for (const g of state.goldVersions) {
    const vId = node(nodeId.goldVersion(g.productId, g.version), 'version', `${g.productId}@${g.version}`);
    const run = node(nodeId.run(g.manifest.runId), 'run', g.manifest.runId);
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
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

function reach(graph: LineageGraph, start: string, direction: 'up' | 'down', confirmedOnly: boolean): LineageNode[] {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const seen = new Set<string>([start]); const queue = [start];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const e of graph.edges) {
      if (confirmedOnly && !e.confirmed) continue;
      const [from, to] = direction === 'up' ? [e.to, e.from] : [e.from, e.to];
      if (from === cur && !seen.has(to)) { seen.add(to); queue.push(to); }
    }
  }
  seen.delete(start);
  return [...seen].sort().map((id) => byId.get(id)).filter((n): n is LineageNode => n !== undefined);
}

/** Todo lo que contribuyó al nodo (ascendientes transitivos): registros Bronze, filas Silver, reglas, catálogo, ejecuciones. */
export const contributorsOf = (graph: LineageGraph, id: string, opts: { confirmedOnly?: boolean } = {}): LineageNode[] => reach(graph, id, 'up', opts.confirmedOnly === true);
/** Todo lo que se ve afectado por el nodo (descendientes transitivos). */
export const impactOf = (graph: LineageGraph, id: string, opts: { confirmedOnly?: boolean } = {}): LineageNode[] => reach(graph, id, 'down', opts.confirmedOnly === true);
