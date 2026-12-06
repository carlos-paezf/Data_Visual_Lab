import type {
  Arch, Comp, Op, PipeState, Rec, SimConfig, SimEvent, SimState, Status, WinState,
} from './types';
import { STATUSES } from './types';
import type { Rule } from './processors/rules';

/** Transiciones válidas del ciclo de vida de un registro. */
const TRANSITIONS: Record<Status, Status[]> = {
  GENERATED: ['INGESTED', 'QUEUED', 'RETRYING', 'FAILED'],
  INGESTED: ['BUFFERED'],
  BUFFERED: ['PROCESSING'],
  QUEUED: ['PROCESSING'],
  PROCESSING: ['VALIDATED', 'REJECTED', 'BUFFERED', 'QUEUED', 'FAILED'],
  VALIDATED: ['TRANSFORMED', 'BUFFERED', 'QUEUED', 'FAILED'],
  TRANSFORMED: ['PROCESSED', 'BUFFERED', 'QUEUED', 'FAILED'],
  PROCESSED: ['PUBLISHED', 'RETRYING', 'PROCESSED', 'BUFFERED', 'QUEUED', 'FAILED'],
  RETRYING: ['INGESTED', 'QUEUED', 'PROCESSED', 'BUFFERED', 'FAILED', 'RETRYING', 'GENERATED'],
  PUBLISHED: [],
  REJECTED: [],
  FAILED: [],
};

/** Batch y microbatch acumulan en staging (BUFFERED); streaming encola en el broker (QUEUED). */
export function isValidTransition(arch: Arch, from: Status, to: Status): boolean {
  if (!TRANSITIONS[from].includes(to)) return false;
  if (arch === 'stream') return to !== 'INGESTED' && to !== 'BUFFERED';
  return to !== 'QUEUED';
}

function createPipe(arch: Arch, cfg: SimConfig): PipeState {
  const n = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<Status, number>;
  const interval = arch === 'micro' ? cfg.micro.interval : cfg.batch.interval;
  const eo = arch === 'stream' && cfg.stream.delivery === 'exactly-once';
  return {
    arch, recs: {}, ids: [], n,
    agg: { count: 0, total: 0 },
    sink: { count: 0, total: 0, keys: {}, dupWrites: 0, dedupedWrites: 0, staged: {}, idempotent: cfg.sinkIdempotent || eo },
    dash: { count: 0, total: 0, updatedAt: null, updates: 0 },
    seen: {},
    ckpt: { count: 0, total: 0, at: null, n: 0 },
    sched: { interval, nextRun: interval, runs: 0, current: null, pending: false },
    batches: [],
    parts: arch === 'stream' ? Array.from({ length: cfg.stream.partitions }, () => ({ log: [], committed: 0, pos: 0 })) : [],
    consumers: arch === 'stream' ? Array.from({ length: cfg.stream.consumers }, () => ({ status: 'idle' as const, rec: null })) : [],
    assign: arch === 'stream' ? Array.from({ length: cfg.stream.partitions }, (_, i) => i % Math.max(1, cfg.stream.consumers)) : [],
    generation: 0,
    procDown: false, sinkDown: false, capFactor: 1, backpressure: false, held: [],
    counters: { duplicates: 0, retries: 0, lost: 0, redelivered: 0, procTime: 0, procDone: 0, deliveries: 0, admitted: 0 },
  };
}

export function createState(cfg: SimConfig): SimState {
  const win: WinState = { wins: [], watermark: 0, fate: {}, side: [], dropped: [], at: {}, merges: 0 };
  return {
    now: 0, generated: [],
    pipes: { batch: createPipe('batch', cfg), micro: createPipe('micro', cfg), stream: createPipe('stream', cfg) },
    win, last: {}, incidents: [],
  };
}

function ensure(P: PipeState, id: string, i: number): Rec {
  let r = P.recs[id];
  if (!r) {
    r = {
      id, status: 'GENERATED', comp: 'source', prevComp: null, enteredAt: i, ingestedAt: null,
      procStart: null, procEnd: null, publishedAt: null, batch: null, partition: null, offset: null,
      consumer: null, attempts: 0, rules: [], reason: null, aggregated: false, seenOwner: false,
    };
    P.recs[id] = r;
    P.ids.push(id);
    P.n.GENERATED++;
  }
  return r;
}

function move(P: PipeState, r: Rec, status: Status, comp: Comp, i: number): void {
  if (r.status !== status) {
    if (!isValidTransition(P.arch, r.status, status)) {
      throw new Error(`Transición inválida en ${P.arch}: ${r.id} ${r.status} → ${status}`);
    }
    P.n[r.status]--;
    P.n[status]++;
    r.status = status;
  }
  if (r.comp !== comp) {
    r.prevComp = r.comp;
    r.comp = comp;
    r.enteredAt = i;
  }
}

function sinkWrite(P: PipeState, txId: string, value: number): void {
  const k = P.sink.keys[txId] ?? 0;
  if (k > 0 && P.sink.idempotent) { P.sink.dedupedWrites++; return; }
  if (k > 0) P.sink.dupWrites++;
  P.sink.keys[txId] = k + 1;
  P.sink.count++;
  P.sink.total += value;
}

/** Deshace el efecto no confirmado de un registro en el estado de trabajo del procesador. */
function rollback(P: PipeState, r: Rec, ev: SimEvent): void {
  if (r.aggregated) {
    P.agg.count--;
    P.agg.total -= ev.value ?? 0;
    r.aggregated = false;
  }
  if (r.seenOwner) {
    delete P.seen[ev.txId];
    r.seenOwner = false;
  }
  delete P.sink.staged[r.id];
}

function rulesUpTo(failed: Rule | undefined, dedup: boolean): Rec['rules'] {
  const order: Rule[] = dedup || failed === 'duplicate' ? ['structure', 'domain', 'duplicate'] : ['structure', 'domain'];
  const out: Rec['rules'] = [];
  for (const rule of order) {
    out.push({ rule, ok: rule !== failed });
    if (rule === failed) break;
  }
  return out;
}

function freeConsumer(P: PipeState, r: Rec): void {
  if (r.consumer !== null && P.consumers[r.consumer]?.rec === r.id) {
    P.consumers[r.consumer] = { status: 'idle', rec: null };
  }
}

function applyWin(W: WinState, op: Op): void {
  const d = op.data ?? {};
  const w = d.window ? W.wins.find((x) => x.id === d.window) : undefined;
  switch (op.type) {
    case 'window_open':
      W.wins.push({
        id: d.window as string, start: d.start as number, end: d.end as number, recs: [],
        count: 0, total: 0, status: 'open', emittedAt: null, emittedTotal: null, updates: 0,
      });
      break;
    case 'window_assign':
    case 'window_update':
      if (w && op.rec) {
        W.at[op.rec] ??= op.t;
        w.recs.push(op.rec);
        w.count++;
        w.total += d.value ?? 0;
        if (d.start !== undefined) w.start = d.start;
        if (d.end !== undefined) w.end = d.end;
        if (op.type === 'window_update') { w.updates++; w.emittedTotal = w.total; W.fate[op.rec] = 'late_update'; }
        else if (!W.fate[op.rec]) W.fate[op.rec] = 'assigned';
      }
      break;
    case 'watermark': W.watermark = d.watermark as number; break;
    case 'window_emit':
      if (w) { w.status = 'closed'; w.emittedAt = op.t; w.emittedTotal = w.total; }
      break;
    case 'late_drop': if (op.data?.partial) break; if (op.rec) { W.dropped.push(op.rec); W.fate[op.rec] = 'late_drop'; W.at[op.rec] ??= op.t; } break;
    case 'late_side': if (op.data?.partial) break; if (op.rec) { W.side.push(op.rec); W.fate[op.rec] = 'late_side'; W.at[op.rec] ??= op.t; } break;
    case 'window_merge': {
      const from = W.wins.find((x) => x.id === d.from);
      if (w && from) {
        w.recs.push(...from.recs);
        w.count += from.count;
        w.total += from.total;
        w.start = d.start as number;
        w.end = d.end as number;
        W.wins.splice(W.wins.indexOf(from), 1);
        W.merges++;
      }
      break;
    }
    case 'window_retract':
      if (op.rec) {
        for (const x of W.wins) {
          const at = x.recs.indexOf(op.rec);
          if (at < 0) continue;
          x.recs.splice(at, 1);
          x.count--;
          x.total -= d.value ?? 0;
          if (x.status === 'closed') { x.updates++; x.emittedTotal = x.total; }
        }
        W.dropped = W.dropped.filter((id) => id !== op.rec);
        W.side = W.side.filter((id) => id !== op.rec);
        delete W.fate[op.rec];
        delete W.at[op.rec];
      }
      break;
    case 'reject': if (op.rec) W.fate[op.rec] = 'invalid'; break;
    default: break;
  }
}

/**
 * Única función que muta el estado. La usa el motor al planificar (decisiones)
 * y el historial al reproducir: por construcción ambos ven exactamente lo mismo.
 */
export function applyOp(s: SimState, op: Op, byId: Record<string, SimEvent>, dedup: boolean): void {
  s.now = op.t;
  s.last[op.lane] = op;
  if (op.lane === 'source') {
    if (op.type === 'generate' && op.rec) s.generated.push(op.rec);
    if (op.type === 'incident') s.incidents.push(op);
    return;
  }
  if (op.lane === 'win') { applyWin(s.win, op); return; }

  const P = s.pipes[op.lane];
  const d = op.data ?? {};
  const i = op.i;
  const t = op.t;
  const targets = op.recs ?? (op.rec ? [op.rec] : []);

  switch (op.type) {
    case 'ingest': {
      const r = ensure(P, op.rec as string, i);
      move(P, r, 'INGESTED', 'ingest', i);
      r.ingestedAt = t;
      P.counters.admitted++;
      break;
    }
    case 'append': move(P, P.recs[op.rec as string], 'BUFFERED', 'buffer', i); break;
    case 'retry':
      P.counters.retries++;
      if (d.reason === 'ingest' || d.reason === 'produce') {
        move(P, ensure(P, op.rec as string, i), 'RETRYING', 'ingest', i);
      } else if (d.reason === 'sink' || d.reason === 'ack') {
        for (const id of targets) move(P, P.recs[id], 'RETRYING', P.recs[id].comp, i);
      }
      break;
    case 'trigger':
      P.sched.current = op.batch as string;
      P.sched.runs++;
      P.sched.pending = false;
      P.sched.nextRun = (Math.floor(t / P.sched.interval) + 1) * P.sched.interval;
      P.batches.push({ id: op.batch as string, recs: targets, triggeredAt: t, finishedAt: null, status: 'running', count: 0, total: 0 });
      for (const id of targets) P.recs[id].batch = op.batch as string;
      break;
    case 'trigger_skip':
      P.sched.nextRun = (Math.floor(t / P.sched.interval) + 1) * P.sched.interval;
      P.sched.pending = d.reason === 'busy' || d.reason === 'down';
      break;
    case 'read_batch':
      for (const id of targets) {
        const r = P.recs[id];
        move(P, r, 'PROCESSING', 'read', i);
        r.procStart = t;
        r.attempts++;
        r.rules = [];
        P.counters.deliveries++;
      }
      break;
    case 'enqueue': {
      const r = ensure(P, op.rec as string, i);
      move(P, r, 'QUEUED', 'buffer', i);
      r.partition = d.partition as number;
      r.offset = d.offset as number;
      if (r.ingestedAt === null) { r.ingestedAt = t; P.counters.admitted++; }
      // Un evento retenido por contrapresión deja de estarlo en el mismo paso en que entra al log.
      if (P.held[0] === r.id) { P.held.shift(); P.backpressure = P.held.length > 0; }
      P.parts[r.partition].log.push(r.id);
      break;
    }
    case 'dequeue': {
      const r = P.recs[op.rec as string];
      move(P, r, 'PROCESSING', 'read', i);
      r.procStart = t;
      r.attempts++;
      r.rules = [];
      r.consumer = d.consumer as number;
      P.counters.deliveries++;
      P.parts[r.partition as number].pos = (r.offset as number) + 1;
      P.consumers[r.consumer] = { status: 'busy', rec: r.id };
      break;
    }
    case 'validate': {
      const r = P.recs[op.rec as string];
      move(P, r, 'VALIDATED', 'validate', i);
      r.rules = rulesUpTo(undefined, dedup);
      if (d.newKey) { P.seen[byId[r.id].txId] = true; r.seenOwner = true; }
      break;
    }
    case 'reject':
    case 'dedup': {
      const r = P.recs[op.rec as string];
      move(P, r, 'REJECTED', 'dlq', i);
      r.rules = rulesUpTo(d.rule, dedup);
      r.reason = d.reason ?? null;
      r.procEnd = t;
      if (op.type === 'dedup') P.counters.duplicates++;
      freeConsumer(P, r);
      break;
    }
    case 'transform': move(P, P.recs[op.rec as string], 'TRANSFORMED', 'transform', i); break;
    case 'aggregate': {
      const r = P.recs[op.rec as string];
      move(P, r, 'PROCESSED', 'aggregate', i);
      P.agg.count++;
      P.agg.total += byId[r.id].value ?? 0;
      r.aggregated = true;
      break;
    }
    case 'persist':
      for (const id of targets) {
        const r = P.recs[id];
        move(P, r, 'PROCESSED', 'sink', i);
        if (d.staged) P.sink.staged[id] = true;
        else sinkWrite(P, byId[id].txId, byId[id].value ?? 0);
      }
      break;
    case 'publish': {
      for (const id of targets) {
        const r = P.recs[id];
        if (P.sink.staged[id]) { delete P.sink.staged[id]; sinkWrite(P, byId[id].txId, byId[id].value ?? 0); }
        move(P, r, 'PUBLISHED', 'sink', i);
        r.publishedAt = t;
        r.procEnd = t;
        r.seenOwner = false;
        r.aggregated = false;
        P.counters.procTime += t - (r.procStart ?? t);
        P.counters.procDone++;
        freeConsumer(P, r);
      }
      P.dash = { count: P.sink.count, total: P.sink.total, updatedAt: t, updates: P.dash.updates + 1 };
      if (op.batch) {
        const b = P.batches.find((x) => x.id === op.batch);
        if (b) { b.status = 'done'; b.finishedAt = t; b.count = P.agg.count; b.total = P.agg.total; }
        P.agg = { count: 0, total: 0 };
        P.sched.current = null;
        P.ckpt = { count: P.sink.count, total: P.sink.total, at: t, n: P.ckpt.n + 1 };
      }
      break;
    }
    case 'ack':
      if (d.partition !== undefined) P.parts[d.partition].committed = d.offset as number;
      if (!d.early) P.ckpt = { count: P.agg.count, total: P.agg.total, at: t, n: P.ckpt.n + 1 };
      break;
    case 'crash':
      if (P.arch === 'stream') {
        const c = d.consumer as number;
        P.consumers[c] = { status: 'down', rec: null };
        const r = op.rec ? P.recs[op.rec] : undefined;
        if (r) {
          const ev = byId[r.id];
          if (d.fate === 'kept') {
            r.aggregated = false; r.seenOwner = false;
            move(P, r, 'PUBLISHED', 'sink', i);
            r.publishedAt = t; r.procEnd = t;
            // La fila ya estaba en el destino: el indicador la refleja aunque el consumidor haya caído.
            P.counters.procTime += t - (r.procStart ?? t);
            P.counters.procDone++;
            P.dash = { count: P.sink.count, total: P.sink.total, updatedAt: t, updates: P.dash.updates + 1 };
          } else {
            rollback(P, r, ev);
            if (d.fate === 'lost') {
              move(P, r, 'FAILED', 'lost', i);
              r.reason = d.reason ?? null;
              P.counters.lost++;
            } else {
              move(P, r, 'QUEUED', 'buffer', i);
              P.parts[r.partition as number].pos = P.parts[r.partition as number].committed;
              P.counters.redelivered++;
            }
          }
        }
      } else {
        P.procDown = true;
        if (op.batch) {
          const b = P.batches.find((x) => x.id === op.batch);
          if (b) { b.status = 'aborted'; b.finishedAt = t; }
          for (const id of targets) {
            const r = P.recs[id];
            rollback(P, r, byId[id]);
            move(P, r, 'BUFFERED', 'buffer', i);
            P.counters.redelivered++;
          }
          P.agg = { count: 0, total: 0 };
          P.sched.current = null;
          P.sched.pending = true;
        }
      }
      break;
    case 'recover':
      if (P.arch === 'stream') P.consumers[d.consumer as number] = { status: 'idle', rec: null };
      else P.procDown = false;
      break;
    case 'rebalance':
      P.assign = d.assign as number[];
      P.generation++;
      break;
    case 'sink_down': P.sinkDown = true; break;
    case 'sink_up': P.sinkDown = false; break;
    case 'capacity': P.capFactor = d.factor as number; break;
    case 'drop': {
      const r = ensure(P, op.rec as string, i);
      move(P, r, 'FAILED', 'lost', i);
      r.reason = d.reason ?? null;
      P.counters.lost++;
      break;
    }
    case 'backpressure': {
      const r = ensure(P, op.rec as string, i);
      // Si venía de un reintento del productor vuelve a «generado»: no se cuenta a la vez en proceso y retenido.
      if (r.status === 'RETRYING') move(P, r, 'GENERATED', r.comp, i);
      P.held.push(op.rec as string);
      P.backpressure = true;
      break;
    }
    case 'release':
      // Solo anuncia la reanudación; el evento sale de «retenidos» en su `enqueue`.
      break;
    default: break;
  }
}
