/**
 * `D2-storage` (capítulo 2): tipos de datos y almacenamiento.
 *  - `objetos` (Lake): CSV (estructurado), JSON (semiestructurado), Parquet y dos objetos sintéticos OPACOS (documento e imagen) en un almacén
 *    de objetos. Una consulta real sobre la carpeta de opacos no encuentra archivos candidatos; otra sobre la carpeta curada sí.
 *  - `tabla-gestionada` (Warehouse): los segmentos los administra el motor y no se exponen como archivos; un lote con una columna desconocida
 *    se rechaza completo (atómico) y la tabla no cambia.
 */
import type { DataFile, OpaqueObject, Row, RowChange, StoredObject } from '../domain/contract';
import { isDataFile } from '../domain/contract';
import type { OracleSource } from '../domain/reference';
import { FACT_SCHEMA, Q_TOTAL, S0_INITIAL_ROWS } from '../domain/scenario';
import { createStore, putObject, type ClockedStore } from '../domain/storage/objectStore';
import { classifyFiles, createManagedTable, managedDml, readTable, tableReader, type TableState } from '../domain/table';
import { physicalOf, lakeObsRich, STRUCTURE_OF } from './d-common';
import { createSteps, done, managedObs, prepare, reqOf, scriptedEngine, SIM_LIMIT, stepOf, traceSteps } from './scenarios-d-a-kit';
import type { RunResult, ScenarioOptions } from './scenarios-run';
import { DIMS, FACT, guard, io, Session } from './scenarios-run';

/** Objetos opacos sintéticos (entrada del escenario, no resultado): sus tamaños son los declarados para el ejemplo. */
export const OPAQUE_INPUTS: readonly Pick<OpaqueObject, 'path' | 'kind' | 'sizeBytes'>[] = [
  { path: 'lake/no_estructurado/contrato_proveedor.pdf', kind: 'document', sizeBytes: 184_320 },
  { path: 'lake/no_estructurado/foto_fachada.jpg', kind: 'image', sizeBytes: 2_097_152 },
];

const TABULAR_INPUTS = [
  { path: 'lake/crudo/ventas_2026-12.csv', format: 'csv' },
  { path: 'lake/crudo/ventas_2026-12.json', format: 'json' },
  { path: 'lake/curado/ventas_2026-12.parquet', format: 'parquet' },
] as const;

const ORACLE_ROWS: OracleSource = { kind: 'history', history: { schema: FACT_SCHEMA, initial: S0_INITIAL_ROWS, entries: [] }, dimensions: DIMS.dim_cliente };
const ORACLE_EMPTY: OracleSource = { kind: 'history', history: { schema: FACT_SCHEMA, initial: [], entries: [] }, dimensions: DIMS.dim_cliente };

export const D2_VARIANTS = { objetos: 'lake', 'tabla-gestionada': 'warehouse' } as const;

function buildObjetos(opts: ScenarioOptions, seed: number): RunResult {
  let store: ClockedStore = createStore();
  let location = 'lake/curado/';
  const tabular = (): readonly DataFile[] => [...store.objects.values()].filter(isDataFile);
  const eng = scriptedEngine({
    profile: 'lake', format: 'parquet',
    ctx: () => ({ profile: 'lake', store, lake: { kind: 'listing', location, schema: FACT_SCHEMA, partitionSpec: [] }, dimensions: DIMS }),
    observe: () => lakeObsRich(store, 'lake/', FACT_SCHEMA, tabular().filter((f) => f.format === 'parquet').flatMap((f) => io.read(f, FACT_SCHEMA)), store.clock),
  });
  const s = new Session({ scenarioId: 'D2-storage', profile: 'lake', seed, params: { variantId: 'objetos' }, keyframeEvery: opts.keyframeEvery }, eng);

  const objects: StoredObject[] = [];
  for (const t of TABULAR_INPUTS) {
    objects.push(io.build({ path: t.path, format: t.format, schema: FACT_SCHEMA, rows: S0_INITIAL_ROWS, partitionSpec: [], rowsPerGroup: S0_INITIAL_ROWS.length, fileVersion: 1, writtenAt: store.clock + objects.length + 1 }));
  }
  OPAQUE_INPUTS.forEach((o, i) => objects.push({ ...o, writtenAt: store.clock + TABULAR_INPUTS.length + i + 1 }));

  for (const o of objects) {
    const put = putObject(store, o);
    if (!put.ok) return { status: 'rejected', reason: put.reason };
    store = put.store;
    const rec = physicalOf(o, 'listed', FACT_SCHEMA);
    const opaque = !isDataFile(o);
    s.emit(
      stepOf({
        kind: 'inspect', location: 'storage', component: 'object-store',
        input: { path: o.path },
        output: { path: o.path, format: String(rec['format']), structure: STRUCTURE_OF[isDataFile(o) ? o.format : 'opaque'], tabular: !opaque, rows: opaque ? null : o.rowCount, bytes: o.sizeBytes },
        metrics: { bytesWritten: o.sizeBytes, rowsWritten: opaque ? null : o.rowCount },
        metricReasons: opaque ? { rowsWritten: 'objeto opaco: no tiene filas que el motor de consulta lea' } : {},
        code: rec,
        explanation: opaque
          ? 'El almacén guarda el objeto tal cual: tiene ruta y tamaño, pero ningún esquema ni filas que un motor de consulta pueda leer.'
          : `El archivo tiene estructura propia (${STRUCTURE_OF[isDataFile(o) ? o.format : 'opaque']}): un motor puede leerlo sabiendo el formato y el esquema.`,
        limitation: SIM_LIMIT,
      }),
      {}, true,
    );
  }

  location = 'lake/no_estructurado/';
  s.query(Q_TOTAL, 'consulta sobre la carpeta de objetos no estructurados', ORACLE_EMPTY);
  location = 'lake/curado/';
  s.query(Q_TOTAL, 'consulta sobre la carpeta curada', ORACLE_ROWS);
  return done(s);
}

/** Un lote con una columna que el esquema no tiene: el motor lo rechaza completo y no deja segmentos ni versión nueva. */
export const UNKNOWN_COLUMN_BATCH: readonly RowChange[] = [
  { op: 'insert', row: { txn: 'T008', cliente: 'C01', importe: 20000, fecha: '2026-12-04', canal: 'web' } as Row },
  { op: 'insert', row: { txn: 'T009', cliente: 'C02', importe: 40000, fecha: '2026-12-05', canal: 'tienda' } as Row },
];

function buildGestionada(opts: ScenarioOptions, seed: number): RunResult {
  const created = createManagedTable({ tableId: FACT, schema: FACT_SCHEMA, rowsPerFile: 2, rowsPerGroup: 2 });
  if (created.status !== 'ok') return { status: 'rejected', reason: created.reason };
  let st: TableState = created.state;
  const eng = scriptedEngine({
    profile: 'warehouse', format: 'segment',
    ctx: () => ({ profile: 'warehouse', store: st.store, reader: tableReader(st), dimensions: DIMS }),
    observe: () => managedObs([st], 0, st),
  });
  const s = new Session({ scenarioId: 'D2-storage', profile: 'warehouse', seed, params: { variantId: 'tabla-gestionada' }, keyframeEvery: opts.keyframeEvery }, eng);
  createSteps(s, created.trace, st);

  const load = reqOf(FACT, 'etl', 0, 'append', S0_INITIAL_ROWS.map((row) => ({ op: 'insert' as const, row })));
  const r1 = managedDml(st, load, io);
  st = r1.state;
  if (r1.outcome.status !== 'committed') return { status: 'rejected', reason: `la carga inicial falló: ${r1.outcome.detail}` };
  traceSteps(s, r1.trace, load, 'V1 carga inicial');

  const segments = classifyFiles(st);
  s.emit(
    stepOf({
      kind: 'inspect', location: 'storage', component: 'managed-storage',
      input: { table: FACT, question: 'qué objetos puede listar el usuario' },
      output: { table: FACT, exposedAsFiles: false, segmentsManagedByEngine: segments.length, format: st.fileFormat },
      metrics: { filesWritten: segments.length, bytesWritten: segments.reduce((a, f) => a + f.sizeBytes, 0) },
      metadataUsed: ['table-metadata'],
      code: { table: st.meta.tableId, profile: st.profile, fileFormat: st.fileFormat, properties: st.meta.properties },
      explanation: 'El motor guarda los datos en segmentos internos que administra él mismo: el usuario consulta la tabla, no una ruta de archivo.',
      limitation: `${SIM_LIMIT} Modelo simplificado: un Warehouse real puede exponer más o menos detalle según el producto.`,
    }),
    {}, true,
  );

  const before = readTable(st, 'current', io);
  const bad = reqOf(FACT, 'etl', st.meta.current ?? 0, 'append', UNKNOWN_COLUMN_BATCH);
  const r2 = managedDml(st, bad, io);
  st = r2.state;
  const after = readTable(st, 'current', io);
  if (r2.outcome.status !== 'aborted') return { status: 'rejected', reason: 'el lote con columna desconocida debía rechazarse' };
  s.emit(
    stepOf({
      kind: 'schema-reject', location: 'engine', component: 'schema-on-write',
      input: { write: 'lote con una columna que el esquema no define', rowsOffered: UNKNOWN_COLUMN_BATCH.length },
      output: { status: r2.outcome.status, reason: r2.outcome.reason, detail: r2.outcome.detail, versionBefore: load.baseVersion + 1, versionAfter: st.meta.current ?? 0 },
      metrics: {
        baseVersion: bad.baseVersion, actual: st.meta.current ?? 0,
        rowsWritten: (after.status === 'ok' ? after.rows.length : 0) - (before.status === 'ok' ? before.rows.length : 0),
      },
      metadataUsed: ['schema'],
      code: bad,
      explanation: 'El motor valida el lote contra el esquema de la tabla ANTES de publicar: el lote entero se rechaza y la versión vigente no cambia.',
      limitation: `${SIM_LIMIT} La política de rechazo (todo o nada) es la del perfil simulado.`,
    }),
    {}, true,
  );
  s.query(Q_TOTAL, 'consulta de control tras el intento', ORACLE_ROWS);
  return done(s);
}

export function buildD2(opts: ScenarioOptions): RunResult {
  return guard(() => {
    const p = prepare(opts, D2_VARIANTS);
    if (typeof p === 'string') return { status: 'rejected', reason: p };
    return p.variant === 'objetos' ? buildObjetos(opts, p.seed) : buildGestionada(opts, p.seed);
  });
}


