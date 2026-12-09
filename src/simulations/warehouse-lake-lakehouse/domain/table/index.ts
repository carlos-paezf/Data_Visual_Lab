/** Superficie pública de la línea B2 (formato de tabla educativo y control transaccional). */
export * from './types';
export {
  createTable, validateSchema, statsOf, partitionLabel, referencedPaths, versionById, emptyStore,
} from './metadata';
export type { CreateTableOptions, CreateTableResult } from './metadata';
export { stage, publish, commitWrite } from './commit';
export { conflictBetween, conflictsSince, POLICIES } from './concurrency';
export { planWrite } from './writes';
export {
  snapshotOf, tableReader, storeOf, replaceStore, loseStore, readTable, rollback, classifyFiles, danglingReferences, readTagged,
} from './snapshots';
export type { ReadTableResult, ClassifiedFile, FileStatus } from './snapshots';
export { expireVersions, deleteExpiredFiles, cleanOrphans } from './retention';
export type { ExpirePolicy, RetentionOutcome } from './retention';
export { compactRequest, planCompaction, DEFAULT_TARGET_FILE_BYTES } from './compaction';
export { schemaChangeRequest, applySchemaChange } from './schemaEvolution';
export { createManagedTable, managedDml, createStar, STAR_SCHEMAS, STAR_ROWS, DEFAULT_RETAIN_VERSIONS } from './managed';
export type { StarTableName, StarResult, ManagedResult } from './managed';
export { createLakeFolder, listLake, readLake, planLakeJob, runLakeJob } from './lakeWrites';
export type { LakeFolder, LakeJob, LakeStep } from './lakeWrites';
export { renderTableMetadata, renderTableJson, renderManifestJson, FORMAT_NOTICE } from './render';

import type { FileIO } from '../contract';
import { commitWrite } from './commit';
import type { CompactOptions } from './compaction';
import { compactRequest } from './compaction';
import { schemaChangeRequest } from './schemaEvolution';
import type { SchemaChange, TableState } from './types';

/** Atajo: compactación (stage + publish). */
export const compact = (state: TableState, io: FileIO, o: CompactOptions) => commitWrite(state, compactRequest(o), io);

/** Atajo: evolución de esquema (stage + publish). */
export const evolveSchema = (state: TableState, io: FileIO, o: { writerId: string; baseVersion: number; change: SchemaChange }) =>
  commitWrite(state, schemaChangeRequest({ tableId: state.meta.tableId, ...o }), io);
