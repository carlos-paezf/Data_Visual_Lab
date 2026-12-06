/**
 * Contratos del motor de simulación. Todo el tiempo se expresa en milisegundos
 * enteros de tiempo SIMULADO (reloj virtual), nunca en tiempo real.
 */

export type Arch = 'batch' | 'micro' | 'stream';
export type Lane = Arch | 'source' | 'win';
export const ARCHS: Arch[] = ['batch', 'micro', 'stream'];

export type Status =
  | 'GENERATED' | 'INGESTED' | 'BUFFERED' | 'QUEUED' | 'PROCESSING' | 'VALIDATED'
  | 'TRANSFORMED' | 'PROCESSED' | 'PUBLISHED' | 'REJECTED' | 'RETRYING' | 'FAILED';

export const STATUSES: Status[] = [
  'GENERATED', 'INGESTED', 'BUFFERED', 'QUEUED', 'PROCESSING', 'VALIDATED',
  'TRANSFORMED', 'PROCESSED', 'PUBLISHED', 'REJECTED', 'RETRYING', 'FAILED',
];

/** Ubicación lógica de un registro dentro de una arquitectura. */
export type Comp =
  | 'source' | 'ingest' | 'buffer' | 'read' | 'validate' | 'transform'
  | 'aggregate' | 'sink' | 'dlq' | 'lost';

export type Channel = 'web' | 'app' | 'marketplace' | 'call-center';

export interface SimEvent {
  id: string;
  /** Identificador de negocio; un duplicado comparte txId con el original. */
  txId: string;
  seq: number;
  eventTime: number;
  arrival: number;
  /** null representa un payload con estructura inválida (campo ausente). */
  value: number | null;
  channel: Channel;
  kind: 'purchase';
  flags: {
    duplicate?: boolean; invalid?: boolean; outOfDomain?: boolean;
    late?: boolean; outOfOrder?: boolean; injected?: boolean;
  };
}

export type Delivery = 'at-most-once' | 'at-least-once' | 'exactly-once';
export type WindowType = 'tumbling' | 'sliding' | 'session';
export type LatePolicy = 'drop' | 'update' | 'side';

export interface BatchParams {
  interval: number; maxSize: number;
  /** Costos de servicio: arranque del job, por registro y confirmación. */
  startup: number; perRecord: number; commit: number;
}

export interface StreamParams {
  serviceTime: number; consumers: number; partitions: number;
  /** 0 = sin límite. */
  bufferCapacity: number;
  overflow: 'block' | 'drop';
  delivery: Delivery;
  /** Tiempo (ms) que tarda el grupo en detectar un consumidor caído y reasignar sus particiones. */
  rebalanceDelay?: number;
}

export interface WindowParams {
  enabled: boolean; type: WindowType;
  size: number; slide: number; gap: number;
  timeMode: 'event' | 'processing';
  watermarkDelay: number; allowedLateness: number; latePolicy: LatePolicy;
}

export interface GenParams {
  /** Tramos de tasa de llegada (eventos/s). */
  segments: { from: number; to: number; rate: number }[];
  seed: number;
  errorProb: number; dupProb: number;
  /** Probabilidad de que un evento llegue retrasado y retraso máximo (ms). */
  delayProb: number; maxDelay: number;
}

export type IncidentType =
  | 'duplicate' | 'invalid' | 'domain' | 'late' | 'out_of_order' | 'outage'
  | 'saturation' | 'capacity' | 'sink_down' | 'publish_retry' | 'loss' | 'consumer_restart';

export interface Incident {
  type: IncidentType; at: number; duration?: number;
  /** Solo 'capacity': multiplicador del tiempo de servicio (3 = tres veces más lento). */
  factor?: number;
  /** Solo 'consumer_restart': consumidor afectado (por defecto, el 0). */
  consumer?: number;
}

export interface SimConfig {
  name: string;
  duration: number;
  /** Secuencia explícita (determinística) y/o generador con semilla. */
  events: Omit<SimEvent, 'seq' | 'flags' | 'txId' | 'kind'>[];
  gen: GenParams | null;
  batch: BatchParams;
  micro: BatchParams & { enabled: boolean };
  stream: StreamParams;
  dedup: boolean;
  sinkIdempotent: boolean;
  retryBackoff: number;
  windows: WindowParams;
  incidents: Incident[];
}

export type OpType =
  | 'generate' | 'ingest' | 'append' | 'trigger' | 'trigger_skip' | 'read_batch'
  | 'enqueue' | 'dequeue' | 'validate' | 'reject' | 'dedup' | 'transform' | 'aggregate'
  | 'persist' | 'publish' | 'ack' | 'retry' | 'crash' | 'recover' | 'sink_down' | 'sink_up'
  | 'capacity' | 'drop' | 'backpressure' | 'release' | 'incident' | 'arm'
  | 'window_open' | 'window_assign' | 'watermark' | 'window_emit' | 'window_update'
  | 'late_drop' | 'late_side' | 'window_merge' | 'window_retract' | 'rebalance';

export interface OpData {
  rule?: 'structure' | 'domain' | 'duplicate';
  reason?: string;
  partition?: number; offset?: number; consumer?: number;
  staged?: boolean; again?: boolean; partial?: boolean; early?: boolean; newKey?: boolean;
  fate?: 'requeue' | 'lost' | 'kept';
  factor?: number; incident?: IncidentType; armed?: 'loss' | 'lostAck';
  window?: string; start?: number; end?: number; watermark?: number;
  count?: number; total?: number; value?: number; final?: boolean;
  /** 'rebalance': consumidor dueño de cada partición (-1 = sin dueño). 'window_merge': sesión absorbida. */
  assign?: number[]; from?: string;
}

/** Operación atómica del motor: única vía para mutar el estado. */
export interface Op {
  i: number;
  t: number;
  lane: Lane;
  type: OpType;
  rec?: string;
  recs?: string[];
  batch?: string;
  /** Clave de la línea de código asociada (ver simulations/.../code.ts). */
  line: string;
  /** Anotación con los valores evaluados, visible junto a la línea activa. */
  note?: string;
  data?: OpData;
}

export interface Rec {
  id: string;
  status: Status;
  comp: Comp;
  prevComp: Comp | null;
  /** Índice de la operación que lo llevó al componente actual (orden estable). */
  enteredAt: number;
  ingestedAt: number | null;
  procStart: number | null;
  procEnd: number | null;
  publishedAt: number | null;
  batch: string | null;
  partition: number | null;
  offset: number | null;
  consumer: number | null;
  attempts: number;
  rules: { rule: 'structure' | 'domain' | 'duplicate'; ok: boolean }[];
  reason: string | null;
  aggregated: boolean;
  seenOwner: boolean;
}

export interface BatchInfo {
  id: string; recs: string[]; triggeredAt: number; finishedAt: number | null;
  status: 'running' | 'done' | 'aborted'; count: number; total: number;
}

export interface PipeState {
  arch: Arch;
  recs: Record<string, Rec>;
  ids: string[];
  /** Conteo incremental por estado (base de las métricas). */
  n: Record<Status, number>;
  agg: { count: number; total: number };
  sink: {
    count: number; total: number; keys: Record<string, number>;
    dupWrites: number; dedupedWrites: number; staged: Record<string, true>; idempotent: boolean;
  };
  dash: { count: number; total: number; updatedAt: number | null; updates: number };
  seen: Record<string, true>;
  ckpt: { count: number; total: number; at: number | null; n: number };
  sched: { interval: number; nextRun: number; runs: number; current: string | null; pending: boolean };
  batches: BatchInfo[];
  parts: { log: string[]; committed: number; pos: number }[];
  consumers: { status: 'idle' | 'busy' | 'down'; rec: string | null }[];
  /** Asignación partición → consumidor (-1 = sin dueño) y número de generación del grupo. */
  assign: number[];
  generation: number;
  procDown: boolean;
  sinkDown: boolean;
  capFactor: number;
  backpressure: boolean;
  held: string[];
  counters: {
    duplicates: number; retries: number; lost: number; redelivered: number; procTime: number; procDone: number;
    /** Entregas al procesador (lecturas), admisiones al sistema y sumas para latencias incrementales. */
    deliveries: number; admitted: number;
  };
}

export interface WinInfo {
  id: string; start: number; end: number; recs: string[];
  count: number; total: number; status: 'open' | 'closed';
  emittedAt: number | null; emittedTotal: number | null; updates: number;
}

export interface WinState {
  wins: WinInfo[];
  watermark: number;
  fate: Record<string, 'assigned' | 'late_update' | 'late_drop' | 'late_side' | 'invalid'>;
  /** Instante en que el operador de ventanas recibió cada evento (su Processing Time). */
  at: Record<string, number>;
  merges: number;
  side: string[];
  dropped: string[];
}

export interface SimState {
  now: number;
  generated: string[];
  pipes: Record<Arch, PipeState>;
  win: WinState;
  /** Última operación aplicada por carril: gobierna el resaltado de código. */
  last: Partial<Record<Lane, Op>>;
  incidents: Op[];
}

export interface Sample {
  t: number; pending: number; backlog: number; inProc: number;
  completed: number; value: number; rejected: number;
  /** Eventos retenidos aguas arriba por contrapresión y eventos en el buffer interno. */
  held: number; buffer: number;
}

export interface Trace {
  config: SimConfig;
  events: SimEvent[];
  byId: Record<string, SimEvent>;
  ops: Op[];
  /** Índices de operaciones por registro: base del linaje en el inspector. */
  opsByRec: Record<string, number[]>;
  series: Record<Arch, Sample[]>;
  endTime: number;
}
