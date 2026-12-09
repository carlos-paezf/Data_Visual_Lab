/**
 * `D7-partition` (capítulo 7): particionamiento. Las mismas 24 filas de S2 se escriben en un Lake con cuatro disposiciones y se consultan con el motor
 * real (poda por partición, archivos abiertos, bytes SIMULADOS) y el oráculo independiente:
 *  - `mes` (partición por mes), `ciudad` (por ciudad), `sin-particion` (una sola carpeta) y `alta-cardinalidad` (por `txn`: una partición por fila).
 * Las métricas de partición (`partitionMetrics`) las calcula el dominio sobre los archivos realmente escritos.
 */
import type { DataFile } from '../domain/contract';
import type { Query } from '../domain/types';
import type { OracleSource } from '../domain/reference';
import { S2_QUERY, S2_ROWS, S2_SCHEMA, S2_TABLE } from '../domain/scenario';
import { buildPartitionedFiles, partitionKey, partitionMetrics, type PartitionMetrics } from '../domain/storage/partitioning';
import { createStore, putObject, type ClockedStore } from '../domain/storage/objectStore';
import { OPTIMIZATIONS_NONE } from '../domain/types';
import { lakeWriteStep } from '../domain/steps';
import { lakeObsRich } from './d-common';
import { done, prepare, scriptedEngine, SIM_LIMIT, stepOf } from './scenarios-d-a-kit';
import type { DBuilders } from './scenarios-d';
import type { RunResult, ScenarioOptions } from './scenarios-run';
import { guard, io, Session } from './scenarios-run';

export const D7_VARIANTS = { mes: 'lake', ciudad: 'lake', 'sin-particion': 'lake', 'alta-cardinalidad': 'lake' } as const;
type D7Variant = keyof typeof D7_VARIANTS;

/** Decisiones del escenario (no resultados): atributo de partición por variante, filas por archivo y umbrales de las métricas. */
export const D7_SPEC: Readonly<Record<D7Variant, readonly string[]>> = { mes: ['mes'], ciudad: ['ciudad'], 'sin-particion': [], 'alta-cardinalidad': ['txn'] };
export const D7_ROWS_PER_FILE = 4;
export const D7_THRESHOLDS = { smallFileRows: 3, maxPartitions: 6 } as const;
export const MES_QUERY_LABEL = 'consulta filtrada por mes';
export const CITY_QUERY_LABEL = 'consulta filtrada por ciudad';
export const NO_OPT_LABEL = 'consulta filtrada por mes, sin optimizaciones';

/** Consulta tipada por ciudad (la de mes es la Q-S2 del dominio). */
export const D7_CITY_QUERY: Query = Object.freeze({
  table: S2_TABLE, version: 'current', select: ['mes'],
  filters: Object.freeze([{ column: 'ciudad', op: '=', value: 'Cali' }, { column: 'importe', op: '>=', value: 50000 }]),
  groupBy: Object.freeze(['mes']), aggregates: Object.freeze([{ fn: 'sum', column: 'importe' }]),
}) as Query;

const ORACLE: OracleSource = { kind: 'history', history: { schema: S2_SCHEMA, initial: S2_ROWS, entries: [] } };
const ratio = (r: PartitionMetrics['skew']): number | null => (r ? r.num / r.den : null);

const EXPLAIN: Readonly<Record<D7Variant, string>> = {
  mes: 'Los archivos quedan en carpetas mes=…: una consulta que filtra por mes puede descartar carpetas enteras sin abrir ningún archivo; una que filtra por otro atributo no.',
  ciudad: 'Los archivos quedan en carpetas ciudad=…: ahora la poda sirve a las consultas por ciudad y no a las de mes. La partición se elige por cómo se consulta, no por costumbre.',
  'sin-particion': 'Todos los archivos están en una sola carpeta: no hay nada que podar por la ruta y cada consulta abre todos los archivos candidatos.',
  'alta-cardinalidad': 'Cada valor de txn es distinto: se crea una carpeta y un archivo por fila. Las carpetas no agrupan nada y los archivos son diminutos.',
};

function build(opts: ScenarioOptions): RunResult {
  const p = prepare(opts, D7_VARIANTS);
  if (typeof p === 'string') return { status: 'rejected', reason: p };
  const variant = p.variant as D7Variant;
  const spec = D7_SPEC[variant];
  const base = `lake/${S2_TABLE}`;
  let store: ClockedStore = createStore();
  const files = buildPartitionedFiles(io, { base, format: 'parquet', schema: S2_SCHEMA, rows: S2_ROWS, partitionSpec: spec, rowsPerFile: D7_ROWS_PER_FILE, rowsPerGroup: 2, fileVersion: 1, writtenAt: 1 });
  let meta: Record<string, unknown> = {};
  const eng = scriptedEngine({
    profile: 'lake', format: 'parquet',
    ctx: () => ({ profile: 'lake', store, lake: { kind: 'listing', location: `${base}/`, schema: S2_SCHEMA, partitionSpec: spec } }),
    observe: () => {
      const listed = [...store.objects.values()].filter((o): o is DataFile => 'groups' in o);
      return lakeObsRich(store, `${base}/`, S2_SCHEMA, listed.flatMap((f) => io.read(f, S2_SCHEMA)), store.clock, { partitionSpec: [...spec], ...(meta as Record<string, never>) });
    },
  });
  const s = new Session({ scenarioId: 'D7-partition', profile: 'lake', seed: p.seed, params: { variantId: variant }, keyframeEvery: opts.keyframeEvery }, eng);

  files.forEach((f, i) => {
    const put = putObject(store, { ...f, writtenAt: store.clock + 1 });
    if (!put.ok) throw new Error(put.reason);
    store = put.store;
    s.emit(lakeWriteStep({ put: true, rewrite: false, path: f.path, rows: f.rowCount, bytes: f.sizeBytes, done: i + 1, total: files.length, codeText: JSON.stringify({ path: f.path, partition: f.partition, rowCount: f.rowCount, sizeBytes: f.sizeBytes }, null, 2) }), {}, true);
  });

  const m = partitionMetrics(files, spec, D7_THRESHOLDS);
  const loaded = files.reduce((a, f) => a + f.rowCount, 0);
  meta = { partitionMetrics: { partitions: m.partitionCount, files: m.fileCount, smallFiles: m.smallFiles, emptyPartitions: m.emptyPartitions, skew: ratio(m.skew), exploded: m.exploded, explosionReason: m.explosionReason, rowsLoaded: loaded, ...D7_THRESHOLDS } };
  s.emit(
    stepOf({
      kind: 'inspect', location: 'metadata', component: 'partition-metrics',
      input: { partitionBy: spec, rowsPerFile: D7_ROWS_PER_FILE, smallFileRows: D7_THRESHOLDS.smallFileRows, maxPartitions: D7_THRESHOLDS.maxPartitions },
      output: { partitions: m.partitionCount, files: m.fileCount, smallFiles: m.smallFiles, emptyPartitions: m.emptyPartitions, skew: ratio(m.skew), exploded: m.exploded, explosionReason: m.explosionReason, rowsLoaded: loaded, rowsExpected: S2_ROWS.length, folders: [...new Set(files.map((f) => partitionKey(f.partition, spec)))] },
      metrics: { partitions: m.partitionCount, filesCandidates: m.fileCount, smallFiles: m.smallFiles, emptyPartitions: m.emptyPartitions, skew: ratio(m.skew), rowsPerPartition: m.rowsPerPartition ? m.rowsPerPartition.num / m.rowsPerPartition.den : null },
      metricReasons: m.skew ? {} : { skew: m.skewReason ?? 'sin datos' },
      code: { partitionBy: spec, metrics: { partitions: m.partitionCount, files: m.fileCount, smallFiles: m.smallFiles, emptyPartitions: m.emptyPartitions, skew: m.skew, exploded: m.exploded } },
      explanation: `${EXPLAIN[variant]} Particionar no pierde ni duplica filas: se cargaron ${loaded} de ${S2_ROWS.length}.`,
      limitation: `${SIM_LIMIT} Los umbrales (archivo pequeño: menos de ${D7_THRESHOLDS.smallFileRows} filas; explosión: más de ${D7_THRESHOLDS.maxPartitions} particiones) son decisiones del escenario, no valores universales.`,
    }),
    {}, true,
  );

  s.query(S2_QUERY, MES_QUERY_LABEL, ORACLE, { oracleVersion: 'current' });
  s.query(D7_CITY_QUERY, CITY_QUERY_LABEL, ORACLE, { oracleVersion: 'current' });
  s.query(S2_QUERY, NO_OPT_LABEL, ORACLE, { optimizations: OPTIMIZATIONS_NONE, oracleVersion: 'current' });
  return done(s);
}

export const D_BUILDERS_C: DBuilders = { 'D7-partition': (opts) => guard(() => build(opts)) };
