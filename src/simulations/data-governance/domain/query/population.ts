/**
 * Poblaciones (especificación §5.3, §5.4, I14): quién contribuye a cada celda entregada.
 *
 * - `uniqueSorted` y `unionHolders` operan sobre identificadores de titular.
 * - `lineageOf` obtiene, por LINAJE, los titulares de cada fila de un activo preagregado (p. ej. `gold.ventas_ciudad`)
 *   desde los activos de los que se deriva. Las tablas son una ENTRADA de la consulta: no hay un recálculo oculto.
 *   Si el activo tiene linaje (una dimensión que comparte columnas de agrupación y un hecho, ambos con columna de
 *   titular), la población de una fila son los titulares de esa agrupación que tienen al menos una fila en el hecho.
 *   Sin linaje devuelve `null`: la población es desconocida y quien suprime debe tratarla como vacía (falla cerrado).
 * - Cuarentena (A.3) y supresiones (A.17): los titulares `excluded` no cuentan, y las medidas `n_clientes`, `n_ventas` y `total`
 *   del activo se RECALCULAN SIEMPRE desde las tablas vigentes (el valor almacenado deja de usarse), igual que el oráculo.
 */
import { checkedSum } from '../../../../shared/numeric';
import type { Asset, DataSubjectId, Row, Scalar, Table } from '../types';

/** Orden por unidad de código UTF-16: el de compareIds y el de Array.prototype.sort sin comparador para cadenas (que es mucho más rápido). */
export function uniqueSorted(ids: Iterable<string>): string[] {
  return [...new Set(ids)].sort();
}

export function unionHolders(lists: Iterable<readonly string[]>): string[] {
  const all = new Set<string>();
  for (const l of lists) for (const id of l) all.add(id);
  return [...all].sort();
}

export interface LineageRows {
  readonly rows: readonly Row[];
  /** Titulares de cada fila (misma posición que `rows`). */
  readonly holders: readonly (readonly DataSubjectId[])[];
}

const subjectOf = (row: Row, column: string): string => String(row[column]);

interface LineageMemoEntry {
  readonly asset: Asset;
  readonly dim: Asset;
  readonly fact: Asset;
  readonly dimRows: readonly Row[];
  readonly factRows: readonly Row[];
  readonly results: Map<string, LineageRows>;
}
/** Resultados de lineageOf por arreglo de filas almacenado (el Gold de la ejecución). */
const lineageMemo = new WeakMap<readonly Row[], LineageMemoEntry[]>();

export function lineageOf(asset: Asset, rows: readonly Row[], assets: readonly Asset[], tables: readonly Table[], excluded: ReadonlySet<DataSubjectId>): LineageRows | null {
  const parents = asset.derivedFrom.map((id) => assets.find((a) => a.id === id)).filter((a): a is Asset => a !== undefined && a.dataSubjectColumn !== null);
  if (parents.length < 2) return null;
  const dim = parents.find((p) => asset.columns.some((c) => c.id !== p.dataSubjectColumn && p.columns.some((pc) => pc.id === c.id)));
  const fact = parents.find((p) => p !== dim);
  if (!dim || !fact || dim.dataSubjectColumn === null || fact.dataSubjectColumn === null) return null;
  const dimSubject = dim.dataSubjectColumn;
  const factSubject = fact.dataSubjectColumn;
  const keyCols = asset.columns.map((c) => c.id).filter((id) => id !== dimSubject && dim.columns.some((pc) => pc.id === id));
  if (keyCols.length === 0) return null;

  const rowsOf = (a: Asset): readonly Row[] => tables.find((t) => t.asset === a.id)?.rows ?? [];
  const dimRowsAll = rowsOf(dim);
  const factRowsAll = rowsOf(fact);

  // Memoria por entradas: el linaje solo depende de estos arreglos (inmutables), de los activos y de los excluidos (§18).
  const exclusionKey = [...excluded].join('\u0000');
  const memoKey: LineageMemoEntry = { asset, dim, fact, dimRows: dimRowsAll, factRows: factRowsAll, results: new Map() };
  const bucket = lineageMemo.get(rows) ?? [];
  const hit = bucket.find((e) => e.asset === asset && e.dim === dim && e.fact === fact && e.dimRows === dimRowsAll && e.factRows === factRowsAll);
  const entry = hit ?? memoKey;
  if (!hit) {
    if (bucket.length >= 4) bucket.shift();
    bucket.push(entry);
    lineageMemo.set(rows, bucket);
  }
  const cached = entry.results.get(exclusionKey);
  if (cached) return cached;

  const sales = new Map<string, Row[]>();
  for (const r of factRowsAll) {
    const s = subjectOf(r, factSubject);
    if (excluded.has(s)) continue;
    const list = sales.get(s);
    if (list) list.push(r);
    else sales.set(s, [r]);
  }
  const has = (id: string): boolean => asset.columns.some((c) => c.id === id);

  // A.17: el agregado es DERIVADO. Siempre se recalcula desde las tablas vigentes (no se lee el valor almacenado): tras una supresión
  // ejecutada y bajo cuarentena, el grupo existe solo si algún titular vigente de la agrupación tiene ventas, y los grupos salen en el
  // orden de primera aparición en la dimensión vigente. `rows` (el valor almacenado) solo aporta las columnas que no se recalculan.
  const stored = new Map<string, Row>();
  for (const g of rows) stored.set(JSON.stringify(keyCols.map((c) => g[c])), g);
  const groups = new Map<string, { readonly key: readonly Scalar[]; readonly members: Set<string> }>();
  for (const r of dimRowsAll) {
    const s = subjectOf(r, dimSubject);
    if (excluded.has(s)) continue;
    const key = keyCols.map((c) => r[c] as Scalar);
    const id = JSON.stringify(key);
    let g = groups.get(id);
    if (!g) {
      g = { key, members: new Set() };
      groups.set(id, g);
    }
    if (sales.has(s)) g.members.add(s);
  }

  const outRows: Row[] = [];
  const holders: string[][] = [];
  for (const [id, g] of groups) {
    if (g.members.size === 0) continue;
    const members = uniqueSorted(g.members);
    holders.push(members);
    const facts = members.flatMap((s) => sales.get(s) ?? []);
    const amounts = facts.map((r) => Number((r as Readonly<Record<string, Scalar>>).importe));
    const sum = checkedSum(amounts);
    const base = stored.get(id);
    const next: Record<string, Scalar> = base ? { ...base } : Object.fromEntries(keyCols.map((c, i) => [c, g.key[i]]));
    if (has('n_clientes')) next.n_clientes = members.length;
    if (has('n_ventas')) next.n_ventas = facts.length;
    if (has('total') && sum.ok) next.total = sum.value;
    outRows.push(next);
  }
  const result: LineageRows = { rows: outRows, holders };
  if (entry.results.size >= 8) entry.results.clear();
  entry.results.set(exclusionKey, result);
  return result;
}
