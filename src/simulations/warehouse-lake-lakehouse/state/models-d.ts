/**
 * Modelos tipados que las vistas del Incremento D leen del estado reproducible (`RunState`): almacenamiento (`physical`) y metadatos
 * (`metadata`). Son funciones puras de lo que el motor publicó (ver la forma en `integration/d-common.ts`); ninguna regla se recalcula.
 */
import type { Json, JsonObject, RunState } from '../domain';
import { asNum, asObject, asText } from './runs';

export interface ChunkModel { readonly column: string; readonly bytes: number }
export interface GroupModel {
  readonly id: string;
  readonly rows: number;
  /** Estadísticas del pie por nombre de columna; `null` si el formato o la variante no las tiene. */
  readonly stats: Readonly<Record<string, { readonly min: Json; readonly max: Json; readonly nulls: number | null }>> | null;
  readonly chunks: readonly ChunkModel[];
}
export interface FileDetailModel {
  readonly schema: readonly { readonly fieldId: number | null; readonly name: string; readonly type: string }[];
  readonly footerBytes: number;
  readonly columnar: boolean;
  readonly typed: boolean;
  readonly groupStats: boolean;
  readonly fieldIds: boolean;
  readonly groups: readonly GroupModel[];
}

export interface StorageObject {
  readonly path: string;
  readonly folder: string;
  readonly name: string;
  readonly status: string;
  readonly role: string;
  readonly format: string;
  readonly kind: string;
  readonly structure: string;
  readonly tabular: boolean;
  readonly rows: number;
  readonly bytes: number;
  readonly writtenAt: number;
  readonly fileVersion: number;
  readonly partition: Readonly<Record<string, string>> | null;
  readonly table: string | null;
  readonly detail: FileDetailModel | null;
}

const asRecord = (v: Json | undefined): Record<string, Json> => ({ ...asObject(v) });
const asList = (v: Json | undefined): readonly Json[] => (Array.isArray(v) ? (v as readonly Json[]) : []);

function detailOf(v: Json | undefined): FileDetailModel | null {
  const o = asObject(v);
  if (Object.keys(o).length === 0) return null;
  return {
    schema: asList(o['schema']).map((c) => { const x = asObject(c); return { fieldId: asNum(x['fieldId']), name: asText(x['name']), type: asText(x['type']) }; }),
    footerBytes: asNum(o['footerBytes']) ?? 0, columnar: o['columnar'] === true, typed: o['typed'] === true, groupStats: o['groupStats'] === true, fieldIds: o['fieldIds'] === true,
    groups: asList(o['groups']).map((g): GroupModel => {
      const x = asObject(g);
      const st = x['stats'];
      const stats = st !== null && typeof st === 'object' && !Array.isArray(st)
        ? Object.fromEntries(Object.entries(st as JsonObject).map(([k, s]) => { const y = asObject(s); return [k, { min: y['min'] ?? null, max: y['max'] ?? null, nulls: asNum(y['nulls']) }]; }))
        : null;
      return { id: asText(x['id']), rows: asNum(x['rows']) ?? 0, stats, chunks: Object.entries(asObject(x['chunkBytes'])).map(([column, b]) => ({ column, bytes: asNum(b) ?? 0 })) };
    }),
  };
}

/** Objetos del almacén (sin la zona de aterrizaje del bruto), ordenados por ruta. */
export function storageObjects(state: RunState, opts: { includeRaw?: boolean } = {}): readonly StorageObject[] {
  return Object.entries(state.physical)
    .map(([path, v]): StorageObject => {
      const o = asObject(v);
      const cut = path.lastIndexOf('/');
      const part = o['partition'];
      return {
        path, folder: cut < 0 ? '' : path.slice(0, cut), name: path.slice(cut + 1), status: asText(o['status']), role: asText(o['role']), format: asText(o['format']) || 'desconocido',
        kind: asText(o['kind']) || 'file', structure: asText(o['structure']) || 'estructurado', tabular: o['tabular'] !== false, rows: asNum(o['rows']) ?? 0, bytes: asNum(o['bytes']) ?? 0,
        writtenAt: asNum(o['writtenAt']) ?? 0, fileVersion: asNum(o['fileVersion']) ?? 1,
        partition: part !== null && typeof part === 'object' && !Array.isArray(part) ? Object.fromEntries(Object.entries(part as JsonObject).map(([k, x]) => [k, asText(x)])) : null,
        table: typeof o['table'] === 'string' ? o['table'] : null, detail: detailOf(o['detail']),
      };
    })
    .filter((f) => opts.includeRaw === true || f.role !== 'raw')
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

export interface SchemaModel { readonly id: number; readonly keyIds: readonly number[]; readonly fields: readonly { readonly id: number; readonly name: string; readonly type: string; readonly required: boolean }[] }
export interface ManifestEntry {
  readonly path: string; readonly fileVersion: number; readonly addedInVersion: number; readonly partition: Readonly<Record<string, string>> | null; readonly rows: number; readonly bytes: number;
  readonly stats: Readonly<Record<string, { readonly min: Json; readonly max: Json; readonly nulls: number | null }>> | null; readonly statsFileVersion: number | null;
}
export interface VersionModel { readonly id: number; readonly operation: string; readonly parent: number | null; readonly files: number; readonly deleteFiles: number; readonly committedAt: number; readonly schemaId: number; readonly paths: readonly string[]; readonly rows: number; readonly current: boolean }
export interface CatalogModel {
  readonly tableId: string; readonly location: string; readonly format: string | null; readonly tableFormat: string; readonly schema: SchemaModel | null; readonly partitionSpec: readonly string[];
  readonly activeFiles: readonly string[]; readonly registeredPartitions: readonly string[]; readonly registeredVersion: number | null; readonly versions: readonly number[]; readonly owner: string | null; readonly steward: string | null;
}
export interface MetadataModel {
  readonly tableFormat: string;
  readonly tableId: string | null;
  readonly current: number | null;
  readonly schemas: readonly SchemaModel[];
  readonly currentSchemaId: number | null;
  readonly partitionSpec: readonly string[];
  readonly manifest: readonly ManifestEntry[];
  readonly versions: readonly VersionModel[];
  readonly expired: readonly number[];
  readonly catalog: CatalogModel | null;
  /** El perfil no tiene metadatos de tabla (Lake sin formato de tabla). */
  readonly hasTableMetadata: boolean;
}

const schemaOf = (v: Json | undefined): SchemaModel => {
  const o = asObject(v);
  return { id: asNum(o['id']) ?? 0, keyIds: asList(o['keyIds']).map((x) => Number(x)), fields: asList(o['fields']).map((f) => { const x = asObject(f); return { id: asNum(x['id']) ?? 0, name: asText(x['name']), type: asText(x['type']), required: x['required'] === true }; }) };
};
const statsOf = (st: Json | undefined): ManifestEntry['stats'] => (st !== null && st !== undefined && typeof st === 'object' && !Array.isArray(st)
  ? Object.fromEntries(Object.entries(st as JsonObject).map(([k, s]) => { const y = asObject(s); return [k, { min: y['min'] ?? null, max: y['max'] ?? null, nulls: asNum(y['nulls']) }]; }))
  : null);
const partOf = (p: Json | undefined): Readonly<Record<string, string>> | null => (p !== null && p !== undefined && typeof p === 'object' && !Array.isArray(p) ? Object.fromEntries(Object.entries(p as JsonObject).map(([k, x]) => [k, asText(x)])) : null);

export function metadataModel(state: RunState): MetadataModel {
  const m = state.metadata;
  const ids = asList(m['versions']).map((x) => Number(x));
  const current = asNum(m['current']);
  const cat = asObject(m['catalog']);
  const hasCat = Object.keys(cat).length > 0;
  const tableFormat = asText(m['tableFormat']) || 'none';
  return {
    tableFormat, tableId: typeof m['tableId'] === 'string' ? m['tableId'] : null, current,
    schemas: asList(m['schemas']).map(schemaOf), currentSchemaId: asNum(m['currentSchemaId']), partitionSpec: asList(m['partitionSpec']).map(asText),
    manifest: asList(m['manifest']).map((f): ManifestEntry => {
      const x = asObject(f);
      return { path: asText(x['path']), fileVersion: asNum(x['fileVersion']) ?? 1, addedInVersion: asNum(x['addedInVersion']) ?? 0, partition: partOf(x['partition']), rows: asNum(x['rows']) ?? 0, bytes: asNum(x['bytes']) ?? 0, stats: statsOf(x['stats']), statsFileVersion: asNum(x['statsFileVersion']) };
    }),
    versions: ids.map((id): VersionModel => {
      const v = asObject(m[`v${id}`]);
      return { id, operation: asText(v['operation']), parent: asNum(v['parent']), files: asNum(v['files']) ?? 0, deleteFiles: asNum(v['deleteFiles']) ?? 0, committedAt: asNum(v['committedAt']) ?? 0, schemaId: asNum(v['schemaId']) ?? 0, paths: asList(v['paths']).map(asText), rows: asNum(v['rows']) ?? 0, current: id === current };
    }),
    expired: asList(m['expired']).map((x) => Number(x)),
    catalog: hasCat ? {
      tableId: asText(cat['tableId']), location: asText(cat['location']), format: typeof cat['format'] === 'string' ? cat['format'] : null, tableFormat: asText(cat['tableFormat']),
      schema: cat['schema'] ? schemaOf(cat['schema']) : null, partitionSpec: asList(cat['partitionSpec']).map(asText), activeFiles: asList(cat['activeFiles']).map(asText),
      registeredPartitions: asList(cat['registeredPartitions']).map(asText), registeredVersion: asNum(cat['registeredVersion']), versions: asList(cat['versions']).map((x) => Number(x)),
      owner: typeof cat['owner'] === 'string' ? cat['owner'] : null, steward: typeof cat['steward'] === 'string' ? cat['steward'] : null,
    } : null,
    hasTableMetadata: tableFormat !== 'none' && ids.length > 0,
  };
}

export { asRecord };
