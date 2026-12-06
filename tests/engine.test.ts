import { describe, expect, it } from 'vitest';
import { History, indexAtTime } from '../src/simulations/batch-vs-streaming/engine/history/history';
import { computeMetrics, sampleAt } from '../src/simulations/batch-vs-streaming/engine/metrics/metrics';
import { backlogOf, pendingOf, runSimulation } from '../src/simulations/batch-vs-streaming/engine/simulate';
import { isValidTransition } from '../src/simulations/batch-vs-streaming/engine/state';
import type { Arch, SimConfig, SimState, Trace } from '../src/simulations/batch-vs-streaming/engine/types';
import {
  eventTimeConfig, faultConfig, introConfig, labConfig, microConfig, offsetArrivals, pressureConfig, windowsConfig,
} from '../src/simulations/batch-vs-streaming/scenarios';

const finalState = (trace: Trace): SimState => new History(trace).seek(trace.ops.length - 1);
const run = (mutate?: (c: SimConfig) => void) => {
  const c = introConfig();
  mutate?.(c);
  const trace = runSimulation(c);
  return { trace, end: finalState(trace) };
};
const arrivals = (trace: Trace, lane: Arch) =>
  trace.ops.filter((o) => o.lane === lane && (o.type === 'ingest' || o.type === 'enqueue')).map((o) => o.rec);

/** Conservación: todo evento generado está en exactamente un estado y nada se pierde sin causa. */
function assertConservation(trace: Trace, state: SimState, archs: Arch[]) {
  for (const arch of archs) {
    const P = state.pipes[arch];
    const sum = Object.values(P.n).reduce((a, b) => a + b, 0);
    expect(sum).toBe(P.ids.length);
    for (const id of P.ids) {
      const r = P.recs[id];
      if (r.status === 'FAILED' || r.status === 'REJECTED') expect(r.reason, `${arch}/${id}`).toBeTruthy();
    }
    // Trazabilidad: cada registro tiene operaciones asociadas en la traza.
    for (const id of P.ids) expect(trace.opsByRec[id]?.length).toBeGreaterThan(0);
  }
}

describe('escenario introductorio', () => {
  const { trace, end } = run();

  it('1. ambas arquitecturas reciben la misma secuencia de eventos', () => {
    expect(arrivals(trace, 'batch')).toEqual(arrivals(trace, 'stream'));
    expect(arrivals(trace, 'batch')).toEqual(trace.events.map((e) => e.id));
  });

  it('2. genera exactamente seis transacciones', () => {
    expect(trace.events).toHaveLength(6);
    expect(end.generated).toEqual(['E01', 'E02', 'E03', 'E04', 'E05', 'E06']);
  });

  it('3. el agregado final es $400.000 en ambas arquitecturas', () => {
    for (const arch of ['batch', 'stream'] as Arch[]) {
      expect(end.pipes[arch].dash).toMatchObject({ count: 6, total: 400000 });
      expect(end.pipes[arch].n.PUBLISHED).toBe(6);
    }
  });

  it('4. Batch no procesa anticipadamente', () => {
    const h = new History(trace);
    const before = h.seek(indexAtTime(trace, 4999));
    expect(before.pipes.batch.n.BUFFERED).toBe(3);
    expect(before.pipes.batch.dash.count).toBe(0);
    expect(before.pipes.batch.batches).toHaveLength(0);
    const firstProcessing = trace.ops.find((o) => o.lane === 'batch' && o.type === 'read_batch');
    expect(firstProcessing?.t).toBeGreaterThanOrEqual(5000);
  });

  it('5 y 6. composición de los lotes', () => {
    const [b1, b2] = end.pipes.batch.batches;
    expect(b1).toMatchObject({ id: 'B1', recs: ['E01', 'E02', 'E03'], count: 3, total: 225000, triggeredAt: 5000 });
    expect(b2).toMatchObject({ id: 'B2', recs: ['E04', 'E05', 'E06'], count: 3, total: 175000, triggeredAt: 10000 });
    expect(b1.finishedAt).toBeGreaterThan(b1.triggeredAt);
  });

  it('7. Streaming procesa progresivamente: publica 0,5 s después de cada llegada', () => {
    const pubs = trace.ops.filter((o) => o.lane === 'stream' && o.type === 'publish').map((o) => [o.rec, o.t]);
    expect(pubs).toEqual([['E01', 1500], ['E02', 2500], ['E03', 4500], ['E04', 6500], ['E05', 7500], ['E06', 9500]]);
    const h = new History(trace);
    expect(h.seek(indexAtTime(trace, 2600)).pipes.stream.dash.total).toBe(150000);
  });

  it('8. las métricas se calculan desde el estado', () => {
    const s = computeMetrics(end, trace, 'stream');
    expect(s.latencyAvg).toBe(500);
    expect(s.latencyMax).toBe(500);
    expect(s.waitAvg).toBe(0);
    expect(s.procTimeAvg).toBe(500);
    const b = computeMetrics(end, trace, 'batch');
    // B1 publica en 5,8 s: latencias 4,8 · 3,8 · 1,8 ; B2 en 10,8 s: 4,8 · 3,8 · 1,8
    expect(b.latencyMax).toBe(4800);
    expect(b.latencyAvg).toBeCloseTo((4800 + 3800 + 1800) / 3, 5);
    expect(b.batches).toBe(2);
    expect(b.completed).toBe(6);
    expect(b.received).toBe(6);
    // Throughput en la ventana que contiene la publicación de B1: 3 eventos en 2 s.
    const mid = new History(trace).seek(indexAtTime(trace, 5800));
    expect(computeMetrics(mid, trace, 'batch').throughput).toBe(1.5);
  });

  it('9, 10, 12. la traza es una función pura: pausar, cambiar velocidad o reiniciar no alteran nada', () => {
    const again = runSimulation(introConfig());
    expect(again.ops).toEqual(trace.ops);
    // Recorrer la traza a saltos distintos (equivale a otra velocidad) llega al mismo estado.
    const a = new History(trace);
    const b = new History(trace);
    for (let i = 0; i < trace.ops.length; i++) a.seek(i);
    for (let i = 0; i < trace.ops.length; i += 7) b.seek(i);
    expect(b.seek(trace.ops.length - 1)).toEqual(a.seek(trace.ops.length - 1));
    // "Pausa": consultar dos veces el mismo cursor no avanza el reloj.
    const t1 = a.seek(20).now;
    expect(a.seek(20).now).toBe(t1);
  });

  it('11. retroceder restaura exactamente el estado', () => {
    const h = new History(trace);
    const snaps = trace.ops.map((_, i) => structuredClone(h.seek(i)));
    for (let i = trace.ops.length - 1; i >= -1; i -= 3) {
      const back = h.seek(i);
      if (i >= 0) expect(back).toEqual(snaps[i]);
      else expect(back.generated).toHaveLength(0);
    }
  });

  it('13. conservación y trazabilidad', () => {
    assertConservation(trace, end, ['batch', 'stream']);
    expect(end.pipes.batch.n.FAILED + end.pipes.stream.n.FAILED).toBe(0);
  });

  it('20. las series de las gráficas coinciden con el estado del motor', () => {
    const h = new History(trace);
    for (const t of [900, 1500, 2600, 4999, 5000, 5800, 7400, 10800, 12000]) {
      const s = h.seek(indexAtTime(trace, t));
      for (const arch of ['batch', 'stream'] as Arch[]) {
        const p = sampleAt(trace.series[arch], t);
        const P = s.pipes[arch];
        expect(p?.value ?? 0).toBe(P.dash.total);
        expect(p?.completed ?? 0).toBe(P.n.PUBLISHED);
        expect(p?.pending ?? 0).toBe(pendingOf(P));
        expect(p?.backlog ?? 0).toBe(backlogOf(P));
      }
    }
  });

  it('las transiciones respetan el ciclo de vida de cada arquitectura', () => {
    expect(isValidTransition('batch', 'BUFFERED', 'PROCESSING')).toBe(true);
    expect(isValidTransition('batch', 'GENERATED', 'QUEUED')).toBe(false);
    expect(isValidTransition('stream', 'GENERATED', 'INGESTED')).toBe(false);
    expect(isValidTransition('stream', 'PUBLISHED', 'PROCESSING')).toBe(false);
  });

  it('orden determinístico en un mismo instante: generar → llegar → disparar → procesar', () => {
    const { trace: tr } = run((c) => { c.events = [{ id: 'E01', arrival: 5000, eventTime: 5000, value: 10000, channel: 'web' }]; });
    const at5 = tr.ops.filter((o) => o.t === 5000).map((o) => `${o.lane}:${o.type}`);
    expect(at5.indexOf('source:generate')).toBeLessThan(at5.indexOf('batch:append'));
    expect(at5.indexOf('batch:append')).toBeLessThan(at5.indexOf('batch:trigger'));
    expect(tr.ops.find((o) => o.type === 'trigger')?.recs).toEqual(['E01']);
  });
});

describe('microbatch', () => {
  it('con llegadas desfasadas la latencia de Microbatch incluye la espera al disparo', () => {
    const cfg = microConfig();
    offsetArrivals(cfg);
    const end = finalState(runSimulation(cfg));
    const lat = (a: 'micro' | 'stream') => (end.pipes[a].recs.E01.publishedAt as number) - 1300;
    expect(lat('stream')).toBe(500);
    expect(lat('micro')).toBe(950); // 700 ms de espera al disparo + 50 + 150 + 50
  });
  it('alcanza el mismo resultado con publicaciones cada intervalo', () => {
    const trace = runSimulation(microConfig());
    const end = finalState(trace);
    expect(end.pipes.micro.dash).toMatchObject({ count: 6, total: 400000 });
    expect(end.pipes.micro.batches.length).toBe(6);
    const lat = computeMetrics(end, trace, 'micro').latencyMax as number;
    expect(lat).toBeLessThan(computeMetrics(end, trace, 'batch').latencyMax as number);
  });
});

describe('14. deduplicación', () => {
  it('con deduplicación el duplicado se rechaza y el agregado es correcto', () => {
    const { end } = run((c) => { c.incidents = [{ type: 'duplicate', at: 2500 }]; });
    for (const arch of ['batch', 'stream'] as Arch[]) {
      expect(end.pipes[arch].counters.duplicates).toBe(1);
      expect(end.pipes[arch].dash.total).toBe(400000);
      expect(end.pipes[arch].recs.X01.status).toBe('REJECTED');
    }
  });
  it('sin deduplicación la venta se contabiliza dos veces', () => {
    const { end } = run((c) => { c.dedup = false; c.incidents = [{ type: 'duplicate', at: 2500 }]; });
    expect(end.pipes.stream.dash.total).toBe(450000);
    expect(end.pipes.batch.dash.total).toBe(450000);
  });
  it('sin deduplicación pero con destino idempotente no hay doble conteo', () => {
    const { end } = run((c) => { c.dedup = false; c.sinkIdempotent = true; c.incidents = [{ type: 'duplicate', at: 2500 }]; });
    expect(end.pipes.stream.dash.total).toBe(400000);
    expect(end.pipes.stream.sink.dedupedWrites).toBe(1);
  });
});

describe('15. los incidentes modifican el comportamiento', () => {
  it('inyectar un incidente no altera el pasado', () => {
    const base = runSimulation(introConfig());
    const { trace } = run((c) => { c.incidents = [{ type: 'outage', at: 5301 }]; });
    const cut = base.ops.filter((o) => o.t < 5301).length;
    expect(trace.ops.slice(0, cut)).toEqual(base.ops.slice(0, cut));
    expect(trace.ops.length).not.toBe(base.ops.length);
  });
  it('estructura inválida y valor fuera de dominio se rechazan con su regla', () => {
    const { trace, end } = run((c) => { c.incidents = [{ type: 'invalid', at: 2500 }, { type: 'domain', at: 3000 }]; });
    for (const arch of ['batch', 'stream'] as Arch[]) {
      const P = end.pipes[arch];
      expect(P.recs.X01.rules.at(-1)).toEqual({ rule: 'structure', ok: false });
      expect(P.recs.X02.rules.at(-1)).toEqual({ rule: 'domain', ok: false });
      expect(P.n.REJECTED).toBe(2);
      expect(P.dash.total).toBe(400000);
    }
    assertConservation(trace, end, ['batch', 'stream']);
  });
  it('reducción de capacidad aumenta la latencia de streaming', () => {
    const { trace, end } = run((c) => { c.incidents = [{ type: 'capacity', at: 500, duration: 9000 }]; });
    // Servicio 3× más lento: E01 tarda 1,5 s y E05 además espera en cola detrás de E04.
    expect(end.pipes.stream.recs.E01.publishedAt).toBe(2500);
    expect(end.pipes.stream.recs.E05.publishedAt).toBe(9000);
    expect(computeMetrics(end, trace, 'stream').waitAvg).toBeGreaterThan(0);
    expect(end.pipes.stream.dash.total).toBe(400000);
  });
  it('fallo del destino: se reintenta y no se pierde nada', () => {
    const { end } = run((c) => { c.incidents = [{ type: 'sink_down', at: 4350, duration: 2000 }]; });
    expect(end.pipes.stream.counters.retries).toBeGreaterThan(0);
    expect(end.pipes.batch.counters.retries).toBeGreaterThan(0);
    expect(end.pipes.stream.dash.total).toBe(400000);
    expect(end.pipes.batch.dash.total).toBe(400000);
    expect(end.pipes.stream.recs.E03.publishedAt).toBeGreaterThan(6350);
  });
  it('saturación con buffer acotado activa backpressure y conserva los eventos', () => {
    const { trace, end } = run((c) => { c.stream.bufferCapacity = 3; c.incidents = [{ type: 'saturation', at: 2100 }]; });
    expect(trace.ops.some((o) => o.type === 'backpressure')).toBe(true);
    const maxLag = Math.max(...trace.series.stream.map((s) => s.backlog));
    expect(end.pipes.stream.n.PUBLISHED).toBe(14);
    expect(end.pipes.stream.n.FAILED).toBe(0);
    expect(maxLag).toBeGreaterThan(3); // incluye los retenidos en el productor
    const h = new History(trace);
    for (let i = 0; i < trace.ops.length; i++) {
      const P = h.seek(i).pipes.stream;
      expect(P.parts[0].log.length - P.parts[0].pos).toBeLessThanOrEqual(3);
    }
  });
  it('saturación con política de descarte pierde eventos con causa explícita', () => {
    const { trace, end } = run((c) => { c.stream.bufferCapacity = 3; c.stream.overflow = 'drop'; c.incidents = [{ type: 'saturation', at: 2100 }]; });
    expect(end.pipes.stream.n.FAILED).toBeGreaterThan(0);
    assertConservation(trace, end, ['batch', 'stream']);
    expect(end.pipes.batch.n.PUBLISHED).toBe(14);
  });
  it('pérdida de evento: solo ocurre bajo at-most-once', () => {
    const lost = run((c) => { c.stream.delivery = 'at-most-once'; c.incidents = [{ type: 'loss', at: 1500 }]; }).end;
    expect(lost.pipes.stream.recs.E02.status).toBe('FAILED');
    expect(lost.pipes.stream.dash.total).toBe(350000);
    expect(lost.pipes.batch.dash.total).toBe(400000);
    const kept = run((c) => { c.incidents = [{ type: 'loss', at: 1500 }]; }).end;
    expect(kept.pipes.stream.recs.E02.status).toBe('PUBLISHED');
    expect(kept.pipes.stream.dash.total).toBe(400000);
  });
});

describe('18. fallos, reintentos y garantías de entrega', () => {
  const fault = (mutate: (c: SimConfig) => void) => {
    const c = faultConfig();
    mutate(c);
    const trace = runSimulation(c);
    return { trace, end: finalState(trace) };
  };
  it('at-least-once sin idempotencia duplica la escritura reprocesada', () => {
    const { end } = fault(() => undefined);
    expect(end.pipes.stream.sink.dupWrites).toBe(1);
    expect(end.pipes.stream.dash.total).toBe(475000);
    expect(end.pipes.stream.recs.E03.attempts).toBe(2);
    expect(end.pipes.batch.dash.total).toBe(400000);
  });
  it('at-least-once con destino idempotente no duplica', () => {
    const { end } = fault((c) => { c.sinkIdempotent = true; });
    expect(end.pipes.stream.dash.total).toBe(400000);
    expect(end.pipes.stream.sink.dedupedWrites).toBe(1);
  });
  it('exactly-once descarta la escritura no confirmada', () => {
    const { end } = fault((c) => { c.stream.delivery = 'exactly-once'; });
    expect(end.pipes.stream.dash.total).toBe(400000);
    expect(end.pipes.stream.sink.dupWrites).toBe(0);
  });
  it('at-most-once pierde el evento en curso', () => {
    const { trace, end } = fault((c) => { c.stream.delivery = 'at-most-once'; c.incidents = [{ type: 'outage', at: 4250, duration: 2000 }]; });
    expect(end.pipes.stream.recs.E03.status).toBe('FAILED');
    expect(end.pipes.stream.dash.total).toBe(325000);
    assertConservation(trace, end, ['batch', 'stream']);
  });
  it('un lote interrumpido se re-ejecuta completo sin duplicar', () => {
    const { trace, end } = run((c) => { c.sinkIdempotent = true; c.incidents = [{ type: 'outage', at: 5700, duration: 1000 }]; });
    const batches = end.pipes.batch.batches;
    expect(batches[0].status).toBe('aborted');
    // La re-ejecución (t=6,7 s) incluye también a E04, que llegó durante la caída.
    expect(batches[1]).toMatchObject({ status: 'done', recs: ['E01', 'E02', 'E03', 'E04'], triggeredAt: 6700 });
    expect(end.pipes.batch.dash.total).toBe(400000);
    assertConservation(trace, end, ['batch', 'stream']);
  });
  it('un lote interrumpido tras escribir no duplica aunque el destino no sea idempotente (escritura atómica)', () => {
    const { trace, end } = run((c) => { c.incidents = [{ type: 'outage', at: 5700, duration: 500 }]; });
    expect(end.pipes.batch.sink.dupWrites).toBe(0);
    expect(end.pipes.batch.dash).toMatchObject({ count: 6, total: 400000 });
    assertConservation(trace, end, ['batch', 'stream']);
  });
  it('at-most-once: una fila ya escrita antes de la caída queda reflejada en el dashboard', () => {
    const { end } = run((c) => { c.stream.delivery = 'at-most-once'; c.incidents = [{ type: 'outage', at: 9450, duration: 500 }]; });
    expect(end.pipes.stream.sink.total).toBe(400000);
    expect(end.pipes.stream.dash).toMatchObject({ count: 6, total: 400000 });
  });
  it('exactly-once: el commit transaccional precede a la publicación visible', () => {
    const { trace } = run((c) => { c.stream.delivery = 'exactly-once'; });
    const ops = trace.ops.filter((o) => o.lane === 'stream' && o.rec === 'E01' && (o.type === 'ack' || o.type === 'publish'));
    expect(ops.map((o) => o.type)).toEqual(['ack', 'publish']);
  });
  it('reintento de publicación: Streaming duplica solo si el destino no es idempotente; el lote atómico nunca duplica (DE2-01)', () => {
    const dup = run((c) => { c.incidents = [{ type: 'publish_retry', at: 3500 }]; }).end;
    expect(dup.pipes.stream.dash.total).toBe(475000);
    expect(dup.pipes.batch.dash.total).toBe(400000);
    expect(dup.pipes.batch.sink.count).toBe(6);
    const ok = run((c) => { c.sinkIdempotent = true; c.incidents = [{ type: 'publish_retry', at: 3500 }]; }).end;
    expect(ok.pipes.stream.dash.total).toBe(400000);
    expect(ok.pipes.batch.dash.total).toBe(400000);
  });
  it('reinicio de consumidor reanuda desde el offset confirmado', () => {
    const { end } = run((c) => { c.sinkIdempotent = true; c.incidents = [{ type: 'consumer_restart', at: 4200 }]; });
    expect(end.pipes.stream.counters.redelivered).toBe(1);
    expect(end.pipes.stream.parts[0].committed).toBe(6);
    expect(end.pipes.stream.dash.total).toBe(400000);
  });
});

describe('16 y 17. ventanas y eventos tardíos', () => {
  const win = (mutate?: (c: SimConfig) => void) => {
    const c = eventTimeConfig();
    mutate?.(c);
    const trace = runSimulation(c);
    return { trace, W: finalState(trace).win };
  };
  it('tumbling: cada evento pertenece a una única ventana y los totales coinciden', () => {
    const trace = runSimulation(windowsConfig());
    const W = finalState(trace).win;
    expect(W.wins.map((w) => [w.start, w.end, w.count])).toEqual([[0, 3000, 3], [3000, 6000, 2], [6000, 9000, 3], [9000, 12000, 1], [12000, 15000, 1]]);
    expect(W.wins.reduce((a, w) => a + w.total, 0)).toBe(625000);
    expect(W.wins.every((w) => w.status === 'closed')).toBe(true);
  });
  it('sliding: un evento puede pertenecer a varias ventanas', () => {
    const c = windowsConfig();
    c.windows.type = 'sliding';
    const W = finalState(runSimulation(c)).win;
    expect(W.wins.filter((w) => w.recs.includes('E02')).length).toBe(2);
  });
  it('sliding: también los eventos del primer desplazamiento caen en dos ventanas', () => {
    const c = windowsConfig();
    c.windows.type = 'sliding';
    const W = finalState(runSimulation(c)).win;
    expect(W.wins.filter((w) => w.recs.includes('E01')).length).toBe(2);
  });
  it('las ventanas no cuentan dos veces un duplicado cuando hay deduplicación', () => {
    const c = windowsConfig();
    c.incidents = [{ type: 'duplicate', at: 4500 }];
    const end = finalState(runSimulation(c));
    expect(end.win.wins.reduce((a, w) => a + w.total, 0)).toBe(end.pipes.stream.dash.total);
  });
  it('session: la inactividad mayor al gap cierra la sesión', () => {
    const c = windowsConfig();
    c.windows.type = 'session';
    const W = finalState(runSimulation(c)).win;
    // El silencio de 5 s a 7 s es igual al gap (límite inclusivo): no parte la sesión; el de 8 s a 11 s, sí.
    expect(W.wins.map((w) => w.recs.length)).toEqual([8, 2]);
  });
  it('fuera de orden dentro del watermark se acepta; tardío con política update corrige', () => {
    const { W } = win();
    expect(W.fate.E04).toBe('assigned');
    expect(W.fate.E08).toBe('late_update');
    const w1 = W.wins[0];
    expect(w1).toMatchObject({ start: 0, end: 3000, count: 3, total: 210000, updates: 1 });
  });
  it('política drop descarta el tardío y el agregado solo incluye aceptados', () => {
    const { trace, W } = win((c) => { c.windows.latePolicy = 'drop'; });
    expect(W.fate.E08).toBe('late_drop');
    expect(W.dropped).toEqual(['E08']);
    const accepted = W.wins.flatMap((w) => w.recs);
    expect(accepted).not.toContain('E08');
    for (const w of W.wins) expect(w.total).toBe(w.recs.reduce((a, id) => a + (trace.byId[id].value ?? 0), 0));
  });
  it('política side deriva a salida lateral', () => {
    expect(win((c) => { c.windows.latePolicy = 'side'; }).W.side).toEqual(['E08']);
  });
  it('fuera de allowed lateness se descarta aunque la política sea update', () => {
    expect(win((c) => { c.windows.allowedLateness = 1000; }).W.fate.E08).toBe('late_drop');
  });
  it('processing time asigna por llegada: el resultado difiere del de event time', () => {
    const { W } = win((c) => { c.windows.timeMode = 'processing'; });
    expect(W.wins.find((w) => w.start === 9000)?.recs).toContain('E08');
  });
});

describe('17. agregados = eventos efectivamente aceptados (escenario aleatorio)', () => {
  const trace = runSimulation(labConfig());
  const end = finalState(trace);
  it('el total publicado es la suma de los registros publicados', () => {
    for (const arch of ['batch', 'micro', 'stream'] as Arch[]) {
      const P = end.pipes[arch];
      const sum = P.ids.filter((id) => P.recs[id].status === 'PUBLISHED').reduce((a, id) => a + (trace.byId[id].value ?? 0), 0);
      expect(P.dash.total).toBe(sum);
      expect(P.n.BUFFERED + P.n.QUEUED + P.n.PROCESSING).toBe(0);
    }
    expect(end.pipes.batch.dash.total).toBe(end.pipes.stream.dash.total);
    expect(end.pipes.micro.dash.total).toBe(end.pipes.stream.dash.total);
    assertConservation(trace, end, ['batch', 'micro', 'stream']);
  });
  it('la semilla reproduce el experimento y otra semilla lo cambia', () => {
    expect(runSimulation(labConfig()).ops).toEqual(trace.ops);
    const other = labConfig();
    (other.gen as NonNullable<SimConfig['gen']>).seed = 43;
    expect(runSimulation(other).events).not.toEqual(trace.events);
  });
});

describe('presión y paralelismo', () => {
  it('cuando la entrada supera la capacidad crece el consumer lag; escalar lo reduce', () => {
    const one = runSimulation(pressureConfig());
    const c = pressureConfig();
    c.stream.consumers = 3;
    c.stream.partitions = 3;
    const three = runSimulation(c);
    const peak = (t: Trace) => Math.max(...t.series.stream.map((s) => s.backlog));
    expect(peak(one)).toBeGreaterThan(8);
    expect(peak(three)).toBeLessThan(peak(one) / 2);
    expect(finalState(three).pipes.stream.dash.total).toBe(finalState(one).pipes.stream.dash.total);
  });
  it('más consumidores que particiones no añade paralelismo', () => {
    const c = pressureConfig();
    c.stream.consumers = 4;
    const t = runSimulation(c);
    expect(new Set(t.ops.filter((o) => o.type === 'dequeue').map((o) => o.data?.consumer))).toEqual(new Set([0]));
  });
});

describe('rendimiento', () => {
  it('alto volumen: 100 eventos/s durante 20 s en menos de 4 s de cómputo', () => {
    const c = labConfig();
    c.gen = { segments: [{ from: 0, to: 20000, rate: 100 }], seed: 1, errorProb: 0.05, dupProb: 0.05, delayProb: 0.1, maxDelay: 2000 };
    c.duration = 40000;
    c.stream = { ...c.stream, serviceTime: 20, consumers: 4, partitions: 4 };
    c.batch.perRecord = 2;
    c.micro.perRecord = 2;
    const t0 = performance.now();
    const trace = runSimulation(c);
    const h = new History(trace);
    const end = h.seek(trace.ops.length - 1);
    h.seek(Math.floor(trace.ops.length / 2));
    const ms = performance.now() - t0;
    expect(trace.events.length).toBeGreaterThan(2000);
    expect(end.pipes.stream.n.PUBLISHED).toBe(end.pipes.batch.n.PUBLISHED);
    assertConservation(trace, end, ['batch', 'micro', 'stream']);
    expect(ms).toBeLessThan(4000);
  });
});

import { listingFor, NON_CODE_KEYS, tokenize } from '../src/simulations/batch-vs-streaming/code';
import { explain } from '../src/simulations/batch-vs-streaming/explain';
import { CHAPTERS } from '../src/simulations/batch-vs-streaming/chapters';

describe('19. el código resaltado corresponde a la operación ejecutada', () => {
  const configs: SimConfig[] = [];
  for (const ch of CHAPTERS) {
    const variants = ch.variants ?? [{ id: 'base', label: '', apply: () => undefined }];
    for (const v of variants) { const c = ch.build(); v.apply(c); configs.push(c); }
  }
  const withIncidents = introConfig();
  withIncidents.incidents = [
    { type: 'duplicate', at: 1200 }, { type: 'invalid', at: 1400 }, { type: 'loss', at: 1800 }, { type: 'publish_retry', at: 3500 },
    { type: 'sink_down', at: 6300 }, { type: 'outage', at: 9200 }, { type: 'saturation', at: 2100 }, { type: 'capacity', at: 7000 },
  ];
  withIncidents.stream.bufferCapacity = 3;
  configs.push(withIncidents);

  it('toda operación apunta a una línea existente del listado de su arquitectura', () => {
    for (const cfg of configs) {
      const trace = runSimulation(cfg);
      for (const op of trace.ops) {
        if (op.lane === 'source' || NON_CODE_KEYS.includes(op.line)) continue;
        const listing = listingFor(op.lane, cfg);
        expect(listing?.lines.some((l) => l.key === op.line), `${cfg.name}: ${op.lane}/${op.type} → ${op.line}`).toBe(true);
      }
    }
  });

  it('la línea resaltada nombra la operación (persist → sink.write, aggregate → total)', () => {
    const cfg = introConfig();
    const line = (lane: 'batch' | 'stream', key: string) => listingFor(lane, cfg)?.lines.find((l) => l.key === key)?.text ?? '';
    expect(line('batch', 'append')).toContain('staging.append');
    expect(line('batch', 'persist')).toContain('sink.write');
    expect(line('batch', 'trigger')).toContain('now() >= next_run');
    expect(line('stream', 'poll')).toContain('consumer.poll');
    expect(line('stream', 'aggregate')).toContain('state["total"]');
    expect(line('stream', 'commit')).toContain('consumer.commit');
    expect(tokenize('def ingest(record):  # x').map((t) => t.t)).toContain('kw');
  });

  it('cada operación tiene explicación contextual completa', () => {
    for (const cfg of configs) {
      const trace = runSimulation(cfg);
      const h = new History(trace);
      for (let i = 0; i < trace.ops.length; i += Math.max(1, Math.floor(trace.ops.length / 300))) {
        const ex = explain(trace.ops[i], h.seek(i), trace);
        for (const k of ['what', 'why', 'component', 'data', 'next', 'contrast'] as const) {
          expect(ex[k].length, `${cfg.name}: ${trace.ops[i].lane}/${trace.ops[i].type}.${k}`).toBeGreaterThan(3);
        }
      }
    }
  });

  it('en todos los escenarios guiados se conservan los eventos', () => {
    for (const cfg of configs) {
      const trace = runSimulation(cfg);
      const end = finalState(trace);
      assertConservation(trace, end, cfg.micro.enabled ? ['batch', 'micro', 'stream'] : ['batch', 'stream']);
    }
  });
});
