/**
 * Poblaciones (especificación §5.3, §5.4, I14): quién contribuye a cada celda entregada.
 *
 * - `uniqueSorted` y `unionHolders` operan sobre identificadores de titular.
 * - `lineageOf` obtiene, por LINAJE, los titulares de cada fila de un activo preagregado (p. ej. `gold.ventas_ciudad`)
 *   desde los activos de los que se deriva. Las tablas son una ENTRADA de la consulta: no hay un recálculo oculto.
 *   Si el activo tiene linaje (una dimensión que comparte columnas de agrupación y un hecho, ambos con columna de
 *   titular), la población de una fila son los titulares de esa agrupación que tienen al menos una fila en el hecho.
 *   Sin linaje devuelve `null`: la población es desconocida y quien suprime debe tratarla como vacía (falla cerrado).
 * - Cuarentena (A.3): los titulares `excluded` no cuentan. Si hay alguno, las medidas `n_clientes`, `n_ventas` y `total`
 *   del activo se RECALCULAN desde el linaje sin ellos; sin cuarentena se conservan los valores almacenados.
 */
import { checkedSum } from '../../../../shared/numeric';
import { compareIds } from '../ids';
import type { Asset, DataSubjectId, Row, Scalar, Table } from '../types';

export function uniqueSorted(ids: Iterable<string>): string[] {
  return [...new Set(ids)].sort(compareIds);
}

export function unionHolders(lists: Iterable<readonly string[]>): string[] {
  const all = new Set<string>();
  for (const l of lists) for (const id of l) all.add(id);
  return [...all].sort(compareIds);
}

export interface LineageRows {
  readonly rows: readonly Row[];
  /** Titulares de cada fila (misma posición que `rows`). */
  readonly holders: readonly (readonly DataSubjectId[])[];
}

const subjectOf = (row: Row, column: string): string => String(row[column]);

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
  const sales = new Map<string, Row[]>();
  for (const r of rowsOf(fact)) {
    const s = subjectOf(r, factSubject);
    if (excluded.has(s)) continue;
    const list = sales.get(s);
    if (list) list.push(r);
    else sales.set(s, [r]);
  }
  const dimRows = rowsOf(dim).filter((r) => !excluded.has(subjectOf(r, dimSubject)));
  const recompute = excluded.size > 0;
  const has = (id: string): boolean => asset.columns.some((c) => c.id === id);

  const outRows: Row[] = [];
  const holders: string[][] = [];
  for (const g of rows) {
    const members = uniqueSorted(dimRows.filter((r) => keyCols.every((c) => r[c] === g[c])).map((r) => subjectOf(r, dimSubject)).filter((s) => sales.has(s)));
    holders.push(members);
    if (!recompute) {
      outRows.push(g);
      continue;
    }
    const facts = members.flatMap((s) => sales.get(s) ?? []);
    const amounts = facts.map((r) => Number((r as Readonly<Record<string, Scalar>>).importe));
    const sum = checkedSum(amounts);
    const next: Record<string, Scalar> = { ...g };
    if (has('n_clientes')) next.n_clientes = members.length;
    if (has('n_ventas')) next.n_ventas = facts.length;
    if (has('total') && sum.ok) next.total = sum.value;
    outRows.push(next);
  }
  return { rows: outRows, holders };
}
