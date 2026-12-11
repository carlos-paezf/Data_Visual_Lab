/**
 * Álgebra relacional mínima sobre filas (especificación §5.3): filtro, unión por igualdad, orden estable y agregación.
 *
 * Es pura y agnóstica de la protección: opera sobre los valores que recibe. El PEP le entrega las celdas YA protegidas,
 * de modo que filtro, unión, orden y agrupación se evalúan sobre el valor protegido (S-11, I19). Cada fila arrastra los
 * titulares que la originan (`holders`) para poblaciones y supresión; nunca salen en las celdas.
 *
 * Determinismo: la unión por hash conserva el orden de la tabla izquierda; los grupos, el de primera aparición; el
 * orden es estable (los empates conservan el orden de entrada, A.13).
 */
import { checkedSum } from '../../../../shared/numeric';
import { compareIds } from '../ids';
import type { ColumnRef, Measure, Predicate, Scalar } from '../types';
import { unionHolders } from './population';

export type Cells = Readonly<Record<string, Scalar>>;

export interface RelRow {
  /** Valores por clave cualificada (`activo/columna`). */
  readonly cells: Cells;
  readonly holders: readonly string[];
  /** Valores originales. SOLO los rellena el mutante `sortOriginal`; la ruta de producción nunca los arrastra. */
  readonly raw?: Cells;
}

export interface Rel {
  readonly keys: readonly string[];
  readonly rows: readonly RelRow[];
}

/** Clave cualificada de una columna: `activo/columna`. */
export const colKey = (ref: ColumnRef): string => `${ref.asset}/${ref.column}`;

const rank = (v: Scalar): number => (v === null ? 0 : typeof v === 'boolean' ? 1 : typeof v === 'number' ? 2 : 3);

/** Orden total entre escalares: nulos, booleanos, números y cadenas (por unidades de código, sin configuración regional). */
export function compareScalars(a: Scalar, b: Scalar): number {
  if (a === b) return 0;
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : 1;
  if (typeof a === 'string' && typeof b === 'string') return compareIds(a, b);
  if (typeof a === 'boolean' && typeof b === 'boolean') return a ? 1 : -1;
  return 0;
}

/** Clave de hash de un escalar (distingue tipos). */
export const hashKey = (v: Scalar): string => `${typeof v}:${String(v)}`;

export function matchesPredicate(op: Predicate['op'], cell: Scalar, value: Predicate['value']): boolean {
  const list = Array.isArray(value) ? (value as readonly Scalar[]) : null;
  if (op === 'in') return list !== null && list.some((v) => v === cell);
  const equal = list === null && cell === (value as Scalar);
  return op === 'eq' ? equal : !equal;
}

export function filterRel(rel: Rel, key: string, op: Predicate['op'], value: Predicate['value']): Rel {
  return { keys: rel.keys, rows: rel.rows.filter((r) => matchesPredicate(op, r.cells[key] ?? null, value)) };
}

/** Unión ordenada y sin repetidos de dos listas de titulares (el caso de una fila de cada lado no necesita conjunto ni ordenación). */
function unionTwo(a: readonly string[], b: readonly string[]): string[] {
  if (a.length === 1 && b.length === 1) {
    const x = a[0];
    const y = b[0];
    return x === y ? [x] : x < y ? [x, y] : [y, x];
  }
  return unionHolders([a, b]);
}

/** Unión interna por igualdad con hash; el orden de salida es el de `left`, y dentro de cada fila el de `right`. */
export function joinRel(left: Rel, right: Rel, leftKey: string, rightKey: string): Rel {
  const index = new Map<string, number[]>();
  right.rows.forEach((r, i) => {
    const v = r.cells[rightKey];
    if (v === null || v === undefined) return;
    const h = hashKey(v);
    const bucket = index.get(h);
    if (bucket) bucket.push(i);
    else index.set(h, [i]);
  });
  const rows: RelRow[] = [];
  for (const l of left.rows) {
    const v = l.cells[leftKey];
    if (v === null || v === undefined) continue;
    for (const i of index.get(hashKey(v)) ?? []) {
      const r = right.rows[i];
      rows.push({ cells: { ...l.cells, ...r.cells }, holders: unionTwo(l.holders, r.holders), ...(l.raw && r.raw ? { raw: { ...l.raw, ...r.raw } } : {}) });
    }
  }
  return { keys: [...left.keys, ...right.keys], rows };
}

/** Orden estable por una lista de claves. `mode: 'raw'` ordena por el original (mutante `sortOriginal`). */
export function sortRel(rel: Rel, keys: readonly string[], mode: 'cells' | 'raw' = 'cells'): Rel {
  const at = (r: RelRow, k: string): Scalar => (mode === 'raw' && r.raw ? r.raw[k] : r.cells[k]) ?? null;
  const decorated = rel.rows.map((row, i) => ({ row, i }));
  decorated.sort((x, y) => {
    for (const k of keys) {
      const c = compareScalars(at(x.row, k), at(y.row, k));
      if (c !== 0) return c;
    }
    return x.i - y.i;
  });
  return { keys: rel.keys, rows: decorated.map((d) => d.row) };
}

export interface MeasureSpec {
  readonly fn: Measure['fn'];
  readonly key?: string;
  readonly as: string;
}

export interface AggGroup {
  /** Celdas de agrupación (por clave cualificada) más cada medida (por alias). */
  readonly cells: Cells;
  readonly holders: readonly string[];
}

export type AggResult = { readonly ok: true; readonly groups: readonly AggGroup[] } | { readonly ok: false; readonly reason: string };

/**
 * Agrega por `groupKeys`. Sin claves de agrupación forma un único grupo (también con cero filas).
 * `sum` usa `checkedSum` y exige celdas numéricas; si una medida no se puede calcular devuelve `ok: false`.
 */
export function aggregateRel(rel: Rel, groupKeys: readonly string[], measures: readonly MeasureSpec[]): AggResult {
  const buckets = new Map<string, { cells: Record<string, Scalar>; rows: RelRow[] }>();
  const ensure = (id: string, cells: Record<string, Scalar>): { cells: Record<string, Scalar>; rows: RelRow[] } => {
    let b = buckets.get(id);
    if (!b) {
      b = { cells, rows: [] };
      buckets.set(id, b);
    }
    return b;
  };
  if (groupKeys.length === 0) ensure('', {});
  for (const row of rel.rows) {
    let id = '';
    if (groupKeys.length === 1) id = hashKey(row.cells[groupKeys[0]] ?? null);
    else if (groupKeys.length > 1) id = groupKeys.map((k) => hashKey(row.cells[k] ?? null)).join('\u0001');
    let b = buckets.get(id);
    if (!b) {
      const cells: Record<string, Scalar> = {};
      for (const k of groupKeys) cells[k] = row.cells[k] ?? null;
      b = ensure(id, cells);
    }
    b.rows.push(row);
  }
  const groups: AggGroup[] = [];
  for (const b of buckets.values()) {
    const cells: Record<string, Scalar> = { ...b.cells };
    for (const m of measures) {
      if (m.fn === 'count') {
        cells[m.as] = b.rows.length;
        continue;
      }
      const values = m.key === undefined ? [] : b.rows.map((r) => r.cells[m.key as string] ?? null).filter((v) => v !== null);
      if (m.fn === 'count-distinct') {
        cells[m.as] = new Set(values.map(hashKey)).size;
        continue;
      }
      if (values.some((v) => typeof v !== 'number')) return { ok: false, reason: 'sum-non-numeric' };
      const total = checkedSum(values as number[]);
      if (!total.ok) return { ok: false, reason: 'sum-overflow' };
      cells[m.as] = total.value;
    }
    groups.push({ cells, holders: unionHolders(b.rows.map((r) => r.holders)) });
  }
  return { ok: true, groups };
}
