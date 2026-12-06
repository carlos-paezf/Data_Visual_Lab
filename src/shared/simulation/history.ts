/**
 * Historial reproducible genérico para simulaciones basadas en una traza de operaciones.
 *
 * El estado en el cursor `i` es el resultado de aplicar las operaciones 0..i al estado
 * inicial. Para retroceder sin recalcular todo se guardan checkpoints periódicos
 * (copias profundas con `structuredClone`, así que el estado debe ser clonable).
 *
 * cursor = -1 representa el estado inicial, antes de cualquier operación.
 *
 * Es opcional: un módulo cuyo modelo no sea una traza de operaciones no necesita usarlo.
 */
export class ReplayHistory<S, O> {
  private state: S;
  private cursor = -1;
  private readonly every: number;
  private readonly checkpoints = new Map<number, S>();

  constructor(
    private readonly ops: readonly O[],
    private readonly init: () => S,
    private readonly apply: (state: S, op: O) => void,
  ) {
    this.state = init();
    // Cada copia cuesta O(tamaño del estado): en trazas largas se guardan menos (48 hasta 12 000 operaciones; mínimo 12).
    // Retroceder cuesta una copia más la reaplicación de, como mucho, `every` operaciones.
    const n = ops.length;
    const checkpoints = n <= 12_000 ? 48 : Math.max(12, Math.floor((48 * 12_000) / n));
    this.every = Math.max(64, Math.ceil(n / checkpoints));
  }

  get index(): number { return this.cursor; }

  /** Devuelve el estado tras aplicar la operación `target` (acotado al rango válido). */
  seek(target: number): S {
    const to = Math.max(-1, Math.min(this.ops.length - 1, target));
    if (to < this.cursor) {
      let base = -1;
      for (const key of this.checkpoints.keys()) if (key <= to && key > base) base = key;
      this.state = base >= 0 ? structuredClone(this.checkpoints.get(base) as S) : this.init();
      this.cursor = base;
    }
    while (this.cursor < to) {
      this.cursor++;
      this.apply(this.state, this.ops[this.cursor]);
      if (this.cursor % this.every === 0 && !this.checkpoints.has(this.cursor)) {
        this.checkpoints.set(this.cursor, structuredClone(this.state));
      }
    }
    return this.state;
  }
}

/** Último índice con t ≤ time en una lista ordenada por t (-1 si no hay ninguno). Búsqueda binaria. */
export function lastIndexAtTime(items: readonly { t: number }[], time: number): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid].t <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
