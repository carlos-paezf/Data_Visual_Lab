import { backlogOf, inProcOf, pendingOf } from '../simulate';
import type { Arch, PipeState, Rec, Sample, SimEvent, SimState, Trace } from '../types';

/**
 * Definiciones (todas en tiempo simulado):
 *  - Latencia de extremo a extremo = publicación − llegada.
 *  - Latencia desde el origen      = publicación − Event Time.
 *  - Tiempo de espera              = inicio de procesamiento − llegada.
 *  - Tiempo de procesamiento       = finalización − inicio.
 *  - Throughput                    = completados en un intervalo ÷ duración del intervalo.
 * Los eventos no publicados no aportan a la latencia: solo se informa su tiempo transcurrido.
 */
export interface Metrics {
  received: number; pending: number; inProcess: number; completed: number;
  rejected: number; failed: number; publishedRows: number; duplicates: number;
  procTimeAvg: number | null; latencyAvg: number | null; latencyMax: number | null;
  originLatencyAvg: number | null; waitAvg: number | null;
  throughput: number; backlog: number; batches: number;
  consumer: string; value: number; oldestPendingAge: number | null;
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

export function computeMetrics(state: SimState, trace: Trace, arch: Arch, window = THROUGHPUT_WINDOW): Metrics {
  const P = state.pipes[arch];
  const now = state.now;
  let latSum = 0, latMax = 0, origin = 0, waitSum = 0, waitN = 0, recent = 0, received = 0, oldest: number | null = null;
  const span = Math.min(window, Math.max(now, 1));
  for (const id of P.ids) {
    const r = P.recs[id];
    const e = trace.byId[id];
    if (r.ingestedAt !== null) received++;
    if (r.publishedAt !== null) {
      const lat = r.publishedAt - e.arrival;
      latSum += lat;
      if (lat > latMax) latMax = lat;
      origin += r.publishedAt - e.eventTime;
      if (r.publishedAt > now - span) recent++;
    } else if (r.status !== 'REJECTED' && r.status !== 'FAILED') {
      const age = now - e.arrival;
      if (oldest === null || age > oldest) oldest = age;
    }
    if (r.procStart !== null) { waitSum += r.procStart - e.arrival; waitN++; }
  }
  const done = P.n.PUBLISHED;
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
  };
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
