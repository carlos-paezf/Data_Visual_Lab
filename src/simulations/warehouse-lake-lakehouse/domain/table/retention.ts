/**
 * Retención y limpieza (D.6, I12, I13).
 *  - `expireVersions`: expira por cantidad y/o por reloj lógico; la vigente nunca expira. Una versión expirada deja de
 *    ser consultable (`unavailable: 'expired'`). Solo metadatos: no borra archivos.
 *  - `deleteExpiredFiles`: elimina SOLO archivos que ninguna versión retenida referencia (I12).
 *  - `cleanOrphans`: elimina huérfanos con umbral de antigüedad por reloj lógico (I13). El umbral es el único mecanismo
 *    que protege una escritura en curso (Apéndice A6); `publish` revalida que sus archivos existan.
 * Time travel ≠ backup: ver `loseStore` en snapshots.ts.
 */
import { checkBoundedInt } from '../../../../shared/numeric';
import type { TraceEvent } from '../contract';
import { removeObjects, referencedPaths, tick, traceEvent, versionPaths } from './metadata';
import type { TableState } from './types';

export interface ExpirePolicy {
  /** Conserva las N versiones más recientes (incluida la vigente). */
  readonly keepLast?: number;
  /** Conserva las versiones confirmadas hace como máximo N ticks lógicos. */
  readonly olderThanTicks?: number;
}
export type RetentionOutcome =
  | { readonly status: 'ok'; readonly expired: readonly number[]; readonly retained: readonly number[] }
  | { readonly status: 'rejected'; readonly reason: string };

export function expireVersions(state: TableState, policy: ExpirePolicy): { state: TableState; outcome: RetentionOutcome; trace: readonly TraceEvent[] } {
  const rej = (reason: string) => ({ state, outcome: { status: 'rejected', reason } as RetentionOutcome, trace: [] });
  try {
    if (state.storeLost) return rej('almacén perdido');
    if (policy === null || typeof policy !== 'object') return rej('política de retención ausente');
    if (policy.keepLast === undefined && policy.olderThanTicks === undefined) return rej('indique keepLast u olderThanTicks');
    let keep = 0;
    if (policy.keepLast !== undefined) {
      const c = checkBoundedInt(policy.keepLast, 1, 1_000_000);
      if (!c.ok) return rej(`keepLast ${c.reason}`);
      keep = c.value;
    }
    let window = -1;
    if (policy.olderThanTicks !== undefined) {
      const c = checkBoundedInt(policy.olderThanTicks, 0, 1_000_000_000);
      if (!c.ok) return rej(`olderThanTicks ${c.reason}`);
      window = c.value;
    }
    const s1 = tick(state);
    const ids = s1.meta.versions.map((v) => v.id);
    const keepIds = new Set<number>();
    if (s1.meta.current !== null) keepIds.add(s1.meta.current);
    if (policy.keepLast !== undefined) for (const id of ids.slice(-keep)) keepIds.add(id);
    if (policy.olderThanTicks !== undefined) for (const v of s1.meta.versions) if (s1.clock - v.committedAt <= window) keepIds.add(v.id);
    const gone = s1.meta.versions.filter((v) => !keepIds.has(v.id));
    const retained = s1.meta.versions.filter((v) => keepIds.has(v.id));
    const pending = [...new Set([...s1.pendingDeletion, ...gone.flatMap(versionPaths)])];
    const next: TableState = {
      ...s1, pendingDeletion: pending,
      meta: { ...s1.meta, versions: retained, expiredVersionIds: [...s1.meta.expiredVersionIds, ...gone.map((v) => v.id)] },
    };
    const expired = gone.map((v) => v.id);
    return {
      state: next, outcome: { status: 'ok', expired, retained: retained.map((v) => v.id) },
      trace: [traceEvent('table-format', 'metadata', 'expire-versions', [], { expired: expired.length, retained: retained.length })],
    };
  } catch (e) {
    return rej(`error inesperado: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export interface DeleteResult { readonly state: TableState; readonly deleted: readonly string[]; readonly kept: readonly string[]; readonly trace: readonly TraceEvent[] }

/** Elimina archivos de versiones expiradas que ninguna versión retenida referencia (I12). */
export function deleteExpiredFiles(state: TableState): DeleteResult {
  const s1 = tick(state);
  const refs = referencedPaths(s1.meta);
  const unsafe = s1.hooks.deleteReferencedOnExpire === true; // MUTACIÓN (solo pruebas): ignora las referencias retenidas.
  const toDelete = s1.pendingDeletion.filter((p) => (unsafe || !refs.has(p)) && s1.store.objects.has(p));
  const kept = s1.pendingDeletion.filter((p) => refs.has(p) && !unsafe);
  return {
    state: { ...s1, store: removeObjects(s1.store, toDelete), pendingDeletion: [] },
    deleted: toDelete, kept,
    trace: [traceEvent('table-format', 'storage', 'delete-expired-files', [], { deleted: toDelete.length, keptReferenced: kept.length })],
  };
}

export interface CleanResult {
  readonly state: TableState;
  readonly status: 'ok' | 'rejected';
  readonly reason?: string;
  readonly deleted: readonly string[];
  /** Huérfanos que se conservan porque su antigüedad no alcanza el umbral. */
  readonly protectedByThreshold: readonly string[];
  readonly trace: readonly TraceEvent[];
}

/** Limpia huérfanos más antiguos que el umbral (en ticks lógicos). Nunca toca archivos referenciados por versiones retenidas. */
export function cleanOrphans(state: TableState, opts: { olderThanTicks: number }): CleanResult {
  const c = checkBoundedInt(opts?.olderThanTicks, 0, 1_000_000_000);
  if (!c.ok) return { state, status: 'rejected', reason: `olderThanTicks ${c.reason}`, deleted: [], protectedByThreshold: [], trace: [] };
  const s1 = tick(state);
  const refs = referencedPaths(s1.meta);
  const pending = new Set(s1.pendingDeletion);
  const prefix = `${s1.meta.tableId}/`;
  const deleted: string[] = [], protectedPaths: string[] = [];
  for (const [path, o] of s1.store.objects) {
    if (!path.startsWith(prefix) || refs.has(path) || pending.has(path)) continue;
    if (s1.clock - o.writtenAt >= c.value) deleted.push(path);
    else protectedPaths.push(path);
  }
  return {
    state: { ...s1, store: removeObjects(s1.store, deleted) }, status: 'ok', deleted, protectedByThreshold: protectedPaths,
    trace: [traceEvent('table-format', 'storage', 'clean-orphans', [], { deleted: deleted.length, protectedByThreshold: protectedPaths.length, thresholdTicks: c.value })],
  };
}
