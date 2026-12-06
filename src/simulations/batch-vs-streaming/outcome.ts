import { countArrivals, metricsAt, type Metrics } from './engine/metrics/metrics';
import type { Arch, SimConfig, SimState, Trace } from './engine/types';

const NAME: Record<Arch, string> = { batch: 'Batch', micro: 'Microbatch', stream: 'Streaming' };
const s = (ms: number | null) => (ms === null ? '—' : `${(ms / 1000).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} s`);
const rate = (v: number) => `${v.toLocaleString('es-CO', { maximumFractionDigits: 1 })} ev/s`;

export interface Reading {
  /** Condiciones del escenario que explican el resultado (declaradas, no inferidas). */
  config: string[];
  /** Hallazgos calculados desde el estado del motor en el instante actual. */
  findings: string[];
  /** Arquitectura con menor latencia media (null si hay empate, aún no hay datos o quedan eventos antiguos sin publicar). */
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
export function readOutcome(state: SimState, trace: Trace, archs: Arch[], clock = state.now): Reading {
  const cfg = trace.config;
  const now = Math.max(state.now, clock);
  const m = Object.fromEntries(archs.map((a) => [a, metricsAt(state, trace, a, now)])) as Record<Arch, Metrics>;
  const findings: string[] = [];
  const done = archs.filter((a) => m[a].completed > 0 && m[a].latencyAvg !== null);

  let lowestLatency: Arch | null = null;
  if (!done.length) {
    findings.push('Todavía no hay resultados publicados: la comparación empieza con la primera publicación.');
  } else {
    const avg = (a: Arch) => m[a].latencyAvg as number;
    const max = (a: Arch) => m[a].latencyMax as number;
    // En Batch y Microbatch el «proceso» de un registro es la ejecución completa de su lote, no su costo individual.
    const parts = (a: Arch) => `media ${s(avg(a))} = ${s(m[a].pubWaitAvg)} de espera + ${s(m[a].pubProcAvg)} ${a === 'stream' ? 'de proceso' : 'de ejecución de su lote'}; máxima ${s(max(a))}`;
    const order = [...done].sort((a, b) => avg(a) - avg(b));
    const best = order[0];
    const tied = order.filter((a) => Math.abs(avg(a) - avg(best)) < 1);
    // Los eventos en espera aún no cuentan en la latencia: si alguno lleva más tiempo que la media publicada, la cifra subestima.
    const censored = archs.filter((a) => m[a].oldestPendingAge !== null && m[a].latencyAvg !== null && (m[a].oldestPendingAge as number) > avg(a));
    if (censored.length) {
      findings.push(`Latencia provisional (solo cuenta lo ya publicado): ${order.map((a) => `${NAME[a]} ${s(avg(a))}`).join('; ')}. `
        + censored.map((a) => `${NAME[a]} tiene ${m[a].backlog + m[a].held} evento(s) sin publicar y el más antiguo lleva ${s(m[a].oldestPendingAge)}`).join('; ')
        + '. No se declara cuál es menor hasta que se publiquen.');
    } else if (tied.length > 1) {
      findings.push(`Latencia media: empate entre ${tied.map((a) => NAME[a]).join(' y ')} (${parts(best)}).`);
    } else {
      lowestLatency = best;
      findings.push(`Menor latencia media: ${NAME[best]} (${parts(best)}).`);
    }
    if (!censored.length) {
      for (const a of order.slice(1)) {
        if (Math.abs(avg(a) - avg(best)) < 1) continue;
        const dWait = (m[a].pubWaitAvg ?? 0) - (m[best].pubWaitAvg ?? 0);
        const dProc = (m[a].pubProcAvg ?? 0) - (m[best].pubProcAvg ?? 0);
        const cause = Math.abs(dWait) >= Math.abs(dProc)
          ? `la diferencia de la media viene sobre todo de la espera (${s(dWait)} más)`
          : `la diferencia de la media viene sobre todo del tiempo ${a === 'stream' ? 'de proceso' : 'de ejecución del lote'} (${s(dProc)} más)`;
        findings.push(`${NAME[a]}: ${parts(a)}; ${cause}.`);
      }
      const byMax = [...done].sort((a, b) => max(a) - max(b))[0];
      if (done.length > 1 && byMax !== best && max(best) - max(byMax) >= 1) {
        findings.push(`La latencia máxima ordena distinto: la menor es la de ${NAME[byMax]} (${s(max(byMax))}) frente a ${s(max(best))} de ${NAME[best]}. Media y máxima responden a preguntas diferentes (caso típico frente a peor caso).`);
      }
    }
  }

  const saturated: Arch[] = [];
  const SUSTAINED = 4000;
  const span = Math.min(SUSTAINED, Math.max(now, 1));
  const sustainedRate = (countArrivals(trace, now) - countArrivals(trace, now - span)) / (span / 1000);
  for (const a of archs) {
    const cap = nominalCapacity(cfg, a, state.pipes[a].capFactor);
    // Saturación: la fuente supera la capacidad de forma sostenida y hay trabajo sin atender (en cola o retenido).
    if (sustainedRate > cap && m[a].backlog + m[a].held >= 3) {
      saturated.push(a);
      findings.push(`${NAME[a]} está saturado: en los últimos ${s(span)} la fuente generó ${rate(sustainedRate)} y su capacidad actual es ${rate(cap)}. Trabajo acumulado: ${m[a].backlog} eventos${m[a].held ? ` más ${m[a].held} retenidos aguas arriba` : ''}.`);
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

  const n = trace.events.length;
  const finished = n > 0 && now >= trace.events[n - 1].arrival && archs.every((a) => m[a].completed + m[a].rejected + m[a].failed === n);
  if (finished && archs.length > 1) {
    const first = trace.events[0].arrival;
    const last = (a: Arch) => Math.max(0, ...state.pipes[a].ids.map((id) => state.pipes[a].recs[id].publishedAt ?? 0));
    // Throughput efectivo = completados ÷ (última publicación − primera llegada).
    const eff = (a: Arch) => m[a].completed / (Math.max(1, last(a) - first) / 1000);
    const arrivalSpan = Math.max(1, trace.events[n - 1].arrival - first) / 1000;
    const arrivalRate = n > 1 ? (n - 1) / arrivalSpan : 0;
    const limited = archs.filter((a) => arrivalRate > nominalCapacity(cfg, a));
    const sameWork = archs.every((a) => m[a].completed === m[archs[0]].completed);
    const list = archs.map((a) => `${NAME[a]} ${m[a].completed} en ${s(last(a) - first)} → ${rate(eff(a))}`).join('; ');
    if (!sameWork) {
      findings.push(`Todo resuelto, pero no completaron lo mismo (${list}): el throughput no es comparable directamente porque alguna arquitectura descartó, rechazó o perdió eventos.`);
    } else if (!limited.length) {
      findings.push(`Todo procesado (${list}). La tasa media de llegada (${rate(arrivalRate)}) no supera la capacidad nominal de ninguna arquitectura: el throughput lo fija la fuente, y la diferencia final se debe a cuándo se ejecuta el último lote o evento${cfg.incidents.length ? '. Hubo incidentes: mientras duraron, la capacidad real pudo ser menor que la nominal y generar espera' : ', no a la capacidad'}.`);
    } else {
      const top = [...archs].sort((a, b) => eff(b) - eff(a))[0];
      findings.push(`Todo procesado (${list}). La tasa media de llegada (${rate(arrivalRate)}) superó la capacidad de ${limited.map((a) => NAME[a]).join(' y ')}: con el mismo trabajo completado, el mayor throughput efectivo en este escenario fue el de ${NAME[top]}.`);
    }
  }

  return { config: configLines(cfg, archs), findings, lowestLatency, saturated };
}
