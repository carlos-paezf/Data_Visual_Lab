/**
 * Caminos entre dos nodos (explainPath). Genérico y sin recursión.
 *
 * - `countPaths`: número de caminos por programación dinámica sobre el subgrafo alcanzable desde el origen y desde el
 *   que se alcanza el destino, con `checkedAdd` de `shared/numeric`. SATURA y lo declara (`saturated`) en lugar de
 *   desbordar. Si el subgrafo tiene un ciclo el conteo no está disponible y se explica el motivo (O14).
 * - `shortestPaths`: los `k` caminos simples más cortos, en orden no decreciente de longitud (A* con distancia exacta
 *   al destino como heurística), con presupuesto de expansiones para terminar siempre.
 */
import { checkedAdd } from '../../../../shared/numeric';
import { edgeRange, otherEnd } from './csr';
import type { Csr, Direction } from './csr';
import { cyclicComponents, stronglyConnected } from './scc';

export type PathCount = { readonly value: number; readonly saturated: boolean } | { readonly unavailable: string };

/** Nodos alcanzables desde start (1 = alcanzado). Se exporta para que explainPath los calcule UNA vez y los reutilice. */
export function reach(g: Csr, start: number, dir: Direction, allowed: ((e: number) => boolean) | undefined): Uint8Array {
  const seen = new Uint8Array(g.n);
  const queue: number[] = [start];
  seen[start] = 1;
  for (let qi = 0; qi < queue.length; qi++) {
    const r = edgeRange(g, queue[qi], dir);
    for (let i = r.from; i < r.to; i++) {
      const e = r.edges[i];
      if (allowed && !allowed(e)) continue;
      const v = otherEnd(g, e, dir);
      if (seen[v] === 0) {
        seen[v] = 1;
        queue.push(v);
      }
    }
  }
  return seen;
}

export function countPaths(g: Csr, src: number, dst: number, edgeAllowed?: (e: number) => boolean, pre?: { readonly fwd: Uint8Array; readonly bwd: Uint8Array }): PathCount {
  if (src === dst) return { value: 1, saturated: false };
  const fwd = pre?.fwd ?? reach(g, src, 'out', edgeAllowed);
  if (fwd[dst] === 0) return { value: 0, saturated: false };
  const bwd = pre?.bwd ?? reach(g, dst, 'in', edgeAllowed);
  const inSub = (v: number): boolean => fwd[v] === 1 && bwd[v] === 1;
  const sccOpts = { edgeAllowed, nodeAllowed: inSub };
  const scc = stronglyConnected(g, sccOpts);
  if (cyclicComponents(g, scc, sccOpts).length > 0) return { unavailable: 'el subgrafo entre los dos nodos contiene un ciclo: el número de caminos simples no se calcula' };
  // Orden topológico: los ids de Tarjan salen en orden inverso (primero los sumideros).
  const nodes: number[] = [];
  for (let v = 0; v < g.n; v++) if (scc.comp[v] >= 0) nodes.push(v);
  nodes.sort((a, b) => scc.comp[b] - scc.comp[a] || a - b);
  const cnt = new Float64Array(g.n);
  const sat = new Uint8Array(g.n);
  cnt[src] = 1;
  for (const u of nodes) {
    if (cnt[u] === 0 && sat[u] === 0) continue;
    for (let i = g.outStart[u]; i < g.outStart[u + 1]; i++) {
      const e = g.outEdges[i];
      if (edgeAllowed && !edgeAllowed(e)) continue;
      const v = g.edgeTo[e];
      if (!inSub(v)) continue;
      if (sat[u] === 1 || sat[v] === 1) {
        sat[v] = 1;
        cnt[v] = Number.MAX_SAFE_INTEGER;
        continue;
      }
      const r = checkedAdd(cnt[v], cnt[u]);
      if (r.ok) cnt[v] = r.value;
      else {
        sat[v] = 1;
        cnt[v] = Number.MAX_SAFE_INTEGER;
      }
    }
  }
  return { value: cnt[dst], saturated: sat[dst] === 1 };
}

export interface ShortestPathsResult {
  /** Cada camino es una lista de índices de arista, del origen al destino. */
  readonly paths: readonly (readonly number[])[];
  /** `false` si se agotó el presupuesto de expansiones antes de poder afirmar que no hay más caminos. */
  readonly complete: boolean;
}

interface PartialPath {
  readonly node: number;
  readonly edge: number;
  readonly parent: PartialPath | null;
  readonly len: number;
}

class MinHeap {
  private readonly keys: number[] = [];
  private readonly seqs: number[] = [];
  private readonly items: PartialPath[] = [];
  get size(): number {
    return this.items.length;
  }
  private less(i: number, j: number): boolean {
    return this.keys[i] < this.keys[j] || (this.keys[i] === this.keys[j] && this.seqs[i] < this.seqs[j]);
  }
  private swap(i: number, j: number): void {
    [this.keys[i], this.keys[j]] = [this.keys[j], this.keys[i]];
    [this.seqs[i], this.seqs[j]] = [this.seqs[j], this.seqs[i]];
    [this.items[i], this.items[j]] = [this.items[j], this.items[i]];
  }
  push(key: number, seq: number, item: PartialPath): void {
    this.keys.push(key);
    this.seqs.push(seq);
    this.items.push(item);
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(i, p)) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop(): PartialPath {
    const top = this.items[0];
    const last = this.items.length - 1;
    this.swap(0, last);
    this.items.pop();
    this.keys.pop();
    this.seqs.pop();
    let i = 0;
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let m = i;
      if (l < this.items.length && this.less(l, m)) m = l;
      if (r < this.items.length && this.less(r, m)) m = r;
      if (m === i) break;
      this.swap(i, m);
      i = m;
    }
    return top;
  }
}

export function shortestPaths(g: Csr, src: number, dst: number, k: number, maxLen: number, edgeAllowed?: (e: number) => boolean, expansionBudget = 200_000): ShortestPathsResult {
  if (k <= 0) return { paths: [], complete: true };
  if (src === dst) return { paths: [[]], complete: true };
  // Distancia exacta al destino (BFS hacia atrás): heurística admisible y consistente.
  const h = new Int32Array(g.n).fill(-1);
  const queue: number[] = [dst];
  h[dst] = 0;
  for (let qi = 0; qi < queue.length; qi++) {
    const r = edgeRange(g, queue[qi], 'in');
    for (let i = r.from; i < r.to; i++) {
      const e = r.edges[i];
      if (edgeAllowed && !edgeAllowed(e)) continue;
      const u = g.edgeFrom[e];
      if (h[u] < 0) {
        h[u] = h[queue[qi]] + 1;
        queue.push(u);
      }
    }
  }
  if (h[src] < 0) return { paths: [], complete: true };
  const heap = new MinHeap();
  let seq = 0;
  heap.push(h[src], seq++, { node: src, edge: -1, parent: null, len: 0 });
  const found: number[][] = [];
  let expansions = 0;
  while (heap.size > 0 && found.length < k) {
    if (expansions++ >= expansionBudget) return { paths: found, complete: false };
    const cur = heap.pop();
    if (cur.node === dst) {
      const path: number[] = [];
      for (let p: PartialPath | null = cur; p !== null && p.edge >= 0; p = p.parent) path.push(p.edge);
      found.push(path.reverse());
      continue;
    }
    if (cur.len >= maxLen) continue;
    for (let i = g.outStart[cur.node]; i < g.outStart[cur.node + 1]; i++) {
      const e = g.outEdges[i];
      if (edgeAllowed && !edgeAllowed(e)) continue;
      const v = g.edgeTo[e];
      if (h[v] < 0) continue;
      let onPath = false;
      for (let p: PartialPath | null = cur; p !== null; p = p.parent) {
        if (p.node === v) {
          onPath = true;
          break;
        }
      }
      if (onPath) continue;
      const len = cur.len + 1;
      if (len + h[v] > maxLen) continue;
      heap.push(len + h[v], seq++, { node: v, edge: e, parent: cur, len });
    }
  }
  return { paths: found, complete: found.length >= k || heap.size === 0 };
}
