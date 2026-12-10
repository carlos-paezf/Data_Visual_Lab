/**
 * Índices de adyacencia por ejecución. `getGraphIndex` guarda el índice en un `WeakMap<PipelineRun, GraphIndex>` con la
 * IDENTIDAD de la ejecución, y solo si esa ejecución está congelada (ni la identidad ni el contenido pueden cambiar).
 *
 * Contraejemplo evitado: `medallion/domain/lineage.ts` valida su caché comparando LONGITUDES de nodos y aristas; un grafo
 * que cambia sin cambiar de tamaño devolvería un índice obsoleto. Aquí una ejecución sin congelar NO se cachea: cada
 * llamada reconstruye el índice a partir de su estado actual.
 *
 * Dos capas: la estructural (tablas, columnas, ejecuciones; el grafo reconciliado) y la completa (estructural + registros
 * materializados desde la procedencia por fila), que se construye solo si una consulta la necesita.
 */
import type { DatasetId } from '../contract';
import type { LineageEdge, LineageNode, PipelineRun } from '../types';
import { buildCsr } from './csr';
import type { Csr } from './csr';
import { buildProvIndex, buildRecordLayer } from './records';
import type { ProvIndex } from './records';
import { reconcile } from './reconcile';
import type { ReconcileStats } from './reconcile';
import { nodeFor } from './nodes';

export interface LayerIndex {
  readonly nodes: readonly LineageNode[];
  readonly edges: readonly LineageEdge[];
  readonly nodeIndex: ReadonlyMap<string, number>;
  readonly edgeIndex: ReadonlyMap<string, number>;
  readonly csr: Csr;
  /** Aristas descartadas al indexar (extremo ausente o id repetido). */
  readonly dropped: number;
}

export interface GraphIndex {
  readonly structural: LayerIndex;
  readonly stats: ReconcileStats;
  readonly prov: ProvIndex;
  /** Índices (en la capa estructural) de los nodos columna de cada dataset. */
  readonly columnsOf: ReadonlyMap<DatasetId, readonly number[]>;
  /** Capa completa (estructural + registros), construida bajo demanda. */
  full(): LayerIndex;
}

const byId = (a: { readonly id: string }, b: { readonly id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Construye una capa: ordena por id (determinismo ante cualquier orden de emisión), completa nodos y descarta lo inválido. */
export function buildLayer(nodesIn: readonly LineageNode[], edgesIn: readonly LineageEdge[]): LayerIndex {
  const nodeMap = new Map<string, LineageNode>();
  for (const n of nodesIn) if (!nodeMap.has(n.id)) nodeMap.set(n.id, n);
  let dropped = 0;
  const edgeMap = new Map<string, LineageEdge>();
  for (const e of edgesIn) {
    if (edgeMap.has(e.id)) {
      dropped++;
      continue;
    }
    let ok = true;
    for (const id of [e.from, e.to]) {
      if (nodeMap.has(id)) continue;
      const n = nodeFor(id);
      if (n) nodeMap.set(id, n);
      else ok = false;
    }
    if (!ok) {
      dropped++;
      continue;
    }
    edgeMap.set(e.id, e);
  }
  const nodes = [...nodeMap.values()].sort(byId);
  const edges = [...edgeMap.values()].sort(byId);
  const nodeIndex = new Map<string, number>();
  nodes.forEach((n, i) => nodeIndex.set(n.id, i));
  const edgeIndex = new Map<string, number>();
  edges.forEach((e, i) => edgeIndex.set(e.id, i));
  const from = edges.map((e) => nodeIndex.get(e.from) as number);
  const to = edges.map((e) => nodeIndex.get(e.to) as number);
  return { nodes, edges, nodeIndex, edgeIndex, csr: buildCsr(nodes.length, from, to), dropped };
}

export function buildGraphIndex(run: PipelineRun): GraphIndex {
  const rec = reconcile(run);
  const structural = buildLayer(rec.nodes, rec.edges);
  const prov = buildProvIndex(run);
  const columnsOf = new Map<DatasetId, number[]>();
  structural.nodes.forEach((n, i) => {
    if (n.level === 'column' && n.dataset !== undefined && n.id.startsWith('col:')) {
      const a = columnsOf.get(n.dataset);
      if (a) a.push(i);
      else columnsOf.set(n.dataset, [i]);
    }
  });
  let fullLayer: LayerIndex | null = null;
  return {
    structural,
    stats: rec.stats,
    prov,
    columnsOf,
    full(): LayerIndex {
      if (fullLayer === null) {
        const layer = buildRecordLayer(run, prov);
        fullLayer = buildLayer([...structural.nodes, ...layer.nodes], [...structural.edges, ...layer.edges]);
      }
      return fullLayer;
    },
  };
}

const cache = new WeakMap<PipelineRun, GraphIndex>();

/** `true` si la ejecución está congelada en sus contenedores principales (condición para cachear por identidad). */
export function isCacheable(run: PipelineRun): boolean {
  return (
    Object.isFrozen(run) &&
    Object.isFrozen(run.emitted) &&
    Object.isFrozen(run.emitted.edges) &&
    Object.isFrozen(run.emitted.nodes) &&
    Object.isFrozen(run.catalog) &&
    Object.isFrozen(run.catalog.edges) &&
    Object.isFrozen(run.provenance) &&
    Object.isFrozen(run.runs) &&
    Object.isFrozen(run.versions)
  );
}

export function getGraphIndex(run: PipelineRun): GraphIndex {
  if (!isCacheable(run)) return buildGraphIndex(run);
  let idx = cache.get(run);
  if (!idx) {
    idx = buildGraphIndex(run);
    cache.set(run, idx);
  }
  return idx;
}

/** Solo para pruebas: ¿hay un índice cacheado para esta ejecución? */
export function hasCachedIndex(run: PipelineRun): boolean {
  return cache.has(run);
}
