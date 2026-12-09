/** JSON educativo de metadatos y manifiesto. Rotulado: NO es el formato real de Iceberg, Delta Lake ni Hudi. */
import type { TableSnapshot } from '../contract';
import { classifyFiles } from './snapshots';
import type { TableState, Version } from './types';

export const FORMAT_NOTICE = 'formato educativo, no Iceberg/Delta/Hudi';

const versionJson = (v: Version) => ({
  id: v.id, parent: v.parent, schemaId: v.schemaId, operation: v.operation, committedAt: v.committedAt, writerId: v.writerId,
  manifest: v.manifest.map((f) => ({
    path: f.path, fileVersion: f.fileVersion, addedInVersion: f.addedInVersion, partition: f.partition, rowCount: f.rowCount,
    sizeBytes: f.sizeBytes, stats: f.stats, statsFileVersion: f.statsFileVersion,
  })),
  deleteFiles: v.deleteFiles,
  summary: v.summary,
});

export function renderTableMetadata(state: TableState): Record<string, unknown> {
  const m = state.meta;
  return {
    formato: FORMAT_NOTICE,
    tableId: m.tableId,
    perfil: state.profile,
    formatoArchivo: state.fileFormat,
    current: m.current,
    currentSchemaId: m.currentSchemaId,
    partitionSpec: m.partitionSpec,
    schemas: m.schemas,
    versions: m.versions.map(versionJson),
    expiredVersionIds: m.expiredVersionIds,
    files: classifyFiles(state).map((f) => ({ path: f.path, status: f.status, writtenAt: f.writtenAt, sizeBytes: f.sizeBytes })),
    properties: m.properties,
    clock: state.clock,
    nota: 'La durabilidad es del estado simulado; la aplicación en memoria no ofrece durabilidad física.',
  };
}

export const renderTableJson = (state: TableState): string => JSON.stringify(renderTableMetadata(state), null, 2);

export const renderManifestJson = (snap: TableSnapshot): string =>
  JSON.stringify({ formato: FORMAT_NOTICE, versionId: snap.versionId, schema: snap.schema, files: snap.files, deleteFiles: snap.deleteFiles, summary: snap.summary }, null, 2);
