import type { SimConfig } from './engine/types';

export type ParamKey =
  | 'rate' | 'genDuration' | 'seed' | 'batchInterval' | 'batchMax' | 'capacity' | 'consumers' | 'partitions'
  | 'buffer' | 'overflow' | 'errorProb' | 'dupProb' | 'delayProb' | 'maxDelay' | 'micro' | 'microInterval'
  | 'delivery' | 'dedup' | 'idempotent' | 'windows' | 'winType' | 'winSize' | 'winSlide' | 'winGap' | 'timeMode'
  | 'wmDelay' | 'lateness' | 'latePolicy';

export interface ParamDef {
  key: ParamKey;
  label: string;
  group: 'Carga' | 'Batch' | 'Streaming' | 'Calidad y garantías' | 'Ventanas';
  kind: 'range' | 'select' | 'toggle';
  min?: number; max?: number; step?: number; unit?: string;
  options?: { value: string; label: string }[];
  hint?: string;
  get: (c: SimConfig) => number | string | boolean;
  set: (c: SimConfig, v: number | string | boolean) => void;
}

/** Tope de eventos por experimento. Fijado con medición (docs/benchmarks.md): hasta 3000 el recálculo queda por debajo de ~120 ms. */
export const MAX_EVENTS = 3000;
/** Margen para duplicados generados (probabilidad máxima 30 %). */
const DUP_MARGIN = 1.3;

const gen = (c: SimConfig) => {
  c.gen ??= { segments: [{ from: 0, to: 10000, rate: 2 }], seed: 42, errorProb: 0, dupProb: 0, delayProb: 0, maxDelay: 2000 };
  if (c.events.length) c.events = [];
  return c.gen;
};

/** La duración total deja margen para que los pendientes se procesen tras la última llegada. */
function fitDuration(c: SimConfig): void {
  if (!c.gen) {
    // Eventos explícitos: la duración alcanza al menos el disparo de lote posterior a la última llegada.
    if (!c.events.length) return;
    const last = Math.max(...c.events.map((e) => e.arrival));
    const interval = Math.max(1, c.batch.interval);
    c.duration = Math.max(c.duration, Math.ceil((last + 1) / interval) * interval + 2000);
    return;
  }
  const seg = c.gen.segments;
  const end = seg[seg.length - 1].to;
  const rate = Math.max(...seg.map((s) => s.rate));
  if (seg.length === 1 && rate * (end / 1000) * DUP_MARGIN > MAX_EVENTS) seg[0].to = Math.max(1, Math.floor(MAX_EVENTS / (rate * DUP_MARGIN))) * 1000;
  c.duration = seg[seg.length - 1].to + 2 * c.batch.interval + 4000;
}

const num = (v: number | string | boolean) => Number(v);

export const PARAMS: ParamDef[] = [
  {
    key: 'rate', label: 'Tasa de llegada', group: 'Carga', kind: 'range', min: 1, max: 100, step: 1, unit: 'ev/s',
    hint: 'Sustituye los tramos del escenario por una tasa constante.',
    get: (c) => c.gen?.segments[0].rate ?? 1,
    set: (c, v) => { const g = gen(c); g.segments = [{ from: 0, to: g.segments[g.segments.length - 1].to, rate: num(v) }]; fitDuration(c); },
  },
  {
    key: 'genDuration', label: 'Duración de la generación', group: 'Carga', kind: 'range', min: 5, max: 60, step: 1, unit: 's',
    get: (c) => (c.gen ? c.gen.segments[c.gen.segments.length - 1].to / 1000 : 10),
    set: (c, v) => { const g = gen(c); g.segments = [{ from: 0, to: num(v) * 1000, rate: g.segments[0].rate }]; fitDuration(c); },
  },
  {
    key: 'seed', label: 'Semilla', group: 'Carga', kind: 'range', min: 1, max: 999, step: 1,
    hint: 'Misma semilla, mismo experimento.',
    get: (c) => c.gen?.seed ?? 42, set: (c, v) => { gen(c).seed = num(v); },
  },
  {
    key: 'errorProb', label: 'Probabilidad de error', group: 'Carga', kind: 'range', min: 0, max: 30, step: 1, unit: '%',
    get: (c) => Math.round((c.gen?.errorProb ?? 0) * 100), set: (c, v) => { gen(c).errorProb = num(v) / 100; },
  },
  {
    key: 'dupProb', label: 'Probabilidad de duplicados', group: 'Carga', kind: 'range', min: 0, max: 30, step: 1, unit: '%',
    get: (c) => Math.round((c.gen?.dupProb ?? 0) * 100), set: (c, v) => { gen(c).dupProb = num(v) / 100; },
  },
  {
    key: 'delayProb', label: 'Eventos retrasados', group: 'Carga', kind: 'range', min: 0, max: 50, step: 1, unit: '%',
    get: (c) => Math.round((c.gen?.delayProb ?? 0) * 100), set: (c, v) => { gen(c).delayProb = num(v) / 100; },
  },
  {
    key: 'maxDelay', label: 'Retraso máximo', group: 'Carga', kind: 'range', min: 0.5, max: 10, step: 0.5, unit: 's',
    get: (c) => (c.gen?.maxDelay ?? 2000) / 1000, set: (c, v) => { gen(c).maxDelay = num(v) * 1000; },
  },
  {
    key: 'batchInterval', label: 'Intervalo Batch', group: 'Batch', kind: 'range', min: 1, max: 60, step: 1, unit: 's',
    get: (c) => c.batch.interval / 1000, set: (c, v) => { c.batch.interval = num(v) * 1000; fitDuration(c); },
  },
  {
    key: 'batchMax', label: 'Tamaño máximo del lote', group: 'Batch', kind: 'range', min: 1, max: 1000, step: 1, unit: 'reg',
    hint: 'Lo que exceda queda para la ejecución siguiente.',
    get: (c) => c.batch.maxSize, set: (c, v) => { c.batch.maxSize = num(v); },
  },
  {
    key: 'micro', label: 'Mostrar Microbatch', group: 'Batch', kind: 'toggle',
    get: (c) => c.micro.enabled, set: (c, v) => { c.micro.enabled = Boolean(v); },
  },
  {
    key: 'microInterval', label: 'Intervalo Microbatch', group: 'Batch', kind: 'range', min: 0.2, max: 5, step: 0.1, unit: 's',
    get: (c) => c.micro.interval / 1000, set: (c, v) => { c.micro.interval = Math.round(num(v) * 1000); },
  },
  {
    key: 'capacity', label: 'Capacidad por consumidor', group: 'Streaming', kind: 'range', min: 1, max: 200, step: 1, unit: 'ev/s',
    hint: 'Supuesto del modelo: Batch y Microbatch procesan cada registro 3,3× más rápido que Streaming (trabajo vectorizado). Es un parámetro, no una propiedad del paradigma.',
    get: (c) => Math.round(1000 / c.stream.serviceTime),
    set: (c, v) => {
      c.stream.serviceTime = Math.max(5, Math.round(1000 / num(v)));
      c.batch.perRecord = Math.max(1, Math.round(c.stream.serviceTime * 0.3));
      c.micro.perRecord = c.batch.perRecord;
    },
  },
  {
    key: 'consumers', label: 'Consumidores', group: 'Streaming', kind: 'range', min: 1, max: 8, step: 1,
    get: (c) => c.stream.consumers, set: (c, v) => { c.stream.consumers = num(v); },
  },
  {
    key: 'partitions', label: 'Particiones', group: 'Streaming', kind: 'range', min: 1, max: 8, step: 1,
    hint: 'Paralelismo efectivo = min(consumidores, particiones).',
    get: (c) => c.stream.partitions, set: (c, v) => { c.stream.partitions = num(v); },
  },
  {
    key: 'buffer', label: 'Capacidad del buffer', group: 'Streaming', kind: 'range', min: 0, max: 200, step: 1, unit: 'ev',
    hint: '0 = sin límite (solo se acumula backlog).',
    get: (c) => c.stream.bufferCapacity, set: (c, v) => { c.stream.bufferCapacity = num(v); },
  },
  {
    key: 'overflow', label: 'Si el buffer se llena', group: 'Streaming', kind: 'select',
    options: [{ value: 'block', label: 'Backpressure (frenar productor)' }, { value: 'drop', label: 'Descartar eventos' }],
    get: (c) => c.stream.overflow, set: (c, v) => { c.stream.overflow = v as 'block' | 'drop'; },
  },
  {
    key: 'delivery', label: 'Garantía de entrega', group: 'Calidad y garantías', kind: 'select',
    options: [
      { value: 'at-most-once', label: 'At-most-once' },
      { value: 'at-least-once', label: 'At-least-once' },
      { value: 'exactly-once', label: 'Exactly-once' },
    ],
    get: (c) => c.stream.delivery, set: (c, v) => { c.stream.delivery = v as SimConfig['stream']['delivery']; },
  },
  {
    key: 'dedup', label: 'Deduplicación por tx_id', group: 'Calidad y garantías', kind: 'toggle',
    get: (c) => c.dedup, set: (c, v) => { c.dedup = Boolean(v); },
  },
  {
    key: 'idempotent', label: 'Destino idempotente', group: 'Calidad y garantías', kind: 'toggle',
    get: (c) => c.sinkIdempotent, set: (c, v) => { c.sinkIdempotent = Boolean(v); },
  },
  {
    key: 'windows', label: 'Calcular ventanas', group: 'Ventanas', kind: 'toggle',
    get: (c) => c.windows.enabled, set: (c, v) => { c.windows.enabled = Boolean(v); },
  },
  {
    key: 'winType', label: 'Tipo de ventana', group: 'Ventanas', kind: 'select',
    options: [{ value: 'tumbling', label: 'Tumbling' }, { value: 'sliding', label: 'Sliding' }, { value: 'session', label: 'Session' }],
    get: (c) => c.windows.type, set: (c, v) => { c.windows.type = v as SimConfig['windows']['type']; },
  },
  {
    key: 'winSize', label: 'Duración', group: 'Ventanas', kind: 'range', min: 1, max: 10, step: 0.5, unit: 's',
    get: (c) => c.windows.size / 1000,
    set: (c, v) => { c.windows.size = num(v) * 1000; c.windows.slide = Math.min(c.windows.slide, c.windows.size); },
  },
  {
    key: 'winSlide', label: 'Desplazamiento (sliding)', group: 'Ventanas', kind: 'range', min: 0.5, max: 10, step: 0.5, unit: 's',
    get: (c) => c.windows.slide / 1000, set: (c, v) => { c.windows.slide = Math.min(num(v) * 1000, c.windows.size); },
  },
  {
    key: 'winGap', label: 'Inactividad (session)', group: 'Ventanas', kind: 'range', min: 0.5, max: 6, step: 0.5, unit: 's',
    get: (c) => c.windows.gap / 1000, set: (c, v) => { c.windows.gap = num(v) * 1000; },
  },
  {
    key: 'timeMode', label: 'Semántica temporal', group: 'Ventanas', kind: 'select',
    options: [{ value: 'event', label: 'Event Time' }, { value: 'processing', label: 'Processing Time' }],
    get: (c) => c.windows.timeMode, set: (c, v) => { c.windows.timeMode = v as 'event' | 'processing'; },
  },
  {
    key: 'wmDelay', label: 'Retraso del watermark', group: 'Ventanas', kind: 'range', min: 0, max: 5, step: 0.5, unit: 's',
    hint: 'Desorden tolerado antes de cerrar una ventana.',
    get: (c) => c.windows.watermarkDelay / 1000, set: (c, v) => { c.windows.watermarkDelay = num(v) * 1000; },
  },
  {
    key: 'lateness', label: 'Allowed lateness', group: 'Ventanas', kind: 'range', min: 0, max: 10, step: 0.5, unit: 's',
    get: (c) => c.windows.allowedLateness / 1000, set: (c, v) => { c.windows.allowedLateness = num(v) * 1000; },
  },
  {
    key: 'latePolicy', label: 'Eventos tardíos', group: 'Ventanas', kind: 'select',
    options: [
      { value: 'drop', label: 'Descartar' },
      { value: 'update', label: 'Corregir el resultado' },
      { value: 'side', label: 'Salida lateral (reproceso)' },
    ],
    get: (c) => c.windows.latePolicy, set: (c, v) => { c.windows.latePolicy = v as SimConfig['windows']['latePolicy']; },
  },
];

export const paramDef = (key: ParamKey): ParamDef => PARAMS.find((p) => p.key === key) as ParamDef;
