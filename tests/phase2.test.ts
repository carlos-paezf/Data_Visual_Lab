import { describe, expect, it } from 'vitest';
import { History, indexAtTime } from '../src/simulations/batch-vs-streaming/engine/history/history';
import { computeMetrics } from '../src/simulations/batch-vs-streaming/engine/metrics/metrics';
import { assertConfig, runSimulation } from '../src/simulations/batch-vs-streaming/engine/simulate';
import type { Arch, SimConfig, SimState, Trace } from '../src/simulations/batch-vs-streaming/engine/types';
import {
  batchSaturated, bothSaturated, equalCost, eventTimeConfig, introConfig, loadConfig, microConfig, offsetArrivals,
  pressureConfig, rebalanceConfig, recoveryConfig, windowsConfig,
} from '../src/simulations/batch-vs-streaming/scenarios';
import { explain } from '../src/simulations/batch-vs-streaming/explain';
import { readOutcome } from '../src/simulations/batch-vs-streaming/outcome';

const finalState = (trace: Trace): SimState => new History(trace).seek(trace.ops.length - 1);
const run = (base: () => SimConfig, mutate?: (c: SimConfig) => void) => {
  const c = base();
  mutate?.(c);
  const trace = runSimulation(c);
  return { trace, end: finalState(trace), cfg: c };
};
const ev = (n: number, arrival: number, value: number, eventTime = arrival) => ({
  id: `E${String(n).padStart(2, '0')}`, arrival, eventTime, value, channel: 'web' as const,
});
const sumWins = (s: SimState) => s.win.wins.reduce((a, w) => a + w.total, 0);
const terminal = (s: SimState, a: Arch) => s.pipes[a].n.PUBLISHED + s.pipes[a].n.REJECTED + s.pipes[a].n.FAILED;

describe('revisión independiente de la Fase 2.1', () => {
  it('DE2-02: en ventanas deslizantes, un tardío que pierde una ventana ya emitida queda registrado aunque entre en otra', () => {
    const { trace, end } = run(eventTimeConfig, (c) => { c.windows = { ...c.windows, type: 'sliding', latePolicy: 'drop', watermarkDelay: 0 }; });
    const partial = trace.ops.filter((o) => o.type === 'late_drop' && o.data?.partial);
    expect(partial.map((o) => o.rec)).toContain('E04');
    expect(partial[0].note).toMatch(/ya emitida/);
    // Sigue contando en la ventana abierta: no se marca como descartado.
    expect(end.win.fate.E04).toBe('assigned');
    expect(end.win.dropped).not.toContain('E04');
  });
});

describe('comparaciones neutrales (mismas entradas, diferencias declaradas)', () => {
  it('DE-04: Batch y Microbatch comparten el costo por registro en los escenarios predefinidos; solo difieren el intervalo y el costo fijo', () => {
    for (const build of [introConfig, microConfig, loadConfig, pressureConfig, windowsConfig, eventTimeConfig]) {
      const c = build();
      expect(c.micro.perRecord, c.name).toBe(c.batch.perRecord);
      expect(c.micro.startup + c.micro.commit).toBeLessThan(c.batch.startup + c.batch.commit);
      expect(c.micro.interval).toBeLessThan(c.batch.interval);
    }
  });
  it('llegadas alineadas con el disparo: Microbatch obtiene menor latencia que Streaming', () => {
    const { trace, end } = run(microConfig);
    const r = readOutcome(end, trace, ['batch', 'micro', 'stream']);
    expect(computeMetrics(end, trace, 'micro').latencyAvg).toBe(250);
    expect(computeMetrics(end, trace, 'stream').latencyAvg).toBe(500);
    expect(r.lowestLatency).toBe('micro');
  });
  it('llegadas desfasadas, mismos eventos y costos: Streaming obtiene menor latencia', () => {
    const { trace, end } = run(microConfig, offsetArrivals);
    expect(trace.events.map((e) => e.value)).toEqual(runSimulation(microConfig()).events.map((e) => e.value));
    expect(readOutcome(end, trace, ['batch', 'micro', 'stream']).lowestLatency).toBe('stream');
    expect(computeMetrics(end, trace, 'micro').waitAvg).toBeGreaterThan(500);
  });
  it('mismo costo por evento y llegadas alineadas: empate entre Microbatch y Streaming', () => {
    const { trace, end } = run(microConfig, equalCost);
    expect(computeMetrics(end, trace, 'micro').latencyAvg).toBe(500);
    expect(readOutcome(end, trace, ['batch', 'micro', 'stream']).lowestLatency).toBeNull();
  });
  it('carga sostenida: Batch termina antes (mayor throughput efectivo) aunque su latencia media sea mayor', () => {
    const { trace, end } = run(loadConfig);
    const last = (a: Arch) => Math.max(...Object.values(end.pipes[a].recs).map((r) => r.publishedAt ?? 0));
    expect(last('batch')).toBeLessThan(last('stream'));
    expect(end.pipes.batch.dash.total).toBe(end.pipes.stream.dash.total);
    expect(readOutcome(end, trace, ['batch', 'stream']).findings.join(' ')).toContain('mayor throughput efectivo');
  });
  it('la misma carga puede saturar a Batch y no a Streaming, o a ambas', () => {
    const only = run(introConfig, batchSaturated);
    expect(computeMetrics(only.end, only.trace, 'stream').latencyMax).toBe(500);
    expect(computeMetrics(only.end, only.trace, 'batch').latencyMax as number).toBeGreaterThan(10000);
    const both = run(introConfig, bothSaturated);
    expect(computeMetrics(both.end, both.trace, 'stream').latencyMax as number).toBeGreaterThan(8000);
    expect(computeMetrics(both.end, both.trace, 'batch').latencyMax as number).toBeGreaterThan(10000);
    // Las tres variantes comparten exactamente la misma entrada.
    const ids = (t: Trace) => t.events.map((e) => `${e.id}@${e.arrival}:${e.value}`).join();
    expect(ids(only.trace)).toBe(ids(runSimulation(loadConfig())));
    expect(ids(both.trace)).toBe(ids(only.trace));
  });
  it('la lectura detecta la saturación mientras ocurre y cita tasa y capacidad', () => {
    const trace = runSimulation(pressureConfig());
    const h = new History(trace);
    const at = (t: number) => h.seek(indexAtTime(trace, t));
    expect(readOutcome(at(5000), trace, ['batch', 'stream']).saturated).not.toContain('stream');
    const r = readOutcome(at(17000), trace, ['batch', 'stream']);
    expect(r.saturated).toContain('stream');
    expect(r.findings.join(' ')).toMatch(/generó 4 ev\/s y su capacidad actual es 2 ev\/s/);
  });
});

describe('contrapresión', () => {
  const bounded = (overflow: 'block' | 'drop') => (c: SimConfig) => { c.stream.bufferCapacity = 6; c.stream.overflow = overflow; };

  it('productor sin regulación: el buffer interno crece sin límite y nada queda retenido', () => {
    const { trace } = run(pressureConfig);
    expect(Math.max(...trace.series.stream.map((s) => s.buffer))).toBeGreaterThan(10);
    expect(Math.max(...trace.series.stream.map((s) => s.held))).toBe(0);
  });
  it('productor regulado: el buffer no supera el límite; la espera se traslada aguas arriba y nada se pierde', () => {
    const { trace, end } = run(pressureConfig, bounded('block'));
    expect(Math.max(...trace.series.stream.map((s) => s.buffer))).toBeLessThanOrEqual(6);
    expect(Math.max(...trace.series.stream.map((s) => s.held))).toBeGreaterThan(0);
    expect(end.pipes.stream.n.FAILED).toBe(0);
    expect(end.pipes.stream.n.PUBLISHED).toBe(trace.events.length);
    const free = run(pressureConfig);
    const m = computeMetrics(end, trace, 'stream');
    const mFree = computeMetrics(free.end, free.trace, 'stream');
    // La latencia desde el origen es la misma; la latencia dentro del sistema queda acotada.
    expect(m.latencyAvg).toBe(mFree.latencyAvg);
    expect(m.systemLatencyAvg as number).toBeLessThan(mFree.systemLatencyAvg as number);
  });
  it('durante la contrapresión la entrada efectiva es menor que la tasa de generación', () => {
    const trace = runSimulation((() => { const c = pressureConfig(); bounded('block')(c); return c; })());
    const s = new History(trace).seek(indexAtTime(trace, 18000));
    const m = computeMetrics(s, trace, 'stream');
    expect(m.held).toBeGreaterThan(0);
    expect(m.ingestRate).toBeLessThan(m.genRate);
    expect(readOutcome(s, trace, ['batch', 'stream']).findings.join(' ')).toContain('Contrapresión en Streaming');
  });
  it('buffer limitado con descarte: cada evento no admitido queda contabilizado con su causa', () => {
    const { trace, end } = run(pressureConfig, bounded('drop'));
    const failed = Object.values(end.pipes.stream.recs).filter((r) => r.status === 'FAILED');
    expect(failed.length).toBeGreaterThan(0);
    expect(failed.every((r) => (r.reason ?? '').includes('Cola llena'))).toBe(true);
    expect(terminal(end, 'stream')).toBe(trace.events.length);
    expect(trace.ops.filter((o) => o.lane === 'stream' && o.type === 'drop').length).toBe(failed.length);
  });
  it('recuperación progresiva: lo retenido crece con la capacidad degradada y se drena al recuperarla', () => {
    const { trace, end } = run(introConfig, recoveryConfig);
    const heldAt = (t: number) => trace.series.stream.filter((s) => s.t <= t).pop()?.held ?? 0;
    expect(heldAt(17900)).toBeGreaterThan(heldAt(11900));
    expect(heldAt(17900)).toBeGreaterThan(0);
    expect(heldAt(trace.endTime)).toBe(0);
    expect(end.pipes.stream.n.PUBLISHED).toBe(trace.events.length);
    expect(trace.ops.filter((o) => o.lane === 'stream' && o.type === 'capacity').map((o) => o.data?.factor)).toEqual([3, 2, 1]);
  });
});

describe('ventanas dentro del pipeline de Streaming', () => {
  it('el operador recibe cada evento en el instante de su agregación, no al llegar a la fuente', () => {
    const { trace, end } = run(windowsConfig);
    const agg = trace.ops.find((o) => o.lane === 'stream' && o.type === 'aggregate' && o.rec === 'E01');
    expect(end.win.at.E01).toBe(agg?.t);
    expect(end.win.at.E01).toBeGreaterThan(trace.byId.E01.arrival);
  });
  it('duplicados y rechazados por el consumidor no llegan a las ventanas', () => {
    const { end } = run(windowsConfig, (c) => { c.incidents = [{ type: 'duplicate', at: 4500 }, { type: 'invalid', at: 5200 }, { type: 'domain', at: 5400 }]; });
    expect(end.pipes.stream.n.REJECTED).toBe(3);
    expect(sumWins(end)).toBe(end.pipes.stream.dash.total);
    expect(Object.keys(end.win.fate)).toHaveLength(10);
  });
  it('sin deduplicación, el duplicado se cuenta en el pipeline y también en su ventana (coherencia)', () => {
    const { end } = run(windowsConfig, (c) => { c.dedup = false; c.incidents = [{ type: 'duplicate', at: 4500 }]; });
    expect(sumWins(end)).toBe(end.pipes.stream.dash.total);
  });
  it('un evento perdido (at-most-once) no entra a ninguna ventana', () => {
    const { end } = run(windowsConfig, (c) => { c.stream.delivery = 'at-most-once'; c.incidents = [{ type: 'loss', at: 3000 }]; });
    expect(end.pipes.stream.n.FAILED).toBe(1);
    expect(sumWins(end)).toBe(end.pipes.stream.dash.total);
  });
  it('fallo con el evento ya agregado: su aporte se retira y, al reprocesarse, se cuenta una sola vez', () => {
    // E04 llega en 4,0 s; se agrega en 4,3 s. La caída en 4,35 s ocurre antes del commit (4,5 s).
    const { trace, end } = run(windowsConfig, (c) => { c.sinkIdempotent = true; c.incidents = [{ type: 'outage', at: 4350, duration: 1000 }]; });
    expect(trace.ops.filter((o) => o.type === 'window_retract').map((o) => o.rec)).toEqual(['E04']);
    const holders = end.win.wins.filter((w) => w.recs.includes('E04'));
    expect(holders).toHaveLength(1);
    expect(holders[0].recs.filter((r) => r === 'E04')).toHaveLength(1);
    expect(sumWins(end)).toBe(625000);
  });
  it('processing time usa el reloj del operador: el backlog cambia la ventana asignada', () => {
    const cfg = (service: number) => (c: SimConfig) => { c.windows.timeMode = 'processing'; c.stream.serviceTime = service; };
    const fast = run(windowsConfig, cfg(500)).end;
    const slow = run(windowsConfig, cfg(2000)).end;
    const winOf = (s: SimState, id: string) => s.win.wins.find((w) => w.recs.includes(id))?.start;
    expect(winOf(fast, 'E03')).toBe(0);
    expect(winOf(slow, 'E03')).toBeGreaterThan(0);
    // En event time la asignación no depende de la velocidad del consumidor.
    const et = (service: number) => run(windowsConfig, (c) => { c.stream.serviceTime = service; }).end;
    expect(winOf(et(500), 'E03')).toBe(winOf(et(2000), 'E03'));
  });

  it('tumbling: un evento en el límite exacto pertenece a la ventana siguiente', () => {
    const { end } = run(windowsConfig, (c) => { c.events = [ev(1, 1000, 10), ev(2, 3000, 20), ev(3, 5999, 30), ev(4, 6000, 40)]; });
    expect(end.win.wins.map((w) => [w.start, w.recs.join()])).toEqual([[0, 'E01'], [3000, 'E02,E03'], [6000, 'E04']]);
  });
  it('eventos simultáneos: se asignan en orden de llegada y el resultado es determinístico', () => {
    const mk = () => run(windowsConfig, (c) => { c.stream.partitions = 2; c.stream.consumers = 2; c.events = [ev(1, 1000, 10), ev(2, 1000, 20), ev(3, 1000, 30), ev(4, 4000, 40)]; });
    const a = mk();
    expect(a.end.win.wins[0]).toMatchObject({ count: 3, total: 60 });
    expect(JSON.stringify(mk().trace.ops)).toBe(JSON.stringify(a.trace.ops));
  });
  it('sliding: evento en el límite de desplazamiento entra exactamente a tamaño ÷ desplazamiento ventanas', () => {
    const { end } = run(windowsConfig, (c) => { c.windows.type = 'sliding'; c.events = [ev(1, 3000, 10)]; });
    expect(end.win.wins.filter((w) => w.recs.includes('E01')).map((w) => w.start)).toEqual([1500, 3000]);
  });
  it('watermark: fuera de orden antes del cierre se acepta; después del cierre es tardío', () => {
    const base = (c: SimConfig) => { c.windows.watermarkDelay = 1000; c.windows.latePolicy = 'drop'; };
    const ok = run(windowsConfig, (c) => { base(c); c.events = [ev(1, 1000, 10), ev(2, 3500, 20), ev(3, 3600, 30, 2900)]; }).end;
    expect(ok.win.fate.E03).toBe('assigned');
    const late = run(windowsConfig, (c) => { base(c); c.events = [ev(1, 1000, 10), ev(2, 4500, 20), ev(3, 5200, 30, 2900)]; }).end;
    expect(late.win.fate.E03).toBe('late_drop');
    expect(sumWins(late)).toBe(30);
  });
  it('allowed lateness: el límite es estricto (watermark < fin + tolerancia)', () => {
    const cfg = (lateness: number) => (c: SimConfig) => {
      c.windows.latePolicy = 'update'; c.windows.allowedLateness = lateness;
      c.events = [ev(1, 1000, 10), ev(2, 5000, 20), ev(3, 6000, 30, 2000)];
    };
    // Watermark = 5,0 s al llegar E03; su ventana [0, 3) acepta correcciones mientras watermark < 3 + tolerancia.
    expect(run(windowsConfig, cfg(2000)).end.win.fate.E03).toBe('late_drop');
    expect(run(windowsConfig, cfg(2500)).end.win.fate.E03).toBe('late_update');
  });
  it('política de corrección: el agregado emitido se actualiza y queda registrado', () => {
    const { end } = run(eventTimeConfig);
    const w1 = end.win.wins.find((w) => w.start === 0);
    expect(w1).toMatchObject({ total: 210000, updates: 1, status: 'closed' });
    expect(end.win.fate.E08).toBe('late_update');
  });
});

describe('ventanas de sesión', () => {
  const session = (events: ReturnType<typeof ev>[], more?: (c: SimConfig) => void) => run(windowsConfig, (c) => {
    c.windows.type = 'session'; c.windows.gap = 2000; c.events = events; more?.(c);
  });
  it('inactividad igual al gap mantiene la sesión; mayor al gap la parte', () => {
    expect(session([ev(1, 1000, 10), ev(2, 3000, 20)]).end.win.wins).toHaveLength(1);
    expect(session([ev(1, 1000, 10), ev(2, 3001, 20)]).end.win.wins).toHaveLength(2);
  });
  it('un evento fuera de orden que conecta dos sesiones abiertas las fusiona', () => {
    // E01 (t=1 s) y E02 (t=4,5 s) forman dos sesiones; E03 ocurrió en t=2,8 s y llega después: las conecta.
    const { trace, end } = session([ev(1, 1000, 10), ev(2, 4500, 20), ev(3, 4700, 30, 2800)], (c) => { c.windows.watermarkDelay = 3000; });
    expect(trace.ops.filter((o) => o.type === 'window_merge')).toHaveLength(1);
    expect(end.win.wins).toHaveLength(1);
    expect(end.win.wins[0]).toMatchObject({ start: 1000, end: 6500, count: 3, total: 60 });
    expect(end.win.merges).toBe(1);
  });
  it('si la primera sesión ya emitió, no se fusiona: el evento se trata como tardío según la política', () => {
    const { trace, end } = session([ev(1, 1000, 10), ev(2, 4500, 20), ev(3, 4700, 30, 2800)], (c) => { c.windows.watermarkDelay = 0; c.windows.latePolicy = 'drop'; });
    expect(trace.ops.some((o) => o.type === 'window_merge')).toBe(false);
    expect(end.win.wins.find((w) => w.recs.includes('E01'))?.status).toBe('closed');
    // E03 toca la sesión abierta de E02 (distancia 1,7 s ≤ gap): se asigna a ella sin reabrir la emitida.
    expect(end.win.wins.find((w) => w.recs.includes('E02'))?.recs).toContain('E03');
  });
  it('la fusión es reversible: retroceder restaura las dos sesiones', () => {
    const { trace } = session([ev(1, 1000, 10), ev(2, 4500, 20), ev(3, 4700, 30, 2800)], (c) => { c.windows.watermarkDelay = 3000; });
    const h = new History(trace);
    const merge = trace.ops.findIndex((o) => o.type === 'window_merge');
    expect(h.seek(merge).win.wins).toHaveLength(1);
    expect(h.seek(merge - 2).win.wins).toHaveLength(2);
    expect(h.seek(merge).win.wins).toHaveLength(1);
  });
});

describe('consumidores, particiones y rebalanceo', () => {
  it('más consumidores que particiones: los sobrantes quedan sin partición asignada', () => {
    const { end } = run(introConfig, (c) => { c.stream.consumers = 3; c.stream.partitions = 2; });
    expect(end.pipes.stream.assign).toEqual([0, 1]);
    expect(Object.values(end.pipes.stream.recs).some((r) => r.consumer === 2)).toBe(false);
  });
  it('caída de un consumidor: su partición se reasigna y el evento en curso se reprocesa desde el offset confirmado', () => {
    const { trace, end } = run(introConfig, rebalanceConfig);
    const reb = trace.ops.filter((o) => o.type === 'rebalance');
    expect(reb.map((o) => [o.t, o.data?.assign])).toEqual([[6850, [0, 0]], [9250, [0, 1]]]);
    const reads = trace.ops.filter((o) => o.type === 'dequeue' && o.rec === 'E04').map((o) => o.data?.consumer);
    expect(reads).toEqual([1, 0]);
    expect(end.pipes.stream.recs.E04.attempts).toBe(2);
    expect(end.pipes.stream.counters.deliveries).toBe(7);
    expect(end.pipes.stream.dash).toMatchObject({ count: 6, total: 400000 });
    expect(end.pipes.stream.generation).toBe(2);
  });
  it('el consumer lag (escrito − confirmado) vuelve a cero cuando todo se confirma', () => {
    const { trace, end } = run(introConfig, rebalanceConfig);
    const h = new History(trace);
    const mid = h.seek(indexAtTime(trace, 6800));
    expect(computeMetrics(mid, trace, 'stream').consumerLag).toBe(1);
    expect(computeMetrics(end, trace, 'stream').consumerLag).toBe(0);
  });
  it('cesión cooperativa: dos consumidores nunca procesan a la vez registros de la misma partición', () => {
    const { trace } = run(pressureConfig, (c) => {
      c.stream.consumers = 3; c.stream.partitions = 3;
      c.incidents = [{ type: 'consumer_restart', consumer: 1, at: 13000, duration: 2500 }, { type: 'consumer_restart', consumer: 2, at: 16000, duration: 1500 }];
    });
    const h = new History(trace);
    for (let i = 0; i < trace.ops.length; i++) {
      const P = h.seek(i).pipes.stream;
      const busy = P.consumers.filter((c) => c.rec).map((c) => P.recs[c.rec as string].partition);
      expect(new Set(busy).size).toBe(busy.length);
    }
    const end = h.seek(trace.ops.length - 1);
    expect(end.pipes.stream.n.PUBLISHED).toBe(trace.events.length);
    expect(end.pipes.stream.assign).toEqual([0, 1, 2]);
  });
  it('un solo consumidor no genera rebalanceos (no hay a quién reasignar)', () => {
    const { trace } = run(introConfig, (c) => { c.incidents = [{ type: 'outage', at: 4450, duration: 2000 }]; });
    expect(trace.ops.some((o) => o.type === 'rebalance')).toBe(false);
  });
  it('el orden por partición se conserva tras un rebalanceo', () => {
    const { trace } = run(pressureConfig, (c) => {
      c.stream.consumers = 2; c.stream.partitions = 2;
      c.incidents = [{ type: 'consumer_restart', consumer: 0, at: 9000, duration: 4000 }];
    });
    const pubs: Record<number, number[]> = { 0: [], 1: [] };
    for (const o of trace.ops) if (o.lane === 'stream' && o.type === 'ack' && o.data?.partition !== undefined) pubs[o.data.partition].push(o.data.offset as number);
    for (const list of Object.values(pubs)) expect(list).toEqual([...list].sort((a, b) => a - b));
  });
});

describe('semánticas: entrega, procesamiento y efecto en el destino', () => {
  const fault = (mutate?: (c: SimConfig) => void) => run(introConfig, (c) => { c.incidents = [{ type: 'outage', at: 4450, duration: 2000 }]; mutate?.(c); });
  const facts = (r: ReturnType<typeof fault>) => {
    const m = computeMetrics(r.end, r.trace, 'stream');
    return { deliveries: m.deliveries, completed: m.completed, rows: m.publishedRows, dup: m.dupWrites, lost: m.lost, total: r.end.pipes.stream.dash.total };
  };
  it('at-least-once sin idempotencia: 7 entregas, 6 procesados, 7 filas (efecto duplicado)', () => {
    expect(facts(fault())).toEqual({ deliveries: 7, completed: 6, rows: 7, dup: 1, lost: 0, total: 475000 });
  });
  it('at-least-once con destino idempotente: 7 entregas, 6 filas (el reintento no altera el efecto)', () => {
    const r = fault((c) => { c.sinkIdempotent = true; });
    expect(facts(r)).toEqual({ deliveries: 7, completed: 6, rows: 6, dup: 0, lost: 0, total: 400000 });
    expect(r.end.pipes.stream.sink.dedupedWrites).toBe(1);
  });
  it('exactly-once: 7 entregas y un único efecto; lo no confirmado nunca fue visible', () => {
    const r = fault((c) => { c.stream.delivery = 'exactly-once'; });
    expect(facts(r)).toEqual({ deliveries: 7, completed: 6, rows: 6, dup: 0, lost: 0, total: 400000 });
    const h = new History(r.trace);
    const justAfterCrash = h.seek(indexAtTime(r.trace, 4460));
    expect(justAfterCrash.pipes.stream.sink.count).toBe(2);
  });
  it('at-most-once: 6 entregas, 5 procesados; lo perdido queda contabilizado', () => {
    const r = run(introConfig, (c) => { c.stream.delivery = 'at-most-once'; c.incidents = [{ type: 'outage', at: 4250, duration: 2000 }]; });
    expect(facts(r)).toEqual({ deliveries: 6, completed: 5, rows: 5, dup: 0, lost: 1, total: 325000 });
  });
  it('el checkpoint solo avanza con el commit: tras el fallo, estado y offset retroceden juntos', () => {
    const r = fault();
    const h = new History(r.trace);
    const s = h.seek(indexAtTime(r.trace, 4460)).pipes.stream;
    expect(s.parts[0].committed).toBe(2);
    expect(s.parts[0].pos).toBe(2);
    expect(s.agg).toEqual({ count: 2, total: 150000 });
    expect(s.seen.E03).toBeUndefined();
  });
  it('las explicaciones de las nuevas operaciones existen y citan sus condiciones', () => {
    const { trace } = run(introConfig, rebalanceConfig);
    const h = new History(trace);
    const i = trace.ops.findIndex((o) => o.type === 'rebalance');
    const ex = explain(trace.ops[i], h.seek(i), trace);
    expect(ex.what).toContain('P1 → C0');
    expect(ex.why).toContain('último offset confirmado');
  });
});

describe('hallazgos de la revisión independiente (regresión)', () => {
  it('DE-01: carga sostenida informa media y máxima, y avisa cuando ordenan distinto', () => {
    const { trace, end } = run(loadConfig);
    const text = readOutcome(end, trace, ['batch', 'stream']).findings.join(' ');
    expect(text).toMatch(/Menor latencia media: Streaming/);
    expect(text).toMatch(/La latencia máxima ordena distinto: la menor es la de Batch/);
  });
  it('DE-01: con eventos antiguos sin publicar la latencia es provisional y no se declara ganador', () => {
    const trace = runSimulation(loadConfig());
    const r = readOutcome(new History(trace).seek(indexAtTime(trace, 9000)), trace, ['batch', 'stream']);
    expect(r.lowestLatency).toBeNull();
    expect(r.findings[0]).toMatch(/^Latencia provisional/);
  });
  it('DE-02: sin saturación no se atribuye mayor throughput a quien termina antes', () => {
    const { trace, end } = run(introConfig);
    const text = readOutcome(end, trace, ['batch', 'stream']).findings.join(' ');
    expect(text).not.toContain('mayor throughput efectivo');
    expect(text).toContain('el throughput lo fija la fuente');
  });
  it('DE-02: si no completaron lo mismo, el throughput no se compara', () => {
    const { trace, end } = run(pressureConfig, (c) => { c.stream.bufferCapacity = 4; c.stream.overflow = 'drop'; });
    const text = readOutcome(end, trace, ['batch', 'stream']).findings.join(' ');
    expect(text).toContain('no completaron lo mismo');
    expect(text).not.toContain('mayor throughput efectivo');
  });
  it('DE-07: espera + proceso suma la latencia media en cualquier instante', () => {
    const trace = runSimulation(loadConfig());
    const h = new History(trace);
    for (const t of [3000, 6000, 9000, 14000]) {
      const st = h.seek(indexAtTime(trace, t));
      for (const a of ['batch', 'stream'] as Arch[]) {
        const m = computeMetrics(st, trace, a);
        if (m.latencyAvg === null) continue;
        expect((m.pubWaitAvg as number) + (m.pubProcAvg as number)).toBeCloseTo(m.latencyAvg, 6);
      }
    }
  });
  it('DE-03: entrada ordenada con varias particiones no fabrica eventos tardíos', () => {
    const { end } = run(eventTimeConfig, (c) => {
      c.events = Array.from({ length: 40 }, (_, i) => ev(i + 1, 500 + i * 250, 10000));
      c.stream.consumers = 2; c.stream.partitions = 3; c.duration = 30000;
    });
    expect(end.win.dropped).toEqual([]);
    expect(sumWins(end)).toBe(400000);
  });
  it('DS-01: la reentrega de un evento retirado restituye su aporte a la ventana', () => {
    for (const delivery of ['at-least-once', 'exactly-once'] as const) {
      const { end } = run(windowsConfig, (c) => {
        c.stream.consumers = 2; c.stream.partitions = 2; c.stream.rebalanceDelay = 5000; c.stream.delivery = delivery;
        c.sinkIdempotent = true;
        c.incidents = [{ type: 'consumer_restart', consumer: 1, at: 2350, duration: 3000 }];
      });
      expect(end.win.dropped).toEqual([]);
      expect(sumWins(end)).toBe(end.pipes.stream.dash.total);
    }
  });
  it('DS-02: at-most-once no duplica la escritura cuando se pierde la confirmación', () => {
    const { end } = run(introConfig, (c) => { c.stream.delivery = 'at-most-once'; c.incidents = [{ type: 'publish_retry', at: 900 }]; });
    expect(end.pipes.stream.sink.dupWrites).toBe(0);
  });
  it('DS-03: un incidente corto no termina uno más largo del mismo recurso', () => {
    const sink = run(introConfig, (c) => { c.incidents = [{ type: 'sink_down', at: 1100, duration: 6000 }, { type: 'sink_down', at: 1200, duration: 500 }]; });
    const up = sink.trace.ops.filter((o) => o.type === 'sink_up' && o.lane === 'stream').map((o) => o.t);
    expect(up).toEqual([7100]);
    const out = run(introConfig, (c) => { c.incidents = [{ type: 'outage', at: 1100, duration: 6000 }, { type: 'consumer_restart', at: 1500, duration: 800 }]; });
    const published = out.trace.ops.filter((o) => o.lane === 'stream' && o.type === 'publish' && o.t > 1100 && o.t < 7100);
    expect(published).toEqual([]);
  });
  it('DS-04 y DS-06: la conservación se mantiene en cada operación con pérdida y contrapresión', () => {
    const { trace } = run(pressureConfig, (c) => { c.stream.bufferCapacity = 1; c.incidents = [{ type: 'loss', at: 4250 }]; });
    const h = new History(trace);
    for (let i = 0; i < trace.ops.length; i++) {
      const st = h.seek(i);
      const P = st.pipes.stream;
      const sum = Object.values(P.n).reduce((a, b) => a + b, 0);
      const generated = trace.events.filter((e) => e.arrival <= st.now).length;
      expect(sum).toBeLessThanOrEqual(trace.events.length);
      expect(P.held.every((id) => P.recs[id].status === 'GENERATED')).toBe(true);
      expect(P.n.PUBLISHED + P.n.REJECTED + P.n.FAILED + P.n.BUFFERED + P.n.QUEUED + P.held.length
        + P.n.PROCESSING + P.n.VALIDATED + P.n.TRANSFORMED + P.n.PROCESSED + P.n.RETRYING + P.n.INGESTED).toBeLessThanOrEqual(generated);
    }
  });
});

describe('hallazgos de QA adversarial (regresión)', () => {
  it('QA-11: una configuración no simulable se rechaza con un mensaje claro en lugar de colgarse', () => {
    const broken: ((c: SimConfig) => void)[] = [
      (c) => { c.batch.interval = 0; },
      (c) => { c.duration = Infinity; },
      (c) => { c.stream.consumers = 0; },
      (c) => { c.stream.partitions = 0; },
      (c) => { c.incidents = [{ type: 'capacity', at: 1000, factor: NaN }]; },
      (c) => { c.incidents = [{ type: 'consumer_restart', at: 1000, consumer: 0.5 }]; },
      (c) => { c.windows.enabled = true; c.windows.type = 'sliding'; c.windows.slide = 0; },
    ];
    for (const mutate of broken) {
      const c = introConfig();
      mutate(c);
      expect(() => runSimulation(c)).toThrow(/Configuración no simulable/);
    }
    for (const f of [introConfig, microConfig, loadConfig, pressureConfig, windowsConfig, eventTimeConfig]) expect(() => assertConfig(f())).not.toThrow();
  });
  it('QA-05: un duplicado inyectado antes de la primera llegada no crea una copia sin original', () => {
    const { trace } = run(introConfig, (c) => { c.incidents = [{ type: 'duplicate', at: 1 }]; });
    expect(trace.events.length).toBe(6);
  });
});
