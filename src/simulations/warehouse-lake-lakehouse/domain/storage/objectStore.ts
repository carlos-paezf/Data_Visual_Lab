/**
 * Almacén de objetos simulado: valor inmutable con reloj lógico (un tick por evento de dominio, Apéndice A6).
 * Escribir un objeto lo hace visible al listar; no hay publicación ni transacción a este nivel (perfil Lake base).
 */
import type { ObjectStore, StoredObject } from '../contract';
import { isDataFile } from '../contract';
import { deepFreeze } from '../util';

export interface ClockedStore extends ObjectStore {
  readonly clock: number;
}

export type StoreResult = { readonly ok: true; readonly store: ClockedStore } | { readonly ok: false; readonly reason: string };

export function createStore(clock = 0): ClockedStore {
  return Object.freeze({ objects: new Map<string, StoredObject>(), clock: Number.isSafeInteger(clock) && clock >= 0 ? clock : 0 });
}

function next(store: ClockedStore, objects: Map<string, StoredObject>): ClockedStore {
  return Object.freeze({ objects, clock: store.clock + 1 });
}

/** Escribe (o reemplaza) un objeto. Un tick. El objeto se congela. */
export function putObject(store: ClockedStore, obj: StoredObject): StoreResult {
  if (typeof obj !== 'object' || obj === null || typeof obj.path !== 'string' || obj.path.length === 0) {
    return { ok: false, reason: 'el objeto necesita una ruta no vacía' };
  }
  const m = new Map(store.objects);
  m.set(obj.path, deepFreeze(obj));
  return { ok: true, store: next(store, m) };
}

export function getObject(store: ObjectStore, path: string): StoredObject | undefined {
  return store.objects.get(path);
}

export function hasObject(store: ObjectStore, path: string): boolean {
  return store.objects.has(path);
}

/** Lista por prefijo de ruta, ordenada por ruta (determinista). */
export function listObjects(store: ObjectStore, prefix = ''): readonly StoredObject[] {
  const out: StoredObject[] = [];
  for (const [p, o] of store.objects) if (p.startsWith(prefix)) out.push(o);
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** Borra un objeto (un tick aunque no exista: el intento es un evento). */
export function deleteObject(store: ClockedStore, path: string): { readonly store: ClockedStore; readonly existed: boolean } {
  const existed = store.objects.has(path);
  const m = new Map(store.objects);
  m.delete(path);
  return { store: next(store, m), existed };
}

/** Avanza el reloj lógico por un evento que no toca objetos (commit, expiración, limpieza). */
export function tickStore(store: ClockedStore, ticks = 1): ClockedStore {
  const n = Number.isSafeInteger(ticks) && ticks > 0 ? ticks : 0;
  return Object.freeze({ objects: store.objects, clock: store.clock + n });
}

/** Construye un almacén desde una lista de objetos (los inválidos se omiten; el último gana). Un tick por objeto. */
export function storeFrom(objects: readonly StoredObject[]): ClockedStore {
  let s = createStore();
  for (const o of objects) {
    const r = putObject(s, o);
    if (r.ok) s = r.store;
  }
  return s;
}

export function dataFilesOf(store: ObjectStore, prefix = '') {
  return listObjects(store, prefix).filter(isDataFile).filter((f) => f.role !== 'delete');
}

/** Bytes simulados totales y número de objetos (métrica de almacenamiento). */
export function storeTotals(store: ObjectStore): { readonly objects: number; readonly bytesSimulated: number } {
  let bytes = 0;
  for (const o of store.objects.values()) bytes += o.sizeBytes;
  return { objects: store.objects.size, bytesSimulated: bytes };
}
