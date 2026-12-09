/**
 * `E12-versioning` (capítulo 12): versionado y time travel sobre S1 (V1 = carga inicial, V2..V5 = E1..E4). Todo sale del motor real (B1 + B2) y del
 * oráculo independiente; ninguna cifra se escribe a mano. Variantes (cada una fija su perfil):
 *  - `lectura-por-version` (Lakehouse): cada consulta con `version` lee SU snapshot (V1..V5 y la vigente).
 *  - `rollback` (Lakehouse): publicar una versión nueva con el manifiesto de una anterior; el historial no se borra.
 *  - `retencion-expiracion` (Lakehouse): expirar versiones, limpiar sus archivos sin tocar los que usa una versión retenida y perder el almacén.
 *  - `esquema-historico` (Lakehouse): una versión anterior se lee con el esquema con el que se escribió (renombrado y columna añadida).
 *  - `lake-sin-versiones` (Lake): sin formato de tabla no hay versiones que leer; el estado anterior ya no existe.
 * Nada lanza: un parámetro inválido es `{ status: 'rejected', reason }` (I15).
 */
import type { Field, ProfileId, Row, RowChange, WriteKind } from '../domain/contract';
import type { HistoryEntry, OracleSource } from '../domain/reference';
import type { ClientRow, Query } from '../domain/types';
import { FACT_SCHEMA, Q_TOTAL, S0_INITIAL_ROWS, S0_MASTER, S1_CHANGES } from '../domain/scenario';
import type { Json, JsonObject, StepSpec } from '../domain/run';
import { stepFromTraceEvent } from '../domain/steps';
import { deleteExpiredFiles, evolveSchema, expireVersions, loseStore, rollback, type SchemaChange, type TableState } from '../domain/table';
import { richLakeEngine, richTableEngine } from './d-common';
import type { EBuilders } from './scenarios-e';
import { done, prepare } from './scenarios-d-a-kit';
import type { Engine, RunResult, ScenarioOptions, Sink } from './scenarios-run';
import { FACT, guard, io, Session } from './scenarios-run';

export const E12_VARIANTS = {
  'lectura-por-version': 'lakehouse', rollback: 'lakehouse', 'retencion-expiracion': 'lakehouse', 'esquema-historico': 'lakehouse', 'lake-sin-versiones': 'lake',
} as const satisfies Readonly<Record<string, ProfileId>>;
export type E12Variant = keyof typeof E12_VARIANTS;

/** Decisiones del escenario (no resultados). */
export const E12_KEEP_LAST = 2;
export const E12_ROLLBACK_TO = 4;
export const E12_SHAPE = { rowsPerFile: 2, rowsPerGroup: 2 } as const;
/** Declaración del oráculo (independiente del motor): la columna añadida recibe el identificador de campo 5. */
export const E12_CANAL_FIELD: Field = { id: 5, name: 'canal', type: 'string', required: false };
export const E12_NEW_ROW: Row = { txn: 'T008', cliente: 'C01', monto: 20000, fecha: '2026-12-04', canal: 'web' };

const KINDS: readonly WriteKind[] = ['append', 'update', 'delete', 'merge'];
const insert = (rows: readonly Row[]): RowChange[] => rows.map((row) => ({ op: 'insert' as const, row }));
const codeJson = (o: unknown): { language: 'json'; text: string } => ({ language: 'json', text: JSON.stringify(o, null, 2) });
const dataEntries = (n: number): HistoryEntry[] => S1_CHANGES.slice(0, n).map((changes) => ({ kind: 'data' as const, changes }));
const oracleOf = (entries: readonly HistoryEntry[]): OracleSource => ({ kind: 'history', history: { schema: FACT_SCHEMA, initial: S0_INITIAL_ROWS, entries }, dimensions: S0_MASTER as readonly ClientRow[] });
const at = (version: number): Query => ({ ...Q_TOTAL, version });
const sumOf = (column: string, version?: number): Query => ({ table: FACT, select: [], filters: [], groupBy: [], aggregates: [{ fn: 'sum', column }], ...(version !== undefined ? { version } : {}) });

const sinkOf = (s: Session): Sink => ({ step: (spec, withObs) => s.emit(spec, {}, withObs), midJob: () => undefined });

/** Escribe V1 y E1..E(n-1) con el motor; devuelve el motivo si algo falla. */
function writeHistory(eng: Engine, s: Session, versions: number): string | null {
  const sink = sinkOf(s);
  const w0 = eng.write(insert(S0_INITIAL_ROWS), { kind: 'append', mode: 'cow', label: 'V1 carga inicial' }, sink);
  if (!w0.ok) return `la carga inicial falló: ${w0.reason}`;
  for (let i = 0; i < versions - 1; i++) {
    const w = eng.write(S1_CHANGES[i], { kind: KINDS[i], mode: 'cow', label: `E${i + 1}` }, sink);
    if (!w.ok) return `E${i + 1} falló: ${w.reason}`;
  }
  return null;
}

/** Observación del escenario: estado derivado del motor (rollbacks, archivos eliminados, almacén perdido). */
interface Mem { deleted: string[]; lost: boolean; lostPaths: string[] }
const extraOf = (mem: Mem) => (st: TableState): Record<string, Json> => {
  const rollbacks: Record<string, Json> = {};
  for (const v of st.meta.versions) if (v.operation === 'rollback') rollbacks[String(v.id)] = Number(v.summary['rolledBackTo'] ?? 0);
  const extra: Record<string, Json> = { rolledBackTo: rollbacks, deletedFiles: [...mem.deleted], pendingDeletion: [...st.pendingDeletion], storeLost: mem.lost, lostFiles: [...mem.lostPaths] };
  // Con el almacén perdido ninguna versión es consultable (el lector del motor informa `store-lost`): los metadatos tampoco se presentan como vigentes.
  if (mem.lost) { extra.versions = []; extra.current = null; extra.lostVersions = st.meta.versions.map((v) => v.id); }
  return extra;
};

function tableHarness(opts: ScenarioOptions, seed: number, variant: E12Variant): { eng: Engine; s: Session; mem: Mem } | string {
  const mem: Mem = { deleted: [], lost: false, lostPaths: [] };
  const eng = richTableEngine('lakehouse', { tableId: FACT, schema: FACT_SCHEMA, ...E12_SHAPE }, extraOf(mem));
  if (typeof eng === 'string') return eng;
  const s = new Session({ scenarioId: 'E12-versioning', profile: 'lakehouse', seed, params: { variantId: variant }, keyframeEvery: opts.keyframeEvery }, eng);
  return { eng, s, mem };
}

const state = (eng: Engine): TableState => (eng.tableState as () => TableState)();

/* ───────────── Acciones sobre la tabla ───────────── */

function doRollback(eng: Engine, s: Session, to: number): string | null {
  const st = state(eng);
  const r = rollback(st, to, 'etl');
  if (r.outcome.status !== 'committed') return r.outcome.detail;
  eng.patch?.(() => r.state);
  const code = codeJson({ operation: 'rollback', toVersion: to, from: st.meta.current, manifestOfVersion: to });
  r.trace.forEach((ev) => {
    const spec = stepFromTraceEvent(ev, { input: { operation: 'rollback', toVersion: to, baseVersion: st.meta.current } as JsonObject, output: { versionId: r.outcome.status === 'committed' ? r.outcome.versionId : null, restoredFrom: to }, codeRef: code });
    s.emit({ ...spec, metrics: { ...spec.metrics, swapped: 1 } }, {}, true);
  });
  return null;
}

function doExpire(eng: Engine, s: Session, keepLast: number): string | null {
  const st = state(eng);
  const r = expireVersions(st, { keepLast });
  const out = r.outcome;
  if (out.status !== 'ok') return out.reason;
  eng.patch?.(() => r.state);
  r.trace.forEach((ev) => s.emit(stepFromTraceEvent(ev, { input: { operation: 'expirar versiones', keepLast } as JsonObject, codeRef: codeJson({ policy: { keepLast }, expired: out.expired, retained: out.retained }) }), {}, true));
  return null;
}

function doDeleteExpired(eng: Engine, s: Session, mem: Mem): void {
  const r = deleteExpiredFiles(state(eng));
  eng.patch?.(() => r.state);
  mem.deleted.push(...r.deleted);
  r.trace.forEach((ev) => s.emit(stepFromTraceEvent(ev, { input: { operation: 'eliminar archivos de versiones expiradas' } as JsonObject, codeRef: codeJson({ deleted: r.deleted, keptBecauseReferenced: r.kept }) }), {}, true));
}

function doLoseStore(eng: Engine, s: Session, mem: Mem): void {
  const st = state(eng);
  const paths = [...st.store.objects.keys()].filter((p) => p.startsWith(`${FACT}/`)).sort();
  const lost = paths.length;
  eng.patch?.((x) => loseStore(x));
  mem.lost = true;
  mem.lostPaths = paths;
  s.emit({
    kind: 'maintenance', location: 'storage', component: 'object-store', input: { operation: 'perder el almacén (incidente simulado)' },
    output: { filesRemoved: lost, versionsRetained: st.meta.versions.length }, metadataUsed: [], metrics: { filesRemoved: lost },
    codeRef: codeJson({ incident: 'store-lost', filesLost: lost, versionsRetainedBefore: st.meta.versions.map((v) => v.id) }),
    explanation: 'Incidente simulado: el almacén se pierde. Las versiones viven en el mismo almacén que los archivos, así que se pierden todas a la vez. Time travel no es una copia de seguridad.',
    limitation: 'Es un incidente simulado y educativo; una copia de seguridad real es otro mecanismo (otra ubicación, otro ciclo de vida).',
  }, {}, true);
}

function doSchema(eng: Engine, s: Session, change: SchemaChange, label: string, extra: JsonObject): string | null {
  const st = state(eng);
  const r = evolveSchema(st, io, { writerId: 'etl', baseVersion: st.meta.current ?? 0, change });
  if (r.outcome.status !== 'committed') return r.outcome.detail;
  eng.patch?.(() => r.state);
  const code = codeJson({ change, baseVersion: st.meta.current });
  const specs = r.trace.map((ev) => stepFromTraceEvent(ev, {
    input: { operation: ev.operation, change: label } as JsonObject, codeRef: code,
    ...(ev.operation === 'build-candidate-version' ? { kind: 'schema-change' as const } : {}),
  }));
  const rewritten = specs.reduce((a, sp) => a + (sp.kind === 'write-files' ? Number(sp.metrics?.['filesWritten'] ?? 0) : 0), 0);
  const newSchema = r.state.meta.schemas[r.state.meta.currentSchemaId];
  specs.forEach((sp, i): void => {
    const spec: StepSpec = sp.kind === 'schema-change'
      ? { ...sp, metrics: { ...sp.metrics, filesRewritten: rewritten }, output: { ...sp.output, ...extra, filesRewritten: rewritten, schemaId: newSchema.id, columns: newSchema.fields.map((f) => f.name) } }
      : sp;
    s.emit(spec, {}, r.trace[i].operation === 'cas-current');
  });
  return null;
}

/* ───────────── Variantes ───────────── */

function buildReads(opts: ScenarioOptions, seed: number): RunResult {
  const h = tableHarness(opts, seed, 'lectura-por-version');
  if (typeof h === 'string') return { status: 'rejected', reason: h };
  const { eng, s } = h;
  const bad = writeHistory(eng, s, 5);
  if (bad) return { status: 'rejected', reason: bad };
  const oracle = oracleOf(dataEntries(4));
  for (const v of [1, 2, 3, 4, 5]) s.query(at(v), `lectura de la versión ${v}`, oracle, { oracleVersion: v });
  s.query(Q_TOTAL, 'lectura de la versión vigente', oracle, { oracleVersion: 5 });
  return done(s);
}

function buildRollback(opts: ScenarioOptions, seed: number): RunResult {
  const h = tableHarness(opts, seed, 'rollback');
  if (typeof h === 'string') return { status: 'rejected', reason: h };
  const { eng, s } = h;
  const bad = writeHistory(eng, s, 5);
  if (bad) return { status: 'rejected', reason: bad };
  const before = oracleOf(dataEntries(4));
  s.query(Q_TOTAL, 'lectura de la versión vigente antes del rollback', before, { oracleVersion: 5 });
  const rb = doRollback(eng, s, E12_ROLLBACK_TO);
  if (rb) return { status: 'rejected', reason: `el rollback falló: ${rb}` };
  const after = oracleOf([...dataEntries(4), { kind: 'restore', toVersion: E12_ROLLBACK_TO }]);
  s.query(Q_TOTAL, 'lectura de la versión vigente tras el rollback', after, { oracleVersion: 6 });
  s.query(at(5), 'lectura de la versión 5 tras el rollback', after, { oracleVersion: 5 });
  return done(s);
}

function buildRetention(opts: ScenarioOptions, seed: number): RunResult {
  const h = tableHarness(opts, seed, 'retencion-expiracion');
  if (typeof h === 'string') return { status: 'rejected', reason: h };
  const { eng, s, mem } = h;
  const bad = writeHistory(eng, s, 5);
  if (bad) return { status: 'rejected', reason: bad };
  const oracle = oracleOf(dataEntries(4));
  s.query(at(2), 'lectura de la versión 2 antes de expirar', oracle, { oracleVersion: 2 });
  const ex = doExpire(eng, s, E12_KEEP_LAST);
  if (ex) return { status: 'rejected', reason: `la expiración falló: ${ex}` };
  s.query(at(2), 'lectura de la versión 2 tras expirar', oracle, { oracleVersion: 2 });
  s.query(at(4), 'lectura de la versión 4 tras expirar', oracle, { oracleVersion: 4 });
  doDeleteExpired(eng, s, mem);
  s.query(at(4), 'lectura de la versión 4 tras limpiar los archivos', oracle, { oracleVersion: 4 });
  s.query(Q_TOTAL, 'lectura de la versión vigente tras limpiar los archivos', oracle, { oracleVersion: 5 });
  doLoseStore(eng, s, mem);
  s.query(at(5), 'lectura de la versión 5 tras perder el almacén', oracle, { oracleVersion: 5 });
  return done(s);
}

function buildSchemaHistory(opts: ScenarioOptions, seed: number): RunResult {
  const h = tableHarness(opts, seed, 'esquema-historico');
  if (typeof h === 'string') return { status: 'rejected', reason: h };
  const { eng, s } = h;
  const w0 = eng.write(insert(S0_INITIAL_ROWS), { kind: 'append', mode: 'cow', label: 'V1 carga inicial' }, sinkOf(s));
  if (!w0.ok) return { status: 'rejected', reason: `la carga inicial falló: ${w0.reason}` };
  const entries: HistoryEntry[] = [
    { kind: 'schema', change: { op: 'rename', id: 3, name: 'monto' } },
    { kind: 'schema', change: { op: 'add', field: E12_CANAL_FIELD } },
    { kind: 'data', changes: insert([E12_NEW_ROW]) },
  ];
  const oracle = oracleOf(entries);
  const r1 = doSchema(eng, s, { op: 'rename', fieldId: 3, to: 'monto' }, 'renombrar el campo 3 (importe → monto)', { operation: 'renombrar', fieldId: 3, to: 'monto' });
  if (r1) return { status: 'rejected', reason: `el renombrado falló: ${r1}` };
  const r2 = doSchema(eng, s, { op: 'add-column', name: 'canal', type: 'string' }, 'añadir la columna opcional canal', { operation: 'añadir columna', name: 'canal' });
  if (r2) return { status: 'rejected', reason: `la columna nueva falló: ${r2}` };
  const w = eng.write(insert([E12_NEW_ROW]), { kind: 'append', mode: 'cow', label: 'E1 con canal' }, sinkOf(s));
  if (!w.ok) return { status: 'rejected', reason: `E1 falló: ${w.reason}` };
  s.query(sumOf('importe', 1), 'versión 1 por el nombre original «importe»', oracle, { oracleVersion: 1 });
  s.query(sumOf('monto', 1), 'versión 1 por el nombre nuevo «monto»', oracle, { oracleVersion: 1 });
  s.query(sumOf('monto', 4), 'versión 4 por el nombre vigente «monto»', oracle, { oracleVersion: 4 });
  s.query({ table: FACT, select: ['canal'], filters: [], groupBy: ['canal'], aggregates: [{ fn: 'sum', column: 'monto' }] }, 'versión vigente por canal', oracle, { oracleVersion: 4 });
  return done(s);
}

function buildLake(opts: ScenarioOptions, seed: number): RunResult {
  const eng = richLakeEngine({ folder: `lake/${FACT}`, schema: FACT_SCHEMA, ...E12_SHAPE });
  if (typeof eng === 'string') return { status: 'rejected', reason: eng };
  const s = new Session({ scenarioId: 'E12-versioning', profile: 'lake', seed, params: { variantId: 'lake-sin-versiones' }, keyframeEvery: opts.keyframeEvery }, eng);
  const bad = writeHistory(eng, s, 3);
  if (bad) return { status: 'rejected', reason: bad };
  const oracle = oracleOf(dataEntries(2));
  s.query(Q_TOTAL, 'lectura del estado actual de la carpeta', oracle, { oracleVersion: 3 });
  s.query(at(1), 'lectura de la versión 1', oracle, { oracleVersion: 1 });
  return done(s);
}

export function buildE12(opts: ScenarioOptions): RunResult {
  return guard(() => {
    const p = prepare(opts, E12_VARIANTS);
    if (typeof p === 'string') return { status: 'rejected', reason: p };
    switch (p.variant as E12Variant) {
      case 'lectura-por-version': return buildReads(opts, p.seed);
      case 'rollback': return buildRollback(opts, p.seed);
      case 'retencion-expiracion': return buildRetention(opts, p.seed);
      case 'esquema-historico': return buildSchemaHistory(opts, p.seed);
      default: return buildLake(opts, p.seed);
    }
  });
}

export const E_BUILDERS_12: EBuilders = { 'E12-versioning': buildE12 };
