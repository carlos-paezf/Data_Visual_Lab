/**
 * Escenarios canónicos (D.1, D.2, D.3 y variantes de estadísticas del Apéndice A1). Datos puros y congelados;
 * los archivos de S2 se construyen con el `FileIO` recibido.
 */
import type { DataFile, FileIO, FileRef, Row, RowChange, Schema } from './contract';
import { statsOfRows } from './storage/formats';
import { extensionOf } from './storage/partitioning';
import type { ClientMaster, FileFormat, Query, RawRecord } from './types';
import { deepFreeze, pad2 } from './util';

/* ───────────── S0 (D.1) ───────────── */

export const S0_RECORDS: readonly RawRecord[] = deepFreeze([
  { id: 'R01', txn: 'T001', cliente: 'C01', importe: 100000, fecha: '01/12/2026' },
  { id: 'R02', txn: 'T002', cliente: 'C02', importe: 50000, fecha: '01/12/2026' },
  { id: 'R03', txn: 'T002', cliente: 'C02', importe: 50000, fecha: '01/12/2026' },
  { id: 'R04', txn: 'T003', cliente: 'C01', importe: 75000, fecha: '02/12/2026' },
  { id: 'R05', txn: 'T004', cliente: 'C03', importe: -5000, fecha: '02/12/2026' },
  { id: 'R06', txn: 'T005', cliente: 'C03', importe: 40000, fecha: '31/11/2026' },
  { id: 'R07', txn: 'T006', cliente: 'C99', importe: 80000, fecha: '03/12/2026' },
  { id: 'R08', txn: 'T007', cliente: 'C03', importe: 55000, fecha: '03/12/2026' },
]);

export const S0_MASTER: ClientMaster = deepFreeze([
  { cliente: 'C01', ciudad: 'Bogotá' },
  { cliente: 'C02', ciudad: 'Medellín' },
  { cliente: 'C03', ciudad: 'Cali' },
]);

/** Tabla de hechos `fact_ventas` (esquema lógico del escenario; `fieldId` estables). */
export const FACT_SCHEMA: Schema = deepFreeze({
  id: 1,
  fields: [
    { id: 1, name: 'txn', type: 'string', required: true },
    { id: 2, name: 'cliente', type: 'string', required: true },
    { id: 3, name: 'importe', type: 'long', required: true },
    { id: 4, name: 'fecha', type: 'date', required: true },
  ],
  keyIds: [1],
});

/** Las 4 filas válidas de S0 escritas a mano (V1 de S1): T001, T002, T003, T007. */
export const S0_INITIAL_ROWS: readonly Row[] = deepFreeze([
  { txn: 'T001', cliente: 'C01', importe: 100000, fecha: '2026-12-01' },
  { txn: 'T002', cliente: 'C02', importe: 50000, fecha: '2026-12-01' },
  { txn: 'T003', cliente: 'C01', importe: 75000, fecha: '2026-12-02' },
  { txn: 'T007', cliente: 'C03', importe: 55000, fecha: '2026-12-03' },
]);

/** Consulta de S0/S1: ventas por ciudad (suma de importe, con join a dim_cliente). */
export const Q_BY_CITY: Query = deepFreeze({
  table: 'fact_ventas',
  select: ['ciudad'],
  filters: [],
  groupBy: ['ciudad'],
  aggregates: [{ fn: 'sum', column: 'importe' }],
  join: { dim: 'dim_cliente', on: 'cliente' },
});
export const Q_TOTAL: Query = deepFreeze({
  table: 'fact_ventas',
  select: [],
  filters: [],
  groupBy: [],
  aggregates: [{ fn: 'sum', column: 'importe' }],
});

/* ───────────── S1 (D.2): cambios confirmados E1–E4 (V2..V5) ───────────── */

export const S1_CHANGES: readonly (readonly RowChange[])[] = deepFreeze([
  [{ op: 'insert', row: { txn: 'T008', cliente: 'C01', importe: 20000, fecha: '2026-12-04' } }],
  [{ op: 'update', key: ['T002'], set: { importe: 65000 } }],
  [{ op: 'delete', key: ['T003'] }],
  [
    { op: 'update', key: ['T001'], set: { importe: 110000 } },
    { op: 'insert', row: { txn: 'T009', cliente: 'C02', importe: 40000, fecha: '2026-12-05' } },
  ],
]);

/* ───────────── S2 (D.3) ───────────── */

export const S2_TABLE = 'ventas_lectura';
export const S2_PARTITION_SPEC: readonly string[] = ['mes'];
export const S2_SCHEMA: Schema = deepFreeze({
  id: 1,
  fields: [
    { id: 1, name: 'txn', type: 'string', required: true },
    { id: 2, name: 'ciudad', type: 'string', required: true },
    { id: 3, name: 'importe', type: 'long', required: true },
    { id: 4, name: 'fecha', type: 'date', required: true },
    { id: 5, name: 'mes', type: 'string', required: true },
  ],
  keyIds: [1],
});

type Pair = readonly [number, string];
interface S2FileLayout {
  readonly name: string;
  readonly mes: string;
  readonly groups: readonly (readonly [Pair, Pair])[];
}

export const S2_LAYOUT: readonly S2FileLayout[] = deepFreeze([
  { name: 'F1', mes: '2026-11', groups: [[[300000, 'Bogotá'], [40000, 'Cali']], [[70000, 'Medellín'], [80000, 'Bogotá']]] },
  { name: 'F2', mes: '2026-11', groups: [[[25000, 'Cali'], [35000, 'Medellín']], [[110000, 'Cali'], [50000, 'Bogotá']]] },
  { name: 'F3', mes: '2026-11', groups: [[[65000, 'Bogotá'], [15000, 'Medellín']], [[95000, 'Cali'], [55000, 'Medellín']]] },
  { name: 'F4', mes: '2026-12', groups: [[[120000, 'Bogotá'], [30000, 'Cali']], [[20000, 'Medellín'], [45000, 'Bogotá']]] },
  { name: 'F5', mes: '2026-12', groups: [[[10000, 'Cali'], [60000, 'Medellín']], [[15000, 'Bogotá'], [90000, 'Cali']]] },
  { name: 'F6', mes: '2026-12', groups: [[[150000, 'Medellín'], [200000, 'Cali']], [[5000, 'Bogotá'], [99999, 'Medellín']]] },
] as S2FileLayout[]);

function s2RowsOf(layout: S2FileLayout, firstIndex: number, override?: { readonly importeOfFirstRow: number }): Row[] {
  const rows: Row[] = [];
  let idx = firstIndex;
  for (const g of layout.groups) {
    for (const [importe, ciudad] of g) {
      const day = (idx * 7) % 28 + 1; // determinístico, siempre dentro del mes
      rows.push({
        txn: `L${pad2(idx + 1)}`,
        ciudad,
        importe: override && idx === firstIndex ? override.importeOfFirstRow : importe,
        fecha: `${layout.mes}-${pad2(day)}`,
        mes: layout.mes,
      });
      idx++;
    }
  }
  return rows;
}

function s2AllRows(): Row[] {
  const out: Row[] = [];
  for (const l of S2_LAYOUT) out.push(...s2RowsOf(l, out.length));
  return out;
}

/** Las 24 filas lógicas de S2 en el orden de la tabla (`txn` L01…L24). */
export const S2_ROWS: readonly Row[] = deepFreeze(s2AllRows());

/** Q-S2: ventas por ciudad en diciembre con importe ≥ 100000. */
export const S2_QUERY: Query = deepFreeze({
  table: S2_TABLE,
  version: 'current',
  select: ['ciudad'],
  filters: [
    { column: 'mes', op: '=', value: '2026-12' },
    { column: 'importe', op: '>=', value: 100000 },
  ],
  groupBy: ['ciudad'],
  aggregates: [{ fn: 'sum', column: 'importe' }],
});

/** Variantes de estadísticas (Apéndice A1). `stale` = S2-stale (solo afecta a metadatos de tabla). */
export type S2StatsVariant = 'complete' | 'absent' | 'incomplete' | 'stale';
export const S2_STATS_VARIANTS: readonly S2StatsVariant[] = ['complete', 'absent', 'incomplete', 'stale'];

export interface S2Options {
  readonly format?: FileFormat;
  readonly variant?: S2StatsVariant;
  /** Prefijo de ruta (por defecto `lake/ventas_lectura`). */
  readonly base?: string;
}

const noStatsFiles = (variant: S2StatsVariant, name: string): boolean =>
  variant === 'absent' || (variant === 'incomplete' && name === 'F6');

/** Versión del archivo en la variante: en `stale`, F4 se reescribió fuera del protocolo (versión 2). */
const s2FileVersion = (variant: S2StatsVariant, name: string): number => (variant === 'stale' && name === 'F4' ? 2 : 1);

export function s2FilePath(base: string, layout: { name: string; mes: string }, format: FileFormat): string {
  return `${base}/mes=${layout.mes}/${layout.name}.${extensionOf(format)}`;
}

/** Construye los 6 archivos de S2 (2 grupos de 2 filas cada uno; `mes` va en la ruta, no en el archivo). */
export function s2Files(io: FileIO, opts: S2Options = {}): readonly DataFile[] {
  const format = opts.format ?? 'parquet';
  const variant = opts.variant ?? 'complete';
  const base = opts.base ?? `lake/${S2_TABLE}`;
  const files: DataFile[] = [];
  let idx = 0;
  S2_LAYOUT.forEach((l, i) => {
    const rows = s2RowsOf(l, idx);
    idx += rows.length;
    let f = io.build({
      path: s2FilePath(base, l, format),
      format,
      schema: S2_SCHEMA,
      rows,
      partitionSpec: S2_PARTITION_SPEC,
      rowsPerGroup: 2,
      fileVersion: s2FileVersion(variant, l.name),
      writtenAt: i + 1,
    });
    if (noStatsFiles(variant, l.name)) f = deepFreeze({ ...f, groups: f.groups.map((g) => ({ ...g, stats: null })) });
    files.push(f);
  });
  return files;
}

/**
 * Referencias de manifiesto (o de catálogo de segmentos) de S2 para las instantáneas de tabla, con estadísticas por
 * archivo. En `stale`, las estadísticas de F4 se calcularon cuando F4.g1 contenía 90000 en lugar de 120000
 * (`statsFileVersion` = 1) y F4 se reescribió después (`fileVersion` = 2).
 */
export function s2Manifest(files: readonly DataFile[], variant: S2StatsVariant = 'complete'): readonly FileRef[] {
  return deepFreeze(
    files.map((f, i): FileRef => {
      const l = S2_LAYOUT[i];
      const name = l.name;
      const nulls = noStatsFiles(variant, name);
      let stats = null as FileRef['stats'];
      if (!nulls) {
        const rows = variant === 'stale' && name === 'F4' ? s2RowsOf(l, i * 4, { importeOfFirstRow: 90000 }) : s2RowsOf(l, i * 4);
        stats = statsOfRows(rows, S2_SCHEMA, S2_PARTITION_SPEC);
      }
      return {
        path: f.path,
        fileVersion: f.fileVersion,
        addedInVersion: 1,
        partition: f.partition,
        rowCount: f.rowCount,
        sizeBytes: f.sizeBytes,
        stats,
        statsFileVersion: nulls ? null : variant === 'stale' && name === 'F4' ? 1 : f.fileVersion,
      };
    }),
  );
}
