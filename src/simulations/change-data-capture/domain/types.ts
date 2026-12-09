/**
 * Tipos del motor de dominio de «Carga completa, carga incremental y captura de cambios» (CDC).
 * Contratos K (script.ts) + modelo de ejecución (spec D.1 y Apéndice A). Solo dominio puro: sin React.
 */

/** Versión de una modificación confirmada: [commitLsn, seqInTx], comparación lexicográfica (A1). */
export type Ver = readonly [number, number];

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

// ───────────────────────── Origen y log ─────────────────────────

/** Fila completa de `ventas` tal como la ve el origen (columnas físicas). */
export interface DbRow {
  readonly txn: string;
  readonly cliente: string;
  readonly importe: number;
  readonly updated_at: number;
  readonly row_version: number;
  /** Secuencia global asignada a cada sentencia (A3); 0 en el estado inicial. */
  readonly change_seq: number;
}

export type LogType = 'BEGIN' | 'INSERT' | 'UPDATE' | 'DELETE' | 'COMMIT' | 'ROLLBACK';

export interface LogRecord {
  readonly lsn: number;
  readonly type: LogType;
  readonly txId: string;
  readonly key: string | null;
  readonly before: DbRow | null;
  readonly after: DbRow | null;
  /** Orden de la sentencia dentro de su transacción (1…n); 0 en BEGIN/COMMIT/ROLLBACK. */
  readonly seqInTx: number;
  readonly at: number;
  readonly changeSeq: number | null;
  /** Número de registros de datos de la transacción (solo COMMIT/ROLLBACK). */
  readonly dataCount: number | null;
}

// ───────────────────────── Evento de cambio (D.5, A6) ─────────────────────────

export type EventRow = Readonly<Record<string, string | number | null>>;

export interface ChangeEvent {
  readonly eventId: string;
  readonly sourceId: 'ventas-db';
  readonly table: 'ventas';
  readonly businessKey: string;
  readonly transactionId: string | null;
  readonly operation: 'c' | 'u' | 'd' | 'r';
  readonly before: EventRow | null;
  readonly after: EventRow | null;
  readonly logPosition: number | null;
  readonly snapshotLsn: number | null;
  /** 1…n; 0 en lecturas de snapshot (no aplica). */
  readonly transactionSequence: number;
  readonly transactionSize: number | null;
  readonly commitTime: number | null;
  readonly modifiedAt: number;
  readonly capturedAt: number;
  readonly schemaVersion: number;
  /** Versión de aplicación (A1). En `as-read` es [lsn de la sentencia, seqInTx] (el COMMIT aún no se conoce). */
  readonly version: Ver;
  /** Offset consecutivo propio de la cola (distinto del lsn). */
  readonly offset: number;
}

export type DeliveryKind = 'original' | 'duplicate' | 'redelivery';
export type DeliveryOutcome = 'pending' | 'delivered' | 'buffered' | 'applied' | 'skipped-duplicate' | 'skipped-stale' | 'rejected' | 'superseded';

export interface ConsumerLogEntry {
  readonly offset: number;
  readonly eventId: string;
  readonly delivery: DeliveryKind;
  readonly outcome: DeliveryOutcome;
  readonly reason: string | null;
  /** Índice (1-based) de la operación que fijó el último resultado. */
  readonly opIndex: number;
}

// ───────────────────────── Estado proyectado ─────────────────────────

export interface SourceView {
  readonly cliente: string;
  readonly importe: number;
  readonly rowVersion: number;
}

export interface TargetRow {
  readonly cliente: string | null;
  readonly importe: number | string | null;
  readonly rowVersion: number | null;
}

export interface DeleteMarker {
  readonly version: Ver;
  readonly deletedAt: number | null;
}

export type ConnectorStatus = 'idle' | 'snapshotting' | 'streaming' | 'disconnected' | 'recovery-required' | 'stopped';
export type ConsumerStatus = 'idle' | 'running' | 'down' | 'blocked';

export interface LastApplied {
  readonly commitLsn: number | null;
  readonly commitAt: number | null;
  readonly appliedAt: number;
}

export interface RunState {
  position: number;
  clock: number;
  source: {
    rows: Record<string, SourceView>;
    lastLsn: number;
    retainedFrom: number;
    lastCommit: { commitLsn: number; commitAt: number } | null;
  };
  connector: {
    status: ConnectorStatus;
    readLsn: number;
    restartLsn: number | null;
    confirmedCommitLsn: number | null;
    snapshotLsn: number | null;
  };
  queue: { emitted: number; pending: number };
  consumer: {
    status: ConsumerStatus;
    checkpoint: { offset: number; commitLsn: number } | null;
    buffered: number;
    prematureCheckpoint: boolean;
  };
  extractor: { watermark: number | string | null };
  target: {
    rows: Record<string, TargetRow[]>;
    markers: Record<string, DeleteMarker>;
    inconsistent: boolean;
    commits: number;
    lastApplied: LastApplied | null;
  };
  pending: Record<string, number>;
  counters: Record<string, number>;
}

/** Delta tipado: parche que una operación aplica al estado proyectado (A10). */
export interface Delta {
  src?: { rows?: Array<[string, SourceView | null]>; lastCommit?: { commitLsn: number; commitAt: number } };
  lastLsn?: number;
  retainedFrom?: number;
  conn?: Partial<RunState['connector']>;
  queue?: Partial<RunState['queue']>;
  cons?: Partial<RunState['consumer']>;
  wm?: number | string | null;
  tgt?: {
    clear?: boolean;
    rows?: Array<[string, TargetRow[] | null]>;
    markers?: Array<[string, DeleteMarker | null]>;
    inconsistent?: boolean;
    lastApplied?: LastApplied;
  };
  pend?: Array<[string, number]>;
  ctr?: Record<string, number>;
}

// ───────────────────────── Operaciones ─────────────────────────

export type Actor = 'source' | 'snapshot' | 'extractor' | 'connector' | 'queue' | 'consumer' | 'target' | 'checkpoint' | 'retention' | 'reconciler';

export interface OpRefs {
  lsn?: number;
  eventId?: string;
  txId?: string;
  key?: string;
  offset?: number;
}

export interface Operation {
  /** Posición 1-based: `stateAt(run, index)` incluye esta operación. */
  readonly index: number;
  /** Reloj virtual en ms. */
  readonly at: number;
  readonly actor: Actor;
  readonly kind: string;
  readonly refs: Readonly<OpRefs>;
  readonly codeRef: string;
  readonly effect: string;
  readonly note?: string;
  readonly detail?: Readonly<Record<string, Json>>;
  readonly delta: Delta;
}

// ───────────────────────── Configuración ─────────────────────────

export type Strategy = 'full-load' | 'incremental' | 'trigger' | 'log-cdc';
export type SchemaKind = 'add-optional' | 'add-required' | 'change-type' | 'rename' | 'drop-column';
export type CrashPoint = 'before-target-commit' | 'after-target-commit' | 'between-events';

export interface CommonCfg {
  /** Corte lógico (A5). `null` = `endAt` de la última transacción del guion. */
  cut: { at: number } | null;
  source: { appSkipsUpdatedAt: string[] };
  /** Incidente 18: edición manual del destino. */
  manualTargetEdit: { at: number; key: string; importe: number } | null;
}

export interface FullLoadCfg extends CommonCfg {
  strategy: 'full-load';
  writeMode: 'atomic-replace' | 'append' | 'truncate-insert';
  /** Instantes de carga (cada una lee el estado confirmado a ese instante). `null` = [corte]. */
  loadAts: number[] | null;
  /** Incidente 20: fallo a mitad de la carga. */
  failAfterRows: number | null;
  retryOnFail: boolean;
  rowIntervalMs: number;
}

export interface IncrementalCfg extends CommonCfg {
  strategy: 'incremental';
  cursorKind: 'timestamp' | 'sequence' | 'composite';
  comparison: 'strict' | 'inclusive';
  watermarkFrom: 'max-seen' | 'extraction-time';
  lookbackMs: number;
  writeMode: 'upsert' | 'append';
  deleteHandling: 'none' | 'soft-delete' | 'tombstone-table';
  schedule: number[] | null;
}

export interface TriggerCfg extends CommonCfg {
  strategy: 'trigger';
  schedule: number[] | null;
  initialLoad: boolean;
}

export interface LogCdcCfg extends CommonCfg {
  strategy: 'log-cdc';
  connector: {
    emitMode: 'commit-only' | 'as-read';
    beforeImage: 'full' | 'key-only';
    latencyMs: number;
    snapshot: {
      mode: 'none' | 'consistent-cut' | 'fuzzy-from-start' | 'fuzzy-from-end';
      startAt: number;
      rowIntervalMs: number;
      interruptAfterRows: number | null;
      onInterrupt: 'restart' | 'resume-without-cut';
      restartDelayMs: number;
    };
    /** Incidente 19: reinicio desde un checkpoint de conector anterior. */
    restart: { at: number; rewindTransactions: number } | null;
    onRecoveryRequired: 'stop' | 'resnapshot';
    resnapshotAt: number | null;
  };
  queue: {
    latencyMs: number;
    duplicateOffsets: number[];
    reorderOffsets: number[];
    random: { seed: number; duplicatePct: number; reorderPct: number } | null;
  };
  consumer: {
    applyPolicy: 'versioned-upsert' | 'blind-upsert' | 'append';
    dedupPolicy: 'none' | 'event-id' | 'position';
    txBoundary: 'atomic' | 'per-event';
    checkpointPolicy: 'after-commit' | 'same-transaction' | 'before-commit';
    capacity: number;
    cycleMs: number;
    schema: 'tolerant' | 'strict' | 'naive-name' | 'naive-positional';
    knownSchemaVersion: number;
    crash: { at: CrashPoint; txId: string | null; eventIndex: number; restartAfterMs: number } | null;
  };
  schemaChanges: Array<{ atLsn: number; kind: SchemaKind }>;
  retention: { keepLast: number | null; keepMs: number | null };
  disconnect: { from: number; to: number } | null;
}

export type ResolvedConfig = FullLoadCfg | IncrementalCfg | TriggerCfg | LogCdcCfg;

type DeepPartial<T> = T extends readonly (infer U)[] ? U[] : T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;

/** Entrada pública: todo opcional salvo `strategy`; el motor normaliza (validateConfig). */
export type PipelineConfig =
  | ({ strategy: 'full-load' } & DeepPartial<Omit<FullLoadCfg, 'strategy'>>)
  | ({ strategy: 'incremental' } & DeepPartial<Omit<IncrementalCfg, 'strategy'>>)
  | ({ strategy: 'trigger' } & DeepPartial<Omit<TriggerCfg, 'strategy'>>)
  | ({ strategy: 'log-cdc' } & DeepPartial<Omit<LogCdcCfg, 'strategy'>>);

export type ConfigStatus = 'ok' | 'normalized' | 'rejected';
export interface ConfigValidation {
  status: ConfigStatus;
  config: ResolvedConfig | null;
  reasons: string[];
}

/** Solo pruebas de mutación: desactivan deliberadamente una garantía del motor para comprobar que las propiedades la detectan. */
export interface MutationHooks {
  /** Ignora la comparación de versiones en versioned-upsert (aplica eventos obsoletos). */
  breakVersionCheck?: boolean;
  /** El conector trata el ROLLBACK como COMMIT (emite lo retenido de transacciones abortadas). */
  breakCommitOnly?: boolean;
  /** El conector no detecta que la posición necesaria ya no está retenida y continúa sobre el hueco. */
  breakGapDetection?: boolean;
}

// ───────────────────────── Run ─────────────────────────

export interface Keyframe {
  readonly position: number;
  readonly state: RunState;
}

export interface Run {
  readonly version: 1;
  readonly status: 'ok' | 'rejected';
  /** Motivos de rechazo o de normalización. */
  readonly reasons: readonly string[];
  readonly scriptId: string;
  readonly config: ResolvedConfig | null;
  readonly cut: { readonly at: number; readonly lsn: number };
  readonly log: readonly LogRecord[];
  readonly events: readonly ChangeEvent[];
  readonly operations: readonly Operation[];
  readonly initial: RunState;
  readonly keyframes: readonly Keyframe[];
  readonly endAt: number;
}

// ───────────────────────── Esperado, reconciliación y métricas ─────────────────────────

export interface ExpectedRow {
  readonly cliente: string;
  readonly importe: number;
  readonly rowVersion: number;
}
/** Estado esperado externo (oráculo): Map o registro clave → fila. */
export type ExpectedState = ReadonlyMap<string, ExpectedRow> | Readonly<Record<string, ExpectedRow>>;

export type ReconStatus = 'match' | 'missing' | 'extra' | 'different' | 'duplicate' | 'pending';

export interface ReconRow {
  readonly key: string;
  readonly status: ReconStatus;
  readonly expected: ExpectedRow | null;
  readonly actual: readonly TargetRow[];
}

export interface Reconciliation {
  readonly verdict: 'evaluated' | 'not-evaluable';
  readonly reason: string | null;
  readonly rows: readonly ReconRow[];
  readonly counts: Readonly<Record<ReconStatus, number>> | null;
  readonly aggregates: {
    readonly expectedRows: number;
    readonly actualRows: number;
    readonly expectedSum: number;
    readonly actualSum: number;
    readonly diffCOP: number;
  } | null;
}

export type MetricUnit = 'events' | 'keys' | 'effects' | 'lsn' | 'positions' | 'ms' | 'COP' | 'rows' | 'transactions' | 'checkpoints';

export interface Metric {
  readonly id: string;
  readonly value: number | null;
  readonly unit: MetricUnit;
  readonly scope: 'source' | 'transfer' | 'target' | 'events' | 'time' | 'reconciliation';
  readonly reason?: string;
}
