import { applyOp, createState } from '../state';
import type { SimState, Trace } from '../types';

/**
 * Historial reproducible. El estado en el cursor `i` es el resultado de aplicar
 * las operaciones 0..i de la traza al estado inicial. Para retroceder sin
 * recalcular todo se guardan checkpoints periódicos (copias profundas).
 *
 * cursor = -1 representa el estado inicial, antes de cualquier operación.
 */
export class History {
  private state: SimState;
  private cursor = -1;
  private readonly every: number;
  private readonly checkpoints = new Map<number, SimState>();

  constructor(private readonly trace: Trace) {
    this.state = createState(trace.config);
    // Cada copia cuesta O(eventos): en trazas largas se guardan menos (48 hasta 12 000 operaciones; mínimo 12).
    // Retroceder cuesta una copia más la reaplicación de, como mucho, `every` operaciones.
    const n = trace.ops.length;
    const checkpoints = n <= 12_000 ? 48 : Math.max(12, Math.floor((48 * 12_000) / n));
    this.every = Math.max(64, Math.ceil(n / checkpoints));
  }

  get index(): number { return this.cursor; }

  /** Devuelve el estado tras aplicar la operación `target` (acotado al rango válido). */
  seek(target: number): SimState {
    const to = Math.max(-1, Math.min(this.trace.ops.length - 1, target));
    if (to < this.cursor) {
      let base = -1;
      for (const key of this.checkpoints.keys()) if (key <= to && key > base) base = key;
      this.state = base >= 0 ? structuredClone(this.checkpoints.get(base) as SimState) : createState(this.trace.config);
      this.cursor = base;
    }
    const { ops, byId, config } = this.trace;
    while (this.cursor < to) {
      this.cursor++;
      applyOp(this.state, ops[this.cursor], byId, config.dedup);
      if (this.cursor % this.every === 0 && !this.checkpoints.has(this.cursor)) {
        this.checkpoints.set(this.cursor, structuredClone(this.state));
      }
    }
    return this.state;
  }
}

/** Último índice de operación con t ≤ time (-1 si no hay ninguna). Búsqueda binaria. */
export function indexAtTime(trace: Trace, time: number): number {
  let lo = 0;
  let hi = trace.ops.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (trace.ops[mid].t <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
