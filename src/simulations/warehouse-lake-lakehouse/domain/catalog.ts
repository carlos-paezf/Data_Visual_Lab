/**
 * Catálogo técnico (D.7, Apéndice A12). Guarda `registeredVersion` y las particiones registradas (lo que se
 * desactualiza en el incidente 8); las estadísticas tienen una sola fuente (instantánea de tabla o pie). El catálogo
 * técnico NO es la gobernanza completa.
 */
import type { FileFormat, ObjectStore, Schema } from './contract';
import { isDataFile } from './contract';
import { listObjects } from './storage/objectStore';
import { partitionFromPath, partitionKey } from './storage/partitioning';
import { deepFreeze } from './util';

export interface CatalogEntry {
  readonly tableId: string;
  readonly location: string;
  readonly format: FileFormat | null;
  readonly tableFormat: 'managed' | 'none' | 'educativo';
  /** `null` = datos sin metadatos suficientes. */
  readonly schema: Schema | null;
  readonly partitionSpec: readonly string[];
  /** Rutas de archivos que el catálogo considera activos. */
  readonly activeFiles: readonly string[];
  /** Particiones registradas (`mes=2026-11`). */
  readonly registeredPartitions: readonly string[];
  /** Versión de tabla que el catálogo conoce (`null` si no hay formato de tabla). */
  readonly registeredVersion: number | null;
  readonly versions: readonly number[];
  readonly owner: string | null;
  readonly steward: string | null;
  readonly classification: Readonly<Record<string, string>>;
  readonly policies: readonly string[];
  readonly dataProduct?: string;
  readonly registeredAt: number;
}

export interface Catalog {
  readonly entries: readonly CatalogEntry[];
}

export const EMPTY_CATALOG: Catalog = deepFreeze({ entries: [] });

export function findEntry(catalog: Catalog, tableId: string): CatalogEntry | undefined {
  return catalog.entries.find((e) => e.tableId === tableId);
}

/** Registra o reemplaza una entrada (valor inmutable). */
export function registerEntry(catalog: Catalog, entry: CatalogEntry): Catalog {
  return deepFreeze({ entries: [...catalog.entries.filter((e) => e.tableId !== entry.tableId), entry] });
}

/** Registra una entrada a partir de los archivos presentes bajo `location` (instante de registro = `now`). */
export function registerFromStore(
  catalog: Catalog,
  store: ObjectStore,
  spec: {
    tableId: string;
    location: string;
    schema: Schema | null;
    partitionSpec?: readonly string[];
    tableFormat?: CatalogEntry['tableFormat'];
    registeredVersion?: number | null;
    versions?: readonly number[];
    owner?: string | null;
    steward?: string | null;
  },
  now: number,
): Catalog {
  const spec2 = spec.partitionSpec ?? [];
  const files = listObjects(store, spec.location).filter(isDataFile).filter((f) => f.role !== 'delete');
  const parts = [...new Set(files.map((f) => partitionKey(f.partition ?? partitionFromPath(f.path), spec2)).filter((k) => k !== ''))].sort();
  const formats = new Set(files.map((f) => f.format));
  return registerEntry(catalog, {
    tableId: spec.tableId,
    location: spec.location,
    format: formats.size === 1 ? [...formats][0] : null,
    tableFormat: spec.tableFormat ?? 'none',
    schema: spec.schema,
    partitionSpec: spec2,
    activeFiles: files.map((f) => f.path),
    registeredPartitions: parts,
    registeredVersion: spec.registeredVersion ?? null,
    versions: spec.versions ?? [],
    owner: spec.owner ?? null,
    steward: spec.steward ?? null,
    classification: {},
    policies: [],
    registeredAt: now,
  });
}

export type CatalogFindingKind =
  | 'insufficient-metadata'
  | 'cataloged'
  | 'file-outside-publication'
  | 'existing-not-in-snapshot'
  | 'stale-catalog'
  | 'dangling-reference';

export interface CatalogFinding {
  readonly kind: CatalogFindingKind;
  readonly detail: string;
  readonly paths: readonly string[];
}

export interface CatalogInspectInput {
  readonly catalog: Catalog;
  readonly tableId: string;
  readonly store: ObjectStore;
  /** Versión vigente real del formato de tabla (si lo hay). */
  readonly currentVersion?: number | null;
  /** Rutas del snapshot que se consulta (para distinguir «no visible en el snapshot»). */
  readonly snapshotPaths?: readonly string[];
  /** Rutas referenciadas por otras versiones retenidas de la tabla. */
  readonly otherVersionPaths?: readonly string[];
}

/** Estados demostrables del catálogo (D.7). Devuelve los hallazgos en orden estable; sin anomalías → `cataloged`. */
export function inspectCatalog(input: CatalogInspectInput): readonly CatalogFinding[] {
  const entry = findEntry(input.catalog, input.tableId);
  if (!entry || entry.schema === null) {
    return deepFreeze([{ kind: 'insufficient-metadata', detail: entry ? 'la entrada no tiene esquema' : 'la tabla no está catalogada', paths: [] }]);
  }
  const out: CatalogFinding[] = [];
  const active = new Set(entry.activeFiles);
  const inStore = listObjects(input.store, entry.location).filter(isDataFile).filter((f) => f.role !== 'delete');
  const snap = input.snapshotPaths ? new Set(input.snapshotPaths) : null;
  const others = new Set(input.otherVersionPaths ?? []);

  const dangling = entry.activeFiles.filter((p) => !input.store.objects.has(p));
  if (dangling.length > 0) out.push({ kind: 'dangling-reference', detail: 'el catálogo referencia archivos que no existen', paths: dangling });

  const reference = snap ?? active;
  const unpublished = inStore.filter((f) => !reference.has(f.path));
  const hidden = unpublished.filter((f) => snap !== null && others.has(f.path)).map((f) => f.path);
  const outside = unpublished.filter((f) => !(snap !== null && others.has(f.path))).map((f) => f.path);
  if (outside.length > 0) out.push({ kind: 'file-outside-publication', detail: 'archivos presentes en el almacén que ningún mecanismo de publicación registró', paths: outside });
  if (hidden.length > 0) out.push({ kind: 'existing-not-in-snapshot', detail: 'archivos que existen y pertenecen a otra versión, pero no son visibles en este snapshot', paths: hidden });

  const registered = new Set(entry.registeredPartitions);
  const actual = [...new Set(inStore.map((f) => partitionKey(f.partition ?? partitionFromPath(f.path), entry.partitionSpec)).filter((k) => k !== ''))];
  const unregistered = actual.filter((k) => !registered.has(k)).sort();
  const versionLag = input.currentVersion !== undefined && input.currentVersion !== null && entry.registeredVersion !== input.currentVersion;
  if (unregistered.length > 0 || versionLag) {
    out.push({
      kind: 'stale-catalog',
      detail: versionLag ? `el catálogo conoce la versión ${String(entry.registeredVersion)} y la vigente es ${String(input.currentVersion)}` : 'hay particiones nuevas que el catálogo no registra',
      paths: unregistered,
    });
  }
  if (out.length === 0) out.push({ kind: 'cataloged', detail: 'tabla catalogada y consistente con el almacén', paths: [] });
  return deepFreeze(out);
}
