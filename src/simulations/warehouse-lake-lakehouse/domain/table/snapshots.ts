/**
 * Snapshots, time travel, rollback y lectura lógica de una versión (manifiesto + archivos de borrado).
 * I7: una versión histórica nunca se resuelve con el estado vigente; una versión no disponible es `unavailable`.
 */
import type {
  CommitOutcome, FileIO, FileRef, ObjectStore, Row, SnapshotLookup, TableReader, TableSnapshot, UnavailableReason,
} from '../contract';
import {
  appendVersion, dataFileOf, fieldNameById, referencedPaths, snapshotFromVersion, tick, traceEvent, versionById,
  versionPaths,
} from './metadata';
import type { PublishResult, TableState, Version } from './types';

export function snapshotOf(state: TableState, version: number | 'current'): SnapshotLookup {
  if (state.storeLost) return { status: 'unavailable', reason: 'store-lost' };
  let id: number | null;
  if (version === 'current') id = state.meta.current;
  else if (typeof version === 'number' && Number.isSafeInteger(version) && version >= 0) id = version;
  else id = null;
  if (id === null) return { status: 'unavailable', reason: 'unknown-version' };
  const v = versionById(state.meta, id);
  if (v !== null) return { status: 'ok', snapshot: snapshotFromVersion(state.meta, v) };
  const reason: UnavailableReason = state.meta.expiredVersionIds.includes(id) ? 'expired' : 'unknown-version';
  return { status: 'unavailable', reason };
}

export const storeOf = (state: TableState): ObjectStore => state.store;

/** Reemplaza el almacén (p. ej. B1 reescribe un archivo fuera del protocolo, o se comparte entre tablas). */
export const replaceStore = (state: TableState, store: ObjectStore): TableState => ({ ...state, store });

/** Incidente de pérdida del almacén: todas las versiones se pierden (time travel ≠ backup). */
export const loseStore = (state: TableState): TableState => ({ ...state, store: { objects: new Map() }, storeLost: true });

export function tableReader(state: TableState): TableReader {
  return {
    snapshotOf: (tableId, version) =>
      tableId !== state.meta.tableId ? { status: 'unavailable', reason: 'unknown-table' } : snapshotOf(state, version),
    currentVersion: (tableId) => (tableId !== state.meta.tableId || state.storeLost ? null : state.meta.current),
    retainedVersions: (tableId) => (tableId !== state.meta.tableId || state.storeLost ? [] : state.meta.versions.map((v) => v.id)),
  };
}

/* ───────────── Lectura lógica ───────────── */

export interface TaggedRow {
  readonly row: Row;
  readonly path: string;
  readonly pos: number;
  readonly ref: FileRef;
}
export type TaggedRead =
  | { readonly ok: true; readonly rows: readonly TaggedRow[]; readonly filesRead: number }
  | { readonly ok: false; readonly reason: 'missing-file' | 'corrupt-file'; readonly path: string };

/** Lee las filas de una instantánea aplicando archivos de borrado (posición y claves). */
export function readTagged(store: ObjectStore, snap: TableSnapshot, io: FileIO): TaggedRead {
  const posDel = new Map<string, Set<number>>();
  const eqDel: { names: string[]; keys: Set<string>; before: number }[] = [];
  for (const d of snap.deleteFiles) {
    const f = store.objects.get(d.path);
    if (f === undefined) return { ok: false, reason: 'missing-file', path: d.path };
    if (d.kind === 'position') {
      const s = posDel.get(d.target) ?? new Set<number>();
      for (const p of d.positions) s.add(p);
      posDel.set(d.target, s);
    } else {
      const names = d.keyFieldIds.map((id) => fieldNameById(snap.schema, id) ?? '');
      eqDel.push({ names, keys: new Set(d.keys.map((k) => JSON.stringify(k))), before: d.appliesBeforeVersion });
    }
  }
  const rows: TaggedRow[] = [];
  for (const ref of snap.files) {
    const file = dataFileOf(store, ref.path);
    if (file === null) return { ok: false, reason: 'missing-file', path: ref.path };
    if (file.corrupt) return { ok: false, reason: 'corrupt-file', path: ref.path };
    const del = posDel.get(ref.path);
    io.read(file, snap.schema).forEach((row, pos) => {
      if (del?.has(pos)) return;
      for (const e of eqDel) {
        if (ref.addedInVersion < e.before && e.keys.has(JSON.stringify(e.names.map((n) => row[n] ?? null)))) return;
      }
      rows.push({ row, path: ref.path, pos, ref });
    });
  }
  return { ok: true, rows, filesRead: snap.files.length };
}

export type ReadTableResult =
  | { readonly status: 'ok'; readonly versionId: number; readonly rows: readonly Row[]; readonly filesRead: number; readonly deleteFilesApplied: number }
  | { readonly status: 'unavailable'; readonly reason: UnavailableReason }
  | { readonly status: 'error'; readonly reason: 'missing-file' | 'corrupt-file'; readonly path: string };

/** Lectura simple de una versión (time travel). Nunca lanza; nunca devuelve el vigente para otra versión. */
export function readTable(state: TableState, version: number | 'current', io: FileIO): ReadTableResult {
  try {
    const look = snapshotOf(state, version);
    if (look.status === 'unavailable') return look;
    const r = readTagged(state.store, look.snapshot, io);
    if (!r.ok) return { status: 'error', reason: r.reason, path: r.path };
    return {
      status: 'ok', versionId: look.snapshot.versionId, rows: r.rows.map((t) => t.row), filesRead: r.filesRead,
      deleteFilesApplied: look.snapshot.deleteFiles.length,
    };
  } catch {
    return { status: 'error', reason: 'corrupt-file', path: '' };
  }
}

/* ───────────── Rollback ───────────── */

/** Rollback = publicar una versión NUEVA con el manifiesto de una anterior retenida (no borra historial). */
export function rollback(state: TableState, toVersion: number, writerId = 'rollback'): PublishResult {
  const abort = (detail: string, s: TableState = state): PublishResult => ({
    state: s, outcome: { status: 'aborted', reason: 'invariant', detail, conflictKeys: [], orphans: [] }, trace: [],
  });
  try {
    if (state.storeLost) return abort('almacén perdido: no hay versiones que restaurar');
    if (typeof toVersion !== 'number' || !Number.isSafeInteger(toVersion)) return abort('versión destino inválida');
    const target = versionById(state.meta, toVersion);
    if (target === null) {
      return abort(state.meta.expiredVersionIds.includes(toVersion) ? `la versión ${toVersion} expiró` : `la versión ${toVersion} no existe`);
    }
    if (state.meta.current === toVersion) return abort('la versión destino ya es la vigente');
    const missing = versionPaths(target).find((p) => !state.store.objects.has(p));
    if (missing !== undefined) return abort(`la versión ${toVersion} referencia un archivo inexistente (${missing})`);
    const s1 = tick(state);
    const id = s1.meta.lastVersionId + 1;
    const v: Version = {
      id, parent: state.meta.current, schemaId: target.schemaId, manifest: target.manifest, deleteFiles: target.deleteFiles,
      committedAt: s1.clock, operation: 'rollback', writerId,
      summary: { ...target.summary, filesAdded: 0, filesRemoved: 0, bytesWritten: 0, rolledBackTo: toVersion },
      footprint: { kind: 'rollback', writeKeys: [], insertKeys: [], removedFiles: [], targetFiles: [], partitions: 'all', overwrite: true, schemaChange: true },
    };
    const outcome: CommitOutcome = { status: 'committed', versionId: id, retries: 0 };
    return {
      state: appendVersion(s1, v, s1.meta.schemas), outcome,
      trace: [traceEvent('table-format', 'metadata', 'rollback', [`manifest@V${toVersion}`], { versionId: id, restoredFrom: toVersion })],
    };
  } catch (e) {
    return abort(`error inesperado: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/* ───────────── Clasificación y verificación (insumo de vistas y pruebas) ───────────── */

export type FileStatus = 'active' | 'retained' | 'obsolete' | 'orphan';
export interface ClassifiedFile { readonly path: string; readonly status: FileStatus; readonly writtenAt: number; readonly sizeBytes: number }

export function classifyFiles(state: TableState): ClassifiedFile[] {
  const prefix = `${state.meta.tableId}/`;
  const cur = state.meta.versions.find((v) => v.id === state.meta.current);
  const active = new Set(cur ? versionPaths(cur) : []);
  const retained = referencedPaths(state.meta);
  const pending = new Set(state.pendingDeletion);
  const out: ClassifiedFile[] = [];
  for (const [path, o] of state.store.objects) {
    if (!path.startsWith(prefix)) continue;
    const status: FileStatus = active.has(path) ? 'active' : retained.has(path) ? 'retained' : pending.has(path) ? 'obsolete' : 'orphan';
    out.push({ path, status, writtenAt: o.writtenAt, sizeBytes: o.sizeBytes });
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : 1));
}

/** I8: referencias de versiones retenidas a archivos inexistentes (vacío en un escenario válido). */
export function danglingReferences(state: TableState): { versionId: number; path: string }[] {
  const out: { versionId: number; path: string }[] = [];
  for (const v of state.meta.versions) for (const p of versionPaths(v)) if (!state.store.objects.has(p)) out.push({ versionId: v.id, path: p });
  return out;
}
