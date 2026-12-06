import { backlogOf, inProcOf, pendingOf } from '../simulate';
import type { Arch, PipeState, Rec, Sample, SimEvent, SimState, Trace } from '../types';

/**
 * Definiciones (todas en tiempo simulado):
 *  - Latencia de extremo a extremo = publicación − llegada.
 *  - Latencia desde el origen      = publicación − Event Time.
 *  - Tiempo de espera              = inicio de procesamiento − llegada.
 *  - Tiempo de procesamiento       = finalización − inicio.
 *  - Latencia dentro del sistema   = publicación − admisión (excluye la espera aguas arriba por contrapresión).
 *  - Throughput                    = completados en un intervalo ÷ duración del intervalo.
 *  - Tasa de generación            = eventos emitidos por la fuente en el intervalo (demanda externa).
 *  - Tasa de entrada efectiva      = eventos admitidos por la arquitectura en el intervalo.
 *  - Buffer interno                = eventos admitidos que esperan lectura (staging o broker).
 *  - Retenidos aguas arriba        = eventos que el productor no ha podido enviar por contrapresión.
 *  - Consumer lag                  = mensajes escritos en el log − offset confirmado (solo Streaming).
 *  - Entregas                      = lecturas hechas por el procesador (una reentrega cuenta de nuevo).
 * Los eventos no publicados no aportan a la latencia: solo se informa su tiempo transcurrido.
 */
export interface Metrics {
  received: number; pending: number; inProcess: number; completed: number;
  rejected: number; failed: number; publishedRows: number; duplicates: number;
  procTimeAvg: number | null; latencyAvg: number | null; latencyMax: number | null;
  originLatencyAvg: number | null; waitAvg: number | null;
  throughput: number; backlog: number; batches: number;
  consumer: string; value: number; oldestPendingAge: number | null;
  systemLatencyAvg: number | null; genRate: number; ingestRate: number;
  buffer: number; held: number; consumerLag: number | null;
  deliveries: number; redelivered: number; lost: number; dupWrites: number; dedupedWrites: number;
  /** Espera y proceso medios calculados solo sobre los publicados: suman exactamente la latencia media. */
  pubWaitAvg: number | null; pubProcAvg: number | null;
}

/** Ventana por defecto para el throughput instantáneo (ms). */
export const THROUGHPUT_WINDOW = 2000;

export function latencyOf(r: Rec, e: SimEvent): number | null {
  return r.publishedAt === null ? null : r.publishedAt - e.arrival;
}
export function waitOf(r: Rec, e: SimEvent): number | null {
  return r.procStart === null ? null : r.procStart - e.arrival;
}

export function consumerLabel(P: PipeState): string {
  if (P.arch !== 'stream') {
    if (P.procDown) return 'CAÍDO';
    return P.sched.current ? `EJECUTANDO ${P.sched.current}` : 'EN ESPERA';
  }
  const down = P.consumers.filter((c) => c.status === 'down').length;
  const busy = P.consumers.filter((c) => c.status === 'busy').length;
  if (down === P.consumers.length) return 'CAÍDO';
  if (down) return `${down} CAÍDO · ${busy} ACTIVO`;
  return busy ? `ACTIVO (${busy}/${P.consumers.length})` : 'INACTIVO';
}

/**
 * `clock` es el reloj simulado de quien consulta. El estado solo conoce el instante de su última operación;
 * sin reloj, las tasas «en los últimos N s» quedarían congeladas cuando ya no ocurre nada.
 */
export function computeMetrics(state: SimState, trace: Trace, arch: Arch, window = THROUGHPUT_WINDOW, clock = state.now): Metrics {
  const P = state.pipes[arch];
  const now = Math.max(state.now, clock);
  let latSum = 0, latMax = 0, origin = 0, waitSum = 0, waitN = 0, recent = 0, received = 0, oldest: number | null = null;
  let sysSum = 0, admittedRecent = 0, pubWait = 0;
  const span = Math.min(window, Math.max(now, 1));
  for (const id of P.ids) {
    const r = P.recs[id];
    const e = trace.byId[id];
    if (r.ingestedAt !== null) { received++; if (r.ingestedAt > now - span) admittedRecent++; }
    if (r.publishedAt !== null) {
      const lat = r.publishedAt - e.arrival;
      latSum += lat;
      if (lat > latMax) latMax = lat;
      origin += r.publishedAt - e.eventTime;
      sysSum += r.publishedAt - (r.ingestedAt ?? e.arrival);
      pubWait += (r.procStart ?? r.publishedAt) - e.arrival;
      if (r.publishedAt > now - span) recent++;
    } else if (r.status !== 'REJECTED' && r.status !== 'FAILED') {
      const age = now - e.arrival;
      if (oldest === null || age > oldest) oldest = age;
    }
    if (r.procStart !== null) { waitSum += r.procStart - e.arrival; waitN++; }
  }
  const done = P.n.PUBLISHED;
  const generated = countArrivals(trace, now) - countArrivals(trace, now - span);
  return {
    received,
    pending: pendingOf(P), inProcess: inProcOf(P), completed: done,
    rejected: P.n.REJECTED, failed: P.n.FAILED, publishedRows: P.sink.count,
    duplicates: P.counters.duplicates,
    procTimeAvg: P.counters.procDone ? P.counters.procTime / P.counters.procDone : null,
    latencyAvg: done ? latSum / done : null,
    latencyMax: done ? latMax : null,
    originLatencyAvg: done ? origin / done : null,
    waitAvg: waitN ? waitSum / waitN : null,
    throughput: recent / (span / 1000),
    backlog: backlogOf(P), batches: P.batches.filter((b) => b.status === 'done').length,
    consumer: consumerLabel(P), value: P.dash.total, oldestPendingAge: oldest,
    systemLatencyAvg: done ? sysSum / done : null,
    genRate: generated / (span / 1000), ingestRate: admittedRecent / (span / 1000),
    buffer: P.n.BUFFERED + P.n.QUEUED, held: P.held.length,
    consumerLag: arch === 'stream' ? P.parts.reduce((a, x) => a + x.log.length - x.committed, 0) : null,
    deliveries: P.counters.deliveries, redelivered: P.counters.redelivered, lost: P.counters.lost,
    dupWrites: P.sink.dupWrites, dedupedWrites: P.sink.dedupedWrites,
    pubWaitAvg: done ? pubWait / done : null, pubProcAvg: done ? (latSum - pubWait) / done : null,
  };
}

/** Número de eventos de la fuente con llegada ≤ t (los eventos están ordenados por llegada). */
export function countArrivals(trace: Trace, t: number): number {
  let lo = 0;
  let hi = trace.events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (trace.events[mid].arrival <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Valor de una serie escalonada en el instante t (último punto con sample.t ≤ t). */
export function sampleAt(series: Sample[], t: number): Sample | null {
  let lo = 0;
  let hi = series.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (series[mid].t <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo ? series[lo - 1] : null;
}

/**
 * Métricas memorizadas por estado y reloj: varias vistas (tabla, lectura, diagrama) consultan lo mismo en cada
 * fotograma y el cálculo recorre todos los eventos. Solo se conserva el último reloj de cada estado.
 */
const memo = new WeakMap<SimState, { clock: number; trace: Trace; by: Partial<Record<Arch, Metrics>> }>();
export function metricsAt(state: SimState, trace: Trace, arch: Arch, clock = state.now): Metrics {
  let m = memo.get(state);
  if (!m || m.clock !== clock || m.trace !== trace) { m = { clock, trace, by: {} }; memo.set(state, m); }
  return (m.by[arch] ??= computeMetrics(state, trace, arch, THROUGHPUT_WINDOW, clock));
}
