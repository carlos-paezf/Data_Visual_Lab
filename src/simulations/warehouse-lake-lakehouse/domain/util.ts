/** Utilidades puras del dominio Warehouse/Lake/Lakehouse (línea B1). Sin dependencias de otros simuladores. */
import type { Scalar } from './contract';

/** Congela recursivamente objetos y arreglos (los `Map` no se recorren: se tratan como inmutables por convención). */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    if (!(value instanceof Map) && !(value instanceof Set)) {
      for (const key of Object.keys(value as object)) deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

export const pad2 = (n: number): string => (n < 10 ? `0${n}` : String(n));

/** Orden total determinista: `null` al final; números entre sí, textos entre sí (por unidades de código), booleanos false<true. */
export function compareScalars(a: Scalar, b: Scalar): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : 1;
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : 1;
  if (typeof a === 'boolean' && typeof b === 'boolean') return a ? 1 : -1;
  return typeof a < typeof b ? -1 : 1;
}

export function compareTuples(a: readonly Scalar[], b: readonly Scalar[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const c = compareScalars(a[i] ?? null, b[i] ?? null);
    if (c !== 0) return c;
  }
  return 0;
}

/** Clave textual estable de una tupla de escalares. */
export function tupleKey(values: readonly Scalar[]): string {
  return JSON.stringify(values);
}

export function errMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
