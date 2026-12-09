/**
 * Metadatos de tabla: creación, utilidades de esquema/claves/estadísticas y primitivas de versión.
 * Formato educativo (no Iceberg/Delta/Hudi). Nada de aquí lanza: la validación devuelve motivos.
 */
import { checkBoundedInt, isSafeInt } from '../../../../shared/numeric';
import { MAX_AMOUNT_COP } from '../contract';
import type {
  ColumnStats, DataFile, DeleteFileRef, FileFormat, FileRef, MutationHooks, ObjectStore, Row, Scalar, Schema, StatsByField,
  StoredObject, TableSnapshot, TraceEvent,
} from '../contract';
import { isDataFile, partitionValueOf } from '../contract';
import type { Footprint, TableMetadata, TableProfile, TableState, Version } from './types';

export const EMPTY_FOOTPRINT: Footprint = {
  kind: 'create', writeKeys: [], insertKeys: [], removedFiles: [], targetFiles: [], partitions: [], overwrite: false, schemaChange: false,
};

export const emptyStore = (): ObjectStore => ({ objects: new Map() });

export function putObjects(store: ObjectStore, objs: readonly StoredObject[]): ObjectStore {
  const m = new Map(store.objects);
  for (const o of objs) m.set(o.path, o);
  return { objects: m };
}

export function removeObjects(store: ObjectStore, paths: readonly string[]): ObjectStore {
  const m = new Map(store.objects);
  for (const p of paths) m.delete(p);
  return { objects: m };
}

/* ───────────── Esquema, claves, particiones ───────────── */

export const fieldNameById = (schema: Schema, id: number): string | null => schema.fields.find((f) => f.id === id)?.name ?? null;
export const keyNames = (schema: Schema): string[] =>
  schema.keyIds.map((id) => fieldNameById(schema, id)).filter((n): n is string => n !== null);
export const rowKeyString = (row: Row, names: readonly string[]): string => JSON.stringify(names.map((n) => row[n] ?? null));
export const keyTupleString = (key: readonly Scalar[]): string => JSON.stringify(key);

export function partitionOf(row: Row, spec: readonly string[]): Record<string, string> | null {
  if (spec.length === 0) return null;
  const p: Record<string, string> = {};
  for (const c of spec) p[c] = partitionValueOf(row[c]); // centinela único compartido con el almacén (R1-01)
  return p;
}
export const partitionLabel = (p: Readonly<Record<string, string>> | null): string =>
  p === null ? '' : Object.keys(p).sort().map((k) => `${k}=${p[k]}`).join('/');

export function partitionMatches(p: Readonly<Record<string, string>> | null, want: Readonly<Record<string, string>>): boolean {
  if (p === null) return false;
  return Object.keys(want).every((k) => p[k] === want[k]);
}

/** Valida y completa una fila contra el esquema (defaults, tipos, obligatorias, cota de enteros: política numérica). */
export function normalizeRow(row: unknown, schema: Schema): { ok: true; row: Row } | { ok: false; detail: string } {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) return { ok: false, detail: 'la fila no es un objeto' };
  const r = row as Record<string, unknown>;
  const names = new Set(schema.fields.map((f) => f.name));
  for (const k of Object.keys(r)) if (!names.has(k)) return { ok: false, detail: `columna desconocida «${k}»` };
  const out: Record<string, Scalar> = {};
  for (const f of schema.fields) {
    let v = r[f.name];
    if (v === undefined) v = f.defaultValue ?? null;
    if (v === null) {
      if (f.required) return { ok: false, detail: `la columna obligatoria «${f.name}» es nula` };
      out[f.name] = null;
      continue;
    }
    if (f.type === 'string' || f.type === 'date') {
      if (typeof v !== 'string' || v === '') return { ok: false, detail: `«${f.name}» debe ser texto no vacío` };
    } else if (f.type === 'bool') {
      if (typeof v !== 'boolean') return { ok: false, detail: `«${f.name}» debe ser booleano` };
    } else {
      const c = checkBoundedInt(v, -MAX_AMOUNT_COP, MAX_AMOUNT_COP);
      if (!c.ok) return { ok: false, detail: `«${f.name}» ${c.reason}` };
      v = c.value;
    }
    out[f.name] = v as Scalar;
  }
  return { ok: true, row: out };
}

/* ───────────── Estadísticas ───────────── */

export function compareScalar(a: Scalar, b: Scalar): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const x = String(a), y = String(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

export function statsOf(rows: readonly Row[], schema: Schema): StatsByField {
  const out: Record<number, ColumnStats> = {};
  for (const f of schema.fields) {
    let min: Scalar = null, max: Scalar = null, nulls = 0;
    for (const r of rows) {
      const v = r[f.name] ?? null;
      if (v === null) { nulls++; continue; }
      if (min === null || compareScalar(v, min) < 0) min = v;
      if (max === null || compareScalar(v, max) > 0) max = v;
    }
    out[f.id] = { min, max, nullCount: nulls };
  }
  return out;
}

export function fileRefOf(file: DataFile, rows: readonly Row[], schema: Schema, addedInVersion: number, spec: readonly string[]): FileRef {
  return {
    path: file.path,
    fileVersion: file.fileVersion,
    addedInVersion,
    partition: rows.length > 0 ? partitionOf(rows[0] as Row, spec) : file.partition,
    rowCount: file.rowCount,
    sizeBytes: file.sizeBytes,
    stats: statsOf(rows, schema),
    statsFileVersion: file.fileVersion,
  };
}

/* ───────────── Versiones y reloj ───────────── */

export const tick = (s: TableState): TableState => ({ ...s, clock: s.clock + 1 });
export const versionById = (meta: TableMetadata, id: number): Version | null => meta.versions.find((v) => v.id === id) ?? null;
export const schemaOfVersion = (meta: TableMetadata, v: Version): Schema => meta.schemas[v.schemaId] as Schema;

export function snapshotFromVersion(meta: TableMetadata, v: Version): TableSnapshot {
  return {
    tableId: meta.tableId, versionId: v.id, parentId: v.parent, committedAt: v.committedAt, operation: v.operation,
    schema: schemaOfVersion(meta, v), partitionSpec: meta.partitionSpec, files: v.manifest, deleteFiles: v.deleteFiles, summary: v.summary,
  };
}

/** Rutas referenciadas por las versiones RETENIDAS (datos y archivos de borrado). */
export function referencedPaths(meta: TableMetadata): Set<string> {
  const s = new Set<string>();
  for (const v of meta.versions) {
    for (const f of v.manifest) s.add(f.path);
    for (const d of v.deleteFiles) s.add(d.path);
  }
  return s;
}

export const versionPaths = (v: Version): string[] => [...v.manifest.map((f) => f.path), ...v.deleteFiles.map((d) => d.path)];

/** Publica una versión (primitiva): actualiza `current`, esquemas y reloj. El CAS lo hace quien la llama. */
export function appendVersion(state: TableState, version: Version, schemas: TableMetadata['schemas']): TableState {
  return {
    ...state,
    meta: {
      ...state.meta, schemas, currentSchemaId: version.schemaId, versions: [...state.meta.versions, version],
      current: version.id, lastVersionId: version.id,
    },
  };
}

export const dataFileOf = (store: ObjectStore, path: string): DataFile | null => {
  const o = store.objects.get(path);
  return o !== undefined && isDataFile(o) ? o : null;
};

export function summaryTotals(manifest: readonly FileRef[], deletes: readonly DeleteFileRef[]): Record<string, number> {
  return {
    totalFiles: manifest.length,
    totalDeleteFiles: deletes.length,
    totalDataBytes: manifest.reduce((a, f) => a + f.sizeBytes, 0),
  };
}

export const traceEvent = (
  component: string, location: TraceEvent['location'], operation: string, metadataUsed: string[], metrics: Record<string, number | null>,
): TraceEvent => ({ component, location, operation, metadataUsed, metrics });

/* ───────────── Creación ───────────── */

export interface CreateTableOptions {
  readonly tableId: string;
  readonly schema: Schema;
  readonly partitionSpec?: readonly string[];
  /** Almacén recibido (compartido); por defecto uno propio vacío. */
  readonly store?: ObjectStore;
  readonly profile?: TableProfile;
  readonly fileFormat?: FileFormat;
  readonly rowsPerGroup?: number;
  /** Filas máximas por archivo de datos escrito (controla el tamaño y el número de archivos). */
  readonly rowsPerFile?: number;
  readonly hooks?: MutationHooks;
  readonly properties?: Readonly<Record<string, string | number | boolean>>;
}

export type CreateTableResult =
  | { readonly status: 'ok'; readonly state: TableState; readonly trace: readonly TraceEvent[] }
  | { readonly status: 'rejected'; readonly reason: string };

export function validateSchema(schema: unknown, partitionSpec: readonly string[]): string | null {
  if (schema === null || typeof schema !== 'object') return 'esquema ausente';
  const s = schema as Schema;
  if (!Array.isArray(s.fields) || s.fields.length === 0) return 'el esquema no tiene campos';
  const ids = new Set<number>(), names = new Set<string>();
  for (const f of s.fields) {
    if (f === null || typeof f !== 'object' || !isSafeInt(f.id) || f.id < 0) return 'campo con id inválido';
    if (typeof f.name !== 'string' || f.name === '') return 'campo sin nombre';
    if (!['string', 'int', 'long', 'date', 'bool'].includes(f.type)) return `tipo desconocido «${String(f.type)}»`;
    if (ids.has(f.id)) return `fieldId repetido (${f.id})`;
    if (names.has(f.name)) return `nombre de columna repetido «${f.name}»`;
    ids.add(f.id); names.add(f.name);
  }
  if (!Array.isArray(s.keyIds)) return 'keyIds ausente';
  for (const k of s.keyIds) if (!ids.has(k)) return `la clave referencia un campo inexistente (${String(k)})`;
  for (const c of partitionSpec) if (!names.has(c)) return `la partición referencia una columna inexistente «${c}»`;
  return null;
}

export function createTable(opts: CreateTableOptions): CreateTableResult {
  try {
    if (opts === null || typeof opts !== 'object') return { status: 'rejected', reason: 'opciones ausentes' };
    if (typeof opts.tableId !== 'string' || opts.tableId === '' || opts.tableId.includes('/')) return { status: 'rejected', reason: 'tableId inválido' };
    const spec = opts.partitionSpec ?? [];
    if (!Array.isArray(spec)) return { status: 'rejected', reason: 'partitionSpec inválido' };
    const bad = validateSchema(opts.schema, spec);
    if (bad !== null) return { status: 'rejected', reason: bad };
    const rpg = checkBoundedInt(opts.rowsPerGroup ?? 1000, 1, 1_000_000);
    if (!rpg.ok) return { status: 'rejected', reason: `rowsPerGroup ${rpg.reason}` };
    const rpf = checkBoundedInt(opts.rowsPerFile ?? 1000, 1, 1_000_000);
    if (!rpf.ok) return { status: 'rejected', reason: `rowsPerFile ${rpf.reason}` };
    const profile = opts.profile ?? 'lakehouse';
    if (profile !== 'lakehouse' && profile !== 'warehouse') return { status: 'rejected', reason: 'perfil de tabla desconocido' };
    const schema: Schema = { ...opts.schema, id: 0 };
    const v0: Version = {
      id: 0, parent: null, schemaId: 0, manifest: [], deleteFiles: [], committedAt: 1, operation: 'create',
      summary: { totalRows: 0, filesAdded: 0, bytesWritten: 0, ...summaryTotals([], []) }, footprint: EMPTY_FOOTPRINT, writerId: 'system',
    };
    const state: TableState = {
      meta: {
        tableId: opts.tableId, schemas: [schema], currentSchemaId: 0, partitionSpec: spec, versions: [v0], expiredVersionIds: [],
        current: 0, lastVersionId: 0, properties: opts.properties ?? {},
      },
      store: opts.store ?? emptyStore(), clock: 1, profile, fileFormat: opts.fileFormat ?? (profile === 'warehouse' ? 'segment' : 'parquet'),
      rowsPerGroup: rpg.value, rowsPerFile: rpf.value, nextFileSeq: 1, pendingDeletion: [], storeLost: false, hooks: opts.hooks ?? {}, publishedHandles: [],
    };
    return {
      status: 'ok', state,
      trace: [traceEvent('table-format', 'metadata', 'create-table', [], { versionId: 0, files: 0 })],
    };
  } catch (e) {
    return { status: 'rejected', reason: `error inesperado: ${e instanceof Error ? e.message : String(e)}` };
  }
}
