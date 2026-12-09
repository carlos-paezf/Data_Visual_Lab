/**
 * Formatos de archivo simulados y modelo de tamaños de la especificación (D.3, D.5). No hay codificador binario ni
 * compresión real: los tamaños son parámetros declarados (ancho por valor + pie/cabecera).
 *
 * Implementa `FileIO` del contrato (B2 lo recibe por inyección).
 */
import type {
  ColumnStats,
  ColumnType,
  DataFile,
  Field,
  FileField,
  FileFormat,
  FileIO,
  Row,
  RowGroup,
  Scalar,
  Schema,
  StatsByField,
} from '../contract';
import { compareScalars, deepFreeze, hasOwn } from '../util';
import { NULL_PARTITION, partitionValueOf } from '../contract';

/** Pie de archivo Parquet/segmento o cabecera Avro con esquema (D.3). */
export const FOOTER_BYTES = 32;
/** Sobrecosto declarado por campo y fila en JSON (claves y separadores); parámetro, no medición. */
export const JSON_FIELD_OVERHEAD = 2;

const NAME_WIDTH: Readonly<Record<string, number>> = { txn: 6, ciudad: 8, importe: 8, fecha: 4 };
const TYPE_WIDTH: Readonly<Record<string, number>> = { string: 8, int: 4, long: 8, date: 4, bool: 1, text: 8 };

/** Ancho simulado por valor: primero por nombre de columna (D.3), después por tipo. */
export function columnWidth(name: string, type: ColumnType | 'text'): number {
  return NAME_WIDTH[name] ?? TYPE_WIDTH[type] ?? 8;
}

export interface FormatTraits {
  /** Lectura por columnas: la proyección reduce bytes. */
  readonly columnar: boolean;
  /** Estadísticas min/max/nullCount por grupo en el pie. */
  readonly groupStats: boolean;
  /** Los campos se identifican por `fieldId` (sobreviven a renombrados). */
  readonly fieldIds: boolean;
  /** Tipos declarados en el archivo (CSV no los tiene). */
  readonly typed: boolean;
  /** Bytes fijos al abrir (pie o cabecera). */
  readonly fixedBytes: number;
  readonly perFieldOverhead: number;
  /** Varios grupos (parquet/segment/avro) o un único grupo (csv/json). */
  readonly grouped: boolean;
}

export const FORMAT_TRAITS: Readonly<Record<FileFormat, FormatTraits>> = deepFreeze({
  parquet: { columnar: true, groupStats: true, fieldIds: true, typed: true, fixedBytes: FOOTER_BYTES, perFieldOverhead: 0, grouped: true },
  segment: { columnar: true, groupStats: true, fieldIds: true, typed: true, fixedBytes: FOOTER_BYTES, perFieldOverhead: 0, grouped: true },
  // Simplificación del modelo (R1-11): Avro lleva una CABECERA (no un pie) con el esquema; `fieldIds: true` es una decisión didáctica
  // del módulo: el Avro real resuelve campos por nombre (y alias), no por identificador numérico.
  avro: { columnar: false, groupStats: false, fieldIds: true, typed: true, fixedBytes: FOOTER_BYTES, perFieldOverhead: 0, grouped: true },
  csv: { columnar: false, groupStats: false, fieldIds: false, typed: false, fixedBytes: 0, perFieldOverhead: 0, grouped: false },
  json: { columnar: false, groupStats: false, fieldIds: false, typed: true, fixedBytes: 0, perFieldOverhead: JSON_FIELD_OVERHEAD, grouped: false },
});

export function traitsOf(format: FileFormat): FormatTraits {
  return FORMAT_TRAITS[format] ?? FORMAT_TRAITS.csv;
}

/** Bytes simulados por fila para el conjunto de columnas dado. */
export function rowBytes(format: FileFormat, fields: readonly FileField[]): number {
  const t = traitsOf(format);
  let n = 0;
  for (const f of fields) n += columnWidth(f.name, f.type) + t.perFieldOverhead;
  return n;
}

/** Tamaño simulado del archivo completo (D.3: 6·32 + 24·26 = 816 para los 6 archivos Parquet de S2). */
export function fileBytes(format: FileFormat, fields: readonly FileField[], rowCount: number): number {
  return traitsOf(format).fixedBytes + rowCount * rowBytes(format, fields);
}

/* ───────────── Tipos y compatibilidad ───────────── */

export type CoerceResult = { readonly ok: true; readonly value: Scalar } | { readonly ok: false; readonly reason: string };

/** Compatibilidad estática del tipo de columna del archivo con el del esquema de lectura (widening int→long, date→string). */
export function typesCompatible(from: ColumnType | 'text', to: ColumnType): boolean {
  if (from === 'text' || from === to) return true;
  if (from === 'int' && to === 'long') return true;
  if (from === 'date' && to === 'string') return true;
  return false;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const INT_TEXT = /^-?\d+$/;

/** Interpreta un valor del archivo con el tipo de lectura (schema-on-read para texto). Nunca lanza. */
export function coerceValue(value: Scalar, from: ColumnType | 'text', to: ColumnType): CoerceResult {
  try {
    return coerceValueInner(value, from, to);
  } catch (e) {
    // R4-05: valores hostiles (p. ej. un objeto cuyo toString lanza) producen un resultado controlado.
    return { ok: false, reason: `el valor no se pudo interpretar (${e instanceof Error ? e.message : 'entrada hostil'})` };
  }
}

function coerceValueInner(value: Scalar, from: ColumnType | 'text', to: ColumnType): CoerceResult {
  if (value === null) return { ok: true, value: null };
  if (from !== 'text') {
    return typesCompatible(from, to) ? { ok: true, value } : { ok: false, reason: `el tipo ${from} del archivo no es compatible con ${to}` };
  }
  switch (to) {
    case 'string':
      return { ok: true, value: String(value) };
    case 'int':
    case 'long': {
      if (typeof value === 'number') return Number.isSafeInteger(value) ? { ok: true, value } : { ok: false, reason: `«${String(value)}» no es un entero seguro` };
      if (typeof value === 'string' && INT_TEXT.test(value)) {
        const n = Number(value);
        if (Number.isSafeInteger(n)) return { ok: true, value: n };
      }
      return { ok: false, reason: `«${String(value)}» no se puede leer como ${to}` };
    }
    case 'date':
      return typeof value === 'string' && ISO_DATE.test(value) ? { ok: true, value } : { ok: false, reason: `«${String(value)}» no es una fecha aaaa-mm-dd` };
    case 'bool':
      if (typeof value === 'boolean') return { ok: true, value };
      if (value === 'true' || value === 'false') return { ok: true, value: value === 'true' };
      return { ok: false, reason: `«${String(value)}» no se puede leer como bool` };
  }
}

/* ───────────── Localización de columnas ───────────── */

export type ColumnSource =
  | { readonly kind: 'file'; readonly name: string; readonly type: ColumnType | 'text' }
  | { readonly kind: 'partition'; readonly value: string }
  | { readonly kind: 'absent' };

/**
 * Dónde está un campo del esquema de lectura: en el archivo (por `fieldId`; por nombre solo si el archivo no tiene
 * identidad de campos), en la ruta (partición materializada, Apéndice A2) o ausente (→ valor por defecto o null).
 */
export function locateColumn(file: DataFile, field: Field): ColumnSource {
  for (const f of file.fileSchema) {
    if (f.fieldId !== null ? f.fieldId === field.id : f.name === field.name) return { kind: 'file', name: f.name, type: f.type };
  }
  if (file.partition && hasOwn(file.partition, field.name)) return { kind: 'partition', value: file.partition[field.name] };
  return { kind: 'absent' };
}

/* ───────────── Estadísticas ───────────── */

export function statsOfValues(values: readonly Scalar[]): ColumnStats {
  let min: Scalar = null;
  let max: Scalar = null;
  let nulls = 0;
  for (const v of values) {
    if (v === null) {
      nulls++;
      continue;
    }
    if (min === null || compareScalars(v, min) < 0) min = v;
    if (max === null || compareScalars(v, max) > 0) max = v;
  }
  return { min, max, nullCount: nulls };
}

/** Estadísticas por `fieldId` de un conjunto de filas (insumo de pies y manifiestos). */
export function statsOfRows(rows: readonly Row[], schema: Schema, excludeNames: readonly string[] = []): StatsByField {
  const out: Record<number, ColumnStats> = {};
  for (const f of schema.fields) {
    if (excludeNames.includes(f.name)) continue;
    out[f.id] = statsOfValues(rows.map((r) => (hasOwn(r, f.name) ? r[f.name] : null)));
  }
  return out;
}

/* ───────────── Construcción y lectura (FileIO) ───────────── */

export interface BuildSpec {
  readonly path: string;
  readonly format: FileFormat;
  readonly schema: Schema;
  readonly rows: readonly Row[];
  readonly partitionSpec: readonly string[];
  readonly rowsPerGroup: number;
  readonly fileVersion: number;
  readonly writtenAt: number;
}

/** Lee el valor de una columna de partición (texto en la ruta o los metadatos): el centinela único `NULL_PARTITION` es `null` (R1-01). */
export function partitionCell(raw: string, to: ColumnType): CoerceResult {
  if (raw === NULL_PARTITION) return { ok: true, value: null };
  return coerceValue(raw, 'text', to);
}

export function buildFile(spec: BuildSpec): DataFile {
  const format: FileFormat = FORMAT_TRAITS[spec.format] ? spec.format : 'csv';
  const t = traitsOf(format);
  const rows = Array.isArray(spec.rows) ? spec.rows : [];
  const partitionSpec = Array.isArray(spec.partitionSpec) ? spec.partitionSpec : [];
  const fields = spec.schema.fields.filter((f) => !partitionSpec.includes(f.name));
  const fileSchema: FileField[] = fields.map((f) => ({
    fieldId: t.fieldIds ? f.id : null,
    name: f.name,
    type: t.typed ? f.type : 'text',
  }));
  const perGroup = Number.isFinite(spec.rowsPerGroup) ? Math.max(1, Math.floor(spec.rowsPerGroup)) : Math.max(1, rows.length);
  const chunks: Row[][] = [];
  if (rows.length > 0) {
    if (t.grouped) for (let i = 0; i < rows.length; i += perGroup) chunks.push(rows.slice(i, i + perGroup));
    else chunks.push(rows.slice());
  }
  const groups: RowGroup[] = chunks.map((chunk, i) => {
    const columns: Record<string, Scalar[]> = {};
    for (const f of fields) columns[f.name] = chunk.map((r) => (hasOwn(r, f.name) ? r[f.name] : null));
    const stats: StatsByField | null = t.groupStats ? statsOfRows(chunk, spec.schema, partitionSpec) : null;
    return { id: `g${i + 1}`, rowCount: chunk.length, stats, columns };
  });
  const partition =
    partitionSpec.length > 0 && rows.length > 0
      ? Object.fromEntries(partitionSpec.map((p) => [p, partitionValueOf(rows[0][p])]))
      : null;
  return deepFreeze({
    path: spec.path,
    format,
    fileVersion: spec.fileVersion,
    partition,
    fileSchema,
    groups,
    rowCount: rows.length,
    sizeBytes: fileBytes(format, fileSchema, rows.length),
    writtenAt: spec.writtenAt,
  });
}

/** Copia del archivo sin estadísticas en los grupos indicados (variantes «ausentes» e «incompletas»). */
export function stripGroupStats(file: DataFile): DataFile {
  return deepFreeze({ ...file, groups: file.groups.map((g) => ({ ...g, stats: null })) });
}

/** Marca un archivo como corrupto (incidente 2). */
export function markCorrupt(file: DataFile): DataFile {
  return deepFreeze({ ...file, corrupt: true as const });
}

/** Lee las filas del archivo con el esquema dado (por `fieldId`; partición desde la ruta; ausente → defecto o null). Nunca lanza. */
export function readFile(file: DataFile, schema: Schema): readonly Row[] {
  if (file.corrupt) return [];
  const sources = schema.fields.map((f) => ({ field: f, src: locateColumn(file, f) }));
  const out: Row[] = [];
  for (const g of file.groups) {
    for (let i = 0; i < g.rowCount; i++) {
      const row: Record<string, Scalar> = {};
      for (const { field, src } of sources) {
        let v: Scalar;
        if (src.kind === 'file') {
          const raw = g.columns[src.name]?.[i];
          const c = coerceValue(raw === undefined ? null : raw, src.type, field.type);
          v = c.ok ? c.value : null;
        } else if (src.kind === 'partition') {
          const c = partitionCell(src.value, field.type);
          v = c.ok ? c.value : null;
        } else {
          v = field.defaultValue === undefined ? null : field.defaultValue;
        }
        row[field.name] = v;
      }
      out.push(Object.freeze(row));
    }
  }
  return out;
}

/** Implementación de `FileIO` del contrato con el modelo de tamaños de D.3. */
export function createFileIO(): FileIO {
  return {
    build: (spec) => buildFile(spec),
    read: (file, schema) => readFile(file, schema),
  };
}
