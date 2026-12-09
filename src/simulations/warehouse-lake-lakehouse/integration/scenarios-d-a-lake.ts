/**
 * `D4-lake` (capítulo 4): Data Lake (perfil `lake`, sin formato de tabla).
 *  - `sin-catalogo`: el bruto llega a la zona de aterrizaje, el lector declara el esquema al LEER (schema-on-read) y un trabajo de escritura NO atómico
 *    (como E4 de S1) deja un estado intermedio visible: la lectura intermedia es divergente del oráculo.
 *  - `catalogo-carpeta`: se registra la carpeta en el catálogo (`registerFromStore`); un archivo puesto fuera del registro lo ve quien lista la carpeta
 *    y no lo ve el motor que consulta con catálogo; el oráculo marca divergente la lectura por listado.
 */
import type { Catalog } from '../domain/catalog';
import { EMPTY_CATALOG, inspectCatalog, registerFromStore } from '../domain/catalog';
import type { ClientRow } from '../domain/types';
import type { HistoryEntry, OracleSource } from '../domain/reference';
import { FACT_SCHEMA, Q_BY_CITY, Q_TOTAL, S0_INITIAL_ROWS, S0_MASTER, S0_RECORDS, S1_CHANGES } from '../domain/scenario';
import { lakeWriteStep } from '../domain/steps';
import { createLakeFolder, listLake, planLakeJob, runLakeJob, type LakeFolder, type LakeJob } from '../domain/table';
import { putObjects } from '../domain/table/metadata';
import type { Json } from '../domain/run';
import { catalogJson, physicalOf, schemaJson } from './d-common';
import { columnsOf, done, prepare, scriptedEngine, SIM_LIMIT, stepOf } from './scenarios-d-a-kit';
import type { Obs, RunResult, ScenarioOptions } from './scenarios-run';
import { DIMS, FACT, guard, io, logicalOf, rawFileOf, Session } from './scenarios-run';
import type { RowChange } from '../domain/contract';

export const D4_VARIANTS = { 'sin-catalogo': 'lake', 'catalogo-carpeta': 'lake' } as const;
/** Prefijo con el que el escenario rotula las lecturas hechas a mitad de un trabajo (la interfaz las distingue por él). */
export const MID_JOB_LABEL = 'lectura intermedia';

interface Box { lake: LakeFolder; catalog: Catalog; reader: 'listing' | 'catalog' }

const history = (entries: readonly HistoryEntry[]): OracleSource => ({ kind: 'history', history: { schema: FACT_SCHEMA, initial: S0_INITIAL_ROWS, entries }, dimensions: S0_MASTER as readonly ClientRow[] });

function harness(opts: ScenarioOptions, seed: number, variantId: string): { s: Session; box: Box } | string {
  const c = createLakeFolder({ folder: `lake/${FACT}`, schema: FACT_SCHEMA, rowsPerFile: 2, rowsPerGroup: 2, format: 'parquet' });
  if (c.status !== 'ok') return c.reason;
  const box: Box = { lake: c.lake, catalog: EMPTY_CATALOG, reader: 'listing' };
  const entryOf = () => box.catalog.entries.find((e) => e.tableId === FACT);
  const observe = (): Obs => {
    const files = listLake(box.lake);
    const active = new Set(entryOf()?.activeFiles ?? []);
    const physical: Record<string, Json> = {};
    for (const o of [...box.lake.store.objects.values()].sort((a, b) => (a.path < b.path ? -1 : 1))) physical[o.path] = physicalOf(o, entryOf() ? (active.has(o.path) ? 'registered' : 'unregistered') : 'listed', FACT_SCHEMA);
    return {
      logical: logicalOf(files.flatMap((f) => io.read(f, FACT_SCHEMA))), physical,
      metadata: { current: null, versions: [], tableFormat: 'none', filesListed: files.length, clock: box.lake.clock, ...(entryOf() ? { catalog: catalogJson(box.catalog, FACT) } : {}) },
    };
  };
  const eng = scriptedEngine({
    profile: 'lake', format: 'parquet',
    ctx: () => ({
      profile: 'lake', store: box.lake.store, dimensions: DIMS,
      lake: box.reader === 'catalog' ? { kind: 'catalog', catalog: box.catalog, tableId: FACT } : { kind: 'listing', location: `lake/${FACT}/`, schema: FACT_SCHEMA, partitionSpec: [] },
    }),
    observe,
  });
  return { s: new Session({ scenarioId: 'D4-lake', profile: 'lake', seed, params: { variantId }, keyframeEvery: opts.keyframeEvery }, eng), box };
}

/** Trabajo de escritura no atómico: un paso por objeto; cada paso es visible al listar de inmediato y, si se pide, se consulta a mitad. */
function runJob(s: Session, box: Box, changes: readonly RowChange[], label: string, mid?: (info: { done: number; total: number }) => void): string | null {
  const plan = planLakeJob(box.lake, io, changes);
  if (plan.status !== 'ok') return plan.reason;
  let job: LakeJob = plan.job;
  const total = job.steps.length;
  while (job.done < total) {
    const st = job.steps[job.done];
    const r = runLakeJob(box.lake, job, 1);
    box.lake = r.lake;
    job = r.job;
    const path = st.kind === 'put' ? st.file.path : st.path;
    s.emit(
      lakeWriteStep({
        put: st.kind === 'put', rewrite: st.kind === 'put' && st.rewrite, path, rows: st.kind === 'put' ? st.file.rowCount : 0, bytes: st.kind === 'put' ? st.file.sizeBytes : 0,
        done: job.done, total, codeText: JSON.stringify({ job: label, step: job.done, of: total, action: st.kind, path }, null, 2),
      }),
      {}, true,
    );
    if (job.done < total && mid) mid({ done: job.done, total });
  }
  return null;
}

function buildSinCatalogo(opts: ScenarioOptions, seed: number): RunResult {
  const h = harness(opts, seed, 'sin-catalogo');
  if (typeof h === 'string') return { status: 'rejected', reason: h };
  const { s, box } = h;

  // 1) Bruto: llega y se conserva tal cual; nadie lo validó.
  const raw = rawFileOf(S0_RECORDS);
  s.emit(
    stepOf({
      kind: 'ingest', location: 'storage', component: 'landing',
      input: { file: 'ventas_2026-12.csv', source: 'ecommerce', records: S0_RECORDS.length }, output: { path: raw.path, records: S0_RECORDS.length, bytes: raw.sizeBytes },
      metrics: { recordsArrived: S0_RECORDS.length, bytesWritten: raw.sizeBytes },
      code: { path: raw.path, format: raw.format, rowCount: raw.rowCount, sizeBytes: raw.sizeBytes },
      explanation: 'El archivo bruto entra al Lake sin transformarse: se acepta lo que llegue y la interpretación se decide después.',
      limitation: `${SIM_LIMIT} Conservar el bruto es una política, no una consecuencia obligada del perfil.`,
    }),
    { physical: { ...s.b.current().physical, [raw.path]: { status: 'external', role: 'raw', rows: S0_RECORDS.length, bytes: raw.sizeBytes, writtenAt: 0, format: 'csv', kind: 'file', structure: 'estructurado', tabular: true, partition: null, fileVersion: 1, table: null, detail: null } } },
  );

  // 2) Schema-on-read: el esquema lo trae quien lee, no el almacén.
  s.emit(
    stepOf({
      kind: 'inspect', location: 'engine', component: 'schema-on-read',
      input: { reader: 'consulta de ventas', location: `lake/${FACT}/` },
      output: { schemaDeclaredBy: 'el lector', appliedAt: 'lectura', columns: columnsOf(FACT_SCHEMA).map((c) => c.name) },
      metadataUsed: ['schema-lectura'], code: schemaJson(FACT_SCHEMA),
      explanation: 'La carpeta no guarda un esquema propio: quien consulta declara el que espera y el motor lo aplica al leer cada archivo.',
      limitation: `${SIM_LIMIT} Si dos lectores declaran esquemas distintos, leen cosas distintas de los mismos archivos.`,
    }),
    {}, true,
  );

  // 3) Carga inicial (trabajo no atómico) y primera consulta.
  const e0 = runJob(s, box, S0_INITIAL_ROWS.map((row) => ({ op: 'insert' as const, row })), 'carga inicial');
  if (e0) return { status: 'rejected', reason: `la carga inicial falló: ${e0}` };
  s.query(Q_TOTAL, 'consulta tras la carga inicial', history([]), { oracleVersion: 1 });

  // 4) Trabajo no atómico (como E4 de S1): actualizar T001 e insertar T009; un lector que lista a mitad ve un estado intermedio.
  const target = history([{ kind: 'data', changes: S1_CHANGES[3] }]);
  const e1 = runJob(s, box, S1_CHANGES[3], 'actualización de T001 e inserción de T009', ({ done: d, total }) => {
    s.query(Q_TOTAL, `${MID_JOB_LABEL} ${d}/${total} del trabajo`, target, { oracleVersion: 2 });
  });
  if (e1) return { status: 'rejected', reason: `el trabajo falló: ${e1}` };
  s.query(Q_TOTAL, 'consulta al terminar el trabajo', target, { oracleVersion: 2 });
  s.query(Q_BY_CITY, 'ventas por ciudad al terminar el trabajo', target, { oracleVersion: 2 });
  return done(s);
}

function buildCatalogoCarpeta(opts: ScenarioOptions, seed: number): RunResult {
  const h = harness(opts, seed, 'catalogo-carpeta');
  if (typeof h === 'string') return { status: 'rejected', reason: h };
  const { s, box } = h;
  const folder = `lake/${FACT}/`;
  const e0 = runJob(s, box, S0_INITIAL_ROWS.map((row) => ({ op: 'insert' as const, row })), 'carga inicial');
  if (e0) return { status: 'rejected', reason: `la carga inicial falló: ${e0}` };

  // 1) Se registra la carpeta: el catálogo guarda ruta, formato, esquema y los archivos activos.
  box.catalog = registerFromStore(box.catalog, box.lake.store, { tableId: FACT, location: folder, schema: FACT_SCHEMA, tableFormat: 'none', owner: 'ventas' }, box.lake.clock);
  box.reader = 'catalog';
  const entry = box.catalog.entries.find((e) => e.tableId === FACT);
  s.emit(
    stepOf({
      kind: 'catalog', location: 'catalog', component: 'technical-catalog',
      input: { operation: 'registrar la carpeta', location: folder },
      output: { tableId: FACT, activeFiles: entry?.activeFiles.length ?? 0, format: entry?.format ?? null, registeredAt: entry?.registeredAt ?? null },
      metadataUsed: ['catalog'], code: catalogJson(box.catalog, FACT),
      explanation: 'El catálogo técnico apunta a la carpeta y guarda los archivos que considera activos en ese momento: un motor que consulta con catálogo lee solo esos.',
      limitation: `${SIM_LIMIT} El catálogo técnico no es la gobernanza completa (dueños, políticas y linaje son otra capa).`,
    }),
    {}, true,
  );

  // 2) Alguien deja un archivo en la carpeta sin pasar por el registro.
  const stray = io.build({ path: `${folder}part-9000.parquet`, format: 'parquet', schema: FACT_SCHEMA, rows: [{ txn: 'T008', cliente: 'C01', importe: 20000, fecha: '2026-12-04' }], partitionSpec: [], rowsPerGroup: 2, fileVersion: 1, writtenAt: box.lake.clock + 1 });
  box.lake = { ...box.lake, clock: box.lake.clock + 1, store: putObjects(box.lake.store, [stray]) };
  s.emit(
    stepOf({
      kind: 'lake-put', location: 'storage', component: 'object-store',
      input: { path: stray.path, writer: 'carga manual fuera del registro' }, output: { path: stray.path, action: 'poner', rows: stray.rowCount },
      metrics: { filesWritten: 1, filesRemoved: 0, bytesWritten: stray.sizeBytes, rowsWritten: stray.rowCount },
      code: physicalOf(stray, 'unregistered', FACT_SCHEMA),
      explanation: 'El objeto queda en la carpeta apenas se escribe, pero nadie lo registró: para el catálogo no existe todavía.',
      limitation: SIM_LIMIT,
    }),
    {}, true,
  );
  const findings = inspectCatalog({ catalog: box.catalog, tableId: FACT, store: box.lake.store });
  s.emit(
    stepOf({
      kind: 'catalog', location: 'catalog', component: 'technical-catalog',
      input: { operation: 'inspeccionar el catálogo frente a la carpeta', tableId: FACT },
      output: { findings: findings.map((f) => ({ kind: f.kind, paths: f.paths })) },
      metadataUsed: ['catalog'], code: findings,
      explanation: 'Comparar lo registrado con lo que hay en la carpeta muestra los archivos que ningún mecanismo de publicación registró.',
      limitation: SIM_LIMIT,
    }),
    {}, true,
  );

  // 3) Dos lectores sobre la misma carpeta; el oráculo describe lo publicado (V1).
  const published = history([]);
  box.reader = 'listing';
  s.query(Q_TOTAL, 'consulta del lector que lista la carpeta', published, { oracleVersion: 1 });
  box.reader = 'catalog';
  s.query(Q_TOTAL, 'consulta del motor con catálogo', published, { oracleVersion: 1 });
  return done(s);
}

export function buildD4(opts: ScenarioOptions): RunResult {
  return guard(() => {
    const p = prepare(opts, D4_VARIANTS);
    if (typeof p === 'string') return { status: 'rejected', reason: p };
    return p.variant === 'sin-catalogo' ? buildSinCatalogo(opts, p.seed) : buildCatalogoCarpeta(opts, p.seed);
  });
}
