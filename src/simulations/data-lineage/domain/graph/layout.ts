/**
 * Capas para la vista (grafo por columnas de izquierda a derecha). Genérico, determinista y sin recursión.
 *
 * Capa = camino más largo desde las fuentes en el grafo CONDENSADO (los ciclos colapsan en una sola capa), de modo que
 * los ciclos no rompen el diseño. Dentro de cada capa, orden por etiqueta y dos barridos de baricentro con desempate
 * estable, de modo que la misma entrada produce siempre la misma disposición.
 */
import { buildCsr } from './csr';
import { stronglyConnected } from './scc';

export interface LayerLayout {
  /** Capa de cada nodo (0 = sin predecesores). */
  readonly layerOf: Int32Array;
  /** Nodos de cada capa, ya ordenados. */
  readonly layers: readonly (readonly number[])[];
  /** Posición de cada nodo dentro de su capa. */
  readonly rowOf: Int32Array;
}

/** `labels[i]` es la etiqueta de ordenación del nodo `i` (el desempate final es el índice). */
export function layoutLayers(labels: readonly string[], from: readonly number[], to: readonly number[]): LayerLayout {
  const n = labels.length;
  const g = buildCsr(n, from, to);
  const scc = stronglyConnected(g);
  const compLayer = new Int32Array(scc.count);
  // Los ids de componente van en orden topológico inverso: se recorren de mayor a menor (fuentes primero).
  const byComp: number[][] = Array.from({ length: scc.count }, () => []);
  for (let v = 0; v < n; v++) byComp[scc.comp[v]].push(v);
  for (let c = scc.count - 1; c >= 0; c--) {
    for (const u of byComp[c]) {
      for (let i = g.outStart[u]; i < g.outStart[u + 1]; i++) {
        const w = g.edgeTo[g.outEdges[i]];
        const cw = scc.comp[w];
        if (cw !== c && compLayer[cw] < compLayer[c] + 1) compLayer[cw] = compLayer[c] + 1;
      }
    }
  }
  const layerOf = new Int32Array(n);
  let maxLayer = -1;
  for (let v = 0; v < n; v++) {
    layerOf[v] = compLayer[scc.comp[v]];
    if (layerOf[v] > maxLayer) maxLayer = layerOf[v];
  }
  const cmp = (a: number, b: number): number => (labels[a] < labels[b] ? -1 : labels[a] > labels[b] ? 1 : a - b);
  const layers: number[][] = Array.from({ length: maxLayer + 1 }, () => []);
  for (let v = 0; v < n; v++) layers[layerOf[v]].push(v);
  for (const l of layers) l.sort(cmp);
  const rowOf = new Int32Array(n);
  const reindex = (): void => {
    for (const l of layers) l.forEach((v, i) => (rowOf[v] = i));
  };
  reindex();
  // Baricentro respecto de los vecinos de la capa contigua (izquierda y derecha, alternando).
  const sweep = (order: readonly number[], useIn: boolean): void => {
    for (const li of order) {
      const l = layers[li];
      const score = new Map<number, number>();
      for (const v of l) {
        const start = useIn ? g.inStart[v] : g.outStart[v];
        const end = useIn ? g.inStart[v + 1] : g.outStart[v + 1];
        let sum = 0;
        let cnt = 0;
        for (let i = start; i < end; i++) {
          const e = useIn ? g.inEdges[i] : g.outEdges[i];
          const w = useIn ? g.edgeFrom[e] : g.edgeTo[e];
          if (layerOf[w] === li) continue;
          sum += rowOf[w];
          cnt++;
        }
        score.set(v, cnt === 0 ? rowOf[v] : sum / cnt);
      }
      l.sort((a, b) => (score.get(a) as number) - (score.get(b) as number) || cmp(a, b));
      l.forEach((v, i) => (rowOf[v] = i));
    }
  };
  const forward = layers.map((_, i) => i);
  sweep(forward, true);
  sweep([...forward].reverse(), false);
  reindex();
  return { layerOf, layers, rowOf };
}
