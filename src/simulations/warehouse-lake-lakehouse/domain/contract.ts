/**
 * Contrato compartido v1 del dominio Warehouse/Lake/Lakehouse (especificación, Apéndice A15).
 *
 * Propiedad de Opus (dirección técnica). Es el ÚNICO archivo que comparten la línea B1 (almacenamiento, formatos,
 * catálogo, consultas, oráculo) y la línea B2 (formato de tabla educativo, transacciones, versiones). Solo tipos,
 * constantes y guardas puras; sin lógica de negocio. Cualquier cambio se registra aquí y en la bitácora.
 *
 * Historial: v1 (Fase 8, Incremento B) — tipos propuestos por Sonnet en la coplanificación y aprobados por Opus.
 * v2 (aditiva, a petición de B2): `DataFile.role`, campos opcionales de `WriteRequest`, `orphans` en commits con
 * reintento, y semántica documentada de `ConflictPolicy`.
 */

/* ───────────── Valores, esquemas y filas ───────────── */

export type Scalar = string | number | boolean | null;
export type ColumnType = 'string' | 'int' | 'long' | 'date' | 'bool';

/** Fila lógica indexada por el nombre de columna VIGENTE del esquema con el que se lee. */
export type Row = Readonly<Record<string, Scalar>>;

/** Campo de un esquema de tabla. `id` es la identidad estable (sobrevive a renombrados). */
export interface Field {
  readonly id: number;
  readonly name: string;
  readonly type: ColumnType;
  readonly required: boolean;
  readonly defaultValue?: Scalar;
}

export interface Schema {
  readonly id: number;
  readonly fields: readonly Field[];
  /** Campos que forman la clave lógica (por `Field.id`). */
  readonly keyIds: readonly number[];
}

/* ───────────── Organización física simulada ───────────── */

/** `segment` = almacenamiento gestionado del perfil Warehouse (no expuesto como archivo al usuario). */
export type FileFormat = 'csv' | 'json' | 'avro' | 'parquet' | 'segment';

export interface ColumnStats {
  readonly min: Scalar;
  readonly max: Scalar;
  readonly nullCount: number | null;
}
/** Estadísticas por `Field.id`. */
export type StatsByField = Readonly<Record<number, ColumnStats>>;

/** Columna tal como está escrita en el archivo. `fieldId` null = archivo sin identidad de campos (p. ej. CSV). */
export interface FileField {
  readonly fieldId: number | null;
  readonly name: string;
  readonly type: ColumnType | 'text';
}

/** Grupo de filas (Parquet), bloque (Avro) o el archivo entero como un único grupo (CSV/JSON). */
export interface RowGroup {
  readonly id: string;
  readonly rowCount: number;
  /** Estadísticas del pie (Parquet) para este grupo; null si el formato o la variante no las tiene. */
  readonly stats: StatsByField | null;
  /** Valores por nombre de columna del archivo (orientación por columnas del modelo; el formato define el costo). */
  readonly columns: Readonly<Record<string, readonly Scalar[]>>;
}

export interface DataFile {
  readonly path: string;
  readonly format: FileFormat;
  /** Versión del contenido del archivo; cambia si se reescribe (también fuera del protocolo). */
  readonly fileVersion: number;
  readonly partition: Readonly<Record<string, string>> | null;
  readonly fileSchema: readonly FileField[];
  readonly groups: readonly RowGroup[];
  readonly rowCount: number;
  /** Tamaño SIMULADO (modelo de anchos declarado en la especificación, D.3); no son bytes reales. */
  readonly sizeBytes: number;
  /** Reloj lógico (tick por evento de dominio, Apéndice A6). */
  readonly writtenAt: number;
  readonly corrupt?: true;
  /** `delete` = archivo de borrado de Merge-on-Read: NO es un archivo de datos; un lector que lista lo excluye. */
  readonly role?: 'data' | 'delete';
}

/** Objeto no estructurado sintético (documento o imagen) del perfil Lake. Opaco para el motor de consulta. */
export interface OpaqueObject {
  readonly path: string;
  readonly kind: 'document' | 'image';
  readonly sizeBytes: number;
  readonly writtenAt: number;
}

export type StoredObject = DataFile | OpaqueObject;
export const isDataFile = (o: StoredObject): o is DataFile => 'format' in o;

/** Almacén de objetos: valor inmutable; las operaciones viven en B1 (`storage/`). */
export interface ObjectStore {
  readonly objects: ReadonlyMap<string, StoredObject>;
}

/* ───────────── Metadatos de tabla (los produce B2, los consume B1) ───────────── */

export interface FileRef {
  readonly path: string;
  readonly fileVersion: number;
  readonly addedInVersion: number;
  readonly partition: Readonly<Record<string, string>> | null;
  readonly rowCount: number;
  readonly sizeBytes: number;
  /** Estadísticas de metadatos (manifiesto o catálogo de segmentos), por `Field.id`. */
  readonly stats: StatsByField | null;
  /** Versión del archivo que describen `stats`. Política segura: si ≠ `fileVersion`, se ignoran (Apéndice A1). */
  readonly statsFileVersion: number | null;
}

export type DeleteFileRef =
  | {
      readonly kind: 'position';
      readonly path: string;
      readonly target: string;
      readonly positions: readonly number[];
      readonly sizeBytes: number;
    }
  | {
      readonly kind: 'equality';
      readonly path: string;
      readonly keyFieldIds: readonly number[];
      readonly keys: readonly (readonly Scalar[])[];
      /** Solo afecta a filas de archivos añadidos en versiones anteriores a esta. */
      readonly appliesBeforeVersion: number;
      readonly sizeBytes: number;
    };

export type TableOperation =
  | 'create' | 'append' | 'overwrite' | 'merge' | 'update' | 'delete' | 'compact' | 'rollback' | 'schema';

/** Instantánea de una versión publicada: lo que un lector fija al empezar (aislamiento por snapshot). */
export interface TableSnapshot {
  readonly tableId: string;
  readonly versionId: number;
  readonly parentId: number | null;
  readonly committedAt: number;
  readonly operation: TableOperation;
  readonly schema: Schema;
  readonly partitionSpec: readonly string[];
  readonly files: readonly FileRef[];
  readonly deleteFiles: readonly DeleteFileRef[];
  readonly summary: Readonly<Record<string, number>>;
}

export type UnavailableReason = 'expired' | 'unknown-version' | 'unknown-table' | 'store-lost';
export type SnapshotLookup =
  | { readonly status: 'ok'; readonly snapshot: TableSnapshot }
  | { readonly status: 'unavailable'; readonly reason: UnavailableReason };

/** Lo ÚNICO que el ejecutor de consultas (B1) conoce del formato de tabla (B2). */
export interface TableReader {
  snapshotOf(tableId: string, version: number | 'current'): SnapshotLookup;
  currentVersion(tableId: string): number | null;
  retainedVersions(tableId: string): readonly number[];
}

/** Inyección de B1 en B2: construir y leer archivos con el modelo de tamaños de D.3 (B2 no importa de B1). */
export interface FileIO {
  build(spec: {
    path: string;
    format: FileFormat;
    schema: Schema;
    rows: readonly Row[];
    partitionSpec: readonly string[];
    rowsPerGroup: number;
    fileVersion: number;
    writtenAt: number;
  }): DataFile;
  /** Lee por `fieldId` con el esquema dado; columnas ausentes en el archivo → `defaultValue` o null. */
  read(file: DataFile, schema: Schema): readonly Row[];
}

/* ───────────── Escrituras y transacciones ───────────── */

export type RowChange =
  | { readonly op: 'insert'; readonly row: Row }
  | { readonly op: 'update'; readonly key: readonly Scalar[]; readonly set: Row }
  | { readonly op: 'delete'; readonly key: readonly Scalar[] };

/**
 * Política ante el fallo del CAS (otro escritor publicó desde la misma base):
 * - `abort`: aborta; el detalle indica si además hubo conflicto lógico (claves o archivos) o solo cambió la base;
 * - `retry`: re-ejecuta el mismo cambio lógico contra la versión vigente y revalida conflictos e invariantes; nunca
 *   fusiona automáticamente;
 * - `fail-on-any`: aborta y lista todas las claves y archivos tocados por los commits concurrentes.
 * `abort` y `fail-on-any` tienen el mismo efecto sobre la tabla (ninguno publica); difieren en la evidencia.
 */
export type ConflictPolicy = 'abort' | 'retry' | 'fail-on-any';
export type WriteKind = 'append' | 'overwrite' | 'merge' | 'update' | 'delete' | 'compact' | 'schema';

export interface WriteRequest {
  readonly tableId: string;
  readonly writerId: string;
  readonly baseVersion: number;
  readonly kind: WriteKind;
  /** Copy-on-Write o Merge-on-Read (solo aplica a update/delete/merge). */
  readonly mode: 'cow' | 'mor';
  readonly changes: readonly RowChange[];
  readonly policy: ConflictPolicy;
  readonly overwritePartition?: Readonly<Record<string, string>>;
  /** Borrado MoR por posición o por igualdad de clave. */
  readonly deleteKind?: 'position' | 'equality';
  /** Tamaño objetivo (simulado) de los archivos de una compactación. */
  readonly targetFileBytes?: number;
  /** Inyección de fallo educativa (incidentes 11 y 13). */
  readonly fault?: 'before-cas' | 'during-write';
}

export type AbortReason = 'conflict' | 'invariant' | 'failure-before-cas' | 'schema-incompatible';
export type CommitOutcome =
  | { readonly status: 'committed'; readonly versionId: number; readonly retries: number; readonly orphans?: readonly string[] }
  | {
      readonly status: 'aborted';
      readonly reason: AbortReason;
      readonly detail: string;
      readonly conflictKeys: readonly string[];
      readonly orphans: readonly string[];
    };

/** Mutaciones focalizadas (solo pruebas): cada una debe ser detectada por al menos una prueba. */
export interface MutationHooks {
  readonly skipStatsVersionCheck?: boolean;
  readonly publishBeforeCas?: boolean;
  readonly deleteReferencedOnExpire?: boolean;
  /** MUTACIÓN (solo pruebas, R2-02): tras un rebase por `retry` guarda la huella de la etapa original en vez de la del plan rebasado. */
  readonly keepStaleFootprintOnRebase?: boolean;
}

/* ───────────── Trazas (insumo de los pasos de reproducción) ───────────── */

export type TraceLocation = 'storage' | 'metadata' | 'catalog' | 'engine' | 'compute';

export interface TraceEvent {
  readonly component: string;
  readonly location: TraceLocation;
  readonly operation: string;
  readonly metadataUsed: readonly string[];
  /** `null` = no disponible (con motivo en la métrica correspondiente del paso; nunca 0). */
  readonly metrics: Readonly<Record<string, number | null>>;
}

/* ───────────── Perfiles ───────────── */

export type ProfileId = 'warehouse' | 'lake' | 'lakehouse';
export const PROFILES: readonly ProfileId[] = ['warehouse', 'lake', 'lakehouse'];

/* ───────────── Política numérica (Fase 8; ver src/shared/numeric) ───────────── */

/** Importes en COP: enteros seguros con |v| ≤ 10^11. */
export const MAX_AMOUNT_COP = 100_000_000_000;

/** Centinela ÚNICO de «valor nulo» en una columna de partición (ruta y metadatos); al leer se materializa como `null` (R1-01). */
export const NULL_PARTITION = '__null__';
export function partitionValueOf(v: Scalar | undefined): string {
  return v === null || v === undefined ? NULL_PARTITION : String(v);
}
/** Costos ilustrativos en milésimas de unidad de costo (uc). */
export const COST_SCALE = 1000;
