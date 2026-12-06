/**
 * Núcleo de eventos discretos: reloj virtual + agenda de operaciones.
 *
 * Orden determinístico cuando varias operaciones coinciden en el mismo instante:
 *   1. tiempo virtual (ms)
 *   2. prioridad (ver Prio)
 *   3. orden de planificación (FIFO)
 * No utiliza temporizadores reales: el estado lógico no depende de la reproducción.
 */
export const Prio = {
  /** Incidentes y control (caídas, recuperaciones, cambios de capacidad). */
  CONTROL: 0,
  /** La fuente genera el evento. */
  GENERATE: 1,
  /** El evento llega a cada arquitectura. */
  ARRIVE: 2,
  /** Disparo de schedulers y temporizadores de ventanas. */
  TRIGGER: 3,
  /** Pasos de procesamiento. */
  STEP: 4,
} as const;

interface Item { t: number; prio: number; seq: number; fn: () => void }

const before = (a: Item, b: Item) =>
  a.t !== b.t ? a.t < b.t : a.prio !== b.prio ? a.prio < b.prio : a.seq < b.seq;

export class Kernel {
  now = 0;
  private heap: Item[] = [];
  private seq = 0;

  /** Planifica `fn` en el instante `t` (nunca en el pasado). */
  at(t: number, prio: number, fn: () => void): void {
    const item: Item = { t: Math.max(Math.round(t), this.now), prio, seq: this.seq++, fn };
    const h = this.heap;
    let i = h.push(item) - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!before(h[i], h[p])) break;
      [h[i], h[p]] = [h[p], h[i]];
      i = p;
    }
  }

  private pop(): Item {
    const h = this.heap;
    const top = h[0];
    const last = h.pop() as Item;
    if (h.length) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < h.length && before(h[l], h[m])) m = l;
        if (r < h.length && before(h[r], h[m])) m = r;
        if (m === i) break;
        [h[i], h[m]] = [h[m], h[i]];
        i = m;
      }
    }
    return top;
  }

  /** Ejecuta la agenda hasta `until` (inclusive). */
  run(until: number): void {
    while (this.heap.length && this.heap[0].t <= until) {
      const item = this.pop();
      this.now = item.t;
      item.fn();
    }
    this.now = until;
  }
}
