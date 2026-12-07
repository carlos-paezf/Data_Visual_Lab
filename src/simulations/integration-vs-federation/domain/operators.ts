import { type Collation, IvfError, type Aggregate, type Column, type CompareOp, type Predicate, type Relation, type Row, type Value } from './types';

/**
 * Operadores relacionales puros. Semántica SQL donde importa:
 * - una comparación con NULL nunca es verdadera (el filtro la descarta);
 * - una clave de join NULL nunca encuentra pareja;
 * - SUM/AVG/MIN/MAX ignoran NULL; COUNT(*) cuenta filas y COUNT(col) solo valores no nulos;
 * - un agregado global sobre cero filas devuelve una fila (COUNT 0, SUM NULL); un GROUP BY sin filas, ninguna.
 */

const colOf = (rel: Relation, name: string): Column => {
  const c = rel.columns.find((x) => x.name === name);
  if (!c) throw new IvfError('unknown-column', `La columna «${name}» no existe en la relación (${rel.columns.map((x) => x.name).join(', ')}).`);
  return c;
};

/** Texto normalizado sin mayúsculas ni tildes (semántica `ci-ai`). */
export const foldText = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function compare(a: Value, op: CompareOp, b: Value, collation: Collation = 'binary'): boolean {
  if (a === null || b === null) return false;
  if (typeof a !== typeof b) return false;
  if (collation === 'ci-ai' && typeof a === 'string' && typeof b === 'string') { a = foldText(a); b = foldText(b); }
  switch (op) {
    case '=': return a === b;
    case '!=': return a !== b;
    case '>': return a > b;
    case '>=': return a >= b;
    case '<': return a < b;
    case '<=': return a <= b;
    default: throw new IvfError('bad-op', `Operador desconocido: ${String(op)}`);
  }
}

/** Scan: lee una tabla; con `columns` lee solo esas (proyección en origen). */
export function scan(rel: Relation, columns?: readonly string[]): Relation {
  if (!columns) return rel;
  const cols = columns.map((n) => colOf(rel, n));
  return { columns: cols, rows: rel.rows.map((r) => Object.fromEntries(columns.map((n) => [n, r[n] ?? null]))) };
}

export function filter(rel: Relation, p: Predicate, collation: Collation = 'binary'): Relation {
  colOf(rel, p.column);
  return { columns: rel.columns, rows: rel.rows.filter((r) => compare(r[p.column] ?? null, p.op, p.value, collation)) };
}

/** Project: selecciona y renombra columnas (origen → destino). */
export function project(rel: Relation, mapping: readonly { from: string; as: string }[]): Relation {
  const columns = mapping.map(({ from, as }) => ({ name: as, type: colOf(rel, from).type }));
  if (new Set(columns.map((c) => c.name)).size !== columns.length) throw new IvfError('duplicate-column', 'La proyección repite un nombre de columna.');
  return { columns, rows: rel.rows.map((r) => Object.fromEntries(mapping.map(({ from, as }) => [as, r[from] ?? null]))) };
}

/** UNION ALL: concatena conservando duplicados. Exige el mismo esquema (nombres y tipos, en el mismo orden). */
export function unionAll(rels: readonly Relation[]): Relation {
  if (!rels.length) throw new IvfError('empty-union', 'UNION ALL necesita al menos una entrada.');
  const sig = (r: Relation) => r.columns.map((c) => `${c.name}:${c.type}`).join(',');
  const first = sig(rels[0]);
  const bad = rels.find((r) => sig(r) !== first);
  if (bad) throw new IvfError('union-schema', `UNION ALL con esquemas distintos: [${first}] frente a [${sig(bad)}].`);
  return { columns: rels[0].columns, rows: rels.flatMap((r) => r.rows) };
}

export type JoinType = 'left' | 'inner';

/**
 * Join por igualdad (hash join). Con claves repetidas en la derecha cada fila izquierda se multiplica (N:M).
 * Tipos de clave distintos → error explícito: no se convierten en silencio.
 */
export function join(left: Relation, right: Relation, type: JoinType, leftKey: string, rightKey: string): Relation {
  const lk = colOf(left, leftKey);
  const rk = colOf(right, rightKey);
  if (lk.type !== rk.type) throw new IvfError('incompatible-types', `Clave de join incompatible: ${leftKey} (${lk.type}) frente a ${rightKey} (${rk.type}).`);
  const rightCols = right.columns.filter((c) => c.name !== rightKey && !left.columns.some((l) => l.name === c.name));
  const index = new Map<Value, Row[]>();
  for (const r of right.rows) {
    const k = r[rightKey] ?? null;
    if (k === null) continue;
    const bucket = index.get(k);
    if (bucket) bucket.push(r); else index.set(k, [r]);
  }
  const nulls = Object.fromEntries(rightCols.map((c) => [c.name, null]));
  const rows: Row[] = [];
  for (const l of left.rows) {
    const k = l[leftKey] ?? null;
    const matches = k === null ? undefined : index.get(k);
    if (matches) for (const m of matches) rows.push({ ...l, ...Object.fromEntries(rightCols.map((c) => [c.name, m[c.name] ?? null])) });
    else if (type === 'left') rows.push({ ...l, ...nulls });
  }
  return { columns: [...left.columns, ...rightCols], rows };
}

/** Sufijos de las columnas parciales de una agregación delegada. */
export const PART = { sum: '__sum', nn: '__nn', cnt: '__cnt', min: '__min', max: '__max' } as const;

/** ¿Se puede combinar este agregado a partir de parciales? COUNT DISTINCT no: sumar conteos parciales cuenta dos veces. */
export const decomposable = (a: Aggregate): boolean => a.fn !== 'count_distinct';

type Acc = { cnt: number; nn: number; sum: number | null; min: Value; max: Value; distinct: Set<Value> };
const newAcc = (): Acc => ({ cnt: 0, nn: 0, sum: null, min: null, max: null, distinct: new Set() });
const addNum = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : a + b);
const minOf = (a: Value, b: Value): Value => (a === null ? b : b === null ? a : b < a ? b : a);
const maxOf = (a: Value, b: Value): Value => (a === null ? b : b === null ? a : b > a ? b : a);

export interface AggregateOptions {
  /** `full`: agregado completo. `partial`: parciales combinables. `final`: combina parciales. */
  mode?: 'full' | 'partial' | 'final';
  /** Rótulo del grupo cuando la clave es NULL (p. ej., «Sin correspondencia» tras LEFT JOIN). */
  nullLabel?: string;
}

/**
 * GROUP BY con agregados. Determinista: grupos en orden de primera aparición.
 * En modo `final` las filas de un LEFT JOIN sin pareja también llegan como parciales: conteo y suma se conservan.
 */
export function aggregate(rel: Relation, groupBy: string | null, aggs: readonly Aggregate[], opts: AggregateOptions = {}): Relation {
  const mode = opts.mode ?? 'full';
  if (groupBy) colOf(rel, groupBy);
  if (mode !== 'final') for (const a of aggs) if (a.column) colOf(rel, a.column);
  if (mode === 'partial' && aggs.some((a) => !decomposable(a))) throw new IvfError('not-decomposable', 'COUNT DISTINCT no se puede combinar a partir de conteos parciales.');
  const groups = new Map<Value, Acc[]>();
  const keyOf = (r: Row): Value => (groupBy ? r[groupBy] ?? null : '__all__');
  for (const r of rel.rows) {
    const k = keyOf(r);
    let accs = groups.get(k);
    if (!accs) { accs = aggs.map(newAcc); groups.set(k, accs); }
    aggs.forEach((a, i) => {
      const acc = accs![i];
      if (mode === 'final') {
        acc.cnt += Number(r[a.as + PART.cnt] ?? 0);
        acc.nn += Number(r[a.as + PART.nn] ?? 0);
        acc.sum = addNum(acc.sum, (r[a.as + PART.sum] ?? null) as number | null);
        acc.min = minOf(acc.min, r[a.as + PART.min] ?? null);
        acc.max = maxOf(acc.max, r[a.as + PART.max] ?? null);
        return;
      }
      acc.cnt += 1;
      const v = a.column ? r[a.column] ?? null : null;
      if (v === null) return;
      acc.nn += 1;
      if (typeof v === 'number') acc.sum = addNum(acc.sum, v);
      acc.min = minOf(acc.min, v);
      acc.max = maxOf(acc.max, v);
      acc.distinct.add(v);
    });
  }
  if (!groupBy && groups.size === 0 && mode !== 'partial') groups.set('__all__', aggs.map(newAcc));
  const gCol: Column[] = groupBy ? [{ name: groupBy, type: colOf(rel, groupBy).type }] : [];
  const label = (k: Value): Value => (k === null && opts.nullLabel !== undefined ? opts.nullLabel : k);

  if (mode === 'partial') {
    const columns: Column[] = [...gCol, ...aggs.flatMap((a) => partialColumns(a))];
    const rows = [...groups.entries()].map(([k, accs]) => ({
      ...(groupBy ? { [groupBy]: k } : {}),
      ...Object.fromEntries(aggs.flatMap((a, i) => partialValues(a, accs[i]))),
    }));
    return { columns, rows };
  }
  const columns: Column[] = [...(groupBy ? [{ name: groupBy, type: 'string' as const }] : []), ...aggs.map((a) => ({ name: a.as, type: 'number' as const }))];
  const rows = [...groups.entries()].map(([k, accs]) => ({
    ...(groupBy ? { [groupBy]: label(k) } : {}),
    ...Object.fromEntries(aggs.map((a, i) => [a.as, finalValue(a, accs[i])])),
  }));
  return { columns, rows };
}

function partialColumns(a: Aggregate): Column[] {
  const n = (s: string): Column => ({ name: a.as + s, type: 'number' });
  switch (a.fn) {
    case 'count': return [n(a.column ? PART.nn : PART.cnt)];
    case 'sum': return [n(PART.sum)];
    case 'avg': return [n(PART.sum), n(PART.nn)];
    case 'min': return [n(PART.min)];
    case 'max': return [n(PART.max)];
    default: return [];
  }
}
function partialValues(a: Aggregate, acc: Acc): [string, Value][] {
  switch (a.fn) {
    case 'count': return a.column ? [[a.as + PART.nn, acc.nn]] : [[a.as + PART.cnt, acc.cnt]];
    case 'sum': return [[a.as + PART.sum, acc.sum]];
    case 'avg': return [[a.as + PART.sum, acc.sum], [a.as + PART.nn, acc.nn]];
    case 'min': return [[a.as + PART.min, acc.min]];
    case 'max': return [[a.as + PART.max, acc.max]];
    default: return [];
  }
}
function finalValue(a: Aggregate, acc: Acc): Value {
  switch (a.fn) {
    case 'count': return a.column ? acc.nn : acc.cnt;
    case 'sum': return acc.sum;
    // AVG global = suma total / conteo total de no nulos; nunca el promedio de los promedios.
    case 'avg': return acc.nn === 0 || acc.sum === null ? null : acc.sum / acc.nn;
    case 'min': return acc.min;
    case 'max': return acc.max;
    case 'count_distinct': return acc.distinct.size;
    default: throw new IvfError('bad-agg', `Agregado desconocido: ${String((a as Aggregate).fn)}`);
  }
}

export function sort(rel: Relation, column: string, dir: 'asc' | 'desc'): Relation {
  colOf(rel, column);
  const sign = dir === 'asc' ? 1 : -1;
  // Orden estable y total: los NULL al final; empate → orden previo.
  const rows = rel.rows.map((r, i) => ({ r, i })).sort((x, y) => {
    const a = x.r[column] ?? null;
    const b = y.r[column] ?? null;
    if (a === b) return x.i - y.i;
    if (a === null) return 1;
    if (b === null) return -1;
    return (a < b ? -1 : 1) * sign;
  }).map((x) => x.r);
  return { columns: rel.columns, rows };
}

/** Número de columnas y filas, para métricas. */
export const shapeOf = (rel: Relation) => ({ rows: rel.rows.length, columns: rel.columns.length });
