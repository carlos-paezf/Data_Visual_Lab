/**
 * Estrategias de escritura: append, overwrite (tabla o partición), merge/upsert, update y delete con Copy-on-Write
 * (reescribe los archivos afectados) o Merge-on-Read (archivos de borrado por posición o por clave).
 * I10: ninguna estrategia duplica efectos; se trabaja sobre un único mapa lógico por clave.
 */
import type { FileRef, Row, RowChange, Scalar, Schema } from '../contract';
import { keyNames, keyTupleString, normalizeRow, partitionLabel, partitionMatches, rowKeyString, snapshotFromVersion } from './metadata';
import { planCompaction } from './compaction';
import { planSchemaChange } from './schemaEvolution';
import { Alloc, buildEqualityDelete, buildPositionDelete, buildRows, finish, reject } from './planning';
import type { BuiltDelete, PlanCtx, PlanResult } from './planning';
import { readTagged } from './snapshots';
import type { TaggedRow } from './snapshots';
import type { Footprint, TableState, TableWriteRequest, Version } from './types';

export function planWrite(state: TableState, req: TableWriteRequest, base: Version, io: PlanCtx['io'], tick: number): PlanResult {
  const schema = state.meta.schemas[base.schemaId] as Schema;
  const ctx: PlanCtx = { state, io, req, base, schema, tick };
  const a = new Alloc(ctx);
  switch (req.kind) {
    case 'append': return planAppend(a);
    case 'overwrite': return planOverwrite(a);
    case 'merge': case 'update': case 'delete': return planDml(a);
    case 'compact': return planCompaction(a);
    case 'schema': return planSchemaChange(a);
    default: return reject(`tipo de escritura desconocido «${String(req.kind)}»`);
  }
}

const fp = (kind: Footprint['kind'], p: Partial<Footprint>): Footprint => ({
  kind, writeKeys: [], insertKeys: [], removedFiles: [], targetFiles: [], partitions: [], overwrite: false, schemaChange: false, ...p,
});

function normalizeAll(rows: readonly unknown[], schema: Schema): { ok: true; rows: Row[] } | { ok: false; detail: string } {
  const out: Row[] = [];
  for (const r of rows) {
    const n = normalizeRow(r, schema);
    if (!n.ok) return { ok: false, detail: n.detail };
    out.push(n.row);
  }
  return { ok: true, rows: out };
}

function insertsOf(changes: readonly RowChange[]): { rows: unknown[] } | { error: string } {
  const rows: unknown[] = [];
  for (const c of changes) {
    if (c.op !== 'insert') return { error: `esta escritura solo admite inserciones (se recibió «${String(c.op)}»)` };
    rows.push(c.row);
  }
  return { rows };
}

const labelsOf = (files: readonly { ref: FileRef }[]): string[] => [...new Set(files.map((f) => partitionLabel(f.ref.partition)))].sort();

/* ───────────── append ───────────── */

function planAppend(a: Alloc): PlanResult {
  const { req, schema, base, state, io } = a.ctx;
  if (req.changes.length === 0) return reject('append sin filas');
  const ins = insertsOf(req.changes);
  if ('error' in ins) return reject(ins.error);
  const norm = normalizeAll(ins.rows, schema);
  if (!norm.ok) return reject(norm.detail);
  const names = keyNames(schema);
  const snap = snapshotFromVersion(state.meta, base);
  const existing = new Set<string>();
  let total = Number(base.summary['totalRows'] ?? 0);
  if (names.length > 0) {
    const read = readTagged(state.store, snap, io);
    if (!read.ok) return reject(`archivo inexistente o corrupto en la versión base (${read.path})`);
    for (const t of read.rows) existing.add(rowKeyString(t.row, names));
    total = read.rows.length;
  }
  const seen = new Set<string>();
  for (const r of norm.rows) {
    if (names.length === 0) break;
    const k = rowKeyString(r, names);
    if (existing.has(k) || seen.has(k)) return reject(`clave duplicada ${k}`);
    seen.add(k);
  }
  const newFiles = buildRows(a, norm.rows, schema);
  return finish(a, {
    operation: 'append', keepFiles: base.manifest, newFiles, keepDeletes: base.deleteFiles, newDeletes: [],
    footprint: fp('append', { insertKeys: [...seen], partitions: labelsOf(newFiles) }),
    totalRows: total + norm.rows.length, filesRemoved: 0, counts: { inserted: norm.rows.length },
  });
}

/* ───────────── overwrite ───────────── */

function planOverwrite(a: Alloc): PlanResult {
  const { req, schema, base, state, io } = a.ctx;
  const ins = insertsOf(req.changes);
  if ('error' in ins) return reject(ins.error);
  const norm = normalizeAll(ins.rows, schema);
  if (!norm.ok) return reject(norm.detail);
  const spec = state.meta.partitionSpec;
  const want = req.overwritePartition;
  let removed: readonly FileRef[];
  let kept: readonly FileRef[];
  let wantLabel: string | null = null;
  if (want === undefined) {
    removed = base.manifest; kept = [];
  } else {
    if (want === null || typeof want !== 'object' || Array.isArray(want) || Object.keys(want).length === 0) return reject('overwritePartition inválida');
    if (spec.length === 0) return reject('la tabla no está particionada: no hay partición que sobrescribir');
    for (const [k, v] of Object.entries(want)) {
      if (!spec.includes(k)) return reject(`«${k}» no es columna de partición`);
      if (typeof v !== 'string') return reject(`valor de partición de «${k}» inválido`);
    }
    for (const r of norm.rows) {
      for (const [k, v] of Object.entries(want)) if (String(r[k] ?? null) !== v) return reject(`la fila ${JSON.stringify(r)} no pertenece a la partición sobrescrita`);
    }
    removed = base.manifest.filter((f) => partitionMatches(f.partition, want));
    kept = base.manifest.filter((f) => !partitionMatches(f.partition, want));
    wantLabel = partitionLabel(want);
  }
  const names = keyNames(schema);
  const keptRows: TaggedRow[] = [];
  if (names.length > 0 || kept.length > 0) {
    const read = readTagged(state.store, { ...snapshotFromVersion(state.meta, base), files: kept }, io);
    if (!read.ok) return reject(`archivo inexistente o corrupto (${read.path})`);
    keptRows.push(...read.rows);
  }
  if (names.length > 0) {
    const seen = new Set(keptRows.map((t) => rowKeyString(t.row, names)));
    for (const r of norm.rows) {
      const k = rowKeyString(r, names);
      if (seen.has(k)) return reject(`clave duplicada ${k}`);
      seen.add(k);
    }
  }
  const removedPaths = new Set(removed.map((f) => f.path));
  const keepDeletes = base.deleteFiles.filter((d) => d.kind !== 'position' || !removedPaths.has(d.target));
  const keepDeletesFinal = want === undefined ? [] : keepDeletes;
  const newFiles = buildRows(a, norm.rows, schema);
  // N3: el overwrite registra las claves que inserta, para que un borrado/actualización concurrente de esas claves conflictúe por clave.
  const insertKeys = names.length > 0 ? norm.rows.map((r) => rowKeyString(r, names)) : [];
  const labels = want === undefined ? 'all' as const : [...new Set([...labelsOf(newFiles), ...removed.map((f) => partitionLabel(f.partition)), ...(wantLabel === null ? [] : [wantLabel])])].sort();
  return finish(a, {
    operation: 'overwrite', keepFiles: kept, newFiles, keepDeletes: keepDeletesFinal, newDeletes: [],
    footprint: fp('overwrite', { insertKeys, removedFiles: [...removedPaths], partitions: labels, overwrite: true }),
    totalRows: keptRows.length + norm.rows.length, filesRemoved: removed.length, counts: { inserted: norm.rows.length },
  });
}

/* ───────────── update / delete / merge (CoW y MoR) ───────────── */

interface Entry { row: Row; origin: TaggedRow | null }

function planDml(a: Alloc): PlanResult {
  const { req, schema, base, state, io } = a.ctx;
  const names = keyNames(schema);
  if (names.length === 0) return reject('la tabla no declara clave lógica: no admite update/delete/merge');
  if (req.mode !== 'cow' && req.mode !== 'mor') return reject(`modo desconocido «${String(req.mode)}»`);
  if (req.changes.length === 0) return reject('escritura sin cambios');
  const kind = req.kind;
  const read = readTagged(state.store, snapshotFromVersion(state.meta, base), io);
  if (!read.ok) return reject(`archivo inexistente o corrupto en la versión base (${read.path})`);
  const logical = new Map<string, Entry>();
  for (const t of read.rows) logical.set(rowKeyString(t.row, names), { row: t.row, origin: t });
  const baseKeys = new Set(logical.keys());
  // G01-D1: claves PEDIDAS por update/delete que no existen en la base del escritor. Entran en la huella (writeKeys) para que choquen
  // con las claves insertadas por una escritura concurrente: un retry no debe borrar/modificar filas que el borrador no vio.
  const requestedAbsent = new Set<string>();
  const removedOrigins = new Set<TaggedRow>();
  const drop = (e: Entry): void => { if (e.origin !== null) removedOrigins.add(e.origin); };

  for (const c of req.changes) {
    if (c === null || typeof c !== 'object') return reject('cambio inválido');
    if (c.op === 'insert') {
      if (kind !== 'merge') return reject(`«${kind}» no admite inserciones; use merge o append`);
      const n = normalizeRow(c.row, schema);
      if (!n.ok) return reject(n.detail);
      const k = rowKeyString(n.row, names);
      const ex = logical.get(k);
      if (ex !== undefined) drop(ex);
      logical.set(k, { row: n.row, origin: null });
    } else if (c.op === 'update') {
      if (kind === 'delete') return reject('«delete» no admite actualizaciones');
      if (!Array.isArray(c.key) || c.key.length !== names.length) return reject('clave de actualización inválida');
      if (c.set === null || typeof c.set !== 'object' || Object.keys(c.set).length === 0) return reject('actualización sin columnas');
      const k = keyTupleString(c.key as readonly Scalar[]);
      const ex = logical.get(k);
      if (ex === undefined) { requestedAbsent.add(k); continue; }
      for (const [col, v] of Object.entries(c.set)) {
        if (names.includes(col) && v !== ex.row[col]) return reject(`no se puede cambiar la clave («${col}»)`);
      }
      const n = normalizeRow({ ...ex.row, ...c.set }, schema);
      if (!n.ok) return reject(n.detail);
      drop(ex);
      logical.set(k, { row: n.row, origin: null });
    } else if (c.op === 'delete') {
      if (kind === 'update') return reject('«update» no admite borrados');
      if (!Array.isArray(c.key) || c.key.length !== names.length) return reject('clave de borrado inválida');
      const k = keyTupleString(c.key as readonly Scalar[]);
      const ex = logical.get(k);
      if (ex === undefined) { requestedAbsent.add(k); continue; }
      drop(ex);
      logical.delete(k);
    } else {
      return reject(`operación desconocida «${String((c as { op: unknown }).op)}»`);
    }
  }

  const newRows: Row[] = [];
  const insertedKeys: string[] = [], updatedKeys: string[] = [];
  for (const [k, e] of logical) {
    if (e.origin !== null) continue;
    newRows.push(e.row);
    (baseKeys.has(k) ? updatedKeys : insertedKeys).push(k);
  }
  const deletedKeys = [...baseKeys].filter((k) => !logical.has(k));
  if (removedOrigins.size === 0 && newRows.length === 0) return reject('ningún cambio efectivo (las claves no existen)');

  // Una clave pedida ausente que otro cambio del mismo lote inserta (merge) ya figura en insertKeys: no se duplica.
  const writeKeys = [...new Set([...updatedKeys, ...deletedKeys, ...[...requestedAbsent].filter((k) => !baseKeys.has(k) && !insertedKeys.includes(k))])];
  const counts = { inserted: insertedKeys.length, updated: updatedKeys.length, deleted: deletedKeys.length };
  const bySource = new Map<string, TaggedRow[]>();
  for (const t of removedOrigins) bySource.set(t.path, [...(bySource.get(t.path) ?? []), t]);

  if (req.mode === 'cow') {
    const affected = [...bySource.keys()];
    const affectedSet = new Set(affected);
    const survivors = new Map<string, Row[]>();
    for (const t of read.rows) {
      if (!affectedSet.has(t.path) || removedOrigins.has(t)) continue;
      survivors.set(t.path, [...(survivors.get(t.path) ?? []), t.row]);
    }
    const built = affected.flatMap((p) => buildRows(a, survivors.get(p) ?? [], schema));
    const added = [...built, ...buildRows(a, newRows, schema)];
    const keepFiles = base.manifest.filter((f) => !affectedSet.has(f.path));
    const keepDeletes = base.deleteFiles.filter((d) => d.kind !== 'position' || !affectedSet.has(d.target));
    return finish(a, {
      operation: kind, keepFiles, newFiles: added, keepDeletes, newDeletes: [],
      footprint: fp(kind, { writeKeys, insertKeys: insertedKeys, removedFiles: affected, partitions: labelsFor(base.manifest, affectedSet, added) }),
      totalRows: logical.size, filesRemoved: affected.length, counts,
    });
  }

  // Merge-on-Read: archivos de borrado; los archivos de datos afectados NO se reescriben.
  const newDeletes: BuiltDelete[] = [];
  const targets: string[] = [];
  const kindDel = req.deleteKind ?? 'position';
  if (kindDel !== 'position' && kindDel !== 'equality') return reject(`deleteKind desconocido «${String(kindDel)}»`);
  if (removedOrigins.size > 0) {
    if (kindDel === 'position') {
      for (const [path, ts] of bySource) { newDeletes.push(buildPositionDelete(a, path, ts.map((t) => t.pos))); targets.push(path); }
    } else {
      const keys = [...removedOrigins].map((t) => names.map((n) => t.row[n] ?? null));
      newDeletes.push(buildEqualityDelete(a, schema.keyIds, names, keys));
    }
  }
  const added = buildRows(a, newRows, schema);
  // N3: un borrado por IGUALDAD no tiene archivo objetivo, pero sí toca las particiones de las filas que coinciden con el predicado en
  // el snapshot base (y, al rebasar, se recalcula contra el snapshot nuevo porque el plan se vuelve a construir). Así «overwrite contra
  // cualquier escritura en la misma partición» (A5) aplica también a los borrados por igualdad.
  const touched = new Set<string>([...targets, ...bySource.keys()]);
  return finish(a, {
    operation: kind, keepFiles: base.manifest, newFiles: added, keepDeletes: base.deleteFiles, newDeletes,
    footprint: fp(kind, { writeKeys, insertKeys: insertedKeys, targetFiles: targets, partitions: labelsFor(base.manifest, touched, added) }),
    totalRows: logical.size, filesRemoved: 0, counts,
  });
}

function labelsFor(manifest: readonly FileRef[], paths: ReadonlySet<string>, added: readonly { ref: FileRef }[]): string[] {
  const ls = manifest.filter((f) => paths.has(f.path)).map((f) => partitionLabel(f.partition));
  return [...new Set([...ls, ...labelsOf(added)])].sort();
}
