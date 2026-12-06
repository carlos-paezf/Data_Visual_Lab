import { Prio } from '../prio';
import type { Op, SimEvent, WinInfo, WindowParams } from '../types';
import { cop, sec, type Ctx } from '../processors/context';

export interface WindowOperator {
  /** Un evento aceptado llega al operador de agregación del pipeline de Streaming. */
  arrive(e: SimEvent, partition?: number): void;
  /** El procesador falló antes de confirmar el evento: su aporte a las ventanas se deshace. */
  retract(e: SimEvent): void;
}

type Range = { start: number; end: number };

/**
 * Operador de ventanas del pipeline de Streaming.
 *
 * Se ejecuta en el punto de agregación: solo recibe eventos que ya superaron la
 * validación y la deduplicación del consumidor, en el instante en que este los agrega.
 * Por eso hereda el retraso por backlog, las pérdidas y los rechazos del pipeline.
 *
 * - Event Time: asigna por la marca de tiempo del evento; una ventana emite cuando el
 *   watermark alcanza su fin. Por partición: máx. Event Time observado − retraso (estimación);
 *   el watermark del operador es el mínimo entre las particiones que ya entregaron datos, de modo
 *   que una partición atrasada no convierte sus eventos en tardíos. Simplificación declarada:
 *   una partición que aún no entregó nada no retiene el watermark.
 * - Reentrega: si el aporte de un evento se retiró por un fallo del consumidor, su reentrega
 *   corrige la ventana aunque esta ya haya emitido; no se trata como evento tardío.
 * - Processing Time: asigna por el reloj del operador; emite por temporizador.
 * - Evento tardío: su ventana ya emitió. Política: descartar, corregir el resultado
 *   (si watermark < fin + allowed lateness) o derivar a una salida lateral.
 * - Sesiones: un evento a distancia ≤ gap extiende la sesión (límite inclusivo); si
 *   conecta dos sesiones abiertas, estas se fusionan.
 */
export function windowStrategy(ctx: Ctx, p: WindowParams): WindowOperator {
  const { k, cfg } = ctx;
  const W = ctx.state.win;
  const emit = (op: Omit<Op, 'i' | 't' | 'lane'>) => ctx.emit({ lane: 'win', ...op });
  const eventMode = p.timeMode === 'event';
  const session = p.type === 'session';
  const maxEtByPart = new Map<number, number>();
  const retracted = new Set<string>();
  let n = 0;

  const range = (w: Range) => `[${sec(w.start)}, ${sec(w.end)})`;

  function candidates(ts: number): Range[] {
    if (p.type === 'tumbling') {
      const start = Math.floor(ts / p.size) * p.size;
      return [{ start, end: start + p.size }];
    }
    if (p.type === 'sliding') {
      const out: Range[] = [];
      const slide = Math.max(1, p.slide);
      for (let start = Math.floor(ts / slide) * slide; start > ts - p.size; start -= slide) {
        out.unshift({ start, end: start + p.size });
      }
      return out;
    }
    return [{ start: ts, end: ts + p.gap }];
  }

  /** Sesiones que el instante ts toca (distancia ≤ gap), abiertas primero y por orden de inicio. */
  function touching(ts: number): WinInfo[] {
    return W.wins
      .filter((w) => ts >= w.start - p.gap && ts <= w.end)
      .sort((a, b) => Number(a.status !== 'open') - Number(b.status !== 'open') || a.start - b.start);
  }

  function find(c: Range, ts: number): WinInfo | undefined {
    if (session) return touching(ts)[0];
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

  /** Tras extender una sesión, absorbe las sesiones abiertas que ahora quedan a distancia ≤ gap. */
  function mergeInto(target: WinInfo): void {
    for (;;) {
      const other = W.wins.find((o) => o.id !== target.id && o.status === 'open' && o.start <= target.end && o.end >= target.start);
      if (!other) return;
      const start = Math.min(target.start, other.start);
      const end = Math.max(target.end, other.end);
      emit({
        type: 'window_merge', line: 'w_merge',
        note: `el evento conecta ${target.id} y ${other.id} → se fusionan en ${target.id} [${sec(start)}, ${sec(end)})`,
        data: { window: target.id, from: other.id, start, end },
      });
    }
  }

  function arrive(e: SimEvent, partition = 0): void {
    const redelivered = retracted.delete(e.id);
    const value = e.value ?? 0;
    const ts = eventMode ? e.eventTime : k.now;
    const wm = eventMode ? W.watermark : k.now;
    let accepted = 0;
    let lateWithin = false;
    /** Ventanas ya emitidas a las que el evento también pertenecía y en las que no pudo entrar. */
    const missed: string[] = [];
    for (const c of candidates(ts)) {
      const w = find(c, ts);
      if (w && w.status === 'open') {
        const data = session
          ? { window: w.id, value, start: Math.min(w.start, ts), end: Math.max(w.end, ts + p.gap) }
          : { window: w.id, value };
        emit({ type: 'window_assign', rec: e.id, line: 'w_assign', note: `${e.id} (t=${sec(ts)}) → ${w.id} · total ${cop(w.total + value)}`, data });
        if (session) mergeInto(w);
        accepted++;
      } else if (!w && c.end > wm) {
        const id = `W${++n}`;
        emit({ type: 'window_open', line: 'w_open', note: `abre ${id} ${range(c)}`, data: { window: id, start: c.start, end: c.end } });
        emit({ type: 'window_assign', rec: e.id, line: 'w_assign', note: `${e.id} (t=${sec(ts)}) → ${id} · total ${cop(value)}`, data: { window: id, value } });
        if (!eventMode) k.at(c.end, Prio.TRIGGER, () => timer(id));
        accepted++;
      } else {
        // La ventana correspondiente ya emitió (o su fin quedó detrás del watermark).
        const end = w ? w.end : c.end;
        const within = wm < end + p.allowedLateness;
        if ((p.latePolicy === 'update' && within) || redelivered) {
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
              note: redelivered
                ? `reentrega de un evento retirado por un fallo → restituye su aporte en ${target.id}: ${cop(target.total)} → ${cop(target.total + value)}`
                : `tardío dentro de allowed lateness → corrige ${target.id}: ${cop(target.total)} → ${cop(target.total + value)}`,
              data: { window: target.id, value },
            });
            accepted++;
          }
        } else {
          missed.push(w ? w.id : range(c));
        }
      }
    }
    if (accepted && missed.length) {
      // Parcialmente tardío: cuenta en las ventanas abiertas, pero no en la que ya emitió. No desaparece en silencio.
      emit({
        type: p.latePolicy === 'side' ? 'late_side' : 'late_drop', rec: e.id, line: 'w_late', data: { partial: true },
        note: `${e.id} llegó tarde para ${missed.join(', ')} (ya emitida): ese resultado no lo incluye${p.latePolicy === 'side' ? '; se deriva a la salida lateral' : ''}. Sí cuenta en ${accepted === 1 ? 'la ventana abierta' : 'las ventanas abiertas'}`,
      });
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
      maxEtByPart.set(partition, Math.max(maxEtByPart.get(partition) ?? -Infinity, e.eventTime));
      const next = Math.min(...maxEtByPart.values()) - p.watermarkDelay;
      if (next > W.watermark) {
        emit({ type: 'watermark', line: 'w_watermark', note: `watermark = ${maxEtByPart.size > 1 ? 'mín. entre particiones de ' : ''}max(event_time) − ${sec(p.watermarkDelay)} = ${sec(next)}`, data: { watermark: next } });
        closeUpTo(next);
      }
    }
  }

  function retract(e: SimEvent): void {
    if (!W.fate[e.id]) return;
    retracted.add(e.id);
    emit({
      type: 'window_retract', rec: e.id, line: 'w_retract',
      note: `${e.id} no se confirmó: el estado del operador vuelve al checkpoint y su aporte se retira`,
      data: { value: e.value ?? 0 },
    });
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

  return { arrive, retract };
}
