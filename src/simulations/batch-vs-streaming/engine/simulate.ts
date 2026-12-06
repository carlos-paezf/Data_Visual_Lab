import { Kernel } from '../../../shared/simulation/kernel';
import { Prio } from './prio';
import { buildEvents } from './events/generator';
import { incidentInfo } from './incidents/catalog';
import { batchStrategy } from './processors/batch';
import type { Ctx, Strategy } from './processors/context';
import { streamStrategy } from './processors/stream';
import { applyOp, createState } from './state';
import type { Arch, Op, PipeState, Sample, SimConfig, SimEvent, Trace } from './types';
import { windowStrategy } from './windows/windows';

export const pendingOf = (P: PipeState) => P.n.GENERATED + P.n.INGESTED + P.n.BUFFERED + P.n.QUEUED;
/** Consumer lag: mensajes escritos en el log − offset confirmado. Única definición para tabla, diagrama, detalle y código. */
export const consumerLagOf = (P: PipeState) => P.parts.reduce((a, x) => a + x.log.length - x.committed, 0);
export const backlogOf = (P: PipeState) => P.n.BUFFERED + P.n.QUEUED + P.held.length;
export const inProcOf = (P: PipeState) => P.n.PROCESSING + P.n.VALIDATED + P.n.TRANSFORMED + P.n.PROCESSED + P.n.RETRYING;

function sample(P: PipeState, t: number): Sample {
  return {
    t, pending: pendingOf(P), backlog: backlogOf(P), inProc: inProcOf(P),
    completed: P.n.PUBLISHED, value: P.dash.total, rejected: P.n.REJECTED,
    held: P.held.length, buffer: P.n.BUFFERED + P.n.QUEUED,
  };
}

/**
 * Ejecuta la simulación completa y devuelve su traza: la lista ordenada de
 * operaciones. Es una función pura de la configuración: misma entrada, misma traza.
 * La reproducción (play, pausa, velocidad, retroceso) solo recorre esta traza.
 */
/** Rechaza configuraciones que no pueden simularse (evita bucles sin fin y estados inválidos). */
export function assertConfig(c: SimConfig): void {
  const bad: string[] = [];
  const pos = (v: number, name: string, min = 1) => { if (!Number.isFinite(v) || v < min) bad.push(`${name} = ${v}`); };
  const int = (v: number, name: string) => { if (!Number.isInteger(v) || v < 1) bad.push(`${name} = ${v}`); };
  pos(c.duration, 'duration');
  if (c.duration > 3_600_000) bad.push(`duration = ${c.duration}`);
  pos(c.batch.interval, 'batch.interval', 100);
  if (c.micro.enabled) pos(c.micro.interval, 'micro.interval', 100);
  pos(c.stream.serviceTime, 'stream.serviceTime');
  int(c.stream.consumers, 'stream.consumers');
  int(c.stream.partitions, 'stream.partitions');
  for (const s of c.gen?.segments ?? []) { if (!Number.isFinite(s.rate) || s.rate < 0 || s.rate > 1000) bad.push(`gen.rate = ${s.rate}`); pos(s.to, 'gen.to'); }
  if (c.windows.enabled) {
    pos(c.windows.size, 'windows.size', 100);
    if (c.windows.type === 'sliding') pos(c.windows.slide, 'windows.slide', 100);
    if (c.windows.type === 'session') pos(c.windows.gap, 'windows.gap', 100);
  }
  for (const inc of c.incidents) {
    if (!Number.isFinite(inc.at) || inc.at < 0) bad.push(`incident.at = ${inc.at}`);
    if (inc.factor !== undefined && (!Number.isFinite(inc.factor) || inc.factor <= 0)) bad.push(`incident.factor = ${inc.factor}`);
    if (inc.consumer !== undefined && (!Number.isInteger(inc.consumer) || inc.consumer < 0)) bad.push(`incident.consumer = ${inc.consumer}`);
  }
  if (bad.length) throw new Error(`Configuración no simulable: ${bad.join(', ')}`);
}

export function runSimulation(config: SimConfig): Trace {
  assertConfig(config);
  const events = buildEvents(config);
  const byId: Record<string, SimEvent> = Object.fromEntries(events.map((e) => [e.id, e]));
  const k = new Kernel();
  const state = createState(config);
  const ops: Op[] = [];
  const opsByRec: Record<string, number[]> = {};
  const series: Record<Arch, Sample[]> = { batch: [], micro: [], stream: [] };

  const emit: Ctx['emit'] = (partial) => {
    const op: Op = { ...partial, i: ops.length, t: k.now };
    ops.push(op);
    applyOp(state, op, byId, config.dedup);
    for (const id of op.recs ?? (op.rec ? [op.rec] : [])) (opsByRec[id] ??= []).push(op.i);
    if (op.lane !== 'source' && op.lane !== 'win') {
      const s = series[op.lane];
      const point = sample(state.pipes[op.lane], op.t);
      if (s.length && s[s.length - 1].t === op.t) s[s.length - 1] = point;
      else s.push(point);
    }
    return op;
  };

  const ctx: Ctx = { k, cfg: config, byId, state, emit };
  const batch = batchStrategy(ctx, 'batch', config.batch);
  const micro = config.micro.enabled ? batchStrategy(ctx, 'micro', config.micro) : null;
  // Las ventanas son un operador del pipeline de Streaming: reciben los eventos en su punto de agregación.
  if (config.windows.enabled) ctx.win = windowStrategy(ctx, config.windows);
  const stream = streamStrategy(ctx, config.stream);
  const pipes: [Arch, Strategy][] = [['batch', batch], ...(micro ? [['micro', micro] as [Arch, Strategy]] : []), ['stream', stream]];

  // La fuente entrega copias lógicas del mismo evento a todas las arquitecturas.
  for (const e of events) {
    k.at(e.arrival, Prio.GENERATE, () => {
      emit({ lane: 'source', type: 'generate', rec: e.id, line: 'source', note: `${e.id} · ${e.value === null ? 'sin amount' : e.value}` });
    });
    k.at(e.arrival, Prio.ARRIVE, () => {
      for (const [, s] of pipes) s.arrive(e);
    });
  }

  /** Causas activas por recurso: incidentes solapados no se cancelan entre sí. */
  const active = { outage: 0, sink: 0, restart: [] as number[] };
  for (const inc of config.incidents) {
    const info = incidentInfo(inc.type);
    // Un cambio de capacidad con factor explícito es permanente hasta el siguiente cambio (permite perfiles escalonados).
    const dur = inc.duration ?? (inc.type === 'capacity' && inc.factor !== undefined ? 0 : info.duration ?? 0);
    const each = (type: Op['type'], note: string, data?: Op['data']) => {
      for (const [lane] of pipes) emit({ lane, type, line: 'incident', note, data });
    };
    const target = Math.min(Math.max(0, inc.consumer ?? 0), config.stream.consumers - 1);
    k.at(inc.at, Prio.CONTROL, () => {
      emit({ lane: 'source', type: 'incident', line: 'incident', note: info.label, data: { incident: inc.type } });
      switch (inc.type) {
        case 'outage': active.outage++; for (const [, s] of pipes) s.crash(); break;
        case 'consumer_restart': active.restart[target] = (active.restart[target] ?? 0) + 1; stream.crashConsumer(target); break;
        case 'sink_down': if (active.sink++ === 0) each('sink_down', 'destino no disponible'); break;
        case 'capacity': {
          const f = inc.factor ?? 3;
          each('capacity', f > 1 ? `capacidad reducida: servicio ${f}× más lento` : 'capacidad nominal restablecida', { factor: f });
          break;
        }
        case 'publish_retry':
          for (const [, s] of pipes) s.arm('lostAck');
          each('arm', 'la próxima confirmación de escritura se perderá', { armed: 'lostAck' });
          break;
        case 'loss':
          for (const [, s] of pipes) s.arm('loss');
          each('arm', 'la próxima entrega desde el origen fallará', { armed: 'loss' });
          break;
        default: break;
      }
    });
    if (dur > 0) {
      k.at(inc.at + dur, Prio.CONTROL, () => {
        switch (inc.type) {
          // Un recurso se recupera cuando termina el último incidente que lo mantiene caído.
          case 'outage':
            if (--active.outage > 0) break;
            for (const [, s] of pipes) s.recover();
            active.restart.forEach((n, c) => { if (n > 0) stream.crashConsumer(c); });
            break;
          case 'consumer_restart':
            if (--active.restart[target] > 0 || active.outage > 0) break;
            stream.recoverConsumer(target);
            break;
          case 'sink_down': if (--active.sink === 0) each('sink_up', 'destino disponible de nuevo'); break;
          case 'capacity': each('capacity', 'capacidad restablecida', { factor: 1 }); break;
          default: break;
        }
      });
    }
  }

  k.run(config.duration);
  return { config, events, byId, ops, opsByRec, series, endTime: config.duration };
}
