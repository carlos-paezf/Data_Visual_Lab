import { Prio } from '../clock/kernel';
import type { Op, SimEvent, WinInfo, WindowParams } from '../types';
import { cop, sec, type Ctx } from '../processors/context';

/**
 * Gestión de ventanas temporales sobre el flujo.
 *
 * - Modo event time: una ventana se cierra cuando el watermark alcanza su fin.
 *   watermark = máximo Event Time observado − watermarkDelay (heurística, no garantía).
 * - Modo processing time: se cierra por temporizador del reloj del sistema.
 * - Evento tardío: su ventana ya emitió resultado. Política: descartar, corregir
 *   (si watermark < fin + allowedLateness) o derivar a una salida lateral.
 *
 * Simplificación documentada: las ventanas de sesión se extienden pero no se fusionan.
 */
export function windowStrategy(ctx: Ctx, p: WindowParams): { arrive(e: SimEvent): void } {
  const { k, cfg } = ctx;
  const W = ctx.state.win;
  const emit = (op: Omit<Op, 'i' | 't' | 'lane'>) => ctx.emit({ lane: 'win', ...op });
  const eventMode = p.timeMode === 'event';
  let maxEt = -Infinity;
  let n = 0;
  const seen: Record<string, true> = {};

  const range = (w: { start: number; end: number }) => `[${sec(w.start)}, ${sec(w.end)})`;

  function candidates(ts: number): { start: number; end: number }[] {
    if (p.type === 'tumbling') {
      const start = Math.floor(ts / p.size) * p.size;
      return [{ start, end: start + p.size }];
    }
    if (p.type === 'sliding') {
      const out: { start: number; end: number }[] = [];
      const slide = Math.max(1, p.slide);
      for (let start = Math.floor(ts / slide) * slide; start > ts - p.size; start -= slide) {
        out.unshift({ start, end: start + p.size });
      }
      return out;
    }
    return [{ start: ts, end: ts + p.gap }];
  }

  function find(c: { start: number; end: number }, ts: number): WinInfo | undefined {
    if (p.type === 'session') return W.wins.find((w) => ts >= w.start - p.gap && ts <= w.end);
    return W.wins.find((w) => w.start === c.start && w.end === c.end);
  }

  function fire(w: WinInfo): void {
    emit({
      type: 'window_emit', line: 'w_emit', note: `${w.id} ${range(w)} → ${w.count} tx · ${cop(w.total)}`,
      data: { window: w.id, count: w.count, total: w.total },
    });
  }

  function closeUpTo(wm: number): void {
    const due = W.wins.filter((w) => w.status === 'open' && w.end <= wm).sort((a, b) => a.end - b.end);
    for (const w of due) fire(w);
  }

  function timer(id: string): void {
    const w = W.wins.find((x) => x.id === id);
    if (!w || w.status !== 'open') return;
    if (w.end <= k.now) fire(w);
    else k.at(w.end, Prio.TRIGGER, () => timer(id));
  }

  function arrive(e: SimEvent): void {
    if (e.value === null || e.value <= 0) {
      emit({ type: 'reject', rec: e.id, line: 'w_filter', note: 'registro inválido: no entra a ventanas' });
      return;
    }
    if (cfg.dedup && seen[e.txId]) {
      emit({ type: 'reject', rec: e.id, line: 'w_filter', note: 'duplicado (tx_id ya visto): no entra a ventanas' });
      return;
    }
    seen[e.txId] = true;
    const ts = eventMode ? e.eventTime : e.arrival;
    const wm = eventMode ? W.watermark : k.now;
    let accepted = 0;
    let lateWithin = false;
    for (const c of candidates(ts)) {
      const w = find(c, ts);
      if (w && w.status === 'open') {
        const data = p.type === 'session'
          ? { window: w.id, value: e.value, start: Math.min(w.start, ts), end: Math.max(w.end, ts + p.gap) }
          : { window: w.id, value: e.value };
        emit({ type: 'window_assign', rec: e.id, line: 'w_assign', note: `${e.id} (t=${sec(ts)}) → ${w.id} · total ${cop(w.total + e.value)}`, data });
        accepted++;
      } else if (!w && c.end > wm) {
        const id = `W${++n}`;
        emit({ type: 'window_open', line: 'w_open', note: `abre ${id} ${range(c)}`, data: { window: id, start: c.start, end: c.end } });
        emit({ type: 'window_assign', rec: e.id, line: 'w_assign', note: `${e.id} (t=${sec(ts)}) → ${id} · total ${cop(e.value)}`, data: { window: id, value: e.value } });
        if (!eventMode) k.at(c.end, Prio.TRIGGER, () => timer(id));
        accepted++;
      } else {
        // La ventana correspondiente ya emitió (o su fin quedó detrás del watermark).
        const end = w ? w.end : c.end;
        const within = wm < end + p.allowedLateness;
        if (p.latePolicy === 'update' && within) {
          lateWithin = true;
          let target = w;
          if (!target) {
            const id = `W${++n}`;
            emit({ type: 'window_open', line: 'w_open', note: `abre ${id} ${range(c)} (tardía)`, data: { window: id, start: c.start, end: c.end } });
            emit({ type: 'window_emit', line: 'w_emit', note: `${id} ya superada por el watermark`, data: { window: id, count: 0, total: 0 } });
            target = W.wins.find((x) => x.id === id);
          }
          if (target) {
            emit({
              type: 'window_update', rec: e.id, line: 'w_late',
              note: `tardío dentro de allowed lateness → corrige ${target.id}: ${cop(target.total)} → ${cop(target.total + e.value)}`,
              data: { window: target.id, value: e.value },
            });
            accepted++;
          }
        }
      }
    }
    if (!accepted && !lateWithin) {
      if (p.latePolicy === 'side') {
        emit({ type: 'late_side', rec: e.id, line: 'w_late', note: `${e.id} tardío (t=${sec(ts)} < watermark ${sec(wm)}) → salida lateral para reproceso` });
      } else {
        emit({
          type: 'late_drop', rec: e.id, line: 'w_late',
          note: p.latePolicy === 'update'
            ? `${e.id} tardío fuera de allowed lateness → descartado`
            : `${e.id} tardío (t=${sec(ts)} < watermark ${sec(wm)}) → descartado`,
        });
      }
    }
    if (eventMode) {
      maxEt = Math.max(maxEt, e.eventTime);
      const next = maxEt - p.watermarkDelay;
      if (next > W.watermark) {
        emit({ type: 'watermark', line: 'w_watermark', note: `watermark = max(event_time) − ${sec(p.watermarkDelay)} = ${sec(next)}`, data: { watermark: next } });
        closeUpTo(next);
      }
    }
  }

  // Fin del flujo: el watermark avanza hasta cerrar todas las ventanas abiertas.
  k.at(cfg.duration, Prio.TRIGGER, () => {
    const open = W.wins.filter((w) => w.status === 'open');
    if (!open.length) return;
    const end = Math.max(...open.map((w) => w.end));
    if (eventMode) {
      emit({ type: 'watermark', line: 'w_watermark', note: 'fin del flujo: el watermark avanza hasta cerrar todo', data: { watermark: end, final: true } });
    }
    closeUpTo(end);
  });

  return { arrive };
}
