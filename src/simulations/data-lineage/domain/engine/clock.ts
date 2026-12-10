/**
 * Reloj simulado (I11, I16): milisegundos ENTEROS, deterministas y sin relación con el reloj real.
 * El cursor solo avanza. Cada ejecución dura `RUN_BASE_MS + ceil(filas / 10)` (1 ms si se omite); empieza 1 ms después
 * del cursor, de modo que `startedAt` es posterior a la creación de toda versión que lee.
 */
export const RUN_BASE_MS = 5;
export const SKIPPED_RUN_MS = 1;

export function runDuration(workRows: number, status: 'succeeded' | 'failed' | 'skipped'): number {
  if (status === 'skipped') return SKIPPED_RUN_MS;
  return RUN_BASE_MS + Math.ceil(Math.max(0, workRows) / 10);
}

export class SimClock {
  private t: number;
  constructor(start: number) {
    this.t = start;
  }
  get now(): number {
    return this.t;
  }
  /** Lleva el cursor al menos hasta `at` (nunca retrocede) y devuelve el instante efectivo. */
  advanceTo(at: number): number {
    if (at > this.t) this.t = at;
    return this.t;
  }
  /** Reserva una ejecución de `duration` ms: empieza en `now + 1` y deja el cursor en `finishedAt`. */
  reserve(duration: number): { readonly startedAt: number; readonly finishedAt: number } {
    const startedAt = this.t + 1;
    const finishedAt = startedAt + duration;
    this.t = finishedAt;
    return { startedAt, finishedAt };
  }
}
