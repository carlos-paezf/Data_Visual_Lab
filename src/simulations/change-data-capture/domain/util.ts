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

export function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v);
}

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
