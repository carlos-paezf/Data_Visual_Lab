/**
 * Observación enriquecida de los escenarios de los capítulos 2 a 8 (Incremento D). Los pasos de `scenarios-d.ts` llaman a estos
 * generadores para publicar en las secciones `physical` y `metadata` del estado lo que el motor REALMENTE tiene (archivos con su
 * detalle, esquemas con `fieldId`, manifiesto con estadísticas, versiones, catálogo). Las vistas (`state/models-d.ts`) leen solo esto.
 *
 * Forma de `physical[ruta]` (todos los campos JSON): `status`, `role`, `rows`, `bytes`, `writtenAt` (comunes a todos los escenarios) más
 * `format` (`csv|json|avro|parquet|segment|opaque`), `kind` (`file|document|image`), `structure` (`estructurado|semiestructurado|no estructurado`),
 * `tabular`, `partition`, `fileVersion`, `table` (identificador de tabla o `null`) y `detail` (esquema, grupos de filas y fragmentos de
 * columna; solo archivos tabulares).
 *
 * Forma de `metadata`: `current`, `versions` (ids retenidos), `expired`, `clock`, `v<id>` (resumen de versión) comunes; más `tableFormat`,
 * `schemas`, `currentSchemaId`, `partitionSpec`, `manifest` (versión vigente, con estadísticas por NOMBRE de columna) y `catalog`.
 */
import type { Catalog, CatalogEntry } from '../domain/catalog';
import type { ColumnStats, DataFile, FileFormat, FileRef, ObjectStore, Row, Schema, StatsByField, StoredObject } from '../domain/contract';
import { isDataFile } from '../domain/contract';
import { classifyFiles, listLake, type LakeFolder, type TableState } from '../domain/table';
import { toJson, type Json, type JsonObject } from '../domain/run';
import { columnWidth, FOOTER_BYTES, traitsOf } from '../domain/storage/formats';
import type { Engine, Obs } from './scenarios-run';
import { io, lakeEngine, logicalOf, tableEngine } from './scenarios-run';

export type Structure = 'estructurado' | 'semiestructurado' | 'no estructurado';

/** Clase de estructura de cada formato (criterio del módulo: tabular con columnas fijas = estructurado; autodescrito = semiestructurado). */
export const STRUCTURE_OF: Readonly<Record<FileFormat | 'opaque', Structure>> = {
  csv: 'estructurado', parquet: 'estructurado', segment: 'estructurado', json: 'semiestructurado', avro: 'semiestructurado', opaque: 'no estructurado',
};

const statsByName = (stats: StatsByField | null, schema: Schema): Json => {
  if (stats === null) return null;
  const out: Record<string, Json> = {};
  for (const f of schema.fields) {
    const s: ColumnStats | undefined = stats[f.id];
    if (s) out[f.name] = { min: s.min, max: s.max, nulls: s.nullCount };
  }
  return out;
};

/** Detalle de un archivo tabular: esquema del archivo, grupos de filas con estadísticas del pie y bytes SIMULADOS por fragmento de columna. */
export function fileDetail(f: DataFile, schema: Schema): JsonObject {
  const t = traitsOf(f.format);
  const perValue = (name: string, type: string): number => columnWidth(name, type as never) + t.perFieldOverhead;
  return {
    schema: f.fileSchema.map((c) => ({ fieldId: c.fieldId, name: c.name, type: c.type })),
    footerBytes: t.fixedBytes,
    columnar: t.columnar, typed: t.typed, groupStats: t.groupStats, fieldIds: t.fieldIds,
    groups: f.groups.map((g) => ({
      id: g.id, rows: g.rowCount, stats: statsByName(g.stats, schema),
      chunkBytes: Object.fromEntries(f.fileSchema.map((c) => [c.name, g.rowCount * perValue(c.name, c.type)])),
    })),
  };
}

/** Registro `physical` de un objeto (archivo tabular u objeto opaco). */
export function physicalOf(o: StoredObject, status: string, schema: Schema | null, table: string | null = null): JsonObject {
  if (!isDataFile(o)) {
    return { status, role: 'data', rows: 0, bytes: o.sizeBytes, writtenAt: o.writtenAt, format: 'opaque', kind: o.kind, structure: 'no estructurado', tabular: false, partition: null, fileVersion: 1, table, detail: null };
  }
  return {
    status, role: o.role === 'delete' ? 'delete' : 'data', rows: o.role === 'delete' ? 0 : o.rowCount, bytes: o.sizeBytes, writtenAt: o.writtenAt, format: o.format, kind: 'file',
    structure: STRUCTURE_OF[o.format], tabular: true, partition: o.partition, fileVersion: o.fileVersion, table, detail: schema ? fileDetail(o, schema) : null,
  };
}

/** Observación del Lake: todo lo que un lector que LISTA ve bajo el prefijo (archivos tabulares y objetos opacos). */
export function lakeObsRich(store: ObjectStore, prefix: string, schema: Schema, rows: readonly Row[], clock: number, extraMeta: Record<string, Json> = {}): Obs {
  const physical: Record<string, Json> = {};
  for (const o of [...store.objects.values()].filter((x) => x.path.startsWith(prefix)).sort((a, b) => (a.path < b.path ? -1 : 1))) physical[o.path] = physicalOf(o, 'listed', schema);
  return { logical: logicalOf(rows), physical, metadata: { current: null, versions: [], tableFormat: 'none', filesListed: Object.keys(physical).length, clock, ...extraMeta } };
}

export function schemaJson(s: Schema): JsonObject {
  return { id: s.id, keyIds: [...s.keyIds], fields: s.fields.map((f) => ({ id: f.id, name: f.name, type: f.type, required: f.required, ...(f.defaultValue !== undefined ? { defaultValue: f.defaultValue } : {}) })) };
}

export function manifestJson(files: readonly FileRef[], schema: Schema): Json {
  return files.map((f) => ({ path: f.path, fileVersion: f.fileVersion, addedInVersion: f.addedInVersion, partition: f.partition, rows: f.rowCount, bytes: f.sizeBytes, stats: statsByName(f.stats, schema), statsFileVersion: f.statsFileVersion }));
}

export function catalogEntryJson(e: CatalogEntry | undefined): Json {
  if (!e) return null;
  return toJson({
    tableId: e.tableId, location: e.location, format: e.format, tableFormat: e.tableFormat, schema: e.schema ? schemaJson(e.schema) : null, partitionSpec: e.partitionSpec,
    activeFiles: e.activeFiles, registeredPartitions: e.registeredPartitions, registeredVersion: e.registeredVersion, versions: e.versions, owner: e.owner, steward: e.steward, registeredAt: e.registeredAt,
  });
}

export const catalogJson = (c: Catalog, tableId: string): Json => catalogEntryJson(c.entries.find((e) => e.tableId === tableId));

/** Observación de una o varias tablas (Warehouse gestionado / Lakehouse): los archivos de cada tabla y los metadatos de la tabla `main`. */
export function tableObsRich(states: readonly TableState[], main: number, extraMeta: Record<string, Json> = {}): Obs {
  const physical: Record<string, Json> = {};
  for (const state of states) {
    const cur = state.meta.versions.find((v) => v.id === state.meta.current);
    const schema = state.meta.schemas[cur?.schemaId ?? state.meta.currentSchemaId] ?? state.meta.schemas[0];
    for (const f of classifyFiles(state)) {
      const o = state.store.objects.get(f.path);
      if (o) physical[f.path] = physicalOf(o, f.status, schema, state.meta.tableId);
    }
  }
  const state = states[main];
  const cur = state.meta.versions.find((v) => v.id === state.meta.current);
  const curSchema = state.meta.schemas[cur?.schemaId ?? state.meta.currentSchemaId] ?? state.meta.schemas[0];
  const metadata: Record<string, Json> = {
    current: state.meta.current, versions: state.meta.versions.map((v) => v.id), expired: [...state.meta.expiredVersionIds], clock: state.clock,
    tableFormat: state.profile === 'warehouse' ? 'managed' : 'educativo', tableId: state.meta.tableId,
    schemas: state.meta.schemas.map(schemaJson), currentSchemaId: curSchema.id, partitionSpec: [...state.meta.partitionSpec],
    manifest: cur ? manifestJson(cur.manifest, curSchema) : [],
    ...extraMeta,
  };
  for (const v of state.meta.versions) {
    metadata[`v${v.id}`] = { operation: v.operation, parent: v.parent, files: v.manifest.length, deleteFiles: v.deleteFiles.length, committedAt: v.committedAt, schemaId: v.schemaId, paths: v.manifest.map((f) => f.path), rows: Number(v.summary['totalRows'] ?? 0) };
  }
  return { logical: {}, physical, metadata };
}

/** Motor de tabla con observación enriquecida. `extra` añade metadatos (p. ej. el catálogo) calculados en cada observación. */
export function richTableEngine(profile: 'lakehouse' | 'warehouse', init: Parameters<typeof tableEngine>[1], extra: (state: TableState) => Record<string, Json> = () => ({})): Engine | string {
  const base = tableEngine(profile, init);
  if (typeof base === 'string') return base;
  return {
    ...base,
    observe: () => {
      const state = (base.tableState as () => TableState)();
      const o = tableObsRich([state], 0, extra(state));
      return { ...o, logical: base.observe().logical };
    },
  };
}

export function richLakeEngine(init: Parameters<typeof lakeEngine>[0], extra: (lake: LakeFolder) => Record<string, Json> = () => ({})): Engine | string {
  const base = lakeEngine(init);
  if (typeof base === 'string') return base;
  return {
    ...base,
    observe: () => {
      const lake = (base.lakeState as () => LakeFolder)();
      const files = listLake(lake);
      return lakeObsRich(lake.store, `${lake.folder}/`, init.schema, files.flatMap((f) => io.read(f, init.schema)), lake.clock, extra(lake));
    },
  };
}

export { FOOTER_BYTES };
