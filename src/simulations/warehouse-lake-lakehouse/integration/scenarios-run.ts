/**
 * Escenarios ejecutables del Incremento C (B3a): `S0-load`, `S1-evolution` y `S2-read` por perfil. Integran la línea B1
 * (almacén, formatos, consultas, oráculo) y la línea B2 (formato de tabla, Warehouse gestionado, Lake no atómico) y
 * producen un `Run` reproducible (K3): cada paso sale de las trazas reales de B1/B2 y cada estado es lo OBSERVADO en el
 * motor (no una copia paralela). Nada de aquí lanza: un parámetro inválido es `{ status: 'rejected', reason }` (I15).
 *
 * Vive fuera de `domain/` porque necesita B1 y B2 a la vez, y la prueba de importaciones de B1 (`wll-b1-imports`)
 * prohíbe que los archivos de `domain/` (salvo `table/`) importen de `table/`. Las piezas puras están en `domain/`.
 */
import { createRng } from '../../../shared/random/rng';
import type { DataFile, FileFormat, FileIO, ProfileId, Row, RowChange, WriteKind } from '../domain/contract';
import { isDataFile, PROFILES } from '../domain/contract';
import { createRunBuilder, DEFAULT_KEYFRAME_EVERY, toJson } from '../domain/run';
import type { Json, JsonObject, NextSections, Run, RunBuilder, ScenarioId, SectionData, StepSpec } from '../domain/run';
import { querySteps, stepFromTraceEvent, lakeWriteStep, verdictStep } from '../domain/steps';
import { maskRows } from '../domain/classification';
import { compareWithOracle } from '../domain/reference';
import type { OracleSource, Verdict } from '../domain/reference';
import { applyRules } from '../domain/rules';
import {
  FACT_SCHEMA, Q_BY_CITY, Q_TOTAL, S0_MASTER, S0_RECORDS, S1_CHANGES, S0_INITIAL_ROWS,
  S2_PARTITION_SPEC, S2_QUERY, S2_ROWS, S2_SCHEMA, S2_TABLE, s2Files, s2Manifest,
} from '../domain/scenario';
import type { S2StatsVariant } from '../domain/scenario';
import { createFileIO, stripGroupStats } from '../domain/storage/formats';
import { createStore, putObject } from '../domain/storage/objectStore';
import type { ClockedStore } from '../domain/storage/objectStore';
import { runQuery } from '../domain/query/executor';
import type { ExecContext } from '../domain/query/executor';
import type { Optimizations, Query, QueryResult, RawRecord } from '../domain/types';
import { OPTIMIZATIONS_ALL, OPTIMIZATIONS_NONE } from '../domain/types';
import { deepFreeze } from '../domain/util';
import {
  classifyFiles, createLakeFolder, createManagedTable, createTable, listLake,
  managedDml, planLakeJob, publish, readTable, runLakeJob, stage, tableReader,
} from '../domain/table';
import type { LakeFolder, LakeJob, TableState, TableWriteRequest } from '../domain/table';

export type RunResult = { readonly status: 'ok'; readonly run: Run } | { readonly status: 'rejected'; readonly reason: string };

export type S2Optimization = 'none' | 'partition' | 'projection' | 'stats' | 'all';
export const S2_OPTIMIZATIONS: Readonly<Record<S2Optimization, Optimizations>> = deepFreeze({
  none: OPTIMIZATIONS_NONE,
  partition: { ...OPTIMIZATIONS_NONE, partitionPruning: true },
  projection: { ...OPTIMIZATIONS_NONE, partitionPruning: true, projectionPruning: true },
  stats: { ...OPTIMIZATIONS_NONE, partitionPruning: true, projectionPruning: true, dataSkipping: true },
  all: OPTIMIZATIONS_ALL,
});

export interface ScenarioOptions {
  readonly profile: ProfileId;
  /** Semilla (I20). Solo `S0-load` con `shuffleArrival` la usa para el orden de llegada; en el resto se registra. */
  readonly seed?: number;
  readonly keyframeEvery?: number;
  /** S0: ordena la llegada de los 8 brutos con la semilla (el primero en llegar gana R-DUP). */
  readonly shuffleArrival?: boolean;
  /** S1: estrategia de escritura de E2–E4 en los perfiles con formato de tabla. */
  readonly mode?: 'cow' | 'mor';
  readonly deleteKind?: 'position' | 'equality';
  /** S2 */
  readonly variant?: S2StatsVariant;
  readonly optimization?: S2Optimization;
  readonly statsPolicy?: 'safe' | 'trust-stale';
  /** S2 en Lake: formato de archivo (los perfiles con tabla fijan el suyo). */
  readonly format?: 'csv' | 'json' | 'avro' | 'parquet';
  /** Escenarios de extensión (`integration/scenarios-d.ts`, Incremento E…): variante del escenario, definida por el propio escenario. */
  readonly variantId?: string;
}

export const DEFAULT_SEED = 20261209;
export const FACT = 'fact_ventas';
export const DIMS = { dim_cliente: S0_MASTER } as const;
export const io: FileIO = createFileIO();

/* ───────────── Observación del motor (secciones del estado) ───────────── */

export interface Obs {
  readonly logical: SectionData;
  readonly physical: SectionData;
  readonly metadata: SectionData;
}

export const keyOfRow = (r: Row): string => String(r['txn']);

export function logicalOf(rows: readonly Row[]): SectionData {
  const out: Record<string, Json> = {};
  for (const r of rows) {
    let k = keyOfRow(r);
    for (let n = 2; k in out; n++) k = `${keyOfRow(r)}#${n}`;
    out[k] = toJson(r);
  }
  return out;
}

const objectRows = (o: unknown): number => (typeof o === 'object' && o !== null && 'rowCount' in o ? Number((o as { rowCount: number }).rowCount) : 0);

export function tableObs(state: TableState): Obs {
  const read = readTable(state, 'current', io);
  const physical: Record<string, Json> = {};
  for (const f of classifyFiles(state)) {
    const o = state.store.objects.get(f.path);
    const role = o && isDataFile(o) && o.role === 'delete' ? 'delete' : 'data';
    physical[f.path] = { status: f.status, role, rows: role === 'delete' ? 0 : objectRows(o), bytes: f.sizeBytes, writtenAt: f.writtenAt };
  }
  const metadata: Record<string, Json> = { current: state.meta.current, versions: state.meta.versions.map((v) => v.id), expired: [...state.meta.expiredVersionIds], clock: state.clock };
  for (const v of state.meta.versions) metadata[`v${v.id}`] = { operation: v.operation, parent: v.parent, files: v.manifest.length, deleteFiles: v.deleteFiles.length, committedAt: v.committedAt };
  return { logical: read.status === 'ok' ? logicalOf(read.rows) : {}, physical, metadata };
}

export function lakeObs(files: readonly DataFile[], rows: readonly Row[], clock: number): Obs {
  const physical: Record<string, Json> = {};
  for (const f of files) physical[f.path] = { status: 'listed', role: 'data', rows: f.rowCount, bytes: f.sizeBytes, writtenAt: f.writtenAt, fileVersion: f.fileVersion };
  return { logical: logicalOf(rows), physical, metadata: { current: null, versions: [], tableFormat: 'none', filesListed: files.length, clock } };
}

/* ───────────── Motores por perfil ───────────── */

export interface Sink {
  /** Emite un paso; con `withObs` adjunta lo observado en el motor tras el paso. */
  step(spec: StepSpec, withObs: boolean): void;
  /** Se invoca tras cada paso NO final de un trabajo del Lake (estado intermedio observable, A7). */
  midJob(info: { done: number; total: number }): void;
}
export interface WriteOpts {
  readonly kind: WriteKind;
  readonly mode: 'cow' | 'mor';
  readonly deleteKind?: 'position' | 'equality';
  readonly label: string;
}
export interface Engine {
  readonly profile: ProfileId;
  readonly format: FileFormat;
  ctx(): ExecContext;
  observe(): Obs;
  write(changes: readonly RowChange[], o: WriteOpts, sink: Sink): { ok: true } | { ok: false; reason: string };
  /** Solo perfiles con formato de tabla: reescribe el estado (variantes de S2: archivo reescrito fuera del protocolo). */
  patch?(fn: (state: TableState) => TableState): void;
  /** Estado vigente del motor (perfiles con formato de tabla / Lake): lo usan los escenarios de extensión para observaciones más ricas. */
  tableState?(): TableState;
  lakeState?(): LakeFolder;
}

function requestJson(req: TableWriteRequest): string {
  return JSON.stringify({ ...req, changes: req.changes.map((c) => ({ ...c })) }, null, 2);
}

export function tableEngine(profile: 'lakehouse' | 'warehouse', init: { tableId: string; schema: typeof FACT_SCHEMA; partitionSpec?: readonly string[]; rowsPerFile: number; rowsPerGroup: number }): Engine | string {
  const opts = { tableId: init.tableId, schema: init.schema, partitionSpec: init.partitionSpec, rowsPerFile: init.rowsPerFile, rowsPerGroup: init.rowsPerGroup };
  const created = profile === 'warehouse' ? createManagedTable(opts) : createTable({ ...opts, profile: 'lakehouse', fileFormat: 'parquet' });
  if (created.status !== 'ok') return created.reason;
  let state = created.state;
  const format: FileFormat = profile === 'warehouse' ? 'segment' : 'parquet';
  return {
    profile,
    format,
    ctx: () => ({ profile, store: state.store, reader: tableReader(state), dimensions: DIMS }),
    observe: () => tableObs(state),
    patch(fn) {
      state = fn(state);
    },
    tableState: () => state,
    write(changes, o, sink) {
      const req: TableWriteRequest = {
        tableId: init.tableId, writerId: 'etl', baseVersion: state.meta.current ?? 0, kind: o.kind, mode: o.mode, changes, policy: 'abort',
        ...(o.deleteKind ? { deleteKind: o.deleteKind } : {}),
      };
      const code = { language: 'json' as const, text: requestJson(req) };
      const input = { write: o.label, kind: o.kind, mode: o.mode, baseVersion: req.baseVersion } as JsonObject;
      const withCode = (ev: Parameters<typeof stepFromTraceEvent>[0]): StepSpec => stepFromTraceEvent(ev, { input: { ...input, operation: ev.operation } as JsonObject, codeRef: code });
      if (profile === 'warehouse') {
        // DML atómico gestionado: el motor no expone los segmentos candidatos; se observa el resultado del DML completo.
        const r = managedDml(state, req, io);
        state = r.state;
        if (r.outcome.status !== 'committed') return { ok: false, reason: r.outcome.detail };
        r.trace.forEach((ev, i) => sink.step(withCode(ev), ev.operation === 'cas-current' || i === r.trace.length - 1));
        return { ok: true };
      }
      const s = stage(state, req, io);
      state = s.state;
      s.trace.forEach((ev, i) => sink.step(withCode(ev), i === 0));
      const p = publish(state, s.handle);
      state = p.state;
      if (p.outcome.status !== 'committed') return { ok: false, reason: p.outcome.detail };
      p.trace.forEach((ev) => sink.step(withCode(ev), ev.operation === 'cas-current'));
      return { ok: true };
    },
  };
}

export function lakeEngine(init: { folder: string; schema: typeof FACT_SCHEMA; rowsPerFile: number; rowsPerGroup: number }): Engine | string {
  const c = createLakeFolder({ folder: init.folder, schema: init.schema, rowsPerFile: init.rowsPerFile, rowsPerGroup: init.rowsPerGroup, format: 'parquet' });
  if (c.status !== 'ok') return c.reason;
  let lake: LakeFolder = c.lake;
  return {
    profile: 'lake',
    format: 'parquet',
    ctx: () => ({ profile: 'lake', store: lake.store, lake: { kind: 'listing', location: `${init.folder}/`, schema: init.schema, partitionSpec: [] }, dimensions: DIMS }),
    observe: () => lakeObs(listLake(lake), listLake(lake).flatMap((f) => io.read(f, init.schema)), lake.clock),
    lakeState: () => lake,
    write(changes, o, sink) {
      const plan = planLakeJob(lake, io, changes);
      if (plan.status !== 'ok') return { ok: false, reason: plan.reason };
      let job: LakeJob = plan.job;
      const total = job.steps.length;
      while (job.done < total) {
        const st = job.steps[job.done];
        const r = runLakeJob(lake, job, 1);
        lake = r.lake;
        job = r.job;
        const path = st.kind === 'put' ? st.file.path : st.path;
        sink.step(
          lakeWriteStep({
            put: st.kind === 'put', rewrite: st.kind === 'put' && st.rewrite, path, rows: st.kind === 'put' ? st.file.rowCount : 0, bytes: st.kind === 'put' ? st.file.sizeBytes : 0,
            done: job.done, total, codeText: JSON.stringify({ job: o.label, kind: o.kind, step: job.done, of: total, action: st.kind, path }, null, 2),
          }),
          true,
        );
        if (job.done < total) sink.midJob({ done: job.done, total });
      }
      return { ok: true };
    },
  };
}

/* ───────────── Sesión (arma el Run y ejecuta consultas con veredicto) ───────────── */

export class Session {
  readonly b: RunBuilder;
  private qn = 0;
  private readonly counters: Record<string, number> = { commits: 0, aborts: 0, filesWritten: 0, bytesWritten: 0, queries: 0, filesOpened: 0, bytesSimulated: 0, divergent: 0 };
  private readonly verdicts: Record<string, Json> = {};
  private lastQuery: Json = null;
  constructor(
    meta: { scenarioId: ScenarioId; profile: ProfileId; seed: number; params: unknown; keyframeEvery?: number },
    readonly engine: Engine,
  ) {
    this.b = createRunBuilder(meta);
  }

  emit(spec: StepSpec, extra: NextSections = {}, withObs = false): void {
    const m = spec.metrics;
    const n = (k: string): number => (typeof m[k] === 'number' ? (m[k] as number) : 0);
    if (spec.kind === 'write-files') { this.counters.filesWritten += n('filesWritten'); this.counters.bytesWritten += n('bytesWritten'); }
    if (spec.kind === 'lake-put') { this.counters.filesWritten += n('filesWritten'); this.counters.bytesWritten += n('bytesWritten'); }
    if (spec.kind === 'cas-publish' && m['swapped'] === 1) this.counters.commits += 1;
    if (spec.kind === 'cas-failed') this.counters.aborts += 1;
    const sections: { -readonly [K in keyof NextSections]: NextSections[K] } = { ...extra, counters: { ...this.counters } };
    if (withObs) {
      const o = this.engine.observe();
      // El físico se reemplaza completo salvo los objetos «externos» (zona de aterrizaje del bruto) que el motor no gestiona.
      const keep: Record<string, Json> = {};
      for (const [k, v] of Object.entries(this.b.current().physical)) if (isExternal(v)) keep[k] = v;
      sections.logical = o.logical;
      sections.physical = { ...keep, ...o.physical };
      sections.metadata = o.metadata;
    }
    this.b.add(spec, sections);
  }

  /** Ejecuta una consulta, emite un paso por operador del plan y un paso de veredicto contra el oráculo. */
  query(q: Query, label: string, oracle: OracleSource, opts: { optimizations?: Optimizations; oracleVersion?: number | 'current' } = {}): { result: QueryResult; verdict: Verdict } {
    const queryId = `q${++this.qn}`;
    const result = runQuery(q, this.engine.ctx(), { optimizations: opts.optimizations ?? OPTIMIZATIONS_ALL, formatHint: this.engine.format });
    const specs = querySteps({ queryId, query: q, result, label });
    specs.forEach((spec, i) => {
      const last = i === specs.length - 1;
      let extra: NextSections = {};
      if (last) {
        this.counters.queries += 1;
        if (result.status === 'ok') {
          this.counters.filesOpened += result.trace.totals.filesOpened;
          this.counters.bytesSimulated += result.trace.totals.bytesSimulated;
        }
        this.lastQuery = toJson({ queryId, label, status: result.status, ...(result.status === 'ok' ? { columns: result.columns, rows: result.rows, snapshotVersion: result.snapshotVersion, counters: result.trace.totals } : result.status === 'unavailable' ? { reason: result.reason, detail: result.detail } : { kind: result.kind, detail: result.detail }) });
        extra = { analytic: { last: this.lastQuery, ...this.verdicts } };
      }
      this.b.add(spec, { ...extra, counters: { ...this.counters } });
    });
    const oq: Query = opts.oracleVersion !== undefined ? { ...q, version: opts.oracleVersion } : q;
    const verdict = compareWithOracle(oq, oracle, result, this.engine.profile, maskRows);
    if (verdict.kind === 'divergent') this.counters.divergent += 1;
    this.verdicts[`v:${queryId}`] = toJson({ label, verdict: verdict.kind, ...(verdict.kind === 'equivalent' ? {} : { reason: verdict.reason }) });
    this.b.add(verdictStep({ queryId, label, verdict, query: oq }), { analytic: { last: this.lastQuery, ...this.verdicts }, counters: { ...this.counters } });
    return { result, verdict };
  }
}

export const isExternal = (v: Json): boolean => typeof v === 'object' && v !== null && !Array.isArray(v) && (v as { status?: Json }).status === 'external';

/* ───────────── Validación común ───────────── */

export function checkCommon(o: ScenarioOptions): string | null {
  if (o === null || typeof o !== 'object') return 'opciones ausentes';
  if (!PROFILES.includes(o.profile)) return `perfil desconocido «${String(o.profile)}»`;
  if (o.seed !== undefined && !Number.isSafeInteger(o.seed)) return 'la semilla debe ser un entero seguro';
  if (o.keyframeEvery !== undefined && !(Number.isSafeInteger(o.keyframeEvery) && o.keyframeEvery >= 1)) return 'keyframeEvery debe ser un entero ≥ 1';
  if (o.mode !== undefined && o.mode !== 'cow' && o.mode !== 'mor') return `modo desconocido «${String(o.mode)}»`;
  if (o.deleteKind !== undefined && o.deleteKind !== 'position' && o.deleteKind !== 'equality') return `deleteKind desconocido «${String(o.deleteKind)}»`;
  return null;
}

export const rawFileOf = (records: readonly RawRecord[]): DataFile =>
  io.build({
    path: 'raw/ventas_2026-12.csv', format: 'csv', rowsPerGroup: records.length, fileVersion: 1, writtenAt: 0, partitionSpec: [],
    schema: { id: 0, keyIds: [0], fields: [{ id: 0, name: 'id', type: 'string', required: true }, { id: 1, name: 'txn', type: 'string', required: true }, { id: 2, name: 'cliente', type: 'string', required: true }, { id: 3, name: 'importe', type: 'long', required: true }, { id: 4, name: 'fecha', type: 'string', required: true }] },
    rows: records.map((r) => ({ id: r.id, txn: r.txn, cliente: r.cliente, importe: r.importe, fecha: r.fecha })),
  });

export function newEngine(profile: ProfileId): Engine | string {
  const shape = { rowsPerFile: 2, rowsPerGroup: 2 };
  if (profile === 'lake') return lakeEngine({ folder: `lake/${FACT}`, schema: FACT_SCHEMA, ...shape });
  return tableEngine(profile, { tableId: FACT, schema: FACT_SCHEMA, ...shape });
}

export function guard(fn: () => RunResult): RunResult {
  try {
    return fn();
  } catch (e) {
    return { status: 'rejected', reason: `fallo interno controlado: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/* ───────────── S0-load ───────────── */

export function buildS0Load(opts: ScenarioOptions): RunResult {
  return guard(() => {
    const bad = checkCommon(opts);
    if (bad) return { status: 'rejected', reason: bad };
    const seed = opts.seed ?? DEFAULT_SEED;
    const eng = newEngine(opts.profile);
    if (typeof eng === 'string') return { status: 'rejected', reason: eng };
    const records: readonly RawRecord[] = opts.shuffleArrival ? createRng(seed).shuffle([...S0_RECORDS]) : S0_RECORDS;
    const s = new Session({ scenarioId: 'S0-load', profile: opts.profile, seed, params: { shuffleArrival: opts.shuffleArrival === true, arrival: records.map((r) => r.id) }, keyframeEvery: opts.keyframeEvery }, eng);
    const oracle: OracleSource = { kind: 'raw', records, master: S0_MASTER };

    // 1) Llegada del archivo bruto: disponible ≠ validado ≠ publicado.
    const rawFile = rawFileOf(records);
    s.emit(
      {
        kind: 'ingest', location: 'storage', component: 'landing',
        input: { file: 'ventas_2026-12.csv', source: 'ecommerce', records: records.length },
        output: { path: rawFile.path, records: records.length, bytes: rawFile.sizeBytes },
        metadataUsed: [], metrics: { recordsArrived: records.length, bytesWritten: rawFile.sizeBytes },
        codeRef: { language: 'json', text: JSON.stringify({ file: 'ventas_2026-12.csv', source: 'ecommerce', arrival: records.map((r) => r.id) }, null, 2) },
        explanation: 'Llegan los 8 registros brutos tal como los entregó la fuente. Están disponibles, pero todavía no validados ni publicados.',
        limitation: 'El bruto se conserva en una zona de aterrizaje en los tres perfiles: conservarlo es una política, no una consecuencia del perfil (schema-on-write no obliga a descartarlo).',
      },
      {
        raw: Object.fromEntries(records.map((r) => [r.id, { txn: r.txn, cliente: r.cliente, importe: r.importe, fecha: r.fecha, status: 'arrived' }])) as SectionData,
        physical: { [rawFile.path]: { status: 'external', role: 'raw', rows: records.length, bytes: rawFile.sizeBytes, writtenAt: 0 } },
      },
    );

    // 2) Reglas (R-FEC, R-IMP, R-CLI y luego R-DUP) registro a registro, con evidencia.
    const out = applyRules(records, S0_MASTER);
    const verdictOf = new Map<string, { status: string; rule: string | null; reason: string | null }>();
    for (const v of out.valid) verdictOf.set(v.recordId, { status: 'valid', rule: null, reason: null });
    for (const e of out.rejected) verdictOf.set(e.recordId, { status: `rejected:${e.rule}`, rule: e.rule, reason: e.reason });
    for (const e of out.duplicates) verdictOf.set(e.recordId, { status: 'duplicate:R-DUP', rule: e.rule, reason: e.reason });
    let nv = 0, nr = 0, nd = 0;
    for (const r of records) {
      const v = verdictOf.get(r.id) as { status: string; rule: string | null; reason: string | null };
      if (v.status === 'valid') nv++; else if (v.status.startsWith('rejected')) nr++; else nd++;
      const prev = s.b.current().raw;
      s.emit(
        {
          kind: 'validate', location: 'engine', component: 'rules',
          input: { record: r.id, txn: r.txn, importe: r.importe, fecha: r.fecha, cliente: r.cliente },
          output: { record: r.id, status: v.status, rule: v.rule, reason: v.reason },
          metadataUsed: ['master:dim_cliente'], metrics: { validSoFar: nv, rejectedSoFar: nr, duplicatesSoFar: nd },
          codeRef: { language: 'json', text: JSON.stringify({ order: ['R-FEC', 'R-IMP', 'R-CLI', 'R-DUP'], record: r.id, result: v.status }, null, 2) },
          explanation: v.status === 'valid' ? `${r.id} cumple R-FEC, R-IMP, R-CLI y R-DUP.` : `${r.id} no se publica: ${v.reason}. La evidencia se conserva (I14).`,
          limitation: 'R-DUP conserva el primer registro en orden de llegada y solo se evalúa entre registros válidos.',
        },
        { raw: { ...prev, [r.id]: { ...(prev[r.id] as JsonObject), status: v.status } } },
      );
    }

    // 3) Almacenamiento de las filas válidas en el perfil.
    const rows: Row[] = out.valid.map((v) => v.row);
    const w = eng.write(rows.map((row) => ({ op: 'insert' as const, row })), { kind: 'append', mode: 'cow', label: 'carga S0' }, {
      step: (spec, withObs) => s.emit(spec, {}, withObs),
      midJob: () => undefined,
    });
    if (!w.ok) return { status: 'rejected', reason: `la carga S0 falló: ${w.reason}` };

    // 4) Consultas del escenario con veredicto (I21).
    s.query(Q_TOTAL, 'total de ventas', oracle);
    s.query(Q_BY_CITY, 'ventas por ciudad', oracle);
    return { status: 'ok', run: s.b.build() };
  });
}

/* ───────────── S1-evolution ───────────── */

export function buildS1Evolution(opts: ScenarioOptions): RunResult {
  return guard(() => {
    const bad = checkCommon(opts);
    if (bad) return { status: 'rejected', reason: bad };
    const seed = opts.seed ?? DEFAULT_SEED;
    const mode = opts.mode ?? 'cow';
    const deleteKind = mode === 'mor' ? (opts.deleteKind ?? 'position') : undefined;
    const eng = newEngine(opts.profile);
    if (typeof eng === 'string') return { status: 'rejected', reason: eng };
    const s = new Session({ scenarioId: 'S1-evolution', profile: opts.profile, seed, params: { mode, deleteKind: deleteKind ?? null }, keyframeEvery: opts.keyframeEvery }, eng);
    const oracle: OracleSource = {
      kind: 'history',
      history: { schema: FACT_SCHEMA, initial: S0_INITIAL_ROWS, entries: S1_CHANGES.map((changes) => ({ kind: 'data' as const, changes })) },
      dimensions: S0_MASTER,
    };
    const sink = (version: number): Sink => ({
      step: (spec, withObs) => s.emit(spec, {}, withObs),
      // A7: tras cada paso no final de un trabajo del Lake, un lector que lista ve el estado intermedio; se compara con el oráculo de la versión destino.
      midJob: ({ done, total }) => { s.query(Q_TOTAL, `lectura intermedia ${done}/${total} de ${version === 1 ? 'la carga inicial' : `E${version - 1}`}`, oracle, { oracleVersion: version }); },
    });
    const w0 = eng.write(S0_INITIAL_ROWS.map((row) => ({ op: 'insert' as const, row })), { kind: 'append', mode: 'cow', label: 'V1 carga inicial' }, sink(1));
    if (!w0.ok) return { status: 'rejected', reason: `la carga inicial falló: ${w0.reason}` };
    s.query({ ...Q_TOTAL }, 'V1 · total', oracle, { oracleVersion: 1 });
    s.query({ ...Q_BY_CITY }, 'V1 · por ciudad', oracle, { oracleVersion: 1 });

    const kinds: WriteKind[] = ['append', 'update', 'delete', 'merge'];
    for (let i = 0; i < S1_CHANGES.length; i++) {
      const version = i + 2;
      const w = eng.write(S1_CHANGES[i], { kind: kinds[i], mode, ...(deleteKind ? { deleteKind } : {}), label: `E${i + 1}` }, sink(version));
      if (!w.ok) return { status: 'rejected', reason: `E${i + 1} falló: ${w.reason}` };
      s.query(Q_TOTAL, `E${i + 1} · total (V${version})`, oracle, { oracleVersion: version });
    }
    s.query(Q_BY_CITY, 'estado final · por ciudad', oracle, { oracleVersion: 5 });
    // Viaje en el tiempo: Lakehouse y Warehouse leen V3; el Lake responde «no disponible» con motivo (I17), nunca el vigente.
    s.query({ ...Q_TOTAL, version: 3 }, 'time travel · V3 · total', oracle, { oracleVersion: 3 });
    return { status: 'ok', run: s.b.build() };
  });
}

/* ───────────── S2-read ───────────── */

/** Reescribe estadísticas/versiones de un estado de tabla según la variante (A1), con los datos de B1 (`s2Files`/`s2Manifest`). */
function applyS2Variant(state: TableState, variant: S2StatsVariant): TableState {
  if (variant === 'complete') return state;
  const cur = state.meta.current;
  const ver = state.meta.versions.find((v) => v.id === cur);
  if (cur === null || !ver) return state;
  const fmt = state.fileFormat;
  const man = s2Manifest(s2Files(io, { format: fmt, variant, base: 'x' }), variant);
  const objects = new Map(state.store.objects);
  const manifest = ver.manifest.map((ref, i) => {
    const m = man[i];
    const o = objects.get(ref.path);
    if (o && isDataFile(o)) {
      if (m.stats === null) objects.set(ref.path, stripGroupStats(o));
      else if (m.fileVersion !== o.fileVersion) objects.set(ref.path, deepFreeze({ ...o, fileVersion: m.fileVersion }));
    }
    return { ...ref, fileVersion: m.fileVersion, stats: m.stats, statsFileVersion: m.statsFileVersion };
  });
  const versions = state.meta.versions.map((v) => (v.id === cur ? { ...v, manifest } : v));
  return { ...state, store: { objects }, meta: { ...state.meta, versions } };
}

const VARIANT_TEXT: Readonly<Record<S2StatsVariant, string>> = {
  complete: 'Estadísticas completas.',
  absent: 'Las estadísticas por grupo no existen: no hay data skipping posible.',
  incomplete: 'F6 no tiene estadísticas (ni en el pie ni en los metadatos): se lee entero.',
  stale: 'F4 se reescribió FUERA del protocolo (fileVersion 2): las estadísticas de metadatos describen la versión 1 y se ignoran en la política segura.',
};

export function buildS2Read(opts: ScenarioOptions): RunResult {
  return guard(() => {
    const bad = checkCommon(opts);
    if (bad) return { status: 'rejected', reason: bad };
    const seed = opts.seed ?? DEFAULT_SEED;
    const variant = opts.variant ?? 'complete';
    const optimization = opts.optimization ?? 'all';
    const statsPolicy = opts.statsPolicy ?? 'safe';
    if (!(['complete', 'absent', 'incomplete', 'stale'] as const).includes(variant)) return { status: 'rejected', reason: `variante de estadísticas desconocida «${String(variant)}»` };
    if (!(optimization in S2_OPTIMIZATIONS)) return { status: 'rejected', reason: `optimización desconocida «${String(optimization)}»` };
    if (statsPolicy !== 'safe' && statsPolicy !== 'trust-stale') return { status: 'rejected', reason: `política de estadísticas desconocida «${String(statsPolicy)}»` };
    const format: FileFormat = opts.profile === 'lake' ? (opts.format ?? 'parquet') : opts.profile === 'warehouse' ? 'segment' : 'parquet';
    const params = { variant, optimization, statsPolicy, format };
    const oracle: OracleSource = { kind: 'history', history: { schema: S2_SCHEMA, initial: S2_ROWS, entries: [] } };
    const optimizations: Optimizations = { ...S2_OPTIMIZATIONS[optimization], statsPolicy };
    const files6 = [0, 1, 2, 3, 4, 5].map((i) => S2_ROWS.slice(i * 4, i * 4 + 4));

    let eng: Engine;
    let s: Session;
    if (opts.profile === 'lake') {
      let store: ClockedStore = createStore();
      const files = s2Files(io, { format, variant, base: `lake/${S2_TABLE}` });
      const obs = (): Obs => {
        const listed = [...store.objects.values()].filter(isDataFile);
        return lakeObs(listed, listed.flatMap((f) => io.read(f, S2_SCHEMA)), store.clock);
      };
      eng = {
        profile: 'lake', format,
        ctx: () => ({ profile: 'lake', store, lake: { kind: 'listing', location: `lake/${S2_TABLE}/`, schema: S2_SCHEMA, partitionSpec: S2_PARTITION_SPEC } }),
        observe: obs,
        write: () => ({ ok: false, reason: 'S2 en Lake carga sus archivos directamente' }),
      };
      s = new Session({ scenarioId: 'S2-read', profile: 'lake', seed, params, keyframeEvery: opts.keyframeEvery }, eng);
      files.forEach((f, i) => {
        const r = putObject(store, f);
        if (r.ok) store = r.store;
        s.emit(lakeWriteStep({ put: true, rewrite: false, path: f.path, rows: f.rowCount, bytes: f.sizeBytes, done: i + 1, total: files.length, codeText: JSON.stringify({ file: `F${i + 1}`, path: f.path, partition: f.partition, groups: f.groups.length }, null, 2) }), {}, true);
      });
    } else {
      const made = tableEngine(opts.profile, { tableId: S2_TABLE, schema: S2_SCHEMA, partitionSpec: S2_PARTITION_SPEC, rowsPerFile: 4, rowsPerGroup: 2 });
      if (typeof made === 'string') return { status: 'rejected', reason: made };
      eng = made;
      s = new Session({ scenarioId: 'S2-read', profile: opts.profile, seed, params, keyframeEvery: opts.keyframeEvery }, eng);
      for (let i = 0; i < files6.length; i++) {
        const w = eng.write(files6[i].map((row) => ({ op: 'insert' as const, row })), { kind: 'append', mode: 'cow', label: `F${i + 1}` }, { step: (spec, withObs) => s.emit(spec, {}, withObs), midJob: () => undefined });
        if (!w.ok) return { status: 'rejected', reason: `la carga de F${i + 1} falló: ${w.reason}` };
      }
      if (variant !== 'complete') {
        eng.patch?.((st) => applyS2Variant(st, variant));
        s.emit(
          {
            kind: 'maintenance', location: 'metadata', component: 'variant',
            input: { variant }, output: { variant, note: VARIANT_TEXT[variant] }, metadataUsed: ['manifest'], metrics: {},
            codeRef: { language: 'json', text: JSON.stringify({ variant, rule: 'estadística con statsFileVersion ≠ fileVersion se ignora (política segura)' }, null, 2) },
            explanation: VARIANT_TEXT[variant],
            limitation: 'La variante emula un archivo reescrito fuera del protocolo o metadatos desactualizados; el pie de un archivo reescrito viaja con él.',
          },
          {},
          true,
        );
      }
    }
    s.query(S2_QUERY, `Q-S2 · ${format} · estadísticas ${variant} · optimización ${optimization}${statsPolicy === 'trust-stale' ? ' · INSEGURA' : ''}`, oracle, { optimizations });
    return { status: 'ok', run: s.b.build() };
  });
}

/* ───────────── Entrada única ───────────── */

export function buildScenarioRun(id: ScenarioId, opts: ScenarioOptions): RunResult {
  if (id === 'S0-load') return buildS0Load(opts);
  if (id === 'S1-evolution') return buildS1Evolution(opts);
  if (id === 'S2-read') return buildS2Read(opts);
  return { status: 'rejected', reason: `escenario desconocido «${String(id)}»` };
}

export const SCENARIO_IDS: readonly ScenarioId[] = ['S0-load', 'S1-evolution', 'S2-read'];
export { DEFAULT_KEYFRAME_EVERY };
