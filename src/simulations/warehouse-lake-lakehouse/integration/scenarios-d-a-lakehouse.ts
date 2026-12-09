/**
 * `D5-lakehouse` (capítulo 5): Lakehouse (perfil `lakehouse`).
 *  - `commit`: un escritor deja archivos candidatos (stage); un lector que consulta durante la escritura sigue en la versión anterior; al publicar
 *    (CAS de `current`) la consulta siguiente ve la versión nueva.
 *  - `cas`: dos escritores parten de la misma base; el segundo pierde el CAS, la escritura aborta, sus archivos quedan huérfanos y `current` no cambia.
 */
import type { ClientRow } from '../domain/types';
import type { HistoryEntry, OracleSource } from '../domain/reference';
import { FACT_SCHEMA, Q_TOTAL, S0_INITIAL_ROWS, S0_MASTER } from '../domain/scenario';
import type { Json, JsonObject } from '../domain/run';
import { commitWrite, createTable, publish, stage, tableReader, type StageHandle, type TableState, type TableWriteRequest } from '../domain/table';
import { createSteps, done, managedObs, prepare, reqOf, scriptedEngine, traceSteps } from './scenarios-d-a-kit';
import type { RunResult, ScenarioOptions } from './scenarios-run';
import { DIMS, FACT, guard, io, Session } from './scenarios-run';

export const D5_VARIANTS = { commit: 'lakehouse', cas: 'lakehouse' } as const;

/** Cambios de los escritores (entrada del escenario): un insert y dos updates sobre archivos distintos. */
export const WRITER_INSERT = [{ op: 'insert' as const, row: { txn: 'T008', cliente: 'C01', importe: 20000, fecha: '2026-12-04' } }];
export const WRITER_A = [{ op: 'update' as const, key: ['T002'], set: { importe: 65000 } }];
export const WRITER_B = [{ op: 'update' as const, key: ['T003'], set: { importe: 80000 } }];

const oracleOf = (entries: readonly HistoryEntry[]): OracleSource => ({ kind: 'history', history: { schema: FACT_SCHEMA, initial: S0_INITIAL_ROWS, entries }, dimensions: S0_MASTER as readonly ClientRow[] });

interface Box { st: TableState; staged: Set<string> }

function harness(opts: ScenarioOptions, seed: number, variantId: string): { s: Session; box: Box } | string {
  const created = createTable({ tableId: FACT, schema: FACT_SCHEMA, profile: 'lakehouse', fileFormat: 'parquet', rowsPerFile: 2, rowsPerGroup: 2 });
  if (created.status !== 'ok') return created.reason;
  const box: Box = { st: created.state, staged: new Set() };
  const eng = scriptedEngine({
    profile: 'lakehouse', format: 'parquet',
    ctx: () => ({ profile: 'lakehouse', store: box.st.store, reader: tableReader(box.st), dimensions: DIMS }),
    // Un archivo escrito pero aún no referenciado por ninguna versión es «candidato» mientras su escritura sigue en curso; si la escritura no se publica, queda huérfano.
    observe: () => {
      const o = managedObs([box.st], 0, box.st);
      const physical: Record<string, Json> = {};
      for (const [k, v] of Object.entries(o.physical)) physical[k] = box.staged.has(k) && (v as JsonObject)['status'] === 'orphan' ? { ...(v as JsonObject), status: 'candidate' } : v;
      return { ...o, physical };
    },
  });
  const s = new Session({ scenarioId: 'D5-lakehouse', profile: 'lakehouse', seed, params: { variantId }, keyframeEvery: opts.keyframeEvery }, eng);
  createSteps(s, created.trace, box.st);
  const load = reqOf(FACT, 'etl', 0, 'append', S0_INITIAL_ROWS.map((row) => ({ op: 'insert' as const, row })));
  const r = commitWrite(box.st, load, io);
  box.st = r.state;
  if (r.outcome.status !== 'committed') return `la carga inicial falló: ${r.outcome.detail}`;
  traceSteps(s, r.trace, load, 'V1 carga inicial');
  return { s, box };
}

/** Prepara una escritura: sus archivos candidatos ya están en el almacén, pero ninguna versión los referencia. */
function stageWrite(s: Session, box: Box, req: TableWriteRequest, label: string): StageHandle {
  const r = stage(box.st, req, io);
  box.st = r.state;
  r.handle.stagedPaths.forEach((p) => box.staged.add(p));
  traceSteps(s, r.trace, req, label, 'all');
  return r.handle;
}

/** Publica una escritura preparada (CAS de `current`). */
function publishWrite(s: Session, box: Box, handle: StageHandle, label: string) {
  const r = publish(box.st, handle);
  box.st = r.state;
  handle.stagedPaths.forEach((p) => box.staged.delete(p));
  traceSteps(s, r.trace, handle.req, label, 'cas');
  return r.outcome;
}

function buildCommit(opts: ScenarioOptions, seed: number): RunResult {
  const h = harness(opts, seed, 'commit');
  if (typeof h === 'string') return { status: 'rejected', reason: h };
  const { s, box } = h;
  const req = reqOf(FACT, 'etl-2', box.st.meta.current ?? 0, 'append', WRITER_INSERT);
  const handle = stageWrite(s, box, req, 'E1 preparar archivos candidatos');
  s.query(Q_TOTAL, 'consulta del lector durante la escritura', oracleOf([]), { oracleVersion: 1 });
  const out = publishWrite(s, box, handle, 'E1 publicar');
  if (out.status !== 'committed') return { status: 'rejected', reason: `la publicación falló: ${out.detail}` };
  s.query(Q_TOTAL, 'consulta del lector tras la publicación', oracleOf([{ kind: 'data', changes: WRITER_INSERT }]), { oracleVersion: 2 });
  return done(s);
}

function buildCas(opts: ScenarioOptions, seed: number): RunResult {
  const h = harness(opts, seed, 'cas');
  if (typeof h === 'string') return { status: 'rejected', reason: h };
  const { s, box } = h;
  const base = box.st.meta.current ?? 0;
  const hA = stageWrite(s, box, reqOf(FACT, 'escritor-A', base, 'update', WRITER_A), 'escritor A · preparar');
  const hB = stageWrite(s, box, reqOf(FACT, 'escritor-B', base, 'update', WRITER_B), 'escritor B · preparar');
  const a = publishWrite(s, box, hA, 'escritor A · publicar');
  if (a.status !== 'committed') return { status: 'rejected', reason: `A debía publicar: ${a.detail}` };
  const b = publishWrite(s, box, hB, 'escritor B · publicar');
  if (b.status !== 'aborted') return { status: 'rejected', reason: 'B debía perder el CAS' };
  s.query(Q_TOTAL, 'consulta tras los dos intentos', oracleOf([{ kind: 'data', changes: WRITER_A }]), { oracleVersion: 2 });
  return done(s);
}

export function buildD5(opts: ScenarioOptions): RunResult {
  return guard(() => {
    const p = prepare(opts, D5_VARIANTS);
    if (typeof p === 'string') return { status: 'rejected', reason: p };
    return p.variant === 'commit' ? buildCommit(opts, p.seed) : buildCas(opts, p.seed);
  });
}
