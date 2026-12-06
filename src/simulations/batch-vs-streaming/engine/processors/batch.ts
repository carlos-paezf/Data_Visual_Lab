import { Prio } from '../../../../shared/simulation/kernel';
import type { BatchParams, Op, SimEvent, Status } from '../types';
import { cop, sec, type Ctx, type Strategy } from './context';
import { failingRule } from './rules';

const IN_FLIGHT: Status[] = ['PROCESSING', 'VALIDATED', 'TRANSFORMED', 'PROCESSED', 'RETRYING'];

/**
 * Estrategia por lotes. Sirve a Batch y a Microbatch: la mecánica es la misma
 * (acumular → disparar por reloj → procesar el grupo → publicar una vez);
 * solo cambian el intervalo y los costos de servicio.
 */
export function batchStrategy(ctx: Ctx, arch: 'batch' | 'micro', p: BatchParams): Strategy {
  const { k, cfg, byId } = ctx;
  const S = ctx.state.pipes[arch];
  const prefix = arch === 'batch' ? 'B' : 'M';
  const emit = (op: Omit<Op, 'i' | 't' | 'lane'>) => ctx.emit({ lane: arch, ...op });
  let epoch = 0;
  let batchNo = 0;
  let lossArmed = false;
  let lostAckArmed = false;

  /** Cancela pasos planificados por una ejecución que fue interrumpida. */
  const guard = (fn: () => void) => {
    const my = epoch;
    return () => { if (my === epoch) fn(); };
  };

  function ingest(e: SimEvent): void {
    emit({ type: 'ingest', rec: e.id, line: 'ingest', note: `arrival = ${sec(k.now)}` });
    emit({ type: 'append', rec: e.id, line: 'append', note: `len(staging) = ${S.n.BUFFERED + 1}` });
  }

  function arrive(e: SimEvent): void {
    if (lossArmed) {
      lossArmed = false;
      emit({ type: 'retry', rec: e.id, line: 'ingest', note: 'transferencia fallida → reintento', data: { reason: 'ingest' } });
      k.at(k.now + 200, Prio.ARRIVE, () => ingest(e));
      return;
    }
    ingest(e);
  }

  function start(retry: boolean): void {
    const ready: string[] = [];
    for (const id of S.ids) {
      if (S.recs[id].status === 'BUFFERED') {
        ready.push(id);
        if (ready.length >= p.maxSize) break;
      }
    }
    if (!ready.length) {
      emit({ type: 'trigger_skip', line: 'trigger', note: 'sin registros pendientes', data: { reason: 'empty' } });
      return;
    }
    const id = `${prefix}${++batchNo}`;
    emit({
      type: 'trigger', batch: id, recs: ready, line: 'trigger',
      note: retry ? `re-ejecución → ${id}` : `now ${sec(k.now)} ≥ next_run: true → ${id}`,
    });
    const f = S.capFactor;
    const n = ready.length;
    const t0 = k.now + Math.round(p.startup * f);
    const stage = (p.perRecord * f) / 3;
    k.at(t0, Prio.STEP, guard(() => emit({ type: 'read_batch', batch: id, recs: ready, line: 'read', note: `len(batch) = ${n}` })));
    ready.forEach((r, i) => {
      k.at(t0 + Math.round(stage * (i + 1)), Prio.STEP, guard(() => validate(r)));
      k.at(t0 + Math.round(stage * (n + i + 1)), Prio.STEP, guard(() => {
        if (S.recs[r].status === 'VALIDATED') emit({ type: 'transform', rec: r, line: 'transform', note: `amount_cop = ${byId[r].value}` });
      }));
      k.at(t0 + Math.round(stage * (2 * n + i + 1)), Prio.STEP, guard(() => {
        if (S.recs[r].status === 'TRANSFORMED') {
          emit({ type: 'aggregate', rec: r, line: 'aggregate', note: `total = ${cop(S.agg.total + (byId[r].value ?? 0))}` });
        }
      }));
    });
    k.at(t0 + Math.round(stage * 3 * n), Prio.STEP, guard(() => persist(id, ready)));
  }

  function validate(r: string): void {
    const e = byId[r];
    const rule = failingRule(e, S.seen, cfg.dedup);
    if (rule === 'duplicate') {
      emit({ type: 'dedup', rec: r, line: 'dedup', note: `"${e.txId}" in seen: true`, data: { rule, reason: `Duplicado de ${e.txId}` } });
    } else if (rule) {
      emit({
        type: 'reject', rec: r, line: 'validate', note: 'is_valid: false',
        data: { rule, reason: rule === 'structure' ? 'Estructura inválida: falta amount' : 'Valor fuera de dominio' },
      });
    } else {
      emit({ type: 'validate', rec: r, line: 'validate', note: 'is_valid: true', data: { newKey: !S.seen[e.txId] } });
    }
  }

  function persist(id: string, all: string[]): void {
    const rows = all.filter((r) => S.recs[r].status === 'PROCESSED' || S.recs[r].status === 'RETRYING');
    if (S.sinkDown) {
      emit({ type: 'retry', batch: id, recs: rows, line: 'persist', note: `destino no disponible → reintento en ${sec(cfg.retryBackoff)}`, data: { reason: 'sink' } });
      k.at(k.now + cfg.retryBackoff, Prio.STEP, guard(() => persist(id, all)));
      return;
    }
    // Escritura atómica: las filas quedan en pre-commit y solo son visibles al confirmar el lote.
    emit({ type: 'persist', batch: id, recs: rows, line: 'persist', note: `${rows.length} filas → sink (pre-commit)`, data: { staged: true } });
    const finish = () => k.at(k.now + Math.round(p.commit * S.capFactor), Prio.STEP, guard(() => publish(id, rows)));
    if (lostAckArmed && rows.length) {
      lostAckArmed = false;
      k.at(k.now + 300, Prio.STEP, guard(() => {
        emit({ type: 'retry', batch: id, recs: rows, line: 'persist', note: 'sin confirmación (timeout) → reintento', data: { reason: 'ack' } });
        emit({
          type: 'persist', batch: id, recs: rows, line: 'persist', data: { again: true },
          note: S.sink.idempotent ? 'sobrescritura idempotente: sin duplicar' : 'segunda escritura: filas duplicadas',
        });
        finish();
      }));
    } else {
      finish();
    }
  }

  function publish(id: string, rows: string[]): void {
    emit({
      type: 'publish', batch: id, recs: rows, line: 'publish',
      note: `publish(${S.sink.count}, ${cop(S.sink.total)})`,
    });
    if (S.sched.pending) start(false);
  }

  function tick(n: number): void {
    if ((n + 1) * p.interval <= cfg.duration) k.at((n + 1) * p.interval, Prio.TRIGGER, () => tick(n + 1));
    if (S.procDown) {
      emit({ type: 'trigger_skip', line: 'trigger', note: 'procesador caído: ejecución diferida', data: { reason: 'down' } });
    } else if (S.sched.current) {
      emit({ type: 'trigger_skip', line: 'trigger', note: `${S.sched.current} aún en ejecución: se encadena`, data: { reason: 'busy' } });
    } else {
      start(false);
    }
  }
  if (p.interval <= cfg.duration) k.at(p.interval, Prio.TRIGGER, () => tick(1));

  return {
    arrive,
    crash() {
      if (S.procDown) return;
      epoch++;
      const current = S.sched.current;
      if (current) {
        const b = S.batches.find((x) => x.id === current);
        const recs = (b?.recs ?? []).filter((r) => IN_FLIGHT.includes(S.recs[r].status));
        emit({ type: 'crash', batch: current, recs, line: 'crash', note: `${current} abortado: ${recs.length} registros vuelven a staging` });
      } else {
        emit({ type: 'crash', line: 'crash', note: 'procesador detenido (sin lote en curso)' });
      }
    },
    recover() {
      if (!S.procDown) return;
      emit({ type: 'recover', line: 'trigger', note: 'procesador disponible' });
      if (S.sched.pending) start(true);
    },
    arm(kind) {
      if (kind === 'loss') lossArmed = true; else lostAckArmed = true;
    },
  };
}
