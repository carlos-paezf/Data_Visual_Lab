/**
 * Contrato tabular mínimo del módulo Data Quality & Integrity. Lo comparten el motor de reglas, el perfilamiento,
 * la remediación, el generador y el experimento de Machine Learning. Sin React ni estado global.
 */

/** Valor de una celda. `null` es ausencia de valor; la cadena vacía es un valor distinto de `null`. */
export type Value = string | number | boolean | null;

/** Fila: nombre de columna → valor. Una columna ausente en la fila equivale a un campo que el esquema no trae. */
export type Row = Readonly<Record<string, Value>>;

export type ColumnKind = 'string' | 'integer' | 'decimal' | 'date' | 'boolean';

export interface ColumnDef {
  name: string;
  kind: ColumnKind;
  /** Etiqueta en español para la interfaz. */
  label: string;
  required: boolean;
  description?: string;
}

export interface Table {
  id: string;
  label: string;
  /** Sistema de origen (CRM, facturación…). */
  source: string;
  columns: readonly ColumnDef[];
  rows: readonly Row[];
  /** Columna de identificador técnico, si la tabla la tiene. */
  idColumn?: string;
}

/** Fecha `AAAA-MM-DD` → días desde la época, sin zona horaria ni reloj real. `null` si no es una fecha válida. */
export function dayNumber(text: Value): number | null {
  if (typeof text !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return Math.round(t / 86_400_000);
}

export const column = (table: Table, name: string): ColumnDef | undefined => table.columns.find((c) => c.name === name);
