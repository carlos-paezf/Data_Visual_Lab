import { computeMetrics, sampleAt, type Metrics } from '../../engine/metrics/metrics';
import type { Arch, SimConfig, SimState, Trace } from '../../engine/types';

const NAME: Record<Arch, string> = { batch: 'Batch', micro: 'Microbatch', stream: 'Streaming' };
const s = (ms: number | null) => (ms === null ? '—' : `${(ms / 1000).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} s`);
const rate = (v: number) => `${v.toLocaleString('es-CO', { maximumFractionDigits: 1 })} ev/s`;

export interface Reading {
  /** Condiciones del escenario que explican el resultado (declaradas, no inferidas). */
  config: string[];
  /** Hallazgos calculados desde el estado del motor en el instante actual. */
  findings: string[];
  /** Arquitectura con menor latencia media hasta ahora (null si hay empate o aún no hay datos). */
  lowestLatency: Arch | null;
  saturated: Arch[];
}

/** Capacidad nominal de proceso (eventos/s) que se desprende de la configuración. */
export function nominalCapacity(cfg: SimConfig, arch: Arch, capFactor = 1): number {
  if (arch === 'stream') {
    return Math.min(cfg.stream.consumers, cfg.stream.partitions) / ((cfg.stream.serviceTime * capFactor) / 1000);
  }
  const p = arch === 'micro' ? cfg.micro : cfg.batch;
  // Un lote encadenado tras otro procesa, como máximo, un registro cada `perRecord`; `maxSize` limita cada ejecución.
  const perRecord = 1000 / (p.perRecord * capFactor);
  const perInterval = p.maxSize / (p.interval / 1000);
  return Math.min(perRecord, perInterval);
}

function configLines(cfg: SimConfig, archs: Arch[]): string[] {
  const out: string[] = [];
  for (const a of archs) {
    if (a === 'stream') {
      const st = cfg.stream;
      out.push(`Streaming: ${st.consumers} consumidor(es) y ${st.partitions} partición(es), ${s(st.serviceTime)} por evento → capacidad nominal ${rate(nominalCapacity(cfg, a))}. `
        + (st.bufferCapacity > 0
          ? `Buffer de ${st.bufferCapacity} eventos; si se llena, ${st.overflow === 'block' ? 'el productor espera (contrapresión)' : 'el evento se descarta y se contabiliza'}.`
          : 'Buffer sin límite.'));
    } else {
      const p = a === 'micro' ? cfg.micro : cfg.batch;
      out.push(`${NAME[a]}: ejecución cada ${s(p.interval)}; cada lote cuesta ${s(p.startup + p.commit)} fijos + ${s(p.perRecord)} por registro → capacidad nominal ${rate(nominalCapacity(cfg, a))}.`);
    }
  }
  return out;
}

/**
 * Lectura del resultado. Cada frase se calcula desde las métricas del motor en el cursor
 * actual; no hay conclusiones escritas a mano. Vale solo para la configuración mostrada.
 */
export function readOutcome(state: SimState, trace: Trace, archs: Arch[]): Reading {
  const cfg = trace.config;
  const m = Object.fromEntries(archs.map((a) => [a, computeMetrics(state, trace, a)])) as Record<Arch, Metrics>;
  const findings: string[] = [];
  const done = archs.filter((a) => m[a].completed > 0 && m[a].latencyAvg !== null);

  let lowestLatency: Arch | null = null;
  if (!done.length) {
    findings.push('Todavía no hay resultados publicados: la comparación empieza con la primera publicación.');
  } else {
    const order = [...done].sort((a, b) => (m[a].latencyAvg as number) - (m[b].latencyAvg as number));
    const best = order[0];
    const tie = order.length > 1 && Math.abs((m[order[1]].latencyAvg as number) - (m[best].latencyAvg as number)) < 1;
    const parts = (a: Arch) => `${s(m[a].latencyAvg)} = ${s(m[a].waitAvg)} de espera + ${s(m[a].procTimeAvg)} de proceso`;
    if (tie) {
      findings.push(`Latencia media hasta ahora: empate entre ${order.filter((a) => Math.abs((m[a].latencyAvg as number) - (m[best].latencyAvg as number)) < 1).map((a) => NAME[a]).join(' y ')} (${parts(best)}).`);
    } else {
      lowestLatency = best;
      findings.push(`Menor latencia media hasta ahora: ${NAME[best]} (${parts(best)}).`);
    }
    for (const a of order.slice(1)) {
      if (Math.abs((m[a].latencyAvg as number) - (m[best].latencyAvg as number)) < 1) continue;
      const dWait = (m[a].waitAvg ?? 0) - (m[best].waitAvg ?? 0);
      const dProc = (m[a].procTimeAvg ?? 0) - (m[best].procTimeAvg ?? 0);
      const cause = Math.abs(dWait) >= Math.abs(dProc)
        ? `la diferencia viene sobre todo de la espera (${s(dWait)} más)`
        : `la diferencia viene sobre todo del tiempo de proceso (${s(dProc)} más)`;
      findings.push(`${NAME[a]}: ${parts(a)}; ${cause}.`);
    }
  }

  const saturated: Arch[] = [];
  for (const a of archs) {
    const cap = nominalCapacity(cfg, a, state.pipes[a].capFactor);
    const series = trace.series[a];
    const nowS = sampleAt(series, state.now);
    const before = sampleAt(series, Math.max(0, state.now - 2000));
    const growing = nowS !== null && before !== null && nowS.backlog > before.backlog && nowS.backlog >= 3;
    if (growing && m[a].genRate > cap) {
      saturated.push(a);
      findings.push(`${NAME[a]} está saturado: la fuente genera ${rate(m[a].genRate)} y su capacidad actual es ${rate(cap)}. Trabajo acumulado: ${m[a].backlog} eventos y creciendo.`);
    }
    if (m[a].held > 0) {
      findings.push(`Contrapresión en ${NAME[a]}: el buffer interno tiene ${m[a].buffer} eventos (límite ${cfg.stream.bufferCapacity}) y el productor retiene ${m[a].held} aguas arriba. Entrada efectiva: ${rate(m[a].ingestRate)} frente a ${rate(m[a].genRate)} generados.`);
    }
    if (m[a].failed > 0) {
      findings.push(`${NAME[a]}: ${m[a].failed} evento(s) no se completaron (descartados o perdidos). Quedan contabilizados con su causa; el valor publicado no los incluye.`);
    }
    if (m[a].dupWrites > 0) {
      findings.push(`${NAME[a]}: ${m[a].dupWrites} fila(s) duplicada(s) en el destino por reprocesos o reintentos sin idempotencia.`);
    }
  }

  const finished = archs.filter((a) => m[a].completed + m[a].rejected + m[a].failed === trace.events.length && trace.events.length > 0 && state.now >= trace.events[trace.events.length - 1].arrival);
  if (finished.length === archs.length && archs.length > 1) {
    const last = (a: Arch) => Math.max(0, ...state.pipes[a].ids.map((id) => state.pipes[a].recs[id].publishedAt ?? 0));
    const order = [...archs].sort((a, b) => last(a) - last(b));
    if (last(order[0]) !== last(order[order.length - 1])) {
      findings.push(`Todo procesado: ${order.map((a) => `${NAME[a]} terminó en t = ${s(last(a))}`).join('; ')}. Terminar antes con la misma entrada equivale a mayor throughput efectivo en este escenario.`);
    }
  }

  return { config: configLines(cfg, archs), findings, lowestLatency, saturated };
}
