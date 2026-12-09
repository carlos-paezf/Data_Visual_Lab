import type { Ver } from './types';

/** Comparación lexicográfica de versiones [commitLsn, seqInTx] (A1). */
export function cmpVer(a: Ver, b: Ver): number {
  return a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1];
}

/** Congelación profunda (guion, log, eventos, operaciones). */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as object)) deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

/** Claves que no pueden usarse como clave de negocio (rompen diccionarios planos: `__proto__` cambia el prototipo). */
export const RESERVED_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

/** Diccionario sin prototipo: cualquier cadena (también `__proto__` o `constructor`) es una clave ordinaria. */
export function dict<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>;
}

/** Copia superficial de un diccionario conservando la ausencia de prototipo. */
export function copyDict<T>(src: Readonly<Record<string, T>>): Record<string, T> {
  return Object.assign(dict<T>(), src);
}

export function hasOwn(o: unknown, k: string): boolean {
  return typeof o === 'object' && o !== null && Object.prototype.hasOwnProperty.call(o, k);
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Entero seguro (excluye NaN, ±Infinity, fracciones y enteros mayores que 2^53−1). Acepta -0: úsese `isBoundedInt` donde importe. */
export function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v);
}

// ───────────────────────── Cotas numéricas del dominio (política F8-G03) ─────────────────────────
// Todo valor del dominio es un `number` entero acotado: ninguna operación admitida supera 2^53−1 (≈ 9,007·10^15).

/** Importe (COP) de una fila: entero 0 ≤ v ≤ 10^11. Con ≤ 20 000 filas vigentes (10 000 iniciales + 10 000 sentencias) el total es ≤ 2·10^15 y la diferencia entre dos totales ≤ 4·10^15 < 2^53. */
export const MAX_AMOUNT_COP = 1e11;
/** Instante en ms (`at`, `endAt`, `initialAt`, `updatedAt`, cortes, cargas, fallos): entero 0 ≤ v ≤ 10^12 (≈ 31 años de simulación). Sumarle las latencias (≤ 10^9 cada una) no se acerca a 2^53. */
export const MAX_INSTANT_MS = 1e12;
/** Duración/latencia/retardo/ventana en ms (latencias, lookback, reinicios, retención): entero 1 ≤ v ≤ 10^9. */
export const MAX_DURATION_MS = 1e9;
/** Posición del log (LSN), offset de cola y similares: entero 1 ≤ v ≤ 10^7 (el log de un guion válido tiene ≤ 30 000 registros). */
export const MAX_POSITION = 1e7;
/** Conteo de filas/eventos en parámetros de configuración (fallo tras N filas, interrupción): entero ≤ 10^7. */
export const MAX_COUNT = 1e7;
/** Semilla del generador pseudoaleatorio: entero 0 ≤ v ≤ 2^32−1. */
export const MAX_SEED = 4294967295;
/** Versión de fila (`row_version`): empieza en 1 y crece una unidad por UPDATE; con ≤ 10 000 sentencias no supera 10 001 (cota de seguridad 10^6). */
export const MAX_ROW_VERSION = 1e6;


/** Truncamiento de un instante a la resolución del origen. */
export function trunc(t: number, res: number): number {
  return Math.floor(t / res) * res;
}

/** Primer índice i tal que pred(arr[i]) es verdadero (pred monótono: falso…falso verdadero…verdadero). */
export function firstIndex<T>(arr: readonly T[], pred: (x: T) => boolean): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (pred(arr[mid])) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** Montículo mínimo para el planificador de tareas de la simulación. */
export class MinHeap<T> {
  private readonly items: T[] = [];
  constructor(private readonly less: (a: T, b: T) => boolean) {}
  get size(): number {
    return this.items.length;
  }
  push(item: T): void {
    const a = this.items;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(a[i], a[p])) break;
      [a[i], a[p]] = [a[p], a[i]];
      i = p;
    }
  }
  pop(): T | undefined {
    const a = this.items;
    if (a.length === 0) return undefined;
    const top = a[0];
    const last = a.pop() as T;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && this.less(a[l], a[m])) m = l;
        if (r < a.length && this.less(a[r], a[m])) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
}

/** Versión de esquema conocida por el consumidor: entero 1 ≤ v ≤ 1000. */
export const MAX_SCHEMA_VERSION = 1000;
/** Registros retenidos del log (`retention.keepLast`): entero 1 ≤ v ≤ 10^9 (mayor que cualquier log admisible: equivale a «sin límite práctico»). */
export const MAX_RETAINED_RECORDS = 1e9;
