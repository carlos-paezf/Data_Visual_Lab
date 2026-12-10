/**
 * Grafo en formato CSR (compressed sparse row) con arreglos tipados. Genérico: sin nombres de dominio (A11), apto para
 * una futura extracción a `shared/graph`. Los nodos son enteros 0..n−1 y las aristas enteros 0..m−1.
 *
 * Las aristas de cada nodo conservan el orden de su índice de arista (ordenación por conteo, estable), de modo que el
 * recorrido es determinista si quien construye el grafo ordena las aristas.
 */
export interface Csr {
  readonly n: number;
  readonly m: number;
  readonly edgeFrom: Int32Array;
  readonly edgeTo: Int32Array;
  /** `outEdges[outStart[u] .. outStart[u + 1] − 1]` son los índices de las aristas que salen de `u`. */
  readonly outStart: Int32Array;
  readonly outEdges: Int32Array;
  /** Ídem para las aristas que llegan a `u`. */
  readonly inStart: Int32Array;
  readonly inEdges: Int32Array;
}

/** Construye el CSR. Lanza `RangeError` si un extremo no es un entero en [0, n) (error de programación, no de datos). */
export function buildCsr(n: number, from: ArrayLike<number>, to: ArrayLike<number>): Csr {
  if (!Number.isSafeInteger(n) || n < 0 || from.length !== to.length) throw new RangeError('buildCsr: dimensiones inválidas');
  const m = from.length;
  const edgeFrom = new Int32Array(m);
  const edgeTo = new Int32Array(m);
  const outStart = new Int32Array(n + 1);
  const inStart = new Int32Array(n + 1);
  for (let e = 0; e < m; e++) {
    const a = from[e];
    const b = to[e];
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= n || b >= n) throw new RangeError('buildCsr: extremo fuera de rango');
    edgeFrom[e] = a;
    edgeTo[e] = b;
    outStart[a + 1]++;
    inStart[b + 1]++;
  }
  for (let i = 0; i < n; i++) {
    outStart[i + 1] += outStart[i];
    inStart[i + 1] += inStart[i];
  }
  const outEdges = new Int32Array(m);
  const inEdges = new Int32Array(m);
  const outFill = outStart.slice(0, n);
  const inFill = inStart.slice(0, n);
  for (let e = 0; e < m; e++) {
    outEdges[outFill[edgeFrom[e]]++] = e;
    inEdges[inFill[edgeTo[e]]++] = e;
  }
  return { n, m, edgeFrom, edgeTo, outStart, outEdges, inStart, inEdges };
}

export type Direction = 'out' | 'in';

/** Vecinos de `u` en la dirección dada: arreglo de aristas y rango [from, to). */
export function edgeRange(g: Csr, u: number, dir: Direction): { readonly edges: Int32Array; readonly from: number; readonly to: number } {
  return dir === 'out' ? { edges: g.outEdges, from: g.outStart[u], to: g.outStart[u + 1] } : { edges: g.inEdges, from: g.inStart[u], to: g.inStart[u + 1] };
}
/** Extremo opuesto de la arista `e` al recorrerla en la dirección `dir`. */
export function otherEnd(g: Csr, e: number, dir: Direction): number {
  return dir === 'out' ? g.edgeTo[e] : g.edgeFrom[e];
}
