/**
 * Ayudas de prueba de la línea B1: instantáneas `TableSnapshot` fabricadas A MANO (sin B2) y un `TableReader` de
 * juguete, para probar el ejecutor en los tres perfiles.
 */
import type { DataFile, FileRef, ProfileId, Schema, SnapshotLookup, TableReader, TableSnapshot, UnavailableReason } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import type { ExecContext } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import {
  S2_PARTITION_SPEC,
  S2_SCHEMA,
  S2_TABLE,
  s2Files,
  s2Manifest,
} from '../src/simulations/warehouse-lake-lakehouse/domain/scenario';
import type { S2StatsVariant } from '../src/simulations/warehouse-lake-lakehouse/domain/scenario';
import { createFileIO } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/formats';
import { storeFrom } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/objectStore';
import type { ClockedStore } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/objectStore';
import type { FileFormat, QueryResult } from '../src/simulations/warehouse-lake-lakehouse/domain/types';

export const io = createFileIO();

/** Lector de tablas de juguete: versiones por id, vigente y expiradas declaradas a mano. */
export function fakeReader(snapshots: readonly TableSnapshot[], opts: { current?: number | null; expired?: readonly number[]; lost?: boolean } = {}): TableReader {
  const current = opts.current === undefined ? (snapshots.length > 0 ? snapshots[snapshots.length - 1].versionId : null) : opts.current;
  return {
    snapshotOf(tableId: string, version: number | 'current'): SnapshotLookup {
      if (opts.lost) return { status: 'unavailable', reason: 'store-lost' };
      const known = snapshots.filter((s) => s.tableId === tableId);
      if (known.length === 0) return { status: 'unavailable', reason: 'unknown-table' };
      const v = version === 'current' ? current : version;
      if (v === null) return { status: 'unavailable', reason: 'unknown-version' };
      if (opts.expired?.includes(v)) return { status: 'unavailable', reason: 'expired' as UnavailableReason };
      const s = known.find((x) => x.versionId === v);
      return s ? { status: 'ok', snapshot: s } : { status: 'unavailable', reason: 'unknown-version' };
    },
    currentVersion: () => current,
    retainedVersions: (tableId) => snapshots.filter((s) => s.tableId === tableId && !opts.expired?.includes(s.versionId)).map((s) => s.versionId),
  };
}

export function snapshotOf(over: Partial<TableSnapshot> & { files: readonly FileRef[]; schema: Schema; tableId: string }): TableSnapshot {
  return {
    versionId: 1,
    parentId: null,
    committedAt: 1,
    operation: 'create',
    partitionSpec: [],
    deleteFiles: [],
    summary: {},
    ...over,
  };
}

export interface S2Fixture {
  readonly profile: ProfileId;
  readonly format: FileFormat;
  readonly variant: S2StatsVariant;
  readonly files: readonly DataFile[];
  readonly store: ClockedStore;
  readonly snapshot: TableSnapshot | null;
  readonly ctx: ExecContext;
}

/** S2 en el perfil dado con una instantánea escrita a mano. */
export function s2Fixture(profile: ProfileId, variant: S2StatsVariant = 'complete', format?: FileFormat): S2Fixture {
  const fmt: FileFormat = format ?? (profile === 'warehouse' ? 'segment' : 'parquet');
  const base = profile === 'lake' ? `lake/${S2_TABLE}` : profile === 'lakehouse' ? `lh/${S2_TABLE}` : `wh/${S2_TABLE}`;
  const files = s2Files(io, { format: fmt, variant, base });
  const store = storeFrom(files);
  if (profile === 'lake') {
    return {
      profile,
      format: fmt,
      variant,
      files,
      store,
      snapshot: null,
      ctx: { profile, store, lake: { kind: 'listing', location: `${base}/`, schema: S2_SCHEMA, partitionSpec: S2_PARTITION_SPEC } },
    };
  }
  const snapshot = snapshotOf({ tableId: S2_TABLE, schema: S2_SCHEMA, partitionSpec: S2_PARTITION_SPEC, files: s2Manifest(files, variant) });
  return { profile, format: fmt, variant, files, store, snapshot, ctx: { profile, store, reader: fakeReader([snapshot]) } };
}

export function okRows(r: QueryResult): Record<string, unknown>[] {
  if (r.status !== 'ok') throw new Error(`se esperaba ok y fue ${r.status}`);
  return r.rows.map((x) => ({ ...x }));
}

export function totalsOf(r: QueryResult) {
  if (r.status !== 'ok') throw new Error(`se esperaba ok y fue ${r.status}`);
  return r.trace.totals;
}
