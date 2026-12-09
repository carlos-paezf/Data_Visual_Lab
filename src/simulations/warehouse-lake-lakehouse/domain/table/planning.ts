/**
 * Infraestructura común de planificación de escrituras: reserva de rutas/ticks, construcción de archivos de datos y
 * de borrado, y ensamblado del plan. Un plan es puro: no toca el almacén hasta `materialize` (commit.ts).
 */
import type { DataFile, DeleteFileRef, FileIO, FileRef, Row, Schema, Scalar } from '../contract';
import { fileRefOf, partitionLabel, partitionOf, summaryTotals } from './metadata';
import type { Footprint, Rejection, TableState, TableWriteRequest, Version } from './types';

export interface BuiltFile { readonly file: DataFile; readonly ref: FileRef; readonly rows: readonly Row[] }
export interface BuiltDelete { readonly ref: DeleteFileRef; readonly file: DataFile }

export interface PlanOk {
  readonly ok: true;
  readonly schemas: readonly Schema[];
  readonly schemaId: number;
  readonly operation: Version['operation'];
  readonly keepFiles: readonly FileRef[];
  readonly newFiles: readonly BuiltFile[];
  readonly keepDeletes: readonly DeleteFileRef[];
  readonly newDeletes: readonly BuiltDelete[];
  readonly footprint: Footprint;
  readonly summary: Readonly<Record<string, number>>;
  readonly nextFileSeq: number;
  readonly versionId: number;
}
export type PlanResult = PlanOk | { readonly ok: false; readonly rejection: Rejection };

export const reject = (detail: string, reason: Rejection['reason'] = 'invariant'): PlanResult => ({ ok: false, rejection: { reason, detail } });

export interface PlanCtx {
  readonly state: TableState;
  readonly io: FileIO;
  readonly req: TableWriteRequest;
  readonly base: Version;
  readonly schema: Schema;
  /** Tick con el que se escriben los archivos de esta planificación. */
  readonly tick: number;
}

/** Reserva incremental de números de archivo dentro de una planificación. */
export class Alloc {
  seq: number;
  readonly versionId: number;
  constructor(readonly ctx: PlanCtx) {
    this.seq = ctx.state.nextFileSeq;
    this.versionId = ctx.state.meta.lastVersionId + 1;
  }
  nextSeq(): number { return this.seq++; }
}

const ext = (s: TableState): string => (s.fileFormat === 'segment' ? 'seg' : s.fileFormat === 'csv' ? 'csv' : s.fileFormat === 'json' ? 'json' : s.fileFormat === 'avro' ? 'avro' : 'parquet');

/** Agrupa por partición y trocea por `rowsPerFile`; cada trozo es un archivo nuevo. */
export function buildRows(a: Alloc, rows: readonly Row[], schema: Schema, rowsPerFile = a.ctx.state.rowsPerFile): BuiltFile[] {
  const { state, io, tick } = a.ctx;
  const spec = state.meta.partitionSpec;
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const label = partitionLabel(partitionOf(r, spec));
    const g = groups.get(label) ?? [];
    g.push(r);
    groups.set(label, g);
  }
  const dir = state.profile === 'warehouse' ? 'segments' : 'data';
  const out: BuiltFile[] = [];
  for (const [label, g] of groups) {
    for (let i = 0; i < g.length; i += rowsPerFile) {
      const chunk = g.slice(i, i + rowsPerFile);
      const path = `${state.meta.tableId}/${dir}/${label === '' ? '' : `${label}/`}f${String(a.nextSeq()).padStart(5, '0')}.${ext(state)}`;
      const file = io.build({
        path, format: state.fileFormat, schema, rows: chunk, partitionSpec: spec, rowsPerGroup: state.rowsPerGroup, fileVersion: 1, writtenAt: tick,
      });
      out.push({ file: file.role === undefined ? { ...file, role: 'data' } : file, ref: fileRefOf(file, chunk, schema, a.versionId, spec), rows: chunk });
    }
  }
  return out;
}

const deletePath = (a: Alloc): string =>
  `${a.ctx.state.meta.tableId}/deletes/d${String(a.nextSeq()).padStart(5, '0')}.${ext(a.ctx.state)}`;

/**
 * Archivos de borrado simulados. Tamaño (modelo educativo): 32 B de pie + 14 B por posición (ruta 6 B + posición 8 B);
 * 32 B de pie + 8 B por componente de clave en los de igualdad.
 */
export function buildPositionDelete(a: Alloc, target: string, positions: readonly number[]): BuiltDelete {
  const sorted = [...positions].sort((x, y) => x - y);
  const path = deletePath(a);
  const sizeBytes = 32 + sorted.length * 14;
  const file: DataFile = {
    path, format: a.ctx.state.fileFormat, role: 'delete', fileVersion: 1, partition: null,
    fileSchema: [{ fieldId: null, name: 'file_path', type: 'string' }, { fieldId: null, name: 'pos', type: 'long' }],
    groups: [{ id: 'g1', rowCount: sorted.length, stats: null, columns: { file_path: sorted.map(() => target), pos: sorted } }],
    rowCount: sorted.length, sizeBytes, writtenAt: a.ctx.tick,
  };
  return { ref: { kind: 'position', path, target, positions: sorted, sizeBytes }, file };
}

export function buildEqualityDelete(a: Alloc, keyFieldIds: readonly number[], keyNames: readonly string[], keys: readonly (readonly Scalar[])[]): BuiltDelete {
  const path = deletePath(a);
  const sizeBytes = 32 + keys.length * keyFieldIds.length * 8;
  const columns: Record<string, readonly Scalar[]> = {};
  keyNames.forEach((n, i) => { columns[n] = keys.map((k) => k[i] ?? null); });
  const file: DataFile = {
    path, format: a.ctx.state.fileFormat, role: 'delete', fileVersion: 1, partition: null,
    fileSchema: keyNames.map((n, i) => ({ fieldId: keyFieldIds[i] ?? null, name: n, type: 'text' as const })),
    groups: [{ id: 'g1', rowCount: keys.length, stats: null, columns }],
    rowCount: keys.length, sizeBytes, writtenAt: a.ctx.tick,
  };
  return { ref: { kind: 'equality', path, keyFieldIds, keys, appliesBeforeVersion: a.versionId, sizeBytes }, file };
}

export interface FinishArgs {
  readonly operation: Version['operation'];
  readonly schemas?: readonly Schema[];
  readonly schemaId?: number;
  readonly keepFiles: readonly FileRef[];
  readonly newFiles: readonly BuiltFile[];
  readonly keepDeletes: readonly DeleteFileRef[];
  readonly newDeletes: readonly BuiltDelete[];
  readonly footprint: Footprint;
  readonly totalRows: number;
  readonly filesRemoved: number;
  readonly counts?: { inserted?: number; updated?: number; deleted?: number };
}

export function finish(a: Alloc, f: FinishArgs): PlanOk {
  const { state, base } = a.ctx;
  const manifest = [...f.keepFiles, ...f.newFiles.map((n) => n.ref)];
  const deletes = [...f.keepDeletes, ...f.newDeletes.map((d) => d.ref)];
  const bytes = f.newFiles.reduce((s, n) => s + n.file.sizeBytes, 0) + f.newDeletes.reduce((s, d) => s + d.file.sizeBytes, 0);
  const rowsWritten = f.newFiles.reduce((s, n) => s + n.file.rowCount, 0);
  return {
    ok: true,
    schemas: f.schemas ?? state.meta.schemas,
    schemaId: f.schemaId ?? base.schemaId,
    operation: f.operation,
    keepFiles: f.keepFiles, newFiles: f.newFiles, keepDeletes: f.keepDeletes, newDeletes: f.newDeletes,
    footprint: f.footprint,
    summary: {
      filesAdded: f.newFiles.length, filesRemoved: f.filesRemoved, deleteFilesAdded: f.newDeletes.length,
      bytesWritten: bytes, rowsWritten, rowsInserted: f.counts?.inserted ?? 0, rowsUpdated: f.counts?.updated ?? 0,
      rowsDeleted: f.counts?.deleted ?? 0, totalRows: f.totalRows, ...summaryTotals(manifest, deletes),
    },
    nextFileSeq: a.seq,
    versionId: a.versionId,
  };
}
