/**
 * Validación previa de consultas (D.8): modelo tipado, nunca SQL arbitrario. Dos etapas: forma (sin esquema) y
 * contra el esquema de la versión que se lee (columnas existentes, tipos, agregados numéricos). Nunca lanza.
 */
import type { ColumnType, Schema } from '../contract';
import type { AggregateFn, AggregateSpec, CompareOp, Predicate, Query } from '../types';
import { hasOwn, isRecord } from '../util';

export const COMPARE_OPS: readonly CompareOp[] = ['=', '!=', '<', '<=', '>', '>=', 'in'];
export const AGGREGATE_FNS: readonly AggregateFn[] = ['sum', 'count', 'avg', 'min', 'max'];
/** Columnas que aporta la dimensión `dim_cliente` tras el join (la clave `cliente` ya está en el hecho). */
export const DIM_CLIENTE_COLUMNS: Readonly<Record<string, ColumnType>> = Object.freeze({ ciudad: 'string' });

export type ValidationResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly problems: readonly string[] };

export const aggregateLabel = (a: AggregateSpec): string => a.alias ?? `${a.fn}(${a.column})`;

/** Columnas de salida: las de `groupBy` y después los agregados; sin agrupación ni agregados, `select`. */
export function outputColumns(q: Query): readonly string[] {
  if (q.groupBy.length > 0 || q.aggregates.length > 0) return [...q.groupBy, ...q.aggregates.map(aggregateLabel)];
  return q.select.slice();
}

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string' && x.length > 0);
const isScalar = (v: unknown): boolean => v === null || ['string', 'number', 'boolean'].includes(typeof v);

/** Valida y normaliza la forma de una consulta recibida como dato desconocido. */
export function validateQueryShape(input: unknown): ValidationResult<Query> {
  const p: string[] = [];
  if (!isRecord(input)) return { ok: false, problems: ['la consulta no es un objeto'] };
  if (typeof input.table !== 'string' || input.table.length === 0) p.push('table debe ser un texto no vacío');
  const v = input.version;
  if (v !== undefined && v !== 'current' && !(typeof v === 'number' && Number.isSafeInteger(v) && v >= 0)) {
    p.push('version debe ser un entero ≥ 0 o «current»');
  }
  if (!isStringArray(input.select)) p.push('select debe ser una lista de nombres de columna');
  if (!isStringArray(input.groupBy)) p.push('groupBy debe ser una lista de nombres de columna');
  if (!Array.isArray(input.filters)) p.push('filters debe ser una lista');
  else {
    input.filters.forEach((f, i) => {
      if (!isRecord(f) || typeof f.column !== 'string' || typeof f.op !== 'string') p.push(`filters[${i}] necesita column y op`);
      else if (!COMPARE_OPS.includes(f.op as CompareOp)) p.push(`filters[${i}]: operador «${f.op}» no admitido`);
      else if (f.op === 'in' ? !Array.isArray(f.value) || f.value.length === 0 || !f.value.every(isScalar) : !isScalar(f.value) || f.value === null) {
        p.push(f.op === 'in' ? `filters[${i}]: «in» necesita una lista no vacía de valores` : `filters[${i}]: el valor debe ser un escalar no nulo`);
      }
    });
  }
  if (!Array.isArray(input.aggregates)) p.push('aggregates debe ser una lista');
  else {
    input.aggregates.forEach((a, i) => {
      if (!isRecord(a) || typeof a.fn !== 'string' || typeof a.column !== 'string') p.push(`aggregates[${i}] necesita fn y column`);
      else {
        if (!AGGREGATE_FNS.includes(a.fn as AggregateFn)) p.push(`aggregates[${i}]: función «${a.fn}» no admitida`);
        if (a.column === '*' && a.fn !== 'count') p.push(`aggregates[${i}]: «*» solo es válido con count`);
        if (a.alias !== undefined && (typeof a.alias !== 'string' || a.alias.length === 0)) p.push(`aggregates[${i}]: alias inválido`);
      }
    });
  }
  if (input.orderBy !== undefined) {
    if (!Array.isArray(input.orderBy)) p.push('orderBy debe ser una lista');
    else {
      input.orderBy.forEach((o, i) => {
        if (!isRecord(o) || typeof o.column !== 'string' || (o.direction !== 'asc' && o.direction !== 'desc')) p.push(`orderBy[${i}] necesita column y direction asc|desc`);
      });
    }
  }
  if (input.join !== undefined && !(isRecord(input.join) && input.join.dim === 'dim_cliente' && input.join.on === 'cliente')) {
    p.push('join solo admite { dim: «dim_cliente», on: «cliente» }');
  }
  if (p.length > 0) return { ok: false, problems: p };
  return { ok: true, value: input as unknown as Query };
}

function valueFits(type: ColumnType, v: unknown): boolean {
  switch (type) {
    case 'int':
    case 'long':
      return typeof v === 'number' && Number.isSafeInteger(v);
    case 'string':
    case 'date':
      return typeof v === 'string';
    case 'bool':
      return typeof v === 'boolean';
  }
}

export interface SchemaValidationOptions {
  readonly partitionSpec: readonly string[];
}

/** Valida una consulta ya bien formada contra el esquema de la versión leída. */
export function validateQueryAgainstSchema(q: Query, schema: Schema, _opts?: SchemaValidationOptions): ValidationResult<Query> {
  const p: string[] = [];
  const fact = new Map<string, ColumnType>(schema.fields.map((f) => [f.name, f.type]));
  const dim = new Map<string, ColumnType>(q.join ? Object.entries(DIM_CLIENTE_COLUMNS) : []);
  const typeOf = (c: string): ColumnType | undefined => fact.get(c) ?? (dim.has(c) ? dim.get(c) : undefined);
  if (q.join && fact.get('cliente') !== 'string') p.push('el join con dim_cliente necesita la columna de texto «cliente» en la tabla');

  const check = (c: string, where: string): ColumnType | undefined => {
    const t = typeOf(c);
    if (t === undefined) p.push(`${where}: la columna «${c}» no existe`);
    return t;
  };
  for (const c of q.select) check(c, 'select');
  for (const c of q.groupBy) check(c, 'groupBy');
  q.filters.forEach((f: Predicate, i) => {
    if (dim.has(f.column) && !fact.has(f.column)) {
      p.push(`filters[${i}]: no se filtra por columnas de la dimensión («${f.column}»); agrupe o seleccione por ellas`);
      return;
    }
    const t = check(f.column, `filters[${i}]`);
    if (t === undefined) return;
    const vals = f.op === 'in' ? (f.value as readonly unknown[]) : [f.value];
    if (!vals.every((x) => valueFits(t, x))) p.push(`filters[${i}]: el valor no corresponde al tipo ${t} de «${f.column}»`);
    if (t === 'bool' && !['=', '!=', 'in'].includes(f.op)) p.push(`filters[${i}]: un bool solo admite =, ≠ e in`);
  });
  q.aggregates.forEach((a, i) => {
    if (a.column === '*') return;
    const t = check(a.column, `aggregates[${i}]`);
    if (t === undefined) return;
    if ((a.fn === 'sum' || a.fn === 'avg') && t !== 'int' && t !== 'long') p.push(`aggregates[${i}]: ${a.fn} exige una columna numérica y «${a.column}» es ${t}`);
    if ((a.fn === 'min' || a.fn === 'max') && t === 'bool') p.push(`aggregates[${i}]: ${a.fn} no se define para bool`);
  });

  const grouped = q.groupBy.length > 0 || q.aggregates.length > 0;
  if (grouped) {
    for (const c of q.select) if (!q.groupBy.includes(c)) p.push(`select: «${c}» debe estar en groupBy cuando hay agrupación o agregados`);
  } else if (q.select.length === 0) p.push('select no puede estar vacío sin agregados ni groupBy');
  const out = outputColumns(q);
  if (new Set(out).size !== out.length) p.push('las columnas de salida se repiten (use alias)');
  for (const o of q.orderBy ?? []) if (!out.includes(o.column)) p.push(`orderBy: «${o.column}» no es una columna de salida`);
  if (p.length > 0) return { ok: false, problems: p };
  return { ok: true, value: q };
}

/** Columnas del hecho (no de la dimensión) que la consulta necesita leer del archivo o de la ruta. */
export function factColumnsNeeded(q: Query, schema: Schema): readonly string[] {
  const names = new Set<string>();
  const add = (c: string): void => {
    if (schema.fields.some((f) => f.name === c)) names.add(c);
  };
  q.select.forEach(add);
  q.groupBy.forEach(add);
  q.filters.forEach((f) => add(f.column));
  q.aggregates.forEach((a) => a.column !== '*' && add(a.column));
  if (q.join) add(q.join.on);
  return schema.fields.map((f) => f.name).filter((n) => names.has(n));
}

export function hasColumn(schema: Schema, name: string): boolean {
  return hasOwn(Object.fromEntries(schema.fields.map((f) => [f.name, 1])), name);
}
