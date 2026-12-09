/**
 * `E10-transactions` (capítulo 10): transacciones de tabla. Todo sale del motor real de B2 (`stage`/`publish` con compare-and-swap sobre `current`)
 * y del oráculo independiente; ninguna cifra se escribe a mano. Este archivo también exporta el ARNÉS de transacciones (`TxHarness`) que
 * reutiliza `scenarios-e11.ts` (capítulo 11): estado de escritores y lectores publicado en `metadata.tx` para el Visor de transacciones.
 *
 * Variantes (todas en el perfil Lakehouse):
 *  - `commit-atomico`: un escritor escribe candidatos, construye la versión, valida y publica con CAS; un lector observa antes, durante y después.
 *  - `fallo-antes-del-cas`: la escritura falla antes del CAS (`fault: 'before-cas'`): `current` intacto y archivos huérfanos; el reintento publica.
 *  - `lector-concurrente`: un lector que fijó su snapshot no ve la escritura en curso ni la ya publicada; un lector nuevo sí.
 *  - `esquema-incompatible`: un cambio de tipo texto → número se rechaza antes de escribir; un cambio compatible sí se publica.
 */
import type { ConflictPolicy, ProfileId, TraceEvent } from '../domain/contract';
import type { HistoryEntry, OracleSource } from '../domain/reference';
import { FACT_SCHEMA, Q_TOTAL, S0_INITIAL_ROWS, S0_MASTER } from '../domain/scenario';
import type { ClientRow, Query } from '../domain/types';
import { toJson, type Json, type JsonObject, type StepSpec } from '../domain/run';
import { stepFromTraceEvent } from '../domain/steps';
import { commitWrite, conflictsSince, createTable, publish, schemaChangeRequest, stage, tableReader, type StageHandle, type TableState, type TableWriteRequest } from '../domain/table';
import { createSteps, done, managedObs, prepare, reqOf, scriptedEngine, stepOf, traceSteps, SIM_LIMIT } from './scenarios-d-a-kit';
import type { EBuilders } from './scenarios-e';
import type { Obs, RunResult, ScenarioOptions } from './scenarios-run';
import { DIMS, FACT, guard, io, Session } from './scenarios-run';

/* ───────────── Datos del escenario (entradas, no resultados) ───────────── */

/** Un insert (E1 de S1) y un cambio de esquema incompatible: `cliente` (texto) → `int`. */
export const E10_INSERT = [{ op: 'insert' as const, row: { txn: 'T008', cliente: 'C01', importe: 20000, fecha: '2026-12-04' } }];
export const E10_BAD_TYPE = { op: 'change-type' as const, fieldId: 2, to: 'int' as const };
export const E10_OPTIONAL_COLUMN = { op: 'add-column' as const, name: 'canal', type: 'string' as const, required: false };

export const oracleOf = (entries: readonly HistoryEntry[]): OracleSource => ({
  kind: 'history', history: { schema: FACT_SCHEMA, initial: S0_INITIAL_ROWS, entries }, dimensions: S0_MASTER as readonly ClientRow[],
});

/* ───────────── Arnés de transacciones ───────────── */

export type TxResult = 'idle' | 'pending' | 'reading' | 'committed' | 'aborted' | 'rejected';
export interface TxActor {
  id: string;
  label: string;
  role: 'writer' | 'reader';
  policy: ConflictPolicy | null;
  /** Qué hace el actor (texto breve, sin resultados). */
  what: string;
  /** Escritor: versión base. Lector: versión de su snapshot. */
  base: number | null;
  /** Fases de la frontera de atomicidad ya cumplidas (0 a 4). */
  reached: number;
  result: TxResult;
  /** Fase (1 a 4) en la que la escritura no pudo continuar. */
  failedStep: number | null;
  staged: string[];
  outcome: JsonObject | null;
}

interface Box { st: TableState; staged: Set<string> }
export interface TxHarness { readonly s: Session; readonly box: Box; readonly actors: Map<string, TxActor> }

const requestCode = (req: TableWriteRequest): string => JSON.stringify({ ...req, changes: req.changes.map((c) => ({ ...c })) }, null, 2);
const baseName = (p: string): string => p.split('/').slice(-1)[0];

function txJson(h: TxHarness): Json {
  const list = [...h.actors.values()];
  const conflicts = list.filter((a) => a.outcome !== null && a.outcome['status'] === 'aborted' && a.outcome['reason'] === 'conflict').length;
  const retries = list.reduce((n, a) => n + (a.outcome !== null && typeof a.outcome['retries'] === 'number' ? (a.outcome['retries'] as number) : 0), 0);
  return toJson({ current: h.box.st.meta.current, actors: list, conflicts, retries });
}

/** Observación: archivos con el estado «candidato» mientras la escritura sigue en curso (huérfanos si no se publica) y el estado de los actores. */
function observe(h: TxHarness): Obs {
  const o = managedObs([h.box.st], 0, h.box.st, { tx: txJson(h) });
  const physical: Record<string, Json> = {};
  for (const [k, v] of Object.entries(o.physical)) physical[k] = h.box.staged.has(k) && (v as JsonObject)['status'] === 'orphan' ? { ...(v as JsonObject), status: 'candidate' } : v;
  return { ...o, physical };
}

export function addActor(h: TxHarness, a: Pick<TxActor, 'id' | 'label' | 'role'> & Partial<Pick<TxActor, 'policy' | 'what'>>): void {
  h.actors.set(a.id, { id: a.id, label: a.label, role: a.role, policy: a.policy ?? null, what: a.what ?? '', base: null, reached: 0, result: 'idle', failedStep: null, staged: [], outcome: null });
}
const actor = (h: TxHarness, id: string): TxActor => h.actors.get(id) as TxActor;

/** Crea la tabla (Lakehouse), carga V1 (las cuatro filas válidas de S0) y deja el arnés listo. */
export function startHarness(opts: ScenarioOptions, scenarioId: `E${number}-${string}`, seed: number, variantId: string): TxHarness | string {
  const created = createTable({ tableId: FACT, schema: FACT_SCHEMA, profile: 'lakehouse', fileFormat: 'parquet', rowsPerFile: 2, rowsPerGroup: 2 });
  if (created.status !== 'ok') return created.reason;
  const box: Box = { st: created.state, staged: new Set() };
  const actors = new Map<string, TxActor>();
  let self: TxHarness | null = null;
  const eng = scriptedEngine({
    profile: 'lakehouse', format: 'parquet',
    ctx: () => ({ profile: 'lakehouse', store: box.st.store, reader: tableReader(box.st), dimensions: DIMS }),
    observe: () => observe(self as TxHarness),
  });
  const s = new Session({ scenarioId, profile: 'lakehouse', seed, params: { variantId }, keyframeEvery: opts.keyframeEvery }, eng);
  self = { s, box, actors };
  createSteps(s, created.trace, box.st);
  const load = reqOf(FACT, 'carga', 0, 'append', S0_INITIAL_ROWS.map((row) => ({ op: 'insert' as const, row })));
  const r = commitWrite(box.st, load, io);
  box.st = r.state;
  if (r.outcome.status !== 'committed') return `la carga inicial falló: ${r.outcome.detail}`;
  traceSteps(s, r.trace, load, 'V1 carga inicial');
  return self;
}

const codeOf = (req: TableWriteRequest): { language: 'json'; text: string } => ({ language: 'json', text: requestCode(req) });

function emitEvent(h: TxHarness, id: string, ev: TraceEvent, req: TableWriteRequest, label: string, extra: JsonObject = {}): void {
  const spec = stepFromTraceEvent(ev, {
    input: { write: label, writer: id, kind: req.kind, mode: req.mode, policy: req.policy, baseVersion: req.baseVersion, operation: ev.operation },
    output: { ...(toJson(ev.metrics) as JsonObject), writer: id, ...extra },
    codeRef: codeOf(req),
  });
  h.s.emit(spec, {}, true);
}

/** Fases 1 y 2 de la frontera de atomicidad: escribir candidatos y construir la versión candidata (nada se publica). */
export function beginWrite(h: TxHarness, id: string, req: TableWriteRequest, label: string): StageHandle {
  const a = actor(h, id);
  Object.assign(a, { base: req.baseVersion, reached: 0, result: 'pending' as TxResult, failedStep: null, staged: [], outcome: null, policy: req.policy });
  const r = stage(h.box.st, req, io);
  h.box.st = r.state;
  const handle = r.handle;
  if (handle.status === 'rejected') {
    const rej = handle.rejection;
    a.result = 'rejected';
    a.failedStep = 1;
    a.outcome = { status: 'rejected', versionId: null, reason: rej?.reason ?? 'invariant', detail: rej?.detail ?? '', conflictKeys: [], retries: 0, orphans: 0 };
    h.s.emit(stepOf({
      kind: 'schema-reject', location: 'engine', component: 'schema-check',
      input: { write: label, writer: id, kind: req.kind, baseVersion: req.baseVersion },
      output: { writer: id, status: 'rejected', reason: rej?.reason ?? 'invariant', detail: rej?.detail ?? '', current: h.box.st.meta.current ?? 0, filesWritten: 0 },
      metrics: { baseVersion: req.baseVersion, actual: h.box.st.meta.current ?? 0, filesWritten: 0 },
      metadataUsed: ['schema'], code: req,
      explanation: 'La solicitud se valida contra el esquema ANTES de escribir ningún archivo: si no es válida se rechaza, no hay archivos candidatos, no se construye ninguna versión y nunca se llega al CAS.',
      limitation: `${SIM_LIMIT} Un rechazo previo no llega al CAS, por eso no suma al contador de abortos del CAS.`,
    }), {}, true);
    return handle;
  }
  handle.stagedPaths.forEach((p) => h.box.staged.add(p));
  a.staged = handle.stagedPaths.map(baseName);
  r.trace.forEach((ev, i) => {
    a.reached = i + 1;
    emitEvent(h, id, ev, req, label);
  });
  return handle;
}

/** Fases 3 y 4: validar contra la versión vigente y comparar-e-intercambiar el puntero `current`. */
export function publishWrite(h: TxHarness, id: string, handle: StageHandle, label: string): { status: 'committed' | 'aborted'; versionId: number | null } {
  const a = actor(h, id);
  const req = handle.req;
  const intervening = h.box.st.meta.versions.filter((v) => v.id > handle.baseVersion);
  const conflicts = conflictsSince(handle.footprint, intervening);
  const current = h.box.st.meta.current ?? 0;
  const baseIsCurrent = current === handle.baseVersion;
  a.reached = 3;
  h.s.emit(stepOf({
    kind: 'inspect', location: 'metadata', component: 'conflict-check',
    input: { write: label, writer: id, baseVersion: handle.baseVersion },
    output: { writer: id, expected: handle.baseVersion, actual: current, baseIsCurrent, conflicts, interveningVersions: intervening.map((v) => v.id), fault: req.fault ?? null },
    metrics: { expected: handle.baseVersion, actual: current },
    metadataUsed: [`manifest@V${handle.baseVersion}`],
    code: { baseVersion: handle.baseVersion, current, footprint: handle.footprint, interveningVersions: intervening.map((v) => ({ id: v.id, writer: v.writerId, footprint: v.footprint })) },
    explanation: baseIsCurrent
      ? 'Se comparan la versión base de la escritura y la versión vigente: coinciden, no hubo otra publicación desde que se leyó la base; el CAS puede intercambiar el puntero.'
      : 'Se comparan la versión base de la escritura y la versión vigente: NO coinciden, otra escritura publicó desde que se leyó la base. El CAS no podrá intercambiar el puntero; la política declarada decide qué sigue.',
    limitation: 'La regla de conflicto es educativa (claves, archivos reescritos, particiones y esquema); no se declara serializabilidad.',
  }), {}, true);

  const before = h.box.st;
  const pub = publish(before, handle);
  h.box.st = pub.state;
  handle.stagedPaths.forEach((p) => h.box.staged.delete(p));
  const o = pub.outcome;
  const versionId = o.status === 'committed' ? o.versionId : null;
  const outcome: JsonObject = o.status === 'committed'
    ? { status: 'committed', versionId: o.versionId, reason: null, detail: o.retries > 0 ? `publicó tras ${o.retries} reintento` : 'publicó con el CAS a la primera', conflictKeys: [], retries: o.retries, orphans: o.orphans?.length ?? 0 }
    : { status: 'aborted', versionId: null, reason: o.reason, detail: o.detail, conflictKeys: [...o.conflictKeys], retries: 0, orphans: o.orphans.length };
  const last = pub.trace.length - 1;
  pub.trace.forEach((ev, i) => {
    if (i === last) {
      a.reached = o.status === 'committed' ? 4 : 3;
      a.result = o.status === 'committed' ? 'committed' : 'aborted';
      a.failedStep = o.status === 'committed' ? null : 4;
      a.outcome = outcome;
      if (o.status === 'committed') a.staged = [];
    }
    emitEvent(h, id, ev, req, label, i === last ? { status: o.status, reason: outcome['reason'], detail: outcome['detail'], conflictKeys: outcome['conflictKeys'], retries: outcome['retries'], orphans: outcome['orphans'] } : {});
  });
  return { status: o.status, versionId };
}

/** Un lector fija la versión que leerá (snapshot) o la vigente en ese instante. */
export function readerStart(h: TxHarness, id: string, snapshot: number | 'current', label: string): number {
  const a = actor(h, id);
  const cur = h.box.st.meta.current ?? 0;
  const v = snapshot === 'current' ? cur : snapshot;
  Object.assign(a, { base: v, result: 'reading' as TxResult, reached: 0, failedStep: null, outcome: null });
  h.s.emit(stepOf({
    kind: 'inspect', location: 'metadata', component: 'snapshot-reader',
    input: { reader: id, read: label },
    output: { reader: id, snapshotVersion: v, current: cur, pinned: snapshot !== 'current' },
    metrics: { versionId: v, actual: cur }, metadataUsed: [`manifest@V${v}`],
    code: { reader: id, version: snapshot === 'current' ? 'current' : snapshot, resolvedVersion: v },
    explanation: 'El lector resuelve la versión que va a leer y la conserva: sus lecturas siguientes usan esa versión aunque otras escrituras publiquen después (aislamiento por snapshot).',
    limitation: 'Aislamiento por snapshot simulado: no se modelan bloqueos ni niveles de aislamiento adicionales.',
  }), {}, true);
  return v;
}

/** Consulta total de un lector sobre una versión fija (`version`) o sobre la vigente, con veredicto del oráculo de esa versión. */
export function readerQuery(h: TxHarness, label: string, version: number | 'current', entries: readonly HistoryEntry[], oracleVersion: number): void {
  const q: Query = version === 'current' ? Q_TOTAL : { ...Q_TOTAL, version };
  h.s.query(q, label, oracleOf(entries), { oracleVersion });
}

/* ───────────── Escenario ───────────── */

export const E10_VARIANTS: Readonly<Record<string, ProfileId>> = {
  'commit-atomico': 'lakehouse', 'fallo-antes-del-cas': 'lakehouse', 'lector-concurrente': 'lakehouse', 'esquema-incompatible': 'lakehouse',
};
const DATA = (): HistoryEntry[] => [{ kind: 'data', changes: E10_INSERT }];

function buildCommit(h: TxHarness): RunResult {
  addActor(h, { id: 'A', label: 'Escritor A', role: 'writer', what: 'inserta una venta (append)' });
  addActor(h, { id: 'R', label: 'Lector R', role: 'reader', what: 'consulta el total' });
  readerQuery(h, 'lector R · antes de la escritura', 'current', [], 1);
  const req = reqOf(FACT, 'A', h.box.st.meta.current ?? 0, 'append', E10_INSERT);
  const handle = beginWrite(h, 'A', req, 'A · insertar T008');
  readerQuery(h, 'lector R · mientras A tiene candidatos sin publicar', 'current', [], 1);
  const out = publishWrite(h, 'A', handle, 'A · publicar');
  if (out.status !== 'committed') return { status: 'rejected', reason: 'A debía publicar' };
  readerQuery(h, 'lector R · después del CAS de A', 'current', DATA(), 2);
  return done(h.s);
}

function buildFault(h: TxHarness): RunResult {
  addActor(h, { id: 'A', label: 'Escritor A (intento 1, con fallo)', role: 'writer', what: 'inserta una venta y falla antes del CAS' });
  addActor(h, { id: 'A2', label: 'Escritor A (reintento)', role: 'writer', what: 'repite la misma escritura sin fallo' });
  addActor(h, { id: 'R', label: 'Lector R', role: 'reader', what: 'consulta el total' });
  const base = h.box.st.meta.current ?? 0;
  const handle = beginWrite(h, 'A', reqOf(FACT, 'A', base, 'append', E10_INSERT, { fault: 'before-cas' }), 'A · insertar T008 (con fallo antes del CAS)');
  readerQuery(h, 'lector R · mientras A tiene candidatos', 'current', [], 1);
  const out = publishWrite(h, 'A', handle, 'A · publicar');
  if (out.status !== 'aborted') return { status: 'rejected', reason: 'A debía fallar antes del CAS' };
  readerQuery(h, 'lector R · tras el fallo de A', 'current', [], 1);
  const h2 = beginWrite(h, 'A2', reqOf(FACT, 'A2', h.box.st.meta.current ?? 0, 'append', E10_INSERT), 'A · reintento del insert de T008');
  const out2 = publishWrite(h, 'A2', h2, 'A · publicar el reintento');
  if (out2.status !== 'committed') return { status: 'rejected', reason: 'el reintento debía publicar' };
  readerQuery(h, 'lector R · tras el reintento', 'current', DATA(), 2);
  return done(h.s);
}

function buildReader(h: TxHarness): RunResult {
  addActor(h, { id: 'R', label: 'Lector R (snapshot fijo)', role: 'reader', what: 'fija su snapshot al empezar' });
  addActor(h, { id: 'A', label: 'Escritor A', role: 'writer', what: 'inserta una venta (append)' });
  addActor(h, { id: 'R2', label: 'Lector R2 (empieza después)', role: 'reader', what: 'empieza tras el commit de A' });
  const snap = readerStart(h, 'R', 'current', 'R · fijar el snapshot');
  const handle = beginWrite(h, 'A', reqOf(FACT, 'A', h.box.st.meta.current ?? 0, 'append', E10_INSERT), 'A · insertar T008');
  readerQuery(h, 'lector R · snapshot fijo · mientras A escribe', snap, [], snap);
  const out = publishWrite(h, 'A', handle, 'A · publicar');
  if (out.status !== 'committed') return { status: 'rejected', reason: 'A debía publicar' };
  readerQuery(h, 'lector R · snapshot fijo · después del commit de A', snap, [], snap);
  const v2 = readerStart(h, 'R2', 'current', 'R2 · empezar a leer');
  readerQuery(h, 'lector R2 · versión vigente', 'current', DATA(), v2);
  return done(h.s);
}

function buildSchema(h: TxHarness): RunResult {
  addActor(h, { id: 'A', label: 'Escritor A (cambio incompatible)', role: 'writer', what: 'cambia el tipo de «cliente» de texto a número' });
  addActor(h, { id: 'B', label: 'Escritor B (cambio compatible)', role: 'writer', what: 'añade una columna opcional' });
  addActor(h, { id: 'R', label: 'Lector R', role: 'reader', what: 'consulta el total' });
  readerQuery(h, 'lector R · antes de cualquier cambio', 'current', [], 1);
  const bad = schemaChangeRequest({ tableId: FACT, writerId: 'A', baseVersion: h.box.st.meta.current ?? 0, change: E10_BAD_TYPE });
  const hA = beginWrite(h, 'A', bad, 'A · cliente: texto → número');
  if (hA.status !== 'rejected') return { status: 'rejected', reason: 'el cambio incompatible debía rechazarse' };
  readerQuery(h, 'lector R · tras el rechazo', 'current', [], 1);
  const good = schemaChangeRequest({ tableId: FACT, writerId: 'B', baseVersion: h.box.st.meta.current ?? 0, change: E10_OPTIONAL_COLUMN });
  const hB = beginWrite(h, 'B', good, 'B · añadir la columna opcional «canal»');
  const out = publishWrite(h, 'B', hB, 'B · publicar');
  if (out.status !== 'committed') return { status: 'rejected', reason: 'el cambio compatible debía publicar' };
  readerQuery(h, 'lector R · tras el cambio compatible', 'current', [{ kind: 'schema', change: { op: 'add', field: { id: 5, name: 'canal', type: 'string', required: false } } }], 2);
  return done(h.s);
}

export function buildE10(opts: ScenarioOptions): RunResult {
  return guard(() => {
    const p = prepare(opts, E10_VARIANTS);
    if (typeof p === 'string') return { status: 'rejected', reason: p };
    const h = startHarness(opts, 'E10-transactions', p.seed, p.variant);
    if (typeof h === 'string') return { status: 'rejected', reason: h };
    switch (p.variant) {
      case 'commit-atomico': return buildCommit(h);
      case 'fallo-antes-del-cas': return buildFault(h);
      case 'lector-concurrente': return buildReader(h);
      default: return buildSchema(h);
    }
  });
}

export const E_BUILDERS_10: EBuilders = { 'E10-transactions': buildE10 };

export type { StepSpec };
