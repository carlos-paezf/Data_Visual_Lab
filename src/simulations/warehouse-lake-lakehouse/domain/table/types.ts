/**
 * Tipos propios de la línea B2 (formato de tabla educativo, «no Iceberg/Delta/Hudi»). Solo importa del contrato.
 * Todo es inmutable: cada operación devuelve un `TableState` nuevo (valor), nunca muta el anterior.
 */
import type {
  AbortReason, CommitOutcome, ConflictPolicy, DeleteFileRef, FileFormat, FileIO, FileRef, MutationHooks, ObjectStore,
  Schema, TableOperation, TraceEvent, WriteKind, WriteRequest, ColumnType, Scalar,
} from '../contract';

export type TableProfile = 'lakehouse' | 'warehouse';

/** Huella de una versión/escritura: base de la regla de conflicto (D.6 + Apéndice A5). */
export interface Footprint {
  readonly kind: WriteKind | 'rollback' | 'create';
  /** Claves (JSON de la tupla) actualizadas o borradas (también upserts sobre claves existentes). */
  readonly writeKeys: readonly string[];
  /** Claves nuevas insertadas. */
  readonly insertKeys: readonly string[];
  /** Archivos retirados del manifiesto (reescritura CoW, overwrite, compactación). */
  readonly removedFiles: readonly string[];
  /** Archivos objetivo de archivos de borrado por posición (MoR). */
  readonly targetFiles: readonly string[];
  /** Etiquetas de partición tocadas (`''` = sin particionar); `'all'` = toda la tabla. */
  readonly partitions: readonly string[] | 'all';
  readonly overwrite: boolean;
  readonly schemaChange: boolean;
}

export interface Version {
  readonly id: number;
  readonly parent: number | null;
  readonly schemaId: number;
  readonly manifest: readonly FileRef[];
  readonly deleteFiles: readonly DeleteFileRef[];
  /** Reloj lógico (Apéndice A6). */
  readonly committedAt: number;
  readonly operation: TableOperation;
  readonly summary: Readonly<Record<string, number>>;
  readonly footprint: Footprint;
  readonly writerId: string;
}

export interface TableMetadata {
  readonly tableId: string;
  /** `schemas[i].id === i`. Nunca se reutilizan identificadores de campo entre esquemas. */
  readonly schemas: readonly Schema[];
  readonly currentSchemaId: number;
  readonly partitionSpec: readonly string[];
  /** Versiones RETENIDAS en orden ascendente. */
  readonly versions: readonly Version[];
  readonly expiredVersionIds: readonly number[];
  /** Puntero atómico `current` (único paso que publica). */
  readonly current: number | null;
  readonly lastVersionId: number;
  readonly properties: Readonly<Record<string, string | number | boolean>>;
}

export interface TableState {
  readonly meta: TableMetadata;
  readonly store: ObjectStore;
  /** Reloj lógico: un tick por evento de dominio (escritura, commit, expiración, limpieza). */
  readonly clock: number;
  readonly profile: TableProfile;
  readonly fileFormat: FileFormat;
  readonly rowsPerGroup: number;
  readonly rowsPerFile: number;
  readonly nextFileSeq: number;
  /** Archivos que referenciaban versiones ya expiradas: candidatos a eliminar si ninguna versión retenida los usa. */
  readonly pendingDeletion: readonly string[];
  readonly storeLost: boolean;
  readonly hooks: MutationHooks;
  /** Ids de los handles ya publicados con éxito en esta tabla: un handle no se publica dos veces (R2-07). */
  readonly publishedHandles: readonly string[];
}

/* ───────────── Evolución de esquemas ───────────── */

export type SchemaChange =
  | { readonly op: 'add-column'; readonly name: string; readonly type: ColumnType; readonly required?: boolean; readonly defaultValue?: Scalar }
  | { readonly op: 'change-type'; readonly fieldId: number; readonly to: ColumnType }
  | { readonly op: 'rename'; readonly fieldId: number; readonly to: string }
  | { readonly op: 'drop-column'; readonly fieldId: number };

/* ───────────── Escrituras ───────────── */

/** Extensión del `WriteRequest` del contrato v2 (solo `schemaChange` y `faultAfterFiles` son propios de B2). */
export interface TableWriteRequest extends WriteRequest {
  readonly schemaChange?: SchemaChange;
  /** Con `fault: 'during-write'`: cuántos archivos candidatos alcanzan a escribirse antes del fallo (por defecto 0). */
  readonly faultAfterFiles?: number;
}

export interface Rejection {
  readonly reason: AbortReason;
  readonly detail: string;
}

export interface Candidate {
  readonly versionId: number;
  readonly schemas: readonly Schema[];
  readonly schemaId: number;
  readonly manifest: readonly FileRef[];
  readonly deleteFiles: readonly DeleteFileRef[];
  readonly operation: TableOperation;
  readonly summary: Readonly<Record<string, number>>;
}

export interface StageHandle {
  readonly id: string;
  readonly req: TableWriteRequest;
  readonly baseVersion: number;
  readonly io: FileIO;
  readonly status: 'staged' | 'failed' | 'rejected';
  readonly rejection: Rejection | null;
  readonly candidate: Candidate | null;
  /** Rutas escritas en el almacén por esta escritura (visibles al listar; huérfanas si no se publica). */
  readonly stagedPaths: readonly string[];
  readonly stagedAt: number;
  readonly footprint: Footprint;
}

export interface StageResult {
  readonly state: TableState;
  readonly handle: StageHandle;
  readonly trace: readonly TraceEvent[];
}

export interface PublishResult {
  readonly state: TableState;
  readonly outcome: CommitOutcome;
  readonly trace: readonly TraceEvent[];
}

export type { ConflictPolicy };
