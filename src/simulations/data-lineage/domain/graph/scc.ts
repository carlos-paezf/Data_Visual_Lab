/**
 * Componentes fuertemente conexas con Tarjan ITERATIVO (sin recursión: no desborda la pila con 50 000 nodos) y camino
 * testigo de cada ciclo (I8). Genérico y sin nombres de dominio.
 *
 * No se promete enumerar todos los ciclos (explosión exponencial): se informa un camino testigo por componente cíclica,
 * hasta `maxReports`, y el número TOTAL de componentes cíclicas.
 */
import type { Csr } from './csr';

export interface SccOptions {
  readonly edgeAllowed?: (edge: number) => boolean;
  readonly nodeAllowed?: (node: number) => boolean;
}
export interface SccResult {
  /** Componente de cada nodo (−1 si el nodo está excluido). Los ids salen en orden topológico INVERSO (primero los sumideros). */
  readonly comp: Int32Array;
  readonly count: number;
  readonly sizes: Int32Array;
}

export function stronglyConnected(g: Csr, opts: SccOptions = {}): SccResult {
  const { edgeAllowed, nodeAllowed } = opts;
  const n = g.n;
  const index = new Int32Array(n).fill(-1);
  const low = new Int32Array(n);
  const onStack = new Uint8Array(n);
  const comp = new Int32Array(n).fill(-1);
  const stack = new Int32Array(n);
  const callStack = new Int32Array(n);
  const ptr = new Int32Array(n);
  const sizes: number[] = [];
  let sp = 0;
  let csp = 0;
  let counter = 0;
  let compCount = 0;

  const open = (v: number): void => {
    index[v] = low[v] = counter++;
    stack[sp++] = v;
    onStack[v] = 1;
    ptr[v] = g.outStart[v];
    callStack[csp++] = v;
  };

  for (let root = 0; root < n; root++) {
    if (index[root] >= 0 || (nodeAllowed && !nodeAllowed(root))) continue;
    open(root);
    while (csp > 0) {
      const v = callStack[csp - 1];
      if (ptr[v] < g.outStart[v + 1]) {
        const e = g.outEdges[ptr[v]++];
        if (edgeAllowed && !edgeAllowed(e)) continue;
        const w = g.edgeTo[e];
        if (nodeAllowed && !nodeAllowed(w)) continue;
        if (index[w] < 0) open(w);
        else if (onStack[w] === 1 && index[w] < low[v]) low[v] = index[w];
      } else {
        if (low[v] === index[v]) {
          let size = 0;
          for (;;) {
            const w = stack[--sp];
            onStack[w] = 0;
            comp[w] = compCount;
            size++;
            if (w === v) break;
          }
          sizes.push(size);
          compCount++;
        }
        csp--;
        if (csp > 0) {
          const u = callStack[csp - 1];
          if (low[v] < low[u]) low[u] = low[v];
        }
      }
    }
  }
  return { comp, count: compCount, sizes: Int32Array.from(sizes) };
}

export interface CycleFinding {
  /** Camino cerrado: el primer nodo se repite al final (`[a, b, a]`; un autobucle es `[a, a]`). */
  readonly witness: readonly number[];
  readonly size: number;
}
export interface CycleScan {
  readonly cycles: readonly CycleFinding[];
  /** Componentes cíclicas halladas (tamaño > 1 o con autobucle), aunque no todas lleven informe. */
  readonly cyclicComponents: number;
}

/** Componentes cíclicas (tamaño > 1 o autobucle) de `scc`, ordenadas por su nodo de menor índice. */
export function cyclicComponents(g: Csr, scc: SccResult, opts: SccOptions = {}): number[] {
  const hasSelf = new Uint8Array(scc.count);
  for (let e = 0; e < g.m; e++) {
    if (opts.edgeAllowed && !opts.edgeAllowed(e)) continue;
    const a = g.edgeFrom[e];
    if (a === g.edgeTo[e] && scc.comp[a] >= 0) hasSelf[scc.comp[a]] = 1;
  }
  const minNode = new Int32Array(scc.count).fill(-1);
  for (let v = 0; v < g.n; v++) {
    const c = scc.comp[v];
    if (c >= 0 && minNode[c] < 0) minNode[c] = v;
  }
  const out: number[] = [];
  for (let c = 0; c < scc.count; c++) if (scc.sizes[c] > 1 || hasSelf[c] === 1) out.push(c);
  out.sort((a, b) => minNode[a] - minNode[b]);
  return out;
}

/** Camino testigo más corto que cierra un ciclo por el nodo de menor índice de la componente `c`. */
function witnessOf(g: Csr, scc: SccResult, c: number, opts: SccOptions): number[] {
  let rep = -1;
  for (let v = 0; v < g.n; v++) {
    if (scc.comp[v] === c) {
      rep = v;
      break;
    }
  }
  const parent = new Map<number, number>([[rep, -1]]);
  const queue: number[] = [rep];
  for (let qi = 0; qi < queue.length; qi++) {
    const u = queue[qi];
    for (let i = g.outStart[u]; i < g.outStart[u + 1]; i++) {
      const e = g.outEdges[i];
      if (opts.edgeAllowed && !opts.edgeAllowed(e)) continue;
      const w = g.edgeTo[e];
      if (scc.comp[w] !== c) continue;
      if (w === rep) {
        const path: number[] = [];
        for (let x = u; x !== -1; x = parent.get(x) ?? -1) path.push(x);
        path.reverse();
        path.push(rep); // [rep, …, u, rep]
        return path;
      }
      if (!parent.has(w)) {
        parent.set(w, u);
        queue.push(w);
      }
    }
  }
  return [rep, rep];
}

export function findCycles(g: Csr, maxReports: number, opts: SccOptions = {}): CycleScan {
  const scc = stronglyConnected(g, opts);
  const cyc = cyclicComponents(g, scc, opts);
  const cycles = cyc.slice(0, Math.max(0, maxReports)).map((c) => ({ witness: witnessOf(g, scc, c, opts), size: scc.sizes[c] }));
  return { cycles, cyclicComponents: cyc.length };
}
