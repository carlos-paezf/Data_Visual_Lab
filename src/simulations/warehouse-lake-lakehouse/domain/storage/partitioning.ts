/**
 * Particionamiento por atributo y sus métricas (D.5): archivos pequeños, particiones vacías, skew (máx./mediana) y
 * explosión por alta cardinalidad. El particionamiento no pierde ni duplica registros (I3).
 */
import type { DataFile, FileFormat, FileIO, Row, Scalar, Schema } from '../contract';
import { reduceRatio } from '../numeric';
import type { Ratio } from '../types';

export const NULL_PARTITION = '__null__';

export function partitionValueOf(v: Scalar | undefined): string {
  return v === null || v === undefined ? NULL_PARTITION : String(v);
}

/** `mes=2026-11/ciudad=Cali`; vacío si no hay columnas de partición. */
export function partitionKey(values: Readonly<Record<string, string>> | null, spec: readonly string[]): string {
  if (!values) return '';
  return spec.map((c) => `${c}=${values[c] ?? NULL_PARTITION}`).join('/');
}

export function partitionPath(base: string, values: Readonly<Record<string, string>> | null, spec: readonly string[], fileName: string): string {
  const key = partitionKey(values, spec);
  const b = base.endsWith('/') ? base : `${base}/`;
  return key ? `${b}${key}/${fileName}` : `${b}${fileName}`;
}

/** Deduce la partición de la ruta (`…/mes=2026-12/F4.parquet`); `null` si no hay segmentos `clave=valor`. */
export function partitionFromPath(path: string): Readonly<Record<string, string>> | null {
  const out: Record<string, string> = {};
  const parts = path.split('/');
  for (const seg of parts.slice(0, -1)) {
    const i = seg.indexOf('=');
    if (i > 0) out[seg.slice(0, i)] = seg.slice(i + 1);
  }
  return Object.keys(out).length > 0 ? out : null;
}

export interface RowPartition {
  readonly key: string;
  readonly values: Readonly<Record<string, string>> | null;
  readonly rows: readonly Row[];
}

/** Reparte las filas por los atributos indicados (orden de primera aparición). Sin atributos: una sola partición. */
export function partitionRows(rows: readonly Row[], spec: readonly string[]): readonly RowPartition[] {
  const order: string[] = [];
  const map = new Map<string, { values: Record<string, string> | null; rows: Row[] }>();
  for (const r of rows) {
    const values = spec.length > 0 ? Object.fromEntries(spec.map((c) => [c, partitionValueOf(r[c])])) : null;
    const key = partitionKey(values, spec);
    let e = map.get(key);
    if (!e) {
      e = { values, rows: [] };
      map.set(key, e);
      order.push(key);
    }
    e.rows.push(r);
  }
  return order.map((k) => ({ key: k, values: map.get(k)!.values, rows: map.get(k)!.rows }));
}

export interface PartitionedBuildInput {
  readonly base: string;
  readonly format: FileFormat;
  readonly schema: Schema;
  readonly rows: readonly Row[];
  readonly partitionSpec: readonly string[];
  readonly rowsPerFile: number;
  readonly rowsPerGroup: number;
  readonly fileVersion: number;
  readonly writtenAt: number;
}

const EXT: Readonly<Record<FileFormat, string>> = { csv: 'csv', json: 'json', avro: 'avro', parquet: 'parquet', segment: 'seg' };

export function extensionOf(format: FileFormat): string {
  return EXT[format] ?? 'dat';
}

/** Particiona y construye los archivos (≤ `rowsPerFile` filas por archivo, nombres `part-0001`…). */
export function buildPartitionedFiles(io: FileIO, input: PartitionedBuildInput): readonly DataFile[] {
  const perFile = Number.isFinite(input.rowsPerFile) ? Math.max(1, Math.floor(input.rowsPerFile)) : Math.max(1, input.rows.length);
  const files: DataFile[] = [];
  let n = 0;
  for (const p of partitionRows(input.rows, input.partitionSpec)) {
    for (let i = 0; i < p.rows.length; i += perFile) {
      n++;
      files.push(
        io.build({
          path: partitionPath(input.base, p.values, input.partitionSpec, `part-${String(n).padStart(4, '0')}.${extensionOf(input.format)}`),
          format: input.format,
          schema: input.schema,
          rows: p.rows.slice(i, i + perFile),
          partitionSpec: input.partitionSpec,
          rowsPerGroup: input.rowsPerGroup,
          fileVersion: input.fileVersion,
          writtenAt: input.writtenAt,
        }),
      );
    }
  }
  return files;
}

export interface PartitionMetricsOptions {
  /** Un archivo con menos filas es «pequeño». */
  readonly smallFileRows: number;
  /** Más particiones que esto se considera explosión. */
  readonly maxPartitions: number;
  /** Dominio declarado de particiones (para detectar particiones vacías). */
  readonly declaredPartitions?: readonly string[];
}
export interface PartitionMetrics {
  readonly partitionCount: number;
  readonly fileCount: number;
  readonly smallFiles: number;
  readonly emptyPartitions: number;
  /** máx./mediana de filas por partición, racional reducido; `null` con motivo si la mediana es 0 o no hay particiones. */
  readonly skew: Ratio | null;
  readonly skewReason: string | null;
  /** Filas por partición (promedio) como racional. */
  readonly rowsPerPartition: Ratio | null;
  readonly exploded: boolean;
  readonly explosionReason: string | null;
}

export function partitionMetrics(
  files: readonly { readonly partition: Readonly<Record<string, string>> | null; readonly rowCount: number }[],
  spec: readonly string[],
  opts: PartitionMetricsOptions,
): PartitionMetrics {
  const byKey = new Map<string, number>();
  for (const f of files) {
    const k = partitionKey(f.partition, spec);
    byKey.set(k, (byKey.get(k) ?? 0) + f.rowCount);
  }
  for (const d of opts.declaredPartitions ?? []) if (!byKey.has(d)) byKey.set(d, 0);
  const counts = [...byKey.values()].sort((a, b) => a - b);
  const empty = counts.filter((c) => c === 0).length;
  const totalRows = counts.reduce((a, b) => a + b, 0);
  let skew: Ratio | null = null;
  let skewReason: string | null = null;
  if (counts.length === 0) skewReason = 'sin particiones';
  else {
    const n = counts.length;
    const median2 = n % 2 === 1 ? counts[(n - 1) / 2] * 2 : counts[n / 2 - 1] + counts[n / 2];
    if (median2 === 0) skewReason = 'la mediana de filas por partición es 0';
    else skew = reduceRatio(counts[n - 1] * 2, median2);
  }
  const rowsPerPartition = counts.length > 0 ? reduceRatio(totalRows, counts.length) : null;
  const tooMany = counts.length > opts.maxPartitions;
  const tooThin = counts.length > 1 && totalRows < counts.length * opts.smallFileRows;
  return Object.freeze({
    partitionCount: counts.length,
    fileCount: files.length,
    smallFiles: files.filter((f) => f.rowCount < opts.smallFileRows).length,
    emptyPartitions: empty,
    skew,
    skewReason,
    rowsPerPartition,
    exploded: tooMany || tooThin,
    explosionReason: tooMany
      ? `hay ${counts.length} particiones (> ${opts.maxPartitions})`
      : tooThin
        ? `menos de ${opts.smallFileRows} filas por partición en promedio (alta cardinalidad de la clave)`
        : null,
  });
}
