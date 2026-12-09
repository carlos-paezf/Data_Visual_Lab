/**
 * Catálogo de incidentes (D.12, Apéndice A11): 18 incidentes con efecto REAL en el motor. Cada uno declara
 * `id, key, title, preconditions, activation, cause, evidence, impact, outcome, recovery, recoveryOutcome, limits`
 * y se EJECUTA con las APIs de B1 (almacén, consultas, catálogo, formatos, oráculo) y B2 (tablas, commits, versiones,
 * retención, compactación, esquemas): la activación produce la evidencia declarada y la recuperación el resultado
 * declarado. 10 = referencia colgante por causa externa; 15 = limpieza propia insegura (mutación de pruebas);
 * ambos son `external-recovery-required` porque no hay copia dentro del sistema. 17 y 18 usan gobernanza y cómputo.
 * `runIncident` nunca lanza.
 */
import { createRng } from '../../../shared/random/rng';
import { auditedDecision, authorizer, createAuditLog, minimizeQuery } from './governance';
import { burst, simulateQueue } from './compute';
import { s2Context } from './cost';
import type { Catalog } from './catalog';
import { EMPTY_CATALOG, inspectCatalog, registerFromStore } from './catalog';
import type { DataFile, FileIO, ObjectStore, Row, Scalar } from './contract';
import { runQuery } from './query/executor';
import type { ExecContext } from './query/executor';
import { compareWithOracle } from './reference';
import { FACT_SCHEMA, Q_TOTAL, S0_INITIAL_ROWS, S0_MASTER, S2_QUERY, S2_ROWS, S2_SCHEMA } from './scenario';
import { createFileIO, markCorrupt } from './storage/formats';
import { buildPartitionedFiles, partitionMetrics } from './storage/partitioning';
import {
  cleanOrphans, classifyFiles, commitWrite, compact, createTable, danglingReferences, deleteExpiredFiles, evolveSchema, expireVersions, publish, readTable,
  replaceStore, rollback, stage, tableReader,
} from './table';
import type { TableState, TableWriteRequest } from './table';
import { createLakeFolder, planLakeJob, runLakeJob } from './table/lakeWrites';
import type { LakeFolder } from './table/lakeWrites';
import type { Query, QueryResult } from './types';
import { deepFreeze, errMessage } from './util';

/* ───────────── Tipos ───────────── */

export type RecoveryOutcome = 'converges' | 'unavailable' | 'external-recovery-required';
export type EvidenceValue = number | string | boolean | null;
export type Evidence = Readonly<Record<string, EvidenceValue>>;

/** Afirmación declarada sobre la evidencia observable (contador o estado). */
export interface EvidenceClaim {
  readonly key: string;
  /** Texto de lo que debe observarse. */
  readonly expectation: string;
  readonly holds: (v: EvidenceValue | undefined, all: Evidence) => boolean;
}

export interface IncidentConfig {
  readonly summary: string;
  readonly config: Readonly<Record<string, Scalar>>;
}

export interface IncidentDefinition {
  readonly id: number;
  readonly key: string;
  readonly title: string;
  readonly preconditions: string;
  readonly activation: IncidentConfig;
  readonly cause: string;
  readonly evidence: readonly EvidenceClaim[];
  readonly impact: string;
  /** Qué ocurre si nadie interviene. */
  readonly outcome: string;
  readonly recovery: IncidentConfig;
  readonly recoveryEvidence: readonly EvidenceClaim[];
  readonly recoveryOutcome: RecoveryOutcome;
  readonly limits: string;
  /** Ejecuta activación y recuperación contra el motor. Puede lanzar: `runIncident` lo captura. */
  readonly execute: (seed: number) => IncidentTrace;
}

export interface IncidentTrace {
  readonly activation: Evidence;
  readonly recovery: Evidence;
  /** Resultado de la recuperación OBSERVADO (no el declarado). */
  readonly observedOutcome: RecoveryOutcome;
}

export interface ClaimCheck {
  readonly key: string;
  readonly expectation: string;
  readonly value: EvidenceValue | undefined;
  readonly holds: boolean;
}

export type IncidentExecution =
  | {
      readonly status: 'ok';
      readonly id: number;
      readonly key: string;
      readonly activation: Evidence;
      readonly recovery: Evidence;
      readonly activationChecks: readonly ClaimCheck[];
      readonly recoveryChecks: readonly ClaimCheck[];
      readonly observedOutcome: RecoveryOutcome;
      readonly declaredOutcome: RecoveryOutcome;
      /** La evidencia declarada se observó, y la recuperación terminó como se declaró. */
      readonly consistent: boolean;
    }
  | { readonly status: 'error'; readonly id: number; readonly key: string; readonly reason: string };

/* ───────────── Mundo de pruebas del incidente ───────────── */

const io: FileIO = createFileIO();
const TABLE = 'fact_ventas';
const EXPECTED_TOTAL = 280000;
const ORACLE = { kind: 'history', history: { schema: FACT_SCHEMA, initial: S0_INITIAL_ROWS, entries: [] }, dimensions: S0_MASTER } as const;

const ctxOf = (state: TableState): ExecContext => ({ profile: 'lakehouse', store: state.store, reader: tableReader(state), dimensions: { dim_cliente: S0_MASTER } });
const must = <T,>(r: { status: string } & Record<string, unknown>, pick: string): T => {
  if (r['status'] !== 'ok') throw new Error(`precondición del incidente no se cumplió: ${String(r['reason'] ?? r['status'])}`);
  return r[pick] as T;
};

function newTable(rowsPerFile = 1000, hooks?: { deleteReferencedOnExpire?: boolean }): TableState {
  const c = createTable({ tableId: TABLE, schema: FACT_SCHEMA, rowsPerFile, ...(hooks ? { hooks } : {}) });
  return must<TableState>(c as never, 'state');
}

function req(state: TableState, p: Partial<TableWriteRequest> & Pick<TableWriteRequest, 'kind' | 'changes'>): TableWriteRequest {
  return { tableId: TABLE, writerId: 'w', baseVersion: state.meta.current ?? 0, mode: 'cow', policy: 'abort', ...p };
}

function commitOk(state: TableState, p: Partial<TableWriteRequest> & Pick<TableWriteRequest, 'kind' | 'changes'>): TableState {
  const r = commitWrite(state, req(state, p), io);
  if (r.outcome.status !== 'committed') throw new Error(`precondición: la escritura no se confirmó (${r.outcome.detail})`);
  return r.state;
}

const insertAll = (rows: readonly Row[]) => rows.map((row) => ({ op: 'insert' as const, row }));

/** Tabla del Lakehouse con las 4 filas válidas de S0 (V1), en archivos de `rowsPerFile` filas. */
const loadedTable = (rowsPerFile = 1000, hooks?: { deleteReferencedOnExpire?: boolean }): TableState =>
  commitOk(newTable(rowsPerFile, hooks), { kind: 'append', changes: insertAll(S0_INITIAL_ROWS) });

const totalOf = (r: QueryResult): number | null => {
  if (r.status !== 'ok') return null;
  const v = r.rows[0]?.['sum(importe)'];
  return typeof v === 'number' ? v : null;
};
const verdictOf = (r: QueryResult, q: Query = Q_TOTAL): string => compareWithOracle(q, ORACLE, r).kind;
const errKind = (r: QueryResult): string | null => (r.status === 'error' ? r.kind : null);
const opened = (r: QueryResult): number | null => (r.status === 'ok' ? r.trace.totals.filesOpened : null);

const withStore = (state: TableState, store: ObjectStore): TableState => replaceStore(state, store);
const putInto = (store: ObjectStore, f: DataFile): ObjectStore => ({ objects: new Map(store.objects).set(f.path, f) });
const removeFrom = (store: ObjectStore, path: string): ObjectStore => {
  const m = new Map(store.objects);
  m.delete(path);
  return { objects: m };
};
const dataPaths = (state: TableState): string[] => (state.meta.versions.find((v) => v.id === state.meta.current)?.manifest ?? []).map((f) => f.path);

/** Filas FACT deterministas (semilla) para incidentes que necesitan volumen. */
function factRows(n: number, seed: number): Row[] {
  const rng = createRng(seed);
  return Array.from({ length: n }, (_, i) => ({
    txn: `G${String(i + 1).padStart(4, '0')}`,
    cliente: `C0${rng.int(1, 3)}`,
    importe: rng.int(1, 100) * 1000,
    fecha: `2026-12-${String(rng.int(1, 28)).padStart(2, '0')}`,
  }));
}

/** Filas con ciudad/mes (esquema S2) para particionamiento. */
function s2LikeRows(n: number, seed: number, skewed: boolean): Row[] {
  const rng = createRng(seed);
  const cities = ['Bogotá', 'Medellín', 'Cali'];
  return Array.from({ length: n }, (_, i) => ({
    txn: `P${String(i + 1).padStart(4, '0')}`,
    ciudad: skewed && i % 10 !== 0 ? 'Bogotá' : (cities[rng.int(0, 2)] as string),
    importe: rng.int(1, 100) * 1000,
    fecha: `2026-1${i % 2 === 0 ? 1 : 2}-${String((i % 28) + 1).padStart(2, '0')}`,
    mes: i % 2 === 0 ? '2026-11' : '2026-12',
  }));
}

const claim = (key: string, expectation: string, holds: EvidenceClaim['holds']): EvidenceClaim => ({ key, expectation, holds });
/**
 * Lenguaje para estudiantes (R5): las claves de evidencia y sus valores son identificadores internos; lo que se muestra es su rótulo.
 * Las claves siguen siendo estables en los datos (`key`) y en las pruebas; solo cambia el texto visible.
 */
const EVIDENCE_LABEL: Readonly<Record<string, string>> = {
  status: 'Estado de la operación', reason: 'Motivo del aborto', errorKind: 'Tipo de error', total: 'Total de importe', verdict: 'Veredicto frente al oráculo',
  hasPath: 'El error indica la ruta del archivo', duplicateKeys: 'Claves duplicadas', lakehouseAbortReason: 'Motivo por el que el Lakehouse aborta', partitions: 'Particiones',
  smallFiles: 'Archivos pequeños', exploded: 'Explosión de particiones', rowsPreserved: 'Las filas se conservan', sameLogicalSet: 'Mismo conjunto lógico de filas', committed: 'La escritura se confirma',
  groupsRead: 'Grupos de filas leídos', bytesSimulated: 'Bytes SIMULADOS leídos', filesSkippedByStats: 'Archivos descartados por estadísticas', filesOpened: 'Archivos abiertos',
  registeredVersion: 'Versión registrada en el catálogo', currentVersion: 'Versión vigente de la tabla', staleTotal: 'Total según la versión registrada', currentTotal: 'Total según la versión vigente',
  finding: 'Hallazgo', tableTotal: 'Total según la tabla', listingTotal: 'Total según el listado de archivos', orphanFiles: 'Archivos fuera de la publicación',
  danglingReferences: 'Referencias a archivos inexistentes', rollbackStatus: 'Estado del rollback', stillFailingInsideSystem: 'Sigue fallando dentro del sistema', externalRestoreWorks: 'La restauración externa funciona',
  rowsReturned: 'Filas devueltas', skew: 'Desbalance entre particiones (máx./mediana)', staleDetected: 'Se detecta el catálogo desactualizado',
  orphans: 'Archivos huérfanos', currentUnchanged: 'La versión vigente no cambia', orphansAfterClean: 'Huérfanos tras la limpieza', conflictKeys: 'Claves en conflicto', versionsAfter: 'Versiones tras la operación',
  rereadT001: 'T001 releído', finalT001: 'T001 final', stillUnavailable: 'Sigue no disponible', safeCleanupDeletedReferenced: 'Archivos referenciados que borró la limpieza segura', versionsUnchanged: 'Las versiones no cambian',
  newColumnNullInOldRows: 'La columna nueva queda sin valor (nulo) en las filas antiguas', auditDenied: 'Accesos rechazados en la bitácora', oracleVerdict: 'Veredicto del oráculo', auditAllowed: 'Accesos permitidos en la bitácora',
  auditorSeesLog: 'El auditor ve la bitácora', rejected: 'Solicitudes rechazadas', maxQueueDepth: 'Profundidad máxima de la cola', overloaded: 'Sistema sobrecargado', maxResponseMs: 'Respuesta máxima (ms SIMULADOS)',
};
const VALUE_TEXT: Readonly<Record<string, string>> = {
  aborted: 'abortada', committed: 'confirmada', error: 'error', ok: 'correcto', unavailable: 'no disponible', conflict: 'conflicto', invariant: 'regla de integridad', 'failure-before-cas': 'falla antes de confirmar',
  'schema-incompatible': 'esquema incompatible', 'corrupt-file': 'archivo corrupto', 'missing-file': 'archivo ausente', unauthorized: 'acceso no autorizado', equivalent: 'equivalente al oráculo', divergent: 'divergente del oráculo',
  'not-evaluable': 'no evaluable', expired: 'versión expirada', cataloged: 'registrado en el catálogo', 'file-outside-publication': 'archivo fuera de la publicación', converges: 'converge',
  'external-recovery-required': 'requiere recuperación externa',
};
/** Rótulo de una clave de evidencia (cae al propio texto si no hay rótulo). */
export const evidenceLabel = (key: string): string => EVIDENCE_LABEL[key] ?? key;
/** Texto de un valor observado: los códigos internos se traducen; los números y textos libres se muestran tal cual. */
export const evidenceValueText = (v: unknown): string => (typeof v === 'string' ? (VALUE_TEXT[v] ?? v) : String(v));
const shown = (value: EvidenceValue): string => (value === true ? 'sí' : value === false ? 'no' : typeof value === 'string' ? evidenceValueText(value) : String(value));
const eq = (key: string, value: EvidenceValue, text?: string): EvidenceClaim => claim(key, text ?? `${evidenceLabel(key)}: ${shown(value)}`, (v) => v === value);
const gt = (key: string, min: number, text?: string): EvidenceClaim => claim(key, text ?? `${evidenceLabel(key)}: mayor que ${min}`, (v) => typeof v === 'number' && v > min);
const lt = (key: string, max: number, text?: string): EvidenceClaim => claim(key, text ?? `${evidenceLabel(key)}: menor que ${max}`, (v) => typeof v === 'number' && v < max);

const lakeFolder = (rows: readonly Row[]): LakeFolder => {
  const c = createLakeFolder({ folder: 'lake/ventas', schema: FACT_SCHEMA, rowsPerFile: 1000, rowsPerGroup: 2 });
  let lake = must<LakeFolder>(c as never, 'lake');
  const plan = planLakeJob(lake, io, insertAll(rows));
  lake = runLakeJob(lake, must<{ steps: never[]; done: number }>(plan as never, 'job') as never).lake;
  return lake;
};
const lakeCtx = (store: ObjectStore): ExecContext => ({ profile: 'lake', store, lake: { kind: 'listing', location: 'lake/ventas/', schema: FACT_SCHEMA, partitionSpec: [] } });
const runLake = (lake: LakeFolder): QueryResult => runQuery(Q_TOTAL, lakeCtx(lake.store));

/* ───────────── Definiciones ───────────── */

const text = (s: string): string => s;

export const INCIDENTS: readonly IncidentDefinition[] = [
  /* 1 */ {
    id: 1,
    key: 'schema-incompatible-file',
    title: 'Archivo con esquema incompatible',
    preconditions: 'Perfil Lake sin metadatos de tabla: una carpeta leída por listado con el esquema del consumidor.',
    activation: { summary: 'Se deposita en la carpeta un archivo cuya columna importe es texto («N/A»).', config: { profile: 'lake', badColumn: 'importe', badType: 'string' } },
    cause: 'Nadie valida el esquema al escribir (schema-on-read): el productor cambió el tipo de una columna.',
    evidence: [eq('status', 'error'), eq('errorKind', 'schema-incompatible'), eq('rowsReturned', null, 'ningún resultado parcial')],
    impact: 'Toda consulta sobre la carpeta falla mientras el archivo siga presente.',
    outcome: 'Las consultas devuelven error controlado `schema-incompatible`; no se devuelve un total parcial.',
    recovery: { summary: 'Cuarentena: se retira el archivo incompatible de la carpeta.', config: { action: 'remove-file' } },
    recoveryEvidence: [eq('status', 'ok'), eq('total', EXPECTED_TOTAL), eq('verdict', 'equivalent')],
    recoveryOutcome: 'converges',
    limits: 'No se repara el archivo: solo se aísla. El productor debe corregir su esquema (contrato de datos).',
    execute() {
      const lake = lakeFolder(S0_INITIAL_ROWS);
      const badSchema = { ...FACT_SCHEMA, fields: FACT_SCHEMA.fields.map((f) => (f.name === 'importe' ? { ...f, type: 'string' as const } : f)) };
      const bad = io.build({ path: 'lake/ventas/part-bad.parquet', format: 'parquet', schema: badSchema, rows: [{ txn: 'T010', cliente: 'C01', importe: 'N/A', fecha: '2026-12-06' }], partitionSpec: [], rowsPerGroup: 2, fileVersion: 1, writtenAt: 99 });
      const dirty = putInto(lake.store, bad);
      const r = runQuery(Q_TOTAL, lakeCtx(dirty));
      const fixed = runQuery(Q_TOTAL, lakeCtx(removeFrom(dirty, bad.path)));
      return {
        activation: { status: r.status, errorKind: errKind(r), rowsReturned: r.status === 'ok' ? r.rows.length : null },
        recovery: { status: fixed.status, total: totalOf(fixed), verdict: verdictOf(fixed) },
        observedOutcome: totalOf(fixed) === EXPECTED_TOTAL ? 'converges' : 'unavailable',
      };
    },
  },
  /* 2 */ {
    id: 2,
    key: 'corrupt-file',
    title: 'Archivo corrupto simulado',
    preconditions: 'Tabla del Lakehouse con dos archivos de datos publicados.',
    activation: { summary: 'Se marca como corrupto uno de los archivos activos (fuera del protocolo).', config: { profile: 'lakehouse', filesInTable: 2, corrupt: 1 } },
    cause: 'Fallo del medio o escritura truncada: el contenido del objeto ya no se puede decodificar.',
    evidence: [eq('status', 'error'), eq('errorKind', 'corrupt-file'), eq('hasPath', true)],
    impact: 'Las consultas que necesitan ese archivo fallan; las versiones que lo referencian quedan inutilizables.',
    outcome: 'Error `corrupt-file` con la ruta; nunca un resultado sin las filas del archivo.',
    recovery: { summary: 'Se reingesta el archivo desde la copia de origen (el bruto) con el mismo nombre y contenido.', config: { action: 'restore-from-source' } },
    recoveryEvidence: [eq('status', 'ok'), eq('total', EXPECTED_TOTAL), eq('verdict', 'equivalent')],
    recoveryOutcome: 'converges',
    limits: 'Se recupera porque el bruto conserva el dato; sin esa copia sería una pérdida (véase el incidente 10).',
    execute() {
      const t = loadedTable(2);
      const victim = dataPaths(t)[0] as string;
      const original = t.store.objects.get(victim) as DataFile;
      const broken = withStore(t, putInto(t.store, markCorrupt(original)));
      const r = runQuery(Q_TOTAL, ctxOf(broken));
      const fixed = runQuery(Q_TOTAL, ctxOf(withStore(broken, putInto(broken.store, original))));
      return {
        activation: { status: r.status, errorKind: errKind(r), hasPath: r.status === 'error' && typeof r.path === 'string' && r.path.length > 0 },
        recovery: { status: fixed.status, total: totalOf(fixed), verdict: verdictOf(fixed) },
        observedOutcome: totalOf(fixed) === EXPECTED_TOTAL ? 'converges' : 'external-recovery-required',
      };
    },
  },
  /* 3 */ {
    id: 3,
    key: 'duplicates',
    title: 'Duplicados',
    preconditions: 'Perfil Lake sin unicidad de clave; el mismo trabajo de carga se ejecuta dos veces.',
    activation: { summary: 'Se vuelve a escribir T001 en la carpeta (reproceso del mismo lote).', config: { profile: 'lake', duplicatedKey: 'T001' } },
    cause: 'Escribir objetos no valida claves: el reintento de un trabajo no es idempotente.',
    evidence: [gt('total', EXPECTED_TOTAL, 'el total supera el esperado'), eq('verdict', 'divergent'), eq('duplicateKeys', 1), eq('lakehouseAbortReason', 'invariant')],
    impact: 'Los importes se cuentan dos veces; el reporte sobrestima las ventas.',
    outcome: 'El motor devuelve el total inflado y el oráculo lo marca como divergente (no es silencioso). El Lakehouse, en cambio, aborta el duplicado por invariante de clave.',
    recovery: { summary: 'Trabajo de corrección: se elimina la clave duplicada y se reescribe una sola vez.', config: { action: 'delete-then-insert', key: 'T001' } },
    recoveryEvidence: [eq('total', EXPECTED_TOTAL), eq('verdict', 'equivalent'), eq('duplicateKeys', 0)],
    recoveryOutcome: 'converges',
    limits: 'La corrección no es atómica en el Lake: un lector intermedio puede ver el estado a medias (A7).',
    execute() {
      let lake = lakeFolder(S0_INITIAL_ROWS);
      const dup = { op: 'insert' as const, row: S0_INITIAL_ROWS[0] as Row };
      lake = runLakeJob(lake, must<{ steps: never[]; done: number }>(planLakeJob(lake, io, [dup]) as never, 'job') as never).lake;
      const r = runLake(lake);
      const dupKeys = (l: LakeFolder): number => {
        const seen = new Map<string, number>();
        for (const f of [...l.store.objects.values()] as DataFile[]) for (const row of io.read(f, FACT_SCHEMA)) seen.set(String(row['txn']), (seen.get(String(row['txn'])) ?? 0) + 1);
        return [...seen.values()].filter((c) => c > 1).length;
      };
      const dupBefore = dupKeys(lake);
      const t = loadedTable();
      const lh = commitWrite(t, req(t, { kind: 'append', changes: [dup] }), io);
      const fix = [{ op: 'delete' as const, key: ['T001'] }, dup];
      lake = runLakeJob(lake, must<{ steps: never[]; done: number }>(planLakeJob(lake, io, fix) as never, 'job') as never).lake;
      const fixed = runLake(lake);
      return {
        activation: { total: totalOf(r), verdict: verdictOf(r), duplicateKeys: dupBefore, lakehouseAbortReason: lh.outcome.status === 'aborted' ? lh.outcome.reason : null },
        recovery: { total: totalOf(fixed), verdict: verdictOf(fixed), duplicateKeys: dupKeys(lake) },
        observedOutcome: totalOf(fixed) === EXPECTED_TOTAL ? 'converges' : 'unavailable',
      };
    },
  },
  /* 4 */ {
    id: 4,
    key: 'over-partitioning',
    title: 'Particionamiento excesivo',
    preconditions: 'Datos con una clave de cardinalidad alta (una venta por txn) y partición por esa clave.',
    activation: { summary: 'Se particiona por txn: 40 filas en 40 particiones.', config: { rows: 40, partitionBy: 'txn', maxPartitions: 20, smallFileRows: 5 } },
    cause: 'Se eligió como partición un atributo casi único: cada partición recibe una fila.',
    evidence: [eq('partitions', 40), eq('smallFiles', 40), eq('exploded', true), eq('rowsPreserved', true)],
    impact: 'Explosión de particiones y de archivos diminutos: más metadatos, más aperturas, nada de pruning útil.',
    outcome: 'Los datos no se pierden, pero cada consulta abre un archivo por partición.',
    recovery: { summary: 'Se reparticiona por mes (2 particiones).', config: { partitionBy: 'mes' } },
    recoveryEvidence: [eq('partitions', 2), eq('exploded', false), eq('rowsPreserved', true)],
    recoveryOutcome: 'converges',
    limits: 'La métrica de explosión usa umbrales declarados (máx. 20 particiones; < 5 filas por partición), no un valor universal.',
    execute(seed) {
      const rows = s2LikeRows(40, seed, false);
      const build = (spec: readonly string[]) => buildPartitionedFiles(io, { base: 'lake/p', format: 'parquet', schema: S2_SCHEMA, rows, partitionSpec: spec, rowsPerFile: 1000, rowsPerGroup: 10, fileVersion: 1, writtenAt: 1 });
      const m = (files: readonly DataFile[], spec: readonly string[]) => partitionMetrics(files, spec, { smallFileRows: 5, maxPartitions: 20 });
      const bad = build(['txn']);
      const good = build(['mes']);
      const sum = (fs: readonly DataFile[]) => fs.reduce((a, f) => a + f.rowCount, 0);
      const mb = m(bad, ['txn']);
      const mg = m(good, ['mes']);
      return {
        activation: { partitions: mb.partitionCount, smallFiles: mb.smallFiles, exploded: mb.exploded, rowsPreserved: sum(bad) === rows.length },
        recovery: { partitions: mg.partitionCount, exploded: mg.exploded, rowsPreserved: sum(good) === rows.length },
        observedOutcome: !mg.exploded && sum(good) === rows.length ? 'converges' : 'unavailable',
      };
    },
  },
  /* 5 */ {
    id: 5,
    key: 'skew',
    title: 'Skew (desbalance entre particiones)',
    preconditions: 'Datos concentrados en un valor de la clave de partición (90 % en una ciudad).',
    activation: { summary: 'Se particiona por ciudad con una ciudad dominante.', config: { rows: 60, partitionBy: 'ciudad', dominantShare: 90, skewThreshold: 4 } },
    cause: 'La distribución de la clave no es uniforme: una partición concentra casi toda la carga.',
    evidence: [gt('skew', 4, 'skew (máx./mediana) por encima del umbral 4'), eq('exploded', false)],
    impact: 'Una partición lenta domina el tiempo de la consulta; el resto del cómputo espera.',
    outcome: 'El skew se hace observable (máx./mediana de filas por partición); el resultado sigue siendo correcto.',
    recovery: { summary: 'Se reparticiona por mes, de distribución pareja.', config: { partitionBy: 'mes' } },
    recoveryEvidence: [lt('skew', 4.0001, 'skew bajo el umbral'), eq('rowsPreserved', true)],
    recoveryOutcome: 'converges',
    limits: 'El skew mide filas, no bytes ni tiempo; solo es una señal.',
    execute(seed) {
      const rows = s2LikeRows(60, seed, true);
      const build = (spec: readonly string[]) => buildPartitionedFiles(io, { base: 'lake/p', format: 'parquet', schema: S2_SCHEMA, rows, partitionSpec: spec, rowsPerFile: 1000, rowsPerGroup: 10, fileVersion: 1, writtenAt: 1 });
      const ratio = (x: { num: number; den: number } | null): number | null => (x ? x.num / x.den : null);
      const a = build(['ciudad']);
      const b = build(['mes']);
      const ma = partitionMetrics(a, ['ciudad'], { smallFileRows: 5, maxPartitions: 20 });
      const mb = partitionMetrics(b, ['mes'], { smallFileRows: 5, maxPartitions: 20 });
      const sum = (fs: readonly DataFile[]) => fs.reduce((x, f) => x + f.rowCount, 0);
      return {
        activation: { skew: ratio(ma.skew), exploded: ma.exploded },
        recovery: { skew: ratio(mb.skew), rowsPreserved: sum(b) === rows.length },
        observedOutcome: (ratio(mb.skew) ?? Infinity) <= 4 ? 'converges' : 'unavailable',
      };
    },
  },
  /* 6 */ {
    id: 6,
    key: 'small-files',
    title: 'Archivos pequeños',
    preconditions: 'Lakehouse con escrituras frecuentes y de pocas filas (una fila por archivo).',
    activation: { summary: 'Se cargan 24 filas en archivos de una fila.', config: { rows: 24, rowsPerFile: 1 } },
    cause: 'Escrituras pequeñas y frecuentes sin compactación: cada commit añade archivos diminutos.',
    evidence: [gt('filesOpened', 20, 'la consulta abre más de 20 archivos'), eq('verdict', 'equivalent')],
    impact: 'Cada consulta paga la apertura de decenas de archivos para leer pocas filas.',
    outcome: 'El resultado es correcto pero el costo de apertura crece con el número de archivos.',
    recovery: { summary: 'Compactación: reescribe los archivos pequeños en archivos de tamaño objetivo (versión nueva, mismo conjunto lógico).', config: { action: 'compact', targetFileBytes: 1000 } },
    recoveryEvidence: [lt('filesOpened', 6, 'la consulta abre menos de 6 archivos'), eq('sameLogicalSet', true), eq('committed', true)],
    recoveryOutcome: 'converges',
    limits: 'La compactación reescribe datos (costo de escritura) y puede mezclar rangos y perder data skipping.',
    execute(seed) {
      const rows = factRows(24, seed);
      const t = commitOk(newTable(1), { kind: 'append', changes: insertAll(rows) });
      const q = (s: TableState) => runQuery(Q_TOTAL, ctxOf(s));
      const before = q(t);
      const total = (rs: readonly Row[]): number => rs.reduce((a, r) => a + (r['importe'] as number), 0);
      const c = compact(t, io, { tableId: TABLE, writerId: 'compactor', baseVersion: t.meta.current ?? 0, targetFileBytes: 1000 });
      const after = q(c.state);
      const rb = readTable(t, 'current', io);
      const ra = readTable(c.state, 'current', io);
      const same = rb.status === 'ok' && ra.status === 'ok' && rb.rows.length === ra.rows.length && total(rb.rows) === total(ra.rows);
      return {
        activation: { filesOpened: opened(before), verdict: compareWithOracle(Q_TOTAL, { kind: 'history', history: { schema: FACT_SCHEMA, initial: rows, entries: [] } }, before).kind },
        recovery: { filesOpened: opened(after), sameLogicalSet: same, committed: c.outcome.status === 'committed' },
        observedOutcome: c.outcome.status === 'committed' && same && (opened(after) ?? 99) < (opened(before) ?? 0) ? 'converges' : 'unavailable',
      };
    },
  },
  /* 7 */ {
    id: 7,
    key: 'stats-absent',
    title: 'Estadísticas ausentes',
    preconditions: 'Lakehouse con S2 y la consulta Q-S2; los archivos se escribieron sin estadísticas.',
    activation: { summary: 'Se consulta S2 en la variante de estadísticas ausentes.', config: { profile: 'lakehouse', variant: 'absent' } },
    cause: 'El escritor no calculó estadísticas por grupo ni en el manifiesto.',
    evidence: [eq('groupsRead', 6), eq('bytesSimulated', 288), eq('filesSkippedByStats', 0), eq('verdict', 'equivalent')],
    impact: 'Sin data skipping se leen los 6 grupos de la partición (288 B en lugar de 128 B).',
    outcome: 'Resultado correcto con más lectura: la optimización solo ahorra, no cambia el resultado.',
    recovery: { summary: 'Se recalculan las estadísticas (variante completa).', config: { variant: 'complete' } },
    recoveryEvidence: [eq('bytesSimulated', 128), eq('filesOpened', 2), eq('verdict', 'equivalent')],
    recoveryOutcome: 'converges',
    limits: 'Las cifras son bytes simulados del modelo D.3, no mediciones del navegador.',
    execute() {
      const oracle = { kind: 'history', history: { schema: S2_SCHEMA, initial: S2_ROWS, entries: [] } } as const;
      const run = (variant: 'absent' | 'complete') => runQuery(S2_QUERY, s2Context('lakehouse', variant).ctx);
      const a = run('absent');
      const b = run('complete');
      const t = (r: QueryResult) => (r.status === 'ok' ? r.trace.totals : null);
      return {
        activation: { groupsRead: t(a)?.groupsRead ?? null, bytesSimulated: t(a)?.bytesSimulated ?? null, filesSkippedByStats: t(a)?.filesSkippedByStats ?? null, verdict: compareWithOracle(S2_QUERY, oracle, a).kind },
        recovery: { bytesSimulated: t(b)?.bytesSimulated ?? null, filesOpened: t(b)?.filesOpened ?? null, verdict: compareWithOracle(S2_QUERY, oracle, b).kind },
        observedOutcome: t(b)?.bytesSimulated === 128 ? 'converges' : 'unavailable',
      };
    },
  },
  /* 8 */ {
    id: 8,
    key: 'stale-metadata',
    title: 'Metadatos desactualizados',
    preconditions: 'Tabla registrada en el catálogo técnico en una versión; luego se publica otra.',
    activation: { summary: 'Se registra la versión 1 y se confirma la versión 2 sin actualizar el catálogo.', config: { registeredVersion: 1, currentVersion: 2 } },
    cause: 'El catálogo no se actualiza al publicar: guarda la versión registrada y las particiones del momento del registro.',
    evidence: [eq('staleDetected', true, 'el catálogo informa el hallazgo de catálogo desactualizado'), eq('registeredVersion', 1), eq('currentVersion', 2), eq('staleTotal', EXPECTED_TOTAL), gt('currentTotal', EXPECTED_TOTAL)],
    impact: 'Quien resuelve la tabla por el catálogo ve la versión vieja y subestima las ventas.',
    outcome: 'El desajuste es detectable (hallazgo `stale-catalog`); el motor no lo corrige solo.',
    recovery: { summary: 'Se vuelve a registrar la tabla en la versión vigente.', config: { action: 're-register' } },
    recoveryEvidence: [eq('finding', 'cataloged'), eq('registeredVersion', 2)],
    recoveryOutcome: 'converges',
    limits: 'El catálogo técnico no es la gobernanza completa; aquí solo se modela el desfase de versión.',
    execute() {
      const t1 = loadedTable();
      let cat: Catalog = registerFromStore(EMPTY_CATALOG, t1.store, { tableId: TABLE, location: `${TABLE}/`, schema: FACT_SCHEMA, tableFormat: 'educativo', registeredVersion: t1.meta.current, versions: [1] }, t1.clock);
      const t2 = commitOk(t1, { kind: 'append', changes: [{ op: 'insert', row: { txn: 'T008', cliente: 'C01', importe: 20000, fecha: '2026-12-04' } }] });
      const find = (c: Catalog, s: TableState) => inspectCatalog({ catalog: c, tableId: TABLE, store: s.store, currentVersion: s.meta.current, snapshotPaths: dataPaths(s) }).map((f) => f.kind);
      const entry = (c: Catalog) => c.entries[0]?.registeredVersion ?? null;
      const stale = runQuery({ ...Q_TOTAL, version: entry(cat) as number }, ctxOf(t2));
      const cur = runQuery(Q_TOTAL, ctxOf(t2));
      const finding = find(cat, t2);
      const before = entry(cat);
      cat = registerFromStore(cat, t2.store, { tableId: TABLE, location: `${TABLE}/`, schema: FACT_SCHEMA, tableFormat: 'educativo', registeredVersion: t2.meta.current, versions: [1, 2] }, t2.clock);
      return {
        activation: { staleDetected: finding.includes('stale-catalog'), registeredVersion: before, currentVersion: t2.meta.current, staleTotal: totalOf(stale), currentTotal: totalOf(cur) },
        recovery: { finding: find(cat, t2).join(','), registeredVersion: entry(cat) },
        observedOutcome: find(cat, t2).join(',') === 'cataloged' ? 'converges' : 'unavailable',
      };
    },
  },
  /* 9 */ {
    id: 9,
    key: 'unregistered-file',
    title: 'Archivo no registrado',
    preconditions: 'Tabla del Lakehouse con catálogo; alguien escribe un archivo en su carpeta fuera del mecanismo de publicación.',
    activation: { summary: 'Se escribe un archivo con la venta T099 (100000) en la carpeta de la tabla sin publicarlo.', config: { path: 'fact_ventas/data/stray.parquet', amount: 100000 } },
    cause: 'La publicación es el intercambio del puntero `current`: escribir un objeto no lo hace parte de la tabla.',
    evidence: [eq('finding', 'file-outside-publication'), eq('tableTotal', EXPECTED_TOTAL), eq('listingTotal', 380000), eq('orphanFiles', 1)],
    impact: 'Dos lectores ven datos distintos: el motor de tablas ignora el archivo y quien lista la carpeta lo incluye.',
    outcome: 'Inconsistencia entre lectores; ninguno falla, por eso es difícil de notar.',
    recovery: { summary: 'Limpieza de huérfanos (umbral 0 ticks): el archivo no referenciado se elimina.', config: { action: 'clean-orphans', olderThanTicks: 0 } },
    recoveryEvidence: [eq('finding', 'cataloged'), eq('listingTotal', EXPECTED_TOTAL), eq('tableTotal', EXPECTED_TOTAL)],
    recoveryOutcome: 'converges',
    limits: 'Con umbral 0 la limpieza podría borrar una escritura en curso; en producción se usa un umbral mayor.',
    execute() {
      const t = loadedTable();
      const cat = registerFromStore(EMPTY_CATALOG, t.store, { tableId: TABLE, location: `${TABLE}/`, schema: FACT_SCHEMA, tableFormat: 'educativo', registeredVersion: t.meta.current, versions: [1] }, t.clock);
      const stray = io.build({ path: `${TABLE}/data/stray.parquet`, format: 'parquet', schema: FACT_SCHEMA, rows: [{ txn: 'T099', cliente: 'C01', importe: 100000, fecha: '2026-12-09' }], partitionSpec: [], rowsPerGroup: 2, fileVersion: 1, writtenAt: t.clock });
      const dirty = withStore(t, putInto(t.store, stray));
      const listing = (s: TableState) => runQuery(Q_TOTAL, { profile: 'lake', store: s.store, lake: { kind: 'listing', location: `${TABLE}/data/`, schema: FACT_SCHEMA, partitionSpec: [] } });
      const find = (s: TableState) => inspectCatalog({ catalog: cat, tableId: TABLE, store: s.store, currentVersion: s.meta.current, snapshotPaths: dataPaths(s) })[0]?.kind ?? null;
      const finding = find(dirty);
      const tableTotal = totalOf(runQuery(Q_TOTAL, ctxOf(dirty)));
      const listingTotal = totalOf(listing(dirty));
      const orphans = classifyFiles(dirty).filter((f) => f.status === 'orphan').length;
      const cleaned = cleanOrphans(dirty, { olderThanTicks: 0 });
      return {
        activation: { finding, tableTotal, listingTotal, orphanFiles: orphans },
        recovery: { finding: find(cleaned.state), listingTotal: totalOf(listing(cleaned.state)), tableTotal: totalOf(runQuery(Q_TOTAL, ctxOf(cleaned.state))) },
        observedOutcome: totalOf(listing(cleaned.state)) === EXPECTED_TOTAL ? 'converges' : 'unavailable',
      };
    },
  },
  /* 10 */ {
    id: 10,
    key: 'dangling-reference',
    title: 'Referencia a archivo inexistente (causa externa)',
    preconditions: 'Tabla del Lakehouse con dos versiones; un proceso externo borra un archivo referenciado.',
    activation: { summary: 'Un proceso ajeno al protocolo elimina un archivo de datos del almacén.', config: { cause: 'external-delete', files: 1 } },
    cause: 'El almacén cambió por una causa externa (borrado manual, política de ciclo de vida del bucket): los metadatos siguen apuntando al archivo.',
    evidence: [eq('status', 'error'), eq('errorKind', 'missing-file'), gt('danglingReferences', 0)],
    impact: 'Las consultas que necesitan el archivo fallan; las versiones que lo referencian dejan de ser legibles.',
    outcome: 'Error `missing-file`: nunca un resultado parcial silencioso.',
    recovery: { summary: 'Se intenta recuperar dentro del sistema (rollback a una versión previa) y, como no es posible, se restaura desde una copia EXTERNA.', config: { action: 'rollback-then-external-copy' } },
    recoveryEvidence: [eq('rollbackStatus', 'aborted'), eq('stillFailingInsideSystem', true), eq('externalRestoreWorks', true)],
    recoveryOutcome: 'external-recovery-required',
    limits: 'Time travel no es una copia de seguridad: todas las versiones comparten el archivo perdido.',
    execute() {
      const a = loadedTable();
      const b = commitOk(a, { kind: 'append', changes: [{ op: 'insert', row: { txn: 'T008', cliente: 'C01', importe: 20000, fecha: '2026-12-04' } }] });
      const victim = dataPaths(a)[0] as string;
      const original = b.store.objects.get(victim) as DataFile;
      const hurt = withStore(b, removeFrom(b.store, victim));
      const r = runQuery(Q_TOTAL, ctxOf(hurt));
      const rb = rollback(hurt, 1);
      const inside = runQuery(Q_TOTAL, ctxOf(rb.state));
      const external = runQuery(Q_TOTAL, ctxOf(withStore(hurt, putInto(hurt.store, original))));
      return {
        activation: { status: r.status, errorKind: errKind(r), danglingReferences: danglingReferences(hurt).length },
        recovery: { rollbackStatus: rb.outcome.status, stillFailingInsideSystem: inside.status === 'error', externalRestoreWorks: external.status === 'ok' },
        observedOutcome: inside.status === 'error' && external.status === 'ok' ? 'external-recovery-required' : inside.status === 'ok' ? 'converges' : 'unavailable',
      };
    },
  },
  /* 11 */ {
    id: 11,
    key: 'write-failure-before-commit',
    title: 'Fallo de escritura antes del commit',
    preconditions: 'Lakehouse con una versión vigente; un escritor falla después de escribir archivos candidatos y antes del CAS.',
    activation: { summary: 'Escritura con fallo inyectado `before-cas`.', config: { fault: 'before-cas', baseVersion: 1 } },
    cause: 'El proceso cae entre escribir archivos y publicar la versión: no se pierden datos ni se publica una versión a medias.',
    evidence: [eq('status', 'aborted'), eq('reason', 'failure-before-cas'), gt('orphans', 0), eq('currentUnchanged', true), eq('total', EXPECTED_TOTAL)],
    impact: 'Quedan archivos huérfanos ocupando almacenamiento; la tabla no cambia.',
    outcome: 'La versión vigente sigue intacta; los archivos candidatos son huérfanos hasta que se limpien.',
    recovery: { summary: 'Se limpian los huérfanos y se reintenta la escritura sin fallo.', config: { action: 'clean-orphans-then-retry', olderThanTicks: 0 } },
    recoveryEvidence: [eq('orphansAfterClean', 0), eq('committed', true), eq('total', 300000)],
    recoveryOutcome: 'converges',
    limits: 'El umbral de limpieza protege escrituras en curso en producción; aquí es 0 por claridad.',
    execute() {
      const t = loadedTable();
      const row: Row = { txn: 'T008', cliente: 'C01', importe: 20000, fecha: '2026-12-04' };
      const r = commitWrite(t, req(t, { kind: 'append', changes: [{ op: 'insert', row }], fault: 'before-cas' }), io);
      const orphans = r.outcome.status === 'aborted' ? r.outcome.orphans.length : 0;
      const clean = cleanOrphans(r.state, { olderThanTicks: 0 });
      const left = classifyFiles(clean.state).filter((f) => f.status === 'orphan').length;
      const again = commitWrite(clean.state, req(clean.state, { kind: 'append', changes: [{ op: 'insert', row }] }), io);
      return {
        activation: { status: r.outcome.status, reason: r.outcome.status === 'aborted' ? r.outcome.reason : null, orphans, currentUnchanged: r.state.meta.current === t.meta.current, total: totalOf(runQuery(Q_TOTAL, ctxOf(r.state))) },
        recovery: { orphansAfterClean: left, committed: again.outcome.status === 'committed', total: totalOf(runQuery(Q_TOTAL, ctxOf(again.state))) },
        observedOutcome: again.outcome.status === 'committed' && left === 0 ? 'converges' : 'unavailable',
      };
    },
  },
  /* 12 */ {
    id: 12,
    key: 'writer-conflict',
    title: 'Conflicto entre escritores',
    preconditions: 'Dos escritores leen la versión 1 y actualizan la misma clave; política `abort`.',
    activation: { summary: 'A publica V2; B intenta publicar con base V1.', config: { policy: 'abort', key: 'T001', writers: 2 } },
    cause: 'Concurrencia optimista: el CAS sobre `current` falla para quien publica con una base vieja.',
    evidence: [eq('status', 'aborted'), eq('reason', 'conflict'), gt('conflictKeys', 0), eq('versionsAfter', 2)],
    impact: 'El cambio de B no se aplica; sin intervención se pierde la actualización.',
    outcome: 'Aborto controlado con la clave en conflicto; nada se fusiona automáticamente.',
    recovery: { summary: 'B relee la versión vigente (T001 = 110000, el valor de A) y reaplica su cambio sobre la nueva base: ÚLTIMA ESCRITURA GANA. El valor de A se sobrescribe a propósito; no se fusiona.', config: { action: 'rebase-and-resubmit', semantics: 'last-write-wins' } },
    recoveryEvidence: [eq('committed', true), eq('rereadT001', 110000), eq('finalT001', 120000), eq('versionsAfter', 3)],
    recoveryOutcome: 'converges',
    limits: 'No se declara serializabilidad; la decisión de qué valor gana es del negocio, no del motor. La recuperación mostrada es «última escritura gana»: el valor de A se pierde a propósito; una política de negocio distinta (fusionar, rechazar) exige otra lógica.',
    execute() {
      const t = loadedTable();
      const upd = (n: number): TableWriteRequest => req(t, { kind: 'update', writerId: n === 110000 ? 'A' : 'B', changes: [{ op: 'update', key: ['T001'], set: { importe: n } }], baseVersion: 1 });
      const sa = stage(t, upd(110000), io);
      const sb = stage(sa.state, upd(120000), io);
      const pa = publish(sb.state, sa.handle);
      const pb = publish(pa.state, sb.handle);
      const reread = readTable(pb.state, 'current', io);
      const rereadT001 = reread.status === 'ok' ? (reread.rows.find((r) => r['txn'] === 'T001')?.['importe'] ?? null) : null;
      const again = commitWrite(pb.state, req(pb.state, { kind: 'update', writerId: 'B', changes: [{ op: 'update', key: ['T001'], set: { importe: 120000 } }] }), io);
      const final = readTable(again.state, 'current', io);
      const t001 = final.status === 'ok' ? (final.rows.find((r) => r['txn'] === 'T001')?.['importe'] ?? null) : null;
      return {
        activation: { status: pb.outcome.status, reason: pb.outcome.status === 'aborted' ? pb.outcome.reason : null, conflictKeys: pb.outcome.status === 'aborted' ? pb.outcome.conflictKeys.length : 0, versionsAfter: pb.state.meta.current },
        recovery: { committed: again.outcome.status === 'committed', rereadT001: rereadT001 as EvidenceValue, finalT001: t001 as EvidenceValue, versionsAfter: again.state.meta.current },
        observedOutcome: again.outcome.status === 'committed' && t001 === 120000 ? 'converges' : 'unavailable',
      };
    },
  },
  /* 13 */ {
    id: 13,
    key: 'compaction-failure',
    title: 'Fallo de compactación',
    preconditions: 'Lakehouse con archivos pequeños; la compactación falla a mitad de la escritura.',
    activation: { summary: 'Compactación con fallo `during-write` tras escribir un archivo candidato.', config: { fault: 'during-write', faultAfterFiles: 1 } },
    cause: 'El trabajo de reescritura cae antes del CAS.',
    evidence: [eq('status', 'aborted'), eq('reason', 'failure-before-cas'), gt('orphans', 0), eq('currentUnchanged', true), eq('filesOpened', 6)],
    impact: 'Archivos huérfanos y la tabla sigue con archivos pequeños.',
    outcome: '`current` intacto (el conjunto lógico no cambia); los huérfanos esperan limpieza.',
    recovery: { summary: 'Se limpian los huérfanos y se repite la compactación.', config: { action: 'clean-orphans-then-compact' } },
    recoveryEvidence: [eq('committed', true), lt('filesOpened', 6), eq('orphansAfterClean', 0)],
    recoveryOutcome: 'converges',
    limits: 'La compactación puede empeorar una carga (reescritura costosa, pérdida de skipping).',
    execute(seed) {
      const rows = factRows(6, seed);
      const t = commitOk(newTable(1), { kind: 'append', changes: insertAll(rows) });
      const base = t.meta.current ?? 0;
      const failed = commitWrite(t, { ...req(t, { kind: 'compact', changes: [] }), targetFileBytes: 1000, fault: 'during-write', faultAfterFiles: 1 }, io);
      const orphans = failed.outcome.status === 'aborted' ? failed.outcome.orphans.length : 0;
      const clean = cleanOrphans(failed.state, { olderThanTicks: 0 });
      const left = classifyFiles(clean.state).filter((f) => f.status === 'orphan').length;
      const ok = compact(clean.state, io, { tableId: TABLE, writerId: 'compactor', baseVersion: clean.state.meta.current ?? base, targetFileBytes: 1000 });
      return {
        activation: { status: failed.outcome.status, reason: failed.outcome.status === 'aborted' ? failed.outcome.reason : null, orphans, currentUnchanged: failed.state.meta.current === base, filesOpened: opened(runQuery(Q_TOTAL, ctxOf(failed.state))) },
        recovery: { committed: ok.outcome.status === 'committed', filesOpened: opened(runQuery(Q_TOTAL, ctxOf(ok.state))), orphansAfterClean: left },
        observedOutcome: ok.outcome.status === 'committed' ? 'converges' : 'unavailable',
      };
    },
  },
  /* 14 */ {
    id: 14,
    key: 'version-unavailable',
    title: 'Consulta sobre versión no disponible',
    preconditions: 'Lakehouse con cuatro versiones; la retención conserva solo la última.',
    activation: { summary: 'Se expiran las versiones antiguas y se consulta la versión 1.', config: { keepLast: 1, queriedVersion: 1 } },
    cause: 'La retención expiró la versión pedida: time travel solo llega hasta la ventana conservada.',
    evidence: [eq('status', 'unavailable'), eq('reason', 'expired'), eq('rowsReturned', null, 'ni cero ni el estado vigente')],
    impact: 'No se puede reproducir un informe histórico anterior a la ventana.',
    outcome: 'Resultado «no disponible» con motivo; nunca 0 ni el estado vigente.',
    recovery: { summary: 'Se intenta restaurar la versión expirada (rollback) y se vuelve a consultar.', config: { action: 'rollback-to-expired' } },
    recoveryEvidence: [eq('rollbackStatus', 'aborted'), eq('stillUnavailable', true)],
    recoveryOutcome: 'unavailable',
    limits: 'Time travel no es una copia de seguridad: lo expirado no se puede reconstruir desde los metadatos.',
    execute() {
      let t = loadedTable();
      for (const n of [1, 2, 3]) t = commitOk(t, { kind: 'append', changes: [{ op: 'insert', row: { txn: `T10${n}`, cliente: 'C01', importe: 1000 * n, fecha: '2026-12-04' } }] });
      const exp = expireVersions(t, { keepLast: 1 });
      const s = exp.state;
      const q: Query = { ...Q_TOTAL, version: 1 };
      const r = runQuery(q, ctxOf(s));
      const rb = rollback(s, 1);
      const again = runQuery(q, ctxOf(rb.state));
      return {
        activation: { status: r.status, reason: r.status === 'unavailable' ? r.reason : null, rowsReturned: r.status === 'ok' ? r.rows.length : null },
        recovery: { rollbackStatus: rb.outcome.status, stillUnavailable: again.status === 'unavailable' },
        observedOutcome: again.status === 'unavailable' ? 'unavailable' : 'converges',
      };
    },
  },
  /* 15 */ {
    id: 15,
    key: 'premature-deletion',
    title: 'Eliminación prematura de archivo referenciado',
    preconditions: 'Limpieza propia insegura (mutación de pruebas: la limpieza borra aunque el archivo siga referenciado): borra sin comprobar las versiones retenidas.',
    activation: { summary: 'Se expira la versión 1 y la limpieza borra el archivo que la versión 2 todavía referencia.', config: { hook: 'deleteReferencedOnExpire', keepLast: 1 } },
    cause: 'La limpieza no consulta las referencias de las versiones conservadas (retención mal configurada o limpieza defectuosa).',
    evidence: [gt('danglingReferences', 0), eq('status', 'error'), eq('errorKind', 'missing-file'), eq('safeCleanupDeletedReferenced', 0)],
    impact: 'La versión vigente queda ilegible; el daño lo causó el propio sistema.',
    outcome: 'Error `missing-file` en la versión vigente. La limpieza segura (control) no borra ningún archivo referenciado.',
    recovery: { summary: 'Rollback dentro del sistema (falla: la versión previa usa el mismo archivo); sin copia externa no hay recuperación.', config: { action: 'rollback-to-previous', externalCopy: false } },
    recoveryEvidence: [eq('rollbackStatus', 'aborted'), eq('stillFailingInsideSystem', true), eq('externalRestoreWorks', true)],
    recoveryOutcome: 'external-recovery-required',
    limits: 'Es una mutación de pruebas, no una funcionalidad: demuestra por qué la limpieza debe respetar las versiones retenidas.',
    execute() {
      const build = (unsafe: boolean) => {
        let t = loadedTable(1000, unsafe ? { deleteReferencedOnExpire: true } : undefined);
        t = commitOk(t, { kind: 'append', changes: [{ op: 'insert', row: { txn: 'T008', cliente: 'C01', importe: 20000, fecha: '2026-12-04' } }] });
        const original = t.store.objects.get(dataPaths(t)[0] as string) as DataFile;
        const e = expireVersions(t, { keepLast: 1 });
        const d = deleteExpiredFiles(e.state);
        return { state: d.state, original, deletedReferenced: d.deleted.filter((p) => dataPaths(e.state).includes(p)).length };
      };
      const unsafe = build(true);
      const safe = build(false);
      const r = runQuery(Q_TOTAL, ctxOf(unsafe.state));
      const rb = rollback(unsafe.state, 1);
      const inside = runQuery(Q_TOTAL, ctxOf(rb.state));
      const ext = runQuery(Q_TOTAL, ctxOf(withStore(unsafe.state, putInto(unsafe.state.store, unsafe.original))));
      return {
        activation: { danglingReferences: danglingReferences(unsafe.state).length, status: r.status, errorKind: errKind(r), safeCleanupDeletedReferenced: safe.deletedReferenced },
        recovery: { rollbackStatus: rb.outcome.status, stillFailingInsideSystem: inside.status === 'error', externalRestoreWorks: ext.status === 'ok' },
        observedOutcome: inside.status === 'error' && ext.status === 'ok' ? 'external-recovery-required' : inside.status === 'ok' ? 'converges' : 'unavailable',
      };
    },
  },
  /* 16 */ {
    id: 16,
    key: 'incompatible-schema-evolution',
    title: 'Evolución incompatible de esquema',
    preconditions: 'Lakehouse con datos de texto en `cliente`; se pide cambiar el tipo a numérico.',
    activation: { summary: 'Cambio de tipo cliente: texto → long.', config: { change: 'change-type', column: 'cliente', to: 'long' } },
    cause: 'Un productor quiere un cambio que no se puede aplicar sin perder información.',
    evidence: [eq('status', 'aborted'), eq('reason', 'schema-incompatible'), eq('versionsUnchanged', true)],
    impact: 'El cambio se rechaza; si se aplicara, los archivos viejos serían ilegibles.',
    outcome: 'Aborto controlado; el esquema y los datos no cambian.',
    recovery: { summary: 'Se aplica un cambio compatible: añadir una columna opcional (los archivos viejos leen null).', config: { change: 'add-column', name: 'canal', optional: true } },
    recoveryEvidence: [eq('committed', true), eq('total', EXPECTED_TOTAL), eq('newColumnNullInOldRows', true)],
    recoveryOutcome: 'converges',
    limits: 'Solo se modelan cambios simples; el renombrado se apoya en el identificador de campo y no se prueba aquí.',
    execute() {
      const t = loadedTable();
      const bad = evolveSchema(t, io, { writerId: 'w', baseVersion: t.meta.current ?? 0, change: { op: 'change-type', fieldId: 2, to: 'long' } });
      const good = evolveSchema(bad.state, io, { writerId: 'w', baseVersion: bad.state.meta.current ?? 0, change: { op: 'add-column', name: 'canal', type: 'string', required: false } });
      const rows = readTable(good.state, 'current', io);
      return {
        activation: { status: bad.outcome.status, reason: bad.outcome.status === 'aborted' ? bad.outcome.reason : null, versionsUnchanged: bad.state.meta.current === t.meta.current },
        recovery: { committed: good.outcome.status === 'committed', total: totalOf(runQuery(Q_TOTAL, ctxOf(good.state))), newColumnNullInOldRows: rows.status === 'ok' && rows.rows.length > 0 && rows.rows.every((r) => r['canal'] === null) },
        observedOutcome: good.outcome.status === 'committed' ? 'converges' : 'unavailable',
      };
    },
  },
  /* 17 */ {
    id: 17,
    key: 'unauthorized-access',
    title: 'Acceso no autorizado simulado',
    preconditions: 'Gobernanza: el rol Analista solo recibe agregados; `cliente` es restringido (clasificación única).',
    activation: { summary: 'Un analista pide ventas por cliente (identificador) en la capa publicada.', config: { role: 'analyst', requestedColumns: 'cliente,sum(importe)' } },
    cause: 'Una consulta pide un atributo cuya clasificación supera la autorización del rol (minimización).',
    evidence: [eq('status', 'error'), eq('errorKind', 'unauthorized'), eq('auditDenied', 1), eq('oracleVerdict', 'not-evaluable')],
    impact: 'El acceso se rechaza antes de leer datos y queda auditado con rol, objeto y motivo.',
    outcome: 'Error de acceso no autorizado con el motivo de la política; el oráculo no evalúa permisos.',
    recovery: { summary: 'Se sustituye por la consulta minimizada (agregado por ciudad), que sí cumple la política.', config: { action: 'minimize-query' } },
    recoveryEvidence: [eq('status', 'ok'), eq('auditAllowed', 1), eq('verdict', 'equivalent'), eq('auditorSeesLog', true)],
    recoveryOutcome: 'converges',
    limits: 'Control simulado: no protege nada real ni sustituye a un sistema de identidades.',
    execute() {
      const t = loadedTable();
      const audit = createAuditLog();
      const ctx: ExecContext = { ...ctxOf(t), authorize: authorizer({ role: 'analyst', zone: 'published', audit }) };
      const byClient: Query = { table: TABLE, select: ['cliente'], filters: [], groupBy: ['cliente'], aggregates: [{ fn: 'sum', column: 'importe' }] };
      const denied = runQuery(byClient, ctx);
      const sum1 = audit.summary();
      const m = minimizeQuery('analyst', byClient);
      const ok = runQuery(m.query, ctx);
      const sum2 = audit.summary();
      const auditorLog = auditedDecision({ role: 'auditor', zone: 'audit-log', object: 'audit-log', columns: [] }, audit);
      return {
        activation: { status: denied.status, errorKind: errKind(denied), auditDenied: sum1.denied, oracleVerdict: compareWithOracle(byClient, ORACLE, denied).kind },
        recovery: { status: ok.status, auditAllowed: sum2.allowed, verdict: verdictOf(ok, m.query), auditorSeesLog: auditorLog.allowed },
        observedOutcome: ok.status === 'ok' ? 'converges' : 'unavailable',
      };
    },
  },
  /* 18 */ {
    id: 18,
    key: 'query-overload',
    title: 'Sobrecarga de consultas',
    preconditions: 'Cómputo con 1 unidad (4 plazas) y cola con límite 16; llega una ráfaga de 30 consultas simultáneas.',
    activation: { summary: 'Ráfaga de 30 consultas con la demanda real de Q-S2 medida en el motor.', config: { units: 1, slotsPerUnit: 4, queueLimit: 16, clients: 30 } },
    cause: 'La demanda simultánea supera la concurrencia máxima y la capacidad de la cola.',
    evidence: [gt('rejected', 0), gt('maxQueueDepth', 15), eq('overloaded', true), gt('maxResponseMs', 46, 'la espera supera el servicio de una consulta')],
    impact: 'Consultas rechazadas y esperas largas para las aceptadas.',
    outcome: 'La sobrecarga es observable (cola, rechazos, tiempos simulados); no se esconde.',
    recovery: { summary: 'Escalado manual a 4 unidades (16 plazas).', config: { units: 4 } },
    recoveryEvidence: [eq('rejected', 0), eq('overloaded', false), lt('maxResponseMs', 400)],
    recoveryOutcome: 'converges',
    limits: 'No se afirma escalabilidad ilimitada: una ráfaga mayor volvería a saturar 4 unidades. Tiempos simulados, no medidos.',
    execute() {
      const r = runQuery(S2_QUERY, s2Context('lakehouse').ctx);
      if (r.status !== 'ok') throw new Error('la consulta base no se ejecutó');
      const demand = { filesOpened: r.trace.totals.filesOpened, bytesSimulated: r.trace.totals.bytesSimulated };
      const cfg = { units: 1 as const, slotsPerUnit: 4, fixedMs: 20, openMs: 5, bandwidthBytesPerMs: 8, queueLimit: 16 };
      const jobs = burst(30, demand);
      const a = simulateQueue(jobs, cfg);
      const b = simulateQueue(jobs, { ...cfg, units: 4 });
      return {
        activation: { rejected: a.rejected, maxQueueDepth: a.maxQueueDepth, overloaded: a.overloaded, maxResponseMs: a.maxResponseMs },
        recovery: { rejected: b.rejected, overloaded: b.overloaded, maxResponseMs: b.maxResponseMs },
        observedOutcome: b.rejected === 0 ? 'converges' : 'unavailable',
      };
    },
  },
] satisfies IncidentDefinition[];

/* ───────────── API ───────────── */

export const INCIDENT_IDS: readonly number[] = INCIDENTS.map((i) => i.id);
export const incidentById = (id: number): IncidentDefinition | undefined => INCIDENTS.find((i) => i.id === id);
export const incidentByKey = (key: string): IncidentDefinition | undefined => INCIDENTS.find((i) => i.key === key);

const check = (claims: readonly EvidenceClaim[], ev: Evidence): ClaimCheck[] =>
  claims.map((c) => ({ key: c.key, expectation: c.expectation, value: ev[c.key], holds: c.holds(ev[c.key], ev) }));

/** Ejecuta un incidente (activación y recuperación) contra el motor. Nunca lanza. */
export function runIncident(idOrKey: number | string, seed = 1): IncidentExecution {
  try {
    return runIncidentInner(idOrKey, seed);
  } catch (e) {
    // R4-05: entradas hostiles (identificador con toString que lanza, etc.) producen un error controlado.
    return { status: 'error', id: -1, key: 'desconocido', reason: `incidente no ejecutable (${errMessage(e)})` };
  }
}

function runIncidentInner(idOrKey: number | string, seed: number): IncidentExecution {
  const def = typeof idOrKey === 'number' ? incidentById(idOrKey) : incidentByKey(idOrKey);
  if (!def) return { status: 'error', id: typeof idOrKey === 'number' ? idOrKey : -1, key: String(idOrKey), reason: `incidente desconocido (${String(idOrKey)})` };
  try {
    const t = def.execute(Number.isFinite(seed) ? Math.trunc(seed) : 1);
    const activationChecks = check(def.evidence, t.activation);
    const recoveryChecks = check(def.recoveryEvidence, t.recovery);
    return deepFreeze({
      status: 'ok' as const,
      id: def.id,
      key: def.key,
      activation: t.activation,
      recovery: t.recovery,
      activationChecks,
      recoveryChecks,
      observedOutcome: t.observedOutcome,
      declaredOutcome: def.recoveryOutcome,
      consistent: activationChecks.every((c) => c.holds) && recoveryChecks.every((c) => c.holds) && t.observedOutcome === def.recoveryOutcome,
    });
  } catch (e) {
    return { status: 'error', id: def.id, key: def.key, reason: `fallo controlado al ejecutar el incidente: ${errMessage(e)}` };
  }
}

export function runAllIncidents(seed = 1): readonly IncidentExecution[] {
  return INCIDENTS.map((i) => runIncident(i.id, seed));
}

/** Tabla Markdown del catálogo (insumo de `incidentes.md`; la prueba de documentos la valida contra este generador). */
export function renderIncidentsMarkdown(): string {
  const esc = (s: string): string => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const head = '| id | clave | incidente | causa | evidencia declarada | recuperación | resultado de la recuperación |\n|---:|---|---|---|---|---|---|';
  const rows = INCIDENTS.map(
    (i) => `| ${i.id} | \`${i.key}\` | ${esc(text(i.title))} | ${esc(i.cause)} | ${esc(i.evidence.map((c) => c.expectation).join('; '))} | ${esc(i.recovery.summary)} | \`${i.recoveryOutcome}\` |`,
  );
  return [head, ...rows].join('\n');
}

