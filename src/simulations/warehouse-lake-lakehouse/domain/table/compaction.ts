/**
 * Compactación: reescribe N archivos pequeños en archivos de tamaño objetivo como una versión nueva
 * (`operation: 'compact'`, mismo conjunto lógico, I4). Los archivos antiguos siguen referenciados por versiones retenidas.
 * Un fallo durante la compactación (`fault`) deja huérfanos y `current` intacto.
 */
import { checkBoundedInt } from '../../../../shared/numeric';
import type { Row } from '../contract';
import { partitionLabel, snapshotFromVersion } from './metadata';
import { Alloc, buildRows, finish, reject } from './planning';
import type { PlanResult } from './planning';
import { readTagged } from './snapshots';
import type { ConflictPolicy, TableWriteRequest } from './types';

export const DEFAULT_TARGET_FILE_BYTES = 1000;

export interface CompactOptions {
  readonly tableId: string;
  readonly writerId: string;
  readonly baseVersion: number;
  readonly policy?: ConflictPolicy;
  readonly targetFileBytes?: number;
  readonly fault?: TableWriteRequest['fault'];
  readonly faultAfterFiles?: number;
}

export function compactRequest(o: CompactOptions): TableWriteRequest {
  return {
    tableId: o.tableId, writerId: o.writerId, baseVersion: o.baseVersion, kind: 'compact', mode: 'cow', changes: [],
    policy: o.policy ?? 'abort', targetFileBytes: o.targetFileBytes ?? DEFAULT_TARGET_FILE_BYTES, fault: o.fault, faultAfterFiles: o.faultAfterFiles,
  };
}

export function planCompaction(a: Alloc): PlanResult {
  const { req, schema, base, state, io } = a.ctx;
  const t = checkBoundedInt(req.targetFileBytes ?? DEFAULT_TARGET_FILE_BYTES, 1, 1_000_000_000);
  if (!t.ok) return reject(`targetFileBytes ${t.reason}`);
  const target = t.value;
  const groups = new Map<string, typeof base.manifest[number][]>();
  for (const f of base.manifest) {
    if (f.sizeBytes >= target) continue;
    const l = partitionLabel(f.partition);
    groups.set(l, [...(groups.get(l) ?? []), f]);
  }
  const chosen = [...groups.values()].filter((g) => g.length >= 2);
  if (chosen.length === 0) return reject('sin archivos pequeños que compactar (se necesitan al menos 2 por partición)');
  const read = readTagged(state.store, snapshotFromVersion(state.meta, base), io);
  if (!read.ok) return reject(`archivo inexistente o corrupto en la versión base (${read.path})`);
  const byPath = new Map<string, Row[]>();
  for (const r of read.rows) byPath.set(r.path, [...(byPath.get(r.path) ?? []), r.row]);
  const removed = new Set<string>();
  const added = chosen.flatMap((g) => {
    for (const f of g) removed.add(f.path);
    const rows = g.flatMap((f) => byPath.get(f.path) ?? []);
    const avg = Math.max(1, Math.ceil(g.reduce((s, f) => s + f.sizeBytes, 0) / Math.max(1, g.reduce((s, f) => s + f.rowCount, 0))));
    return buildRows(a, rows, schema, Math.max(1, Math.floor(target / avg)));
  });
  const keepFiles = base.manifest.filter((f) => !removed.has(f.path));
  const parts = [...new Set([...base.manifest.filter((f) => removed.has(f.path)).map((f) => partitionLabel(f.partition)), ...added.map((n) => partitionLabel(n.ref.partition))])].sort();
  return finish(a, {
    operation: 'compact', keepFiles, newFiles: added,
    // R1-06: un archivo de borrado por igualdad solo se conserva si aún afecta a algún archivo que se queda (los reescritos ya lo aplicaron).
    keepDeletes: base.deleteFiles.filter((d) => (d.kind === 'position' ? !removed.has(d.target) : keepFiles.some((f) => f.addedInVersion < d.appliesBeforeVersion))), newDeletes: [],
    footprint: { kind: 'compact', writeKeys: [], insertKeys: [], removedFiles: [...removed], targetFiles: [], partitions: parts, overwrite: false, schemaChange: false },
    totalRows: read.rows.length, filesRemoved: removed.size,
  });
}
