/**
 * Recorrido en anchura POR NIVELES con presupuesto (O14). Genérico y seguro ante ciclos (conjunto de visitados, sin
 * recursión): termina siempre en O(V + E) y respeta `maxDepth`: no MUESTRA nada más allá, pero lo CUENTA (nodos y aristas
 * ocultos por profundidad, con `atDepth = maxDepth + 1`).
 *
 * Presupuesto: se recorre todo el alcance (hasta `maxDepth`) para CONTAR, y luego se selecciona lo mostrado nivel a
 * nivel: el resultado es completo hasta la profundidad `atDepth − 1` y trunca `atDepth`. «Nunca ocultar sin contar»
 * (I18): `shownNodes + hiddenNodes = totalNodes` y `shownEdges + hiddenEdges = totalEdges`.
 *
 * `revisit` existe solo para el gancho de mutación `skipCycleGuard`: desactiva el conjunto de visitados (con un tope de
 * visitas para que la propia prueba termine). En producción es `false`.
 */
import { edgeRange, otherEnd } from './csr';
import type { Csr, Direction } from './csr';

export interface TraverseOptions {
  readonly direction: Direction;
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxEdges: number;
  readonly edgeAllowed?: (edge: number) => boolean;
  readonly revisit?: boolean;
}

export interface TraverseResult {
  /** Nodos mostrados en orden de descubrimiento (el inicio es el primero). */
  readonly nodes: readonly number[];
  readonly depth: readonly number[];
  /** Posición (en `nodes`) del descubridor, o −1 para el inicio. */
  readonly parentPos: readonly number[];
  /** Arista por la que se descubrió el nodo, o −1 para el inicio. */
  readonly parentEdge: readonly number[];
  /** Aristas mostradas (ambos extremos mostrados), en orden de recorrido. */
  readonly edges: readonly number[];
  readonly totalNodes: number;
  readonly totalEdges: number;
  readonly hiddenNodes: number;
  readonly hiddenEdges: number;
  readonly atDepth: number | null;
}

export function traverse(g: Csr, start: number, opts: TraverseOptions): TraverseResult {
  const { direction, maxDepth, maxNodes, maxEdges, edgeAllowed } = opts;
  // Entradas de descubrimiento (una por nodo, o una por visita con `revisit`).
  const eNode: number[] = [start];
  const eParent: number[] = [-1];
  const eEdge: number[] = [-1];
  const eDepth: number[] = [0];
  const levels: number[][] = [[0]];
  const seen = opts.revisit ? null : new Uint8Array(g.n);
  if (seen) seen[start] = 1;
  const tEdge: number[] = [];
  const tDepth: number[] = [];
  const visitCap = opts.revisit ? Math.max(8, maxNodes * 4) : Infinity;

  for (let d = 0; d < maxDepth; d++) {
    const next: number[] = [];
    for (const entry of levels[d]) {
      const u = eNode[entry];
      const r = edgeRange(g, u, direction);
      for (let i = r.from; i < r.to; i++) {
        const e = r.edges[i];
        if (edgeAllowed && !edgeAllowed(e)) continue;
        const v = otherEnd(g, e, direction);
        tEdge.push(e);
        tDepth.push(d);
        if (seen) {
          if (seen[v] === 1) continue;
          seen[v] = 1;
        } else if (eNode.length >= visitCap) {
          continue;
        }
        eNode.push(v);
        eParent.push(entry);
        eEdge.push(e);
        eDepth.push(d + 1);
        next.push(eNode.length - 1);
      }
    }
    if (next.length === 0) break;
    levels.push(next);
  }

  // Lo que queda más allá de `maxDepth` también se CUENTA (I18: nunca ocultar sin contar): un recorrido solo de conteo desde la
  // frontera, sin mostrar nada. Con `revisit` (gancho de mutación sin conjunto de visitados) no se cuenta: no terminaría.
  let beyondNodes = 0;
  let beyondEdges = 0;
  if (seen && levels.length === maxDepth + 1) {
    let frontier = levels[maxDepth].map((x) => eNode[x]);
    while (frontier.length > 0) {
      const nextFrontier: number[] = [];
      for (const u of frontier) {
        const r = edgeRange(g, u, direction);
        for (let i = r.from; i < r.to; i++) {
          const e = r.edges[i];
          if (edgeAllowed && !edgeAllowed(e)) continue;
          beyondEdges++;
          const v = otherEnd(g, e, direction);
          if (seen[v] === 1) continue;
          seen[v] = 1;
          beyondNodes++;
          nextFrontier.push(v);
        }
      }
      frontier = nextFrontier;
    }
  }

  // Selección por niveles dentro del presupuesto de nodos.
  const shownEntries: number[] = [];
  let atDepth: number | null = null;
  for (let d = 0; d < levels.length; d++) {
    const room = maxNodes - shownEntries.length;
    const lvl = levels[d];
    if (lvl.length <= room) {
      for (const x of lvl) shownEntries.push(x);
    } else {
      for (let i = 0; i < room; i++) shownEntries.push(lvl[i]);
      atDepth = d;
      break;
    }
  }
  const posOfEntry = new Map<number, number>();
  shownEntries.forEach((x, i) => posOfEntry.set(x, i));
  const nodes = shownEntries.map((x) => eNode[x]);
  const depth = shownEntries.map((x) => eDepth[x]);
  const parentEdge = shownEntries.map((x) => eEdge[x]);
  const parentPos = shownEntries.map((x) => (eParent[x] < 0 ? -1 : (posOfEntry.get(eParent[x]) ?? -1)));

  // Aristas mostradas: ambos extremos mostrados; luego tope de aristas.
  const shownMask = new Uint8Array(g.n);
  for (const v of nodes) shownMask[v] = 1;
  const candidates: number[] = [];
  const candidateDepth: number[] = [];
  for (let i = 0; i < tEdge.length; i++) {
    const e = tEdge[i];
    const a = direction === 'out' ? g.edgeFrom[e] : g.edgeTo[e];
    const b = direction === 'out' ? g.edgeTo[e] : g.edgeFrom[e];
    if (shownMask[a] === 1 && shownMask[b] === 1) {
      candidates.push(e);
      candidateDepth.push(tDepth[i]);
    }
  }
  if (beyondNodes + beyondEdges > 0) atDepth = atDepth === null ? maxDepth + 1 : Math.min(atDepth, maxDepth + 1);
  let edges = candidates;
  if (candidates.length > maxEdges) {
    edges = candidates.slice(0, maxEdges);
    const cut = candidateDepth[maxEdges] + 1;
    atDepth = atDepth === null ? cut : Math.min(atDepth, cut);
  }
  return {
    nodes,
    depth,
    parentPos,
    parentEdge,
    edges,
    totalNodes: eNode.length + beyondNodes,
    totalEdges: tEdge.length + beyondEdges,
    hiddenNodes: eNode.length + beyondNodes - nodes.length,
    hiddenEdges: tEdge.length + beyondEdges - edges.length,
    atDepth,
  };
}
