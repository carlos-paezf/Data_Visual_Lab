/** Ayudas de las pruebas de la línea B2: FileIO mínimo propio (sin importar de B1), escenario S0/S1 y sumas con BigInt. */
import { checkedSum } from '../src/shared/numeric';
import type { DataFile, FileIO, Row, RowChange, Schema, TraceEvent } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import {
  commitWrite, createTable, readTable,
} from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import type { CreateTableOptions, TableState, TableWriteRequest } from '../src/simulations/warehouse-lake-lakehouse/domain/table';

/** FileIO de prueba (~20 líneas): archivo parquet simulado con grupos y estadísticas min/max por fieldId. */
export const testIO: FileIO = {
  build(s) {
    const cols = (rows: readonly Row[]) => Object.fromEntries(s.schema.fields.map((f) => [f.name, rows.map((r) => r[f.name] ?? null)]));
    const stats = (rows: readonly Row[]) => Object.fromEntries(s.schema.fields.map((f) => {
      const v = rows.map((r) => r[f.name] ?? null).filter((x) => x !== null).sort((a, b) => (a! < b! ? -1 : 1));
      return [f.id, { min: v[0] ?? null, max: v[v.length - 1] ?? null, nullCount: rows.length - v.length }];
    }));
    const groups = [];
    for (let i = 0; i < s.rows.length; i += s.rowsPerGroup) {
      const c = s.rows.slice(i, i + s.rowsPerGroup);
      groups.push({ id: `g${groups.length + 1}`, rowCount: c.length, stats: stats(c), columns: cols(c) });
    }
    const partition = s.partitionSpec.length > 0 && s.rows[0] ? Object.fromEntries(s.partitionSpec.map((c) => [c, String(s.rows[0]![c])])) : null;
    return {
      path: s.path, format: s.format, fileVersion: s.fileVersion, partition, groups, rowCount: s.rows.length, writtenAt: s.writtenAt,
      fileSchema: s.schema.fields.map((f) => ({ fieldId: f.id, name: f.name, type: f.type })), sizeBytes: 32 + s.rows.length * s.schema.fields.length * 8,
    } as DataFile;
  },
  read(file, schema) {
    return file.groups.flatMap((g) => Array.from({ length: g.rowCount }, (_, i) => Object.fromEntries(schema.fields.map((f) => {
      const ff = file.fileSchema.find((x) => x.fieldId === f.id);
      return [f.name, ff ? (g.columns[ff.name]?.[i] ?? null) : (f.defaultValue ?? null)];
    }))));
  },
};

export const VENTAS: Schema = {
  id: 0, keyIds: [0],
  fields: [
    { id: 0, name: 'txn', type: 'string', required: true }, { id: 1, name: 'cliente', type: 'string', required: true },
    { id: 2, name: 'importe', type: 'long', required: true }, { id: 3, name: 'fecha', type: 'date', required: true },
  ],
};
const r = (txn: string, cliente: string, importe: number, fecha: string): Row => ({ txn, cliente, importe, fecha });
export const S0_ROWS: Row[] = [r('T001', 'C01', 100000, '2026-12-01'), r('T002', 'C02', 50000, '2026-12-01'), r('T003', 'C01', 75000, '2026-12-02'), r('T007', 'C03', 55000, '2026-12-03')];
export const T008 = r('T008', 'C01', 20000, '2026-12-04');
export const T009 = r('T009', 'C02', 40000, '2026-12-05');
export const ins = (row: Row): RowChange => ({ op: 'insert', row });
export const upd = (txn: string, importe: number): RowChange => ({ op: 'update', key: [txn], set: { importe } });
export const del = (txn: string): RowChange => ({ op: 'delete', key: [txn] });

export const TABLE = 'ventas';
export function mk(o: Partial<CreateTableOptions> = {}): TableState {
  const c = createTable({ tableId: TABLE, schema: VENTAS, ...o });
  if (c.status !== 'ok') throw new Error(c.reason);
  return c.state;
}
export function reqOf(p: Partial<TableWriteRequest> & Pick<TableWriteRequest, 'kind' | 'changes'>): TableWriteRequest {
  return { tableId: TABLE, writerId: 'w', baseVersion: 0, mode: 'cow', policy: 'abort', ...p };
}
export function commit(state: TableState, p: Partial<TableWriteRequest> & Pick<TableWriteRequest, 'kind' | 'changes'>) {
  return commitWrite(state, reqOf(p), testIO);
}
/** Confirma una escritura y devuelve el estado; falla la prueba si no se confirma. */
export function ok(state: TableState, p: Partial<TableWriteRequest> & Pick<TableWriteRequest, 'kind' | 'changes'>): TableState {
  const x = commit(state, { baseVersion: state.meta.current ?? 0, ...p });
  if (x.outcome.status !== 'committed') throw new Error(`no confirmó: ${x.outcome.detail}`);
  return x.state;
}
export const loadS0 = (s: TableState): TableState => ok(s, { kind: 'append', changes: S0_ROWS.map(ins) });

export type Mode = { mode: 'cow' | 'mor'; deleteKind?: 'position' | 'equality' };
/** E1..E4 de S1 como cuatro transacciones (V2..V5 desde V1). */
export function applyS1(s: TableState, m: Mode): TableState[] {
  const steps: Array<Partial<TableWriteRequest> & Pick<TableWriteRequest, 'kind' | 'changes'>> = [
    { kind: 'append', changes: [ins(T008)] },
    { kind: 'update', changes: [upd('T002', 65000)] },
    { kind: 'delete', changes: [del('T003')] },
    { kind: 'merge', changes: [upd('T001', 110000), ins(T009)] },
  ];
  const out: TableState[] = [];
  let cur = s;
  for (const st of steps) { cur = ok(cur, { ...st, ...m }); out.push(cur); }
  return out;
}

export function rowsAt(s: TableState, v: number | 'current'): Row[] {
  const x = readTable(s, v, testIO);
  if (x.status !== 'ok') throw new Error(`lectura no disponible: ${JSON.stringify(x)}`);
  return [...x.rows];
}
export function total(rows: readonly Row[]): number {
  const c = checkedSum(rows.map((x) => x['importe'] as number));
  if (!c.ok) throw new Error(c.reason);
  return c.value;
}
export const bigTotal = (rows: readonly Row[]): bigint => rows.reduce((a, x) => a + BigInt(x['importe'] as number), 0n);
export const txns = (rows: readonly Row[]): string[] => rows.map((x) => x['txn'] as string).sort();
export const byTxn = (rows: readonly Row[]): Record<string, number> => Object.fromEntries(rows.map((x) => [x['txn'] as string, x['importe'] as number]));
export const metric = (trace: readonly TraceEvent[], op: string, key: string): number | null => trace.find((t) => t.operation === op)?.metrics[key] ?? null;
