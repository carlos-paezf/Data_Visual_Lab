/**
 * `E13-writes` (capítulo 13, Escrituras y compactación). Todo sale del motor real (B2: `stage`/`publish`, estrategias de escritura,
 * `compactRequest`, `cleanOrphans`) y del oráculo independiente; ninguna cifra se escribe a mano. Perfil `lakehouse` en todas las variantes.
 *  - `estrategias`: append, merge (upsert), overwrite de partición y overwrite de tabla sobre una tabla particionada por `fecha`.
 *  - `cow-vs-mor`: la misma actualización y el mismo borrado en tres tablas gemelas: Copy-on-Write, Merge-on-Read por posición y por igualdad.
 *  - `archivos-pequenos`: muchos appends diminutos → muchos archivos; compactación; efecto en archivos abiertos y en bytes SIMULADOS leídos.
 *  - `fallo-y-limpieza`: compactación que falla antes del CAS (huérfanos, `current` intacto), compactación en conflicto con un UPDATE (A5),
 *    limpieza de huérfanos con umbral de antigüedad que protege una escritura en curso (I13) y compactación que sí publica.
 * Nada lanza: un parámetro inválido es `{ status: 'rejected', reason }` (I15).
 */
import type { CommitOutcome, Row, RowChange } from '../domain/contract';
import type { HistoryEntry, OracleSource } from '../domain/reference';
import { toJson, type Json, type JsonObject, type StepSpec } from '../domain/run';
import { FACT_SCHEMA, Q_TOTAL, S0_INITIAL_ROWS, S0_MASTER } from '../domain/scenario';
import { stepFromTraceEvent } from '../domain/steps';
import { cleanOrphans, compactRequest, createTable, publish, stage, tableReader, type StageHandle, type TableState, type TableWriteRequest } from '../domain/table';
import type { ClientRow, Query } from '../domain/types';
import { createSteps, done, managedObs, prepare, reqOf, scriptedEngine, traceSteps } from './scenarios-d-a-kit';
import type { EBuilders } from './scenarios-e';
import type { RunResult, ScenarioOptions } from './scenarios-run';
import { DIMS, guard, io, Session } from './scenarios-run';

export const E13_VARIANTS = { estrategias: 'lakehouse', 'cow-vs-mor': 'lakehouse', 'archivos-pequenos': 'lakehouse', 'fallo-y-limpieza': 'lakehouse' } as const;
export type E13Variant = keyof typeof E13_VARIANTS;

/** Decisión del escenario (no resultado): bajo este tamaño SIMULADO un archivo de datos se marca «pequeño». */
export const E13_SMALL_FILE_BYTES = 100;
/** Decisión del escenario: tamaño objetivo de la compactación (bytes SIMULADOS; el valor por defecto del dominio). */
export const E13_TARGET_BYTES = 1000;

const row = (txn: string, cliente: string, importe: number, fecha: string): Row => ({ txn, cliente, importe, fecha });
export const R_T008 = row('T008', 'C01', 20000, '2026-12-04');
export const R_T009 = row('T009', 'C02', 40000, '2026-12-05');
export const R_T010 = row('T010', 'C03', 30000, '2026-12-05');
export const R_T011 = row('T011', 'C01', 25000, '2026-12-06');
export const R_T012 = row('T012', 'C02', 10000, '2026-12-06');
const ins = (rows: readonly Row[]): RowChange[] => rows.map((r) => ({ op: 'insert' as const, row: r }));
const INITIAL = S0_INITIAL_ROWS;

/** Consultas: total y total de ventas ≥ 60000 (la segunda se beneficia de las estadísticas de los archivos pequeños). */
export const E13_Q_BIG = (table: string): Query => ({ table, select: [], filters: [{ column: 'importe', op: '>=', value: 60000 }], groupBy: [], aggregates: [{ fn: 'sum', column: 'importe' }] });
export const E13_Q_TOTAL = (table: string): Query => ({ ...Q_TOTAL, table });

const oracleOf = (initial: readonly Row[], entries: readonly HistoryEntry[]): OracleSource => ({
  kind: 'history', history: { schema: FACT_SCHEMA, initial, entries }, dimensions: S0_MASTER as readonly ClientRow[],
});

/* ───────────── Armazón común ───────────── */

interface Tbl { readonly id: string; readonly label: string; readonly mode: 'cow' | 'mor'; readonly deleteKind: 'position' | 'equality' | null; st: TableState }
interface Op {
  readonly n: number; readonly table: string; readonly label: string; readonly kind: string; readonly mode: string; readonly status: 'committed' | 'aborted';
  readonly version: number | null; readonly reason: string | null; readonly filesAdded: number; readonly filesRemoved: number; readonly deleteFilesAdded: number;
  readonly bytesWritten: number; readonly orphans: number;
}
interface Box { tabs: Tbl[]; cur: number; staged: Set<string>; ops: Op[] }

function harness(variant: string, seed: number, opts: ScenarioOptions, specs: readonly { id: string; label: string; mode: 'cow' | 'mor'; deleteKind?: 'position' | 'equality'; partitionSpec?: readonly string[]; rowsPerFile: number }[]): { s: Session; box: Box } | string {
  const tabs: Tbl[] = [];
  const traces: { trace: ReturnType<typeof createTable> }[] = [];
  for (const sp of specs) {
    const created = createTable({ tableId: sp.id, schema: FACT_SCHEMA, profile: 'lakehouse', fileFormat: 'parquet', partitionSpec: sp.partitionSpec, rowsPerFile: sp.rowsPerFile, rowsPerGroup: 2 });
    if (created.status !== 'ok') return created.reason;
    tabs.push({ id: sp.id, label: sp.label, mode: sp.mode, deleteKind: sp.deleteKind ?? null, st: created.state });
    traces.push({ trace: created });
  }
  const box: Box = { tabs, cur: 0, staged: new Set(), ops: [] };
  const eng = scriptedEngine({
    profile: 'lakehouse', format: 'parquet',
    ctx: () => ({ profile: 'lakehouse', store: box.tabs[box.cur].st.store, reader: tableReader(box.tabs[box.cur].st), dimensions: DIMS }),
    // Un archivo escrito pero aún no referenciado es «candidato» mientras su escritura sigue en curso; si no se publica, queda huérfano.
    observe: () => {
      const o = managedObs(box.tabs.map((t) => t.st), box.cur, box.tabs[box.cur].st, meta(box));
      const physical: Record<string, Json> = {};
      for (const [k, v] of Object.entries(o.physical)) physical[k] = box.staged.has(k) && (v as JsonObject)['status'] === 'orphan' ? { ...(v as JsonObject), status: 'candidate' } : v;
      return { ...o, physical };
    },
  });
  const s = new Session({ scenarioId: 'E13-writes', profile: 'lakehouse', seed, params: { variantId: variant }, keyframeEvery: opts.keyframeEvery }, eng);
  box.tabs.forEach((t, i) => { box.cur = i; const c = traces[i].trace; if (c.status === 'ok') createSteps(s, c.trace, t.st); });
  box.cur = 0;
  return { s, box };
}

/** Metadatos propios del capítulo (los lee la vista): tablas, decisiones del escenario y bitácora de operaciones de escritura. */
function meta(box: Box): Record<string, Json> {
  return {
    e13: toJson({
      main: box.tabs[box.cur].id, smallFileBytes: E13_SMALL_FILE_BYTES, targetFileBytes: E13_TARGET_BYTES,
      tables: box.tabs.map((t) => ({ id: t.id, label: t.label, mode: t.mode, deleteKind: t.deleteKind, current: t.st.meta.current })),
      ops: box.ops,
    }),
  };
}

function stageW(s: Session, box: Box, ti: number, req: TableWriteRequest, label: string): StageHandle {
  box.cur = ti;
  const t = box.tabs[ti];
  const r = stage(t.st, req, io);
  t.st = r.state;
  r.handle.stagedPaths.forEach((p) => box.staged.add(p));
  traceSteps(s, r.trace, req, label, 'all');
  return r.handle;
}

function publishW(s: Session, box: Box, ti: number, handle: StageHandle, label: string): CommitOutcome {
  box.cur = ti;
  const t = box.tabs[ti];
  const r = publish(t.st, handle);
  t.st = r.state;
  handle.stagedPaths.forEach((p) => box.staged.delete(p));
  const sum = handle.candidate?.summary ?? {};
  const n = (k: string): number => Number(sum[k] ?? 0);
  box.ops.push({
    n: box.ops.length + 1, table: t.id, label, kind: handle.req.kind, mode: handle.req.kind === 'compact' || handle.req.kind === 'append' || handle.req.kind === 'overwrite' ? 'cow' : handle.req.mode,
    status: r.outcome.status, version: r.outcome.status === 'committed' ? r.outcome.versionId : null, reason: r.outcome.status === 'aborted' ? `${r.outcome.reason}: ${r.outcome.detail}` : null,
    filesAdded: n('filesAdded'), filesRemoved: n('filesRemoved'), deleteFilesAdded: n('deleteFilesAdded'), bytesWritten: n('bytesWritten'),
    orphans: r.outcome.status === 'aborted' ? r.outcome.orphans.length : 0,
  });
  traceSteps(s, r.trace, handle.req, label, 'cas');
  return r.outcome;
}

/** Escritura completa (preparar + publicar). `null` si el motor rechazó la solicitud antes de escribir (no hay paso que mostrar). */
function commit(s: Session, box: Box, ti: number, req: TableWriteRequest, label: string): CommitOutcome | null {
  const h = stageW(s, box, ti, req, label);
  if (h.status === 'rejected') return null;
  return publishW(s, box, ti, h, label);
}

const cur = (box: Box, ti = 0): number => box.tabs[ti].st.meta.current ?? 0;
const req = (box: Box, ti: number, writer: string, kind: TableWriteRequest['kind'], changes: readonly RowChange[], over: Partial<TableWriteRequest> = {}): TableWriteRequest =>
  reqOf(box.tabs[ti].id, writer, cur(box, ti), kind, changes, { mode: box.tabs[ti].mode, ...(box.tabs[ti].deleteKind ? { deleteKind: box.tabs[ti].deleteKind as 'position' | 'equality' } : {}), ...over });

const fail = (what: string): RunResult => ({ status: 'rejected', reason: what });
const okOrWhy = (o: CommitOutcome | null, what: string): string | null => (o !== null && o.status === 'committed' ? null : `${what}: ${o === null ? 'solicitud rechazada por el motor' : o.status === 'aborted' ? o.detail : 'sin publicar'}`);

/** Paso de limpieza de huérfanos (`cleanOrphans`) con la observación del almacén. */
function cleanStep(s: Session, box: Box, ti: number, olderThanTicks: number, label: string): { deleted: readonly string[]; protectedByThreshold: readonly string[] } | string {
  box.cur = ti;
  const t = box.tabs[ti];
  const r = cleanOrphans(t.st, { olderThanTicks });
  if (r.status !== 'ok') return r.reason ?? 'limpieza rechazada';
  t.st = r.state;
  r.trace.forEach((ev) => {
    const spec: StepSpec = stepFromTraceEvent(ev, {
      input: { write: label, operation: ev.operation, olderThanTicks } as JsonObject,
      codeRef: { language: 'json', text: JSON.stringify({ operation: 'clean-orphans', olderThanTicks, deleted: r.deleted, protectedByThreshold: r.protectedByThreshold }, null, 2) },
    });
    s.emit(spec, {}, true);
  });
  return { deleted: r.deleted, protectedByThreshold: r.protectedByThreshold };
}

/* ───────────── Variantes ───────────── */

function buildEstrategias(opts: ScenarioOptions, seed: number): RunResult {
  const h = harness('estrategias', seed, opts, [{ id: 'fact_ventas', label: 'fact_ventas (particionada por fecha)', mode: 'cow', partitionSpec: ['fecha'], rowsPerFile: 2 }]);
  if (typeof h === 'string') return fail(h);
  const { s, box } = h;
  const entries: HistoryEntry[] = [];
  const q = (label: string): void => { s.query(E13_Q_TOTAL('fact_ventas'), label, oracleOf(INITIAL, entries), { oracleVersion: 'current' }); };
  let bad = okOrWhy(commit(s, box, 0, req(box, 0, 'etl', 'append', ins(INITIAL)), 'V1 · append · carga inicial'), 'la carga inicial');
  if (bad) return fail(bad);
  q('V1 · total tras el append inicial');
  const e1 = ins([R_T008]);
  bad = okOrWhy(commit(s, box, 0, req(box, 0, 'etl', 'append', e1), 'V2 · append · una venta nueva'), 'el append');
  if (bad) return fail(bad);
  entries.push({ kind: 'data', changes: e1 });
  q('V2 · total tras el append');
  // Merge (upsert): actualiza una clave existente e inserta otra. Se declara con la forma de la operación (update + insert).
  const e2: RowChange[] = [{ op: 'update', key: ['T002'], set: { importe: 65000 } }, { op: 'insert', row: R_T009 }];
  bad = okOrWhy(commit(s, box, 0, req(box, 0, 'etl', 'merge', e2), 'V3 · merge · actualizar T002 e insertar T009'), 'el merge');
  if (bad) return fail(bad);
  entries.push({ kind: 'data', changes: e2 });
  q('V3 · total tras el merge');
  // Overwrite de partición: solo se reemplaza fecha=2026-12-03; el resto de particiones no se toca.
  const e3: RowChange[] = [{ op: 'update', key: ['T007'], set: { importe: 60000 } }];
  bad = okOrWhy(commit(s, box, 0, req(box, 0, 'etl', 'overwrite', ins([row('T007', 'C03', 60000, '2026-12-03')]), { overwritePartition: { fecha: '2026-12-03' } }), 'V4 · overwrite de la partición fecha=2026-12-03'), 'el overwrite de partición');
  if (bad) return fail(bad);
  entries.push({ kind: 'data', changes: e3 });
  q('V4 · total tras el overwrite de partición');
  // Overwrite de tabla: se reemplaza todo el conjunto lógico.
  const fresh = [row('T100', 'C01', 10000, '2026-12-07'), row('T101', 'C02', 20000, '2026-12-07')];
  const keys = ['T001', 'T002', 'T003', 'T007', 'T008', 'T009'];
  const e4: RowChange[] = [...keys.map((k) => ({ op: 'delete' as const, key: [k] })), ...ins(fresh)];
  bad = okOrWhy(commit(s, box, 0, req(box, 0, 'etl', 'overwrite', ins(fresh)), 'V5 · overwrite de toda la tabla'), 'el overwrite de tabla');
  if (bad) return fail(bad);
  entries.push({ kind: 'data', changes: e4 });
  q('V5 · total tras el overwrite de tabla');
  return done(s);
}

function buildCowVsMor(opts: ScenarioOptions, seed: number): RunResult {
  const init = [...INITIAL, R_T008];
  const h = harness('cow-vs-mor', seed, opts, [
    { id: 'fact_cow', label: 'Copy-on-Write', mode: 'cow', rowsPerFile: 2 },
    { id: 'fact_mor_pos', label: 'Merge-on-Read por posición', mode: 'mor', deleteKind: 'position', rowsPerFile: 2 },
    { id: 'fact_mor_eq', label: 'Merge-on-Read por igualdad de clave', mode: 'mor', deleteKind: 'equality', rowsPerFile: 2 },
  ]);
  if (typeof h === 'string') return fail(h);
  const { s, box } = h;
  const entries: HistoryEntry[] = [];
  const qAll = (label: string): void => { box.tabs.forEach((t, i) => { box.cur = i; s.query(E13_Q_TOTAL(t.id), `${label} · ${t.label}`, oracleOf(init, entries), { oracleVersion: 'current' }); }); };
  for (let i = 0; i < box.tabs.length; i++) {
    const bad = okOrWhy(commit(s, box, i, req(box, i, 'etl', 'append', ins(init)), `V1 · carga inicial · ${box.tabs[i].label}`), 'la carga inicial');
    if (bad) return fail(bad);
  }
  const upd: RowChange[] = [{ op: 'update', key: ['T002'], set: { importe: 65000 } }];
  for (let i = 0; i < box.tabs.length; i++) {
    const bad = okOrWhy(commit(s, box, i, req(box, i, 'etl', 'update', upd), `V2 · UPDATE T002 · ${box.tabs[i].label}`), 'el UPDATE');
    if (bad) return fail(bad);
  }
  entries.push({ kind: 'data', changes: upd });
  qAll('después del UPDATE');
  const del: RowChange[] = [{ op: 'delete', key: ['T003'] }];
  for (let i = 0; i < box.tabs.length; i++) {
    const bad = okOrWhy(commit(s, box, i, req(box, i, 'etl', 'delete', del), `V3 · DELETE T003 · ${box.tabs[i].label}`), 'el DELETE');
    if (bad) return fail(bad);
  }
  entries.push({ kind: 'data', changes: del });
  qAll('después del DELETE');
  return done(s);
}

/** Tabla con una carga de cuatro filas y cinco appends de una fila: muchos archivos diminutos. */
function loadSmall(s: Session, box: Box, entries: HistoryEntry[], appends: readonly Row[]): string | null {
  let bad = okOrWhy(commit(s, box, 0, req(box, 0, 'etl', 'append', ins(INITIAL)), 'V1 · carga inicial (un archivo)'), 'la carga inicial');
  if (bad) return bad;
  for (const r of appends) {
    bad = okOrWhy(commit(s, box, 0, req(box, 0, 'etl', 'append', ins([r])), `append pequeño · ${String(r['txn'])}`), `el append de ${String(r['txn'])}`);
    if (bad) return bad;
    entries.push({ kind: 'data', changes: ins([r]) });
  }
  return null;
}

function buildPequenos(opts: ScenarioOptions, seed: number): RunResult {
  const h = harness('archivos-pequenos', seed, opts, [{ id: 'fact_ventas', label: 'fact_ventas', mode: 'cow', rowsPerFile: 4 }]);
  if (typeof h === 'string') return fail(h);
  const { s, box } = h;
  const entries: HistoryEntry[] = [];
  const bad = loadSmall(s, box, entries, [R_T008, R_T009, R_T010, R_T011, R_T012]);
  if (bad) return fail(bad);
  const before = cur(box);
  const oracle = (): OracleSource => oracleOf(INITIAL, entries);
  s.query(E13_Q_TOTAL('fact_ventas'), `antes de compactar · total (V${before})`, oracle(), { oracleVersion: 'current' });
  s.query(E13_Q_BIG('fact_ventas'), `antes de compactar · ventas ≥ 60000 (V${before})`, oracle(), { oracleVersion: 'current' });
  const c = commit(s, box, 0, compactRequest({ tableId: 'fact_ventas', writerId: 'mantenimiento', baseVersion: before, targetFileBytes: E13_TARGET_BYTES }), 'compactación de archivos pequeños');
  const bad2 = okOrWhy(c, 'la compactación');
  if (bad2) return fail(bad2);
  entries.push({ kind: 'noop' });
  s.query(E13_Q_TOTAL('fact_ventas'), `después de compactar · total (V${cur(box)})`, oracle(), { oracleVersion: 'current' });
  s.query(E13_Q_BIG('fact_ventas'), `después de compactar · ventas ≥ 60000 (V${cur(box)})`, oracle(), { oracleVersion: 'current' });
  // Los archivos antiguos siguen referenciados por la versión anterior: se puede leer en el tiempo sin que falte ninguno.
  s.query({ ...E13_Q_TOTAL('fact_ventas'), version: before }, `versión anterior a la compactación · total (V${before})`, oracle(), { oracleVersion: before });
  return done(s);
}

function buildFallo(opts: ScenarioOptions, seed: number): RunResult {
  const h = harness('fallo-y-limpieza', seed, opts, [{ id: 'fact_ventas', label: 'fact_ventas', mode: 'cow', rowsPerFile: 4 }]);
  if (typeof h === 'string') return fail(h);
  const { s, box } = h;
  const entries: HistoryEntry[] = [];
  const bad = loadSmall(s, box, entries, [R_T008, R_T009, R_T010]);
  if (bad) return fail(bad);
  const oracle = (): OracleSource => oracleOf(INITIAL, entries);
  const total = (label: string): void => { s.query(E13_Q_TOTAL('fact_ventas'), label, oracle(), { oracleVersion: 'current' }); };
  const T = 'fact_ventas';

  // 1) Compactación que falla antes del CAS: archivos huérfanos, `current` intacto.
  const v0 = cur(box);
  const f1 = commit(s, box, 0, compactRequest({ tableId: T, writerId: 'mantenimiento-1', baseVersion: v0, targetFileBytes: E13_TARGET_BYTES, fault: 'before-cas' }), 'compactación 1 · falla antes del CAS');
  if (f1 === null || f1.status !== 'aborted') return fail('la compactación con fallo debía abortar');
  total(`tras el fallo de la compactación · total (V${cur(box)})`);

  // 2) Compactación y UPDATE concurrentes: el UPDATE reescribe un archivo que la compactación reemplaza (Apéndice A5).
  const hc = stageW(s, box, 0, compactRequest({ tableId: T, writerId: 'mantenimiento-2', baseVersion: v0, targetFileBytes: E13_TARGET_BYTES }), 'compactación 2 · preparar');
  if (hc.status === 'rejected') return fail('la compactación 2 fue rechazada');
  const upd: RowChange[] = [{ op: 'update', key: ['T002'], set: { importe: 65000 } }];
  const bad3 = okOrWhy(commit(s, box, 0, req(box, 0, 'etl', 'update', upd, { baseVersion: v0 }), 'UPDATE T002 (CoW) concurrente'), 'el UPDATE concurrente');
  if (bad3) return fail(bad3);
  entries.push({ kind: 'data', changes: upd });
  const lost = publishW(s, box, 0, hc, 'compactación 2 · publicar');
  if (lost.status !== 'aborted') return fail('la compactación 2 debía perder por conflicto');
  total(`tras el conflicto · total (V${cur(box)})`);

  // 3) Una escritura en curso (archivos candidatos sin publicar) y limpieza de huérfanos con umbral de antigüedad.
  const inflight = stageW(s, box, 0, req(box, 0, 'etl', 'append', ins([R_T011])), 'append en curso · preparar (aún sin publicar)');
  if (inflight.status === 'rejected') return fail('el append en curso fue rechazado');
  const young = box.tabs[0].st.store.objects.get(inflight.stagedPaths[0]);
  if (!young) return fail('falta el archivo del append en curso');
  const c1 = cleanStep(s, box, 0, 1_000_000, 'limpieza con un umbral enorme');
  if (typeof c1 === 'string') return fail(c1);
  // Umbral = antigüedad que tendrá la escritura en curso en la próxima limpieza (un tick por evento) + 1: la escritura en curso queda protegida y los huérfanos anteriores, no.
  const protectTicks = box.tabs[0].st.clock + 1 - young.writtenAt + 1;
  const c2 = cleanStep(s, box, 0, protectTicks, 'limpieza con umbral de antigüedad');
  if (typeof c2 === 'string') return fail(c2);
  total(`tras la limpieza · total (V${cur(box)})`);

  // 4) La escritura en curso sigue siendo publicable (I13) y la compactación, con base vigente, ahora sí publica.
  const pub = publishW(s, box, 0, inflight, 'append en curso · publicar');
  if (pub.status !== 'committed') return fail(`el append en curso debía publicar: ${pub.status === 'aborted' ? pub.detail : ''}`);
  entries.push({ kind: 'data', changes: ins([R_T011]) });
  const bad4 = okOrWhy(commit(s, box, 0, compactRequest({ tableId: T, writerId: 'mantenimiento-3', baseVersion: cur(box), targetFileBytes: E13_TARGET_BYTES }), 'compactación 3 · con la base vigente'), 'la compactación 3');
  if (bad4) return fail(bad4);
  entries.push({ kind: 'noop' });
  total(`tras la compactación · total (V${cur(box)})`);
  return done(s);
}

export function buildE13(opts: ScenarioOptions): RunResult {
  return guard(() => {
    const p = prepare(opts, E13_VARIANTS);
    if (typeof p === 'string') return { status: 'rejected', reason: p };
    switch (p.variant as E13Variant) {
      case 'estrategias': return buildEstrategias(opts, p.seed);
      case 'cow-vs-mor': return buildCowVsMor(opts, p.seed);
      case 'archivos-pequenos': return buildPequenos(opts, p.seed);
      default: return buildFallo(opts, p.seed);
    }
  });
}

export const E_BUILDERS_13: EBuilders = { 'E13-writes': buildE13 };
