import { Prio } from '../../../../shared/simulation/kernel';
import type { Op, SimEvent, StreamParams } from '../types';
import { cop, sec, type Ctx, type Strategy } from './context';
import { failingRule } from './rules';

/**
 * Estrategia de streaming: log particionado + grupo de consumidores (modelo educativo
 * inspirado en los consumer groups de Kafka; no reproduce su protocolo).
 *
 * - Cada partición tiene un único consumidor dueño; un consumidor sin particiones queda ocioso.
 *   El paralelismo efectivo es min(consumidores activos, particiones).
 * - Rebalanceo simplificado: cuando un consumidor cae, el grupo lo detecta tras `rebalanceDelay`
 *   y reparte sus particiones entre los activos; al volver, se reparte de nuevo. Es cooperativo:
 *   el dueño anterior termina el registro que tiene en curso antes de ceder la partición.
 * - Contrapresión: con buffer acotado y política `block`, el productor deja de enviar y retiene
 *   los eventos aguas arriba hasta que haya espacio; con `drop`, los descarta de forma contabilizada.
 *
 * Reparto del tiempo de servicio por evento (serviceTime):
 *   0 % dequeue · 20 % validate · 40 % transform · 60 % aggregate · 80 % persist · 100 % publish + ack
 */
export function streamStrategy(ctx: Ctx, p: StreamParams): Strategy & { crashConsumer(c: number, quiet?: boolean): void; recoverConsumer(c: number, quiet?: boolean): void } {
  const { k, cfg, byId } = ctx;
  const S = ctx.state.pipes.stream;
  const emit = (op: Omit<Op, 'i' | 't' | 'lane'>) => ctx.emit({ lane: 'stream', ...op });
  const REBALANCE_DELAY = p.rebalanceDelay ?? 600;
  const epochs = S.consumers.map(() => 0);
  let rr = 0;
  let lossArmed = false;
  let lostAckArmed = false;
  const amo = p.delivery === 'at-most-once';
  const eo = p.delivery === 'exactly-once';

  const owner = (partition: number) => S.assign[partition];
  /** Ocupación del buffer interno: mensajes escritos y aún no leídos por su consumidor. */
  const lag = () => S.parts.reduce((a, x) => a + x.log.length - x.pos, 0);
  /** Una partición no se lee mientras otro consumidor termina un registro suyo (cesión cooperativa). */
  const inFlight = (partition: number, c: number) => S.consumers.some((x, i) => i !== c && x.rec !== null && S.recs[x.rec].partition === partition);
  const poke = (partition: number | null) => { if (partition !== null && owner(partition) >= 0) tryPoll(owner(partition)); };
  const guard = (c: number, fn: () => void) => {
    const my = epochs[c];
    return () => { if (my === epochs[c]) fn(); };
  };

  function arrive(e: SimEvent): void {
    if (lossArmed) {
      lossArmed = false;
      if (amo) {
        emit({ type: 'drop', rec: e.id, line: 'produce', note: 'acks=0: el productor no reintenta', data: { reason: 'Perdido en la red (acks=0, sin reintento)' } });
        return;
      }
      emit({ type: 'retry', rec: e.id, line: 'produce', note: 'sin ack del broker → reintento', data: { reason: 'produce' } });
      k.at(k.now + 200, Prio.ARRIVE, () => offer(e));
      return;
    }
    offer(e);
  }

  function offer(e: SimEvent): void {
    if (p.bufferCapacity > 0 && (S.held.length > 0 || lag() >= p.bufferCapacity)) {
      if (p.overflow === 'drop') {
        emit({ type: 'drop', rec: e.id, line: 'produce', note: `cola llena (${lag()}/${p.bufferCapacity}): descartado`, data: { reason: 'Cola llena: política de descarte' } });
      } else {
        emit({ type: 'backpressure', rec: e.id, line: 'produce', note: `cola llena (${lag()}/${p.bufferCapacity}): el productor espera` });
      }
      return;
    }
    enqueue(e.id);
  }

  function enqueue(id: string): void {
    const partition = rr++ % p.partitions;
    const offset = S.parts[partition].log.length;
    emit({ type: 'enqueue', rec: id, line: 'produce', note: `→ ventas[${partition}] offset ${offset}`, data: { partition, offset } });
    poke(partition);
  }

  function tryPoll(c: number): void {
    if (c < 0 || S.consumers[c].status !== 'idle') return;
    let best = -1;
    let bestSeq = Infinity;
    S.parts.forEach((part, pi) => {
      if (owner(pi) !== c || part.pos >= part.log.length || inFlight(pi, c)) return;
      const seq = byId[part.log[part.pos]].seq;
      if (seq < bestSeq) { bestSeq = seq; best = pi; }
    });
    if (best < 0) return;
    const part = S.parts[best];
    const offset = part.pos;
    const id = part.log[offset];
    emit({ type: 'dequeue', rec: id, line: 'poll', note: `msg = ventas[${best}]@${offset} (${id})`, data: { consumer: c, partition: best, offset } });
    if (amo) {
      emit({ type: 'ack', rec: id, line: 'commit_early', note: `commit offset ${offset + 1} ANTES de procesar`, data: { partition: best, offset: offset + 1, early: true } });
    }
    if (S.held.length && lag() < p.bufferCapacity) {
      const h = S.held[0];
      emit({ type: 'release', rec: h, line: 'produce', note: 'hay espacio: el productor reanuda' });
      enqueue(h);
    }
    const st = p.serviceTime * S.capFactor;
    const step = Math.max(1, Math.round(st / 5));
    k.at(k.now + step, Prio.STEP, guard(c, () => validate(c, id, step)));
  }

  function validate(c: number, id: string, step: number): void {
    const e = byId[id];
    const rule = failingRule(e, S.seen, cfg.dedup);
    if (rule) {
      if (rule === 'duplicate') {
        emit({ type: 'dedup', rec: id, line: 'dedup', note: `"${e.txId}" in seen: true`, data: { rule, reason: `Duplicado de ${e.txId}` } });
      } else {
        emit({
          type: 'reject', rec: id, line: 'validate', note: 'is_valid: false → dead letter',
          data: { rule, reason: rule === 'structure' ? 'Estructura inválida: falta amount' : 'Valor fuera de dominio' },
        });
      }
      commit(id);
      tryPoll(c);
      poke(S.recs[id].partition);
      return;
    }
    emit({ type: 'validate', rec: id, line: 'validate', note: 'is_valid: true', data: { newKey: !S.seen[e.txId] } });
    k.at(k.now + step, Prio.STEP, guard(c, () => {
      emit({ type: 'transform', rec: id, line: 'transform', note: `amount_cop = ${e.value}` });
      k.at(k.now + step, Prio.STEP, guard(c, () => {
        emit({ type: 'aggregate', rec: id, line: 'aggregate', note: `state.total = ${cop(S.agg.total + (e.value ?? 0))}` });
        ctx.win?.arrive(e, S.recs[id].partition ?? 0);
        k.at(k.now + step, Prio.STEP, guard(c, () => persist(c, id, step)));
      }));
    }));
  }

  function persist(c: number, id: string, step: number): void {
    if (S.sinkDown) {
      emit({ type: 'retry', rec: id, line: 'persist', note: `destino no disponible → reintento en ${sec(cfg.retryBackoff)}`, data: { reason: 'sink' } });
      k.at(k.now + cfg.retryBackoff, Prio.STEP, guard(c, () => persist(c, id, step)));
      return;
    }
    emit({
      type: 'persist', rec: id, line: 'persist', data: { staged: eo },
      note: eo ? 'pre-commit: escritura en transacción (aún no visible)' : 'fila escrita en el sink',
    });
    const finish = () => k.at(k.now + step, Prio.STEP, guard(c, () => publish(c, id)));
    if (lostAckArmed && amo) {
      // At-most-once no reintenta: sin confirmación, la fila queda escrita una vez y no se repite.
      lostAckArmed = false;
      finish();
    } else if (lostAckArmed) {
      lostAckArmed = false;
      k.at(k.now + 300, Prio.STEP, guard(c, () => {
        emit({ type: 'retry', rec: id, line: 'persist', note: 'sin confirmación (timeout) → reintento', data: { reason: 'ack' } });
        emit({
          type: 'persist', rec: id, line: 'persist', data: { staged: eo, again: true },
          note: S.sink.idempotent ? 'upsert por tx_id: sin duplicar' : 'segunda escritura: fila duplicada',
        });
        finish();
      }));
    } else {
      finish();
    }
  }

  function commit(id: string): void {
    if (amo) return;
    const r = S.recs[id];
    const offset = (r.offset as number) + 1;
    emit({
      type: 'ack', rec: id, line: 'commit', data: { partition: r.partition as number, offset },
      note: eo ? `commit transaccional: offset ${offset} + escritura` : `commit offset ${offset}`,
    });
  }

  function publish(c: number, id: string): void {
    const staged = S.sink.staged[id] ? (byId[id].value ?? 0) : 0;
    const note = `dashboard: ${S.sink.count + (staged ? 1 : 0)} tx · ${cop(S.sink.total + staged)}`;
    // Exactly-once: el commit transaccional (fila + offset) precede a la publicación visible.
    if (eo) commit(id);
    emit({ type: 'publish', rec: id, line: 'publish', note });
    if (!eo) commit(id);
    tryPoll(c);
    poke(S.recs[id].partition);
  }

  /** Reparte las particiones entre los consumidores activos (por turnos, determinístico). */
  function rebalance(reason: string): void {
    if (p.consumers < 2) return;
    const live = S.consumers.map((x, i) => (x.status !== 'down' ? i : -1)).filter((i) => i >= 0);
    const next = S.parts.map((_, pi) => (live.length ? live[pi % live.length] : -1));
    if (next.every((v, i) => v === S.assign[i])) return;
    const idle = live.filter((i) => !next.includes(i));
    emit({
      type: 'rebalance', line: 'rebalance', data: { assign: next, reason },
      note: live.length
        ? `rebalanceo (${reason}): ${next.map((cns, pi) => `P${pi}→C${cns}`).join(', ')}${idle.length ? ` · sin partición: ${idle.map((i) => `C${i}`).join(', ')}` : ''}`
        : `rebalanceo (${reason}): ningún consumidor activo; las particiones quedan sin dueño`,
    });
    live.forEach((i) => tryPoll(i));
  }

  function crashConsumer(c: number, quiet = false): void {
    if (S.consumers[c].status === 'down') return;
    epochs[c]++;
    if (!quiet) {
      k.at(k.now + REBALANCE_DELAY, Prio.CONTROL, () => { if (S.consumers[c].status === 'down') rebalance(`C${c} no responde`); });
    }
    const id = S.consumers[c].rec;
    if (!id) {
      emit({ type: 'crash', line: 'crash', note: `consumidor ${c} detenido (sin evento en curso)`, data: { consumer: c } });
      return;
    }
    const r = S.recs[id];
    const inWindows = r.aggregated;
    const persisted = r.comp === 'sink' && r.status === 'PROCESSED' && !S.sink.staged[id];
    if (amo) {
      emit(persisted
        ? { type: 'crash', rec: id, line: 'crash', note: `${id}: fila ya persistida; no se reprocesa`, data: { consumer: c, fate: 'kept' } }
        : { type: 'crash', rec: id, line: 'crash', note: `${id} se pierde: su offset ya estaba confirmado`, data: { consumer: c, fate: 'lost', reason: 'Perdido: fallo tras confirmar el offset (at-most-once)' } });
    } else {
      emit({
        type: 'crash', rec: id, line: 'crash', data: { consumer: c, fate: 'requeue' },
        note: persisted ? `${id} escrito pero sin commit: se reprocesará` : `${id} sin commit: se reprocesará`,
      });
    }
    // El estado del operador de ventanas retrocede junto con el del procesador.
    if (inWindows && !(amo && persisted)) ctx.win?.retract(byId[id]);
  }

  function recoverConsumer(c: number, quiet = false): void {
    if (S.consumers[c].status !== 'down') return;
    const committed = S.parts.map((x) => x.committed).join(', ');
    emit({ type: 'recover', line: 'poll', note: `reanuda desde offset confirmado [${committed}]`, data: { consumer: c } });
    if (!quiet) rebalance(`C${c} se reincorpora`);
    tryPoll(c);
  }

  return {
    arrive,
    crash() {
      S.consumers.forEach((_, c) => crashConsumer(c, true));
      k.at(k.now + REBALANCE_DELAY, Prio.CONTROL, () => rebalance('el grupo no responde'));
    },
    recover() {
      S.consumers.forEach((_, c) => recoverConsumer(c, true));
      rebalance('el grupo se reincorpora');
      S.consumers.forEach((_, c) => tryPoll(c));
    },
    crashConsumer,
    recoverConsumer,
    arm(kind) { if (kind === 'loss') lossArmed = true; else lostAckArmed = true; },
  };
}
