/**
 * `D3-warehouse` (capítulo 3): Data Warehouse (perfil `warehouse`).
 *  - `estrella`: `fact_ventas`, `dim_cliente` y `dim_fecha` (`createStar`); consulta por ciudad con join.
 *  - `schema-on-write`: se conserva el bruto en la zona de aterrizaje; un lote con una fila inválida se rechaza COMPLETO y `current` no cambia;
 *    el lote corregido se publica.
 *  - `dml-retencion`: UPDATE y DELETE atómicos con `retainVersions` pequeño; la versión más antigua expira y el viaje en el tiempo hacia ella no está disponible.
 */
import type { ClientRow } from '../domain/types';
import type { Row } from '../domain/contract';
import type { HistoryEntry, OracleSource } from '../domain/reference';
import { FACT_SCHEMA, Q_BY_CITY, Q_TOTAL, S0_INITIAL_ROWS } from '../domain/scenario';
import { classifyFiles, createManagedTable, createStar, managedDml, readTable, STAR_ROWS, STAR_SCHEMAS, tableReader, type StarTableName, type TableState } from '../domain/table';
import { createSteps, done, managedObs, prepare, reqOf, scriptedEngine, SIM_LIMIT, stepOf, traceSteps } from './scenarios-d-a-kit';
import type { RunResult, ScenarioOptions } from './scenarios-run';
import { FACT, guard, io, Session } from './scenarios-run';

export const D3_VARIANTS = { estrella: 'warehouse', 'schema-on-write': 'warehouse', 'dml-retencion': 'warehouse' } as const;

export const STAR_ORDER: readonly StarTableName[] = ['dim_cliente', 'dim_fecha', 'fact_ventas'];

const starOracle: OracleSource = {
  kind: 'history',
  history: { schema: STAR_SCHEMAS.fact_ventas, initial: STAR_ROWS.fact_ventas, entries: [] },
  dimensions: STAR_ROWS.dim_cliente as unknown as ClientRow[],
};

const dimRows = (st: TableState): readonly ClientRow[] => {
  const r = readTable(st, 'current', io);
  return r.status === 'ok' ? (r.rows as unknown as readonly ClientRow[]) : [];
};

/** Carga la estrella (`createStar`) y la presenta tabla a tabla: cada tabla ya fue cargada por el motor; el paso revela lo que el almacén tiene de ella. */
function starRun(opts: ScenarioOptions, seed: number, variant: string, retainVersions: number | undefined): { s: Session; tables: Record<StarTableName, TableState> } | string {
  const star = createStar(io, retainVersions === undefined ? {} : { retainVersions });
  if (star.status !== 'ok') return star.reason;
  const tables = { ...star.tables };
  const visible: StarTableName[] = [];
  const mainIdx = (): number => Math.max(0, visible.indexOf('fact_ventas'));
  const eng = scriptedEngine({
    profile: 'warehouse', format: 'segment',
    ctx: () => ({ profile: 'warehouse', store: tables.fact_ventas.store, reader: tableReader(tables.fact_ventas), dimensions: { dim_cliente: dimRows(tables.dim_cliente) } }),
    observe: () => managedObs(visible.map((n) => tables[n]), mainIdx(), visible.includes('fact_ventas') ? tables.fact_ventas : null),
  });
  const s = new Session({ scenarioId: 'D3-warehouse', profile: 'warehouse', seed, params: { variantId: variant, retainVersions: retainVersions ?? null }, keyframeEvery: opts.keyframeEvery }, eng);
  for (const name of STAR_ORDER) {
    visible.push(name);
    const st = tables[name];
    const files = classifyFiles(st);
    const rows = readTable(st, 'current', io);
    const n = rows.status === 'ok' ? rows.rows.length : 0;
    const bytes = files.reduce((a, f) => a + f.sizeBytes, 0);
    s.emit(
      stepOf({
        kind: 'write-files', location: 'storage', component: 'managed-segments',
        input: { table: name, rows: n }, output: { table: name, segments: files.length, rows: n, bytes },
        metrics: { filesWritten: files.length, bytesWritten: bytes, rowsWritten: n }, metadataUsed: [],
        code: { table: name, schema: STAR_SCHEMAS[name].fields.map((f) => ({ name: f.name, type: f.type })), keyIds: STAR_SCHEMAS[name].keyIds },
        explanation: `${name}: el motor escribió los segmentos de la tabla. Quien consulta ve la tabla, no los segmentos.`,
        limitation: `${SIM_LIMIT} Esquema estrella mínimo: no modela claves foráneas impuestas por el motor.`,
      }),
      {}, true,
    );
    const v = st.meta.current ?? 0;
    s.emit(
      stepOf({
        kind: 'cas-publish', location: 'metadata', component: 'table-format',
        input: { table: name, baseVersion: 0 }, output: { table: name, versionId: v },
        metrics: { expected: 0, actual: 0, swapped: 1, versionId: v, retries: 0 }, metadataUsed: [`manifest@V${v}`],
        code: { table: name, current: v, versions: st.meta.versions.map((x) => ({ id: x.id, operation: x.operation, files: x.manifest.length })) },
        explanation: `La carga de ${name} se publica de una vez (versión ${v}): hasta ese momento ningún lector la ve a medias.`,
        limitation: 'Un Warehouse real puede usar mecanismos internos distintos; aquí se muestra el modelo común de versión.',
      }),
      {}, true,
    );
  }
  return { s, tables };
}

function buildEstrella(opts: ScenarioOptions, seed: number): RunResult {
  const r = starRun(opts, seed, 'estrella', undefined);
  if (typeof r === 'string') return { status: 'rejected', reason: r };
  r.s.query(Q_BY_CITY, 'ventas por ciudad con join a la dimensión', starOracle);
  r.s.query(Q_TOTAL, 'total de ventas', starOracle);
  return done(r.s);
}

/** Lotes de la variante `schema-on-write`: el bruto llega como texto; el segundo lote es el primero con el importe corregido. */
const RAW_SCHEMA = { id: 0, keyIds: [0], fields: ['txn', 'cliente', 'importe', 'fecha'].map((name, i) => ({ id: i, name, type: 'string' as const, required: true })) };
const BATCH_BAD: readonly Row[] = [
  { txn: 'T008', cliente: 'C01', importe: 20000, fecha: '2026-12-04' },
  { txn: 'T009', cliente: 'C02', importe: 40000, fecha: '2026-12-05' },
  { txn: 'T010', cliente: 'C03', importe: 'n/d', fecha: '2026-12-05' },
];
const BATCH_FIXED: readonly Row[] = BATCH_BAD.map((r) => (r['txn'] === 'T010' ? { ...r, importe: 30000 } : r));

function rawBatch(path: string, rows: readonly Row[]) {
  return io.build({ path, format: 'csv', schema: RAW_SCHEMA, rows: rows.map((r) => ({ txn: String(r['txn']), cliente: String(r['cliente']), importe: String(r['importe']), fecha: String(r['fecha']) })), partitionSpec: [], rowsPerGroup: rows.length, fileVersion: 1, writtenAt: 0 });
}

function buildSchemaOnWrite(opts: ScenarioOptions, seed: number): RunResult {
  const created = createManagedTable({ tableId: FACT, schema: FACT_SCHEMA, rowsPerFile: 2, rowsPerGroup: 2 });
  if (created.status !== 'ok') return { status: 'rejected', reason: created.reason };
  let st: TableState = created.state;
  const eng = scriptedEngine({
    profile: 'warehouse', format: 'segment',
    ctx: () => ({ profile: 'warehouse', store: st.store, reader: tableReader(st), dimensions: { dim_cliente: STAR_ROWS.dim_cliente as unknown as ClientRow[] } }),
    observe: () => managedObs([st], 0, st),
  });
  const s = new Session({ scenarioId: 'D3-warehouse', profile: 'warehouse', seed, params: { variantId: 'schema-on-write' }, keyframeEvery: opts.keyframeEvery }, eng);
  createSteps(s, created.trace, st);
  const load = reqOf(FACT, 'etl', 0, 'append', S0_INITIAL_ROWS.map((row) => ({ op: 'insert' as const, row })));
  const r1 = managedDml(st, load, io);
  st = r1.state;
  if (r1.outcome.status !== 'committed') return { status: 'rejected', reason: `la carga inicial falló: ${r1.outcome.detail}` };
  traceSteps(s, r1.trace, load, 'V1 carga inicial');
  const oracleAt = (entries: readonly HistoryEntry[]): OracleSource =>
    ({ kind: 'history', history: { schema: FACT_SCHEMA, initial: S0_INITIAL_ROWS, entries }, dimensions: STAR_ROWS.dim_cliente as unknown as ClientRow[] });

  // 1) Llega el lote con una fila inválida: el bruto se conserva SIEMPRE en la zona de aterrizaje.
  const bad = rawBatch('aterrizaje/ventas_lote_1.csv', BATCH_BAD);
  s.emit(
    stepOf({
      kind: 'ingest', location: 'storage', component: 'landing',
      input: { file: 'ventas_lote_1.csv', rows: BATCH_BAD.length }, output: { path: bad.path, rows: BATCH_BAD.length, bytes: bad.sizeBytes },
      metrics: { recordsArrived: BATCH_BAD.length, bytesWritten: bad.sizeBytes },
      code: { path: bad.path, format: bad.format, rowCount: bad.rowCount, sizeBytes: bad.sizeBytes },
      explanation: 'El lote llega a la zona de aterrizaje tal como lo entregó la fuente. Conservar el bruto es una política del almacén: no depende de que el lote sea válido.',
      limitation: `${SIM_LIMIT} El bruto queda fuera de la tabla: la tabla solo guarda lo que pasó el esquema.`,
    }),
    { physical: { ...s.b.current().physical, [bad.path]: { status: 'external', role: 'raw', rows: BATCH_BAD.length, bytes: bad.sizeBytes, writtenAt: 0, format: 'csv', kind: 'file', structure: 'estructurado', tabular: true, partition: null, fileVersion: 1, table: null, detail: null } } },
  );

  // 2) Intento de escribir el lote: schema-on-write lo rechaza completo.
  const rowsBefore = readTable(st, 'current', io);
  const attempt = reqOf(FACT, 'etl', st.meta.current ?? 0, 'append', BATCH_BAD.map((row) => ({ op: 'insert' as const, row })));
  const r2 = managedDml(st, attempt, io);
  st = r2.state;
  if (r2.outcome.status !== 'aborted') return { status: 'rejected', reason: 'el lote inválido debía rechazarse' };
  const rowsAfter = readTable(st, 'current', io);
  s.emit(
    stepOf({
      kind: 'schema-reject', location: 'engine', component: 'schema-on-write',
      input: { write: 'lote 1 completo', rowsOffered: BATCH_BAD.length },
      output: { status: r2.outcome.status, reason: r2.outcome.reason, detail: r2.outcome.detail, current: st.meta.current ?? 0 },
      metrics: { baseVersion: attempt.baseVersion, actual: st.meta.current ?? 0, rowsWritten: (rowsAfter.status === 'ok' ? rowsAfter.rows.length : 0) - (rowsBefore.status === 'ok' ? rowsBefore.rows.length : 0) },
      metadataUsed: ['schema'], code: attempt,
      explanation: 'La validación ocurre al ESCRIBIR: una fila no cumple el esquema y el lote entero se rechaza; las filas válidas del lote tampoco se publican.',
      limitation: `${SIM_LIMIT} Rechazar el lote completo es la política de este perfil simulado; otras políticas (cuarentena de filas) son decisiones de diseño.`,
    }),
    {}, true,
  );
  s.query(Q_TOTAL, 'consulta de control tras el rechazo', oracleAt([]));

  // 3) Se corrige el lote y se publica.
  const fixed = rawBatch('aterrizaje/ventas_lote_1_corregido.csv', BATCH_FIXED);
  s.emit(
    stepOf({
      kind: 'ingest', location: 'storage', component: 'landing',
      input: { file: 'ventas_lote_1_corregido.csv', rows: BATCH_FIXED.length }, output: { path: fixed.path, rows: BATCH_FIXED.length, bytes: fixed.sizeBytes },
      metrics: { recordsArrived: BATCH_FIXED.length, bytesWritten: fixed.sizeBytes },
      code: { path: fixed.path, format: fixed.format, rowCount: fixed.rowCount, sizeBytes: fixed.sizeBytes },
      explanation: 'La fuente reenvía el lote con el valor corregido; el primer lote sigue guardado en el aterrizaje como evidencia.',
      limitation: SIM_LIMIT,
    }),
    { physical: { ...s.b.current().physical, [fixed.path]: { status: 'external', role: 'raw', rows: BATCH_FIXED.length, bytes: fixed.sizeBytes, writtenAt: 0, format: 'csv', kind: 'file', structure: 'estructurado', tabular: true, partition: null, fileVersion: 1, table: null, detail: null } } },
  );
  const retry = reqOf(FACT, 'etl', st.meta.current ?? 0, 'append', BATCH_FIXED.map((row) => ({ op: 'insert' as const, row })));
  const r3 = managedDml(st, retry, io);
  st = r3.state;
  if (r3.outcome.status !== 'committed') return { status: 'rejected', reason: `el lote corregido falló: ${r3.outcome.detail}` };
  traceSteps(s, r3.trace, retry, 'lote 1 corregido');
  s.query(Q_TOTAL, 'consulta tras publicar el lote corregido', oracleAt([{ kind: 'data', changes: BATCH_FIXED.map((row) => ({ op: 'insert' as const, row })) }]), { oracleVersion: 2 });
  return done(s);
}

function buildDmlRetencion(opts: ScenarioOptions, seed: number): RunResult {
  const RETAIN = 2;
  const r = starRun(opts, seed, 'dml-retencion', RETAIN);
  if (typeof r === 'string') return { status: 'rejected', reason: r };
  const { s, tables } = r;
  const changes = [
    [{ op: 'update' as const, key: ['T002'], set: { importe: 65000 } }],
    [{ op: 'delete' as const, key: ['T003'] }],
  ];
  const kinds = ['update', 'delete'] as const;
  const history = { schema: STAR_SCHEMAS.fact_ventas, initial: STAR_ROWS.fact_ventas, entries: changes.map((c) => ({ kind: 'data' as const, changes: c })) };
  const oracle: OracleSource = { kind: 'history', history, dimensions: STAR_ROWS.dim_cliente as unknown as ClientRow[] };
  for (let i = 0; i < changes.length; i++) {
    const fact = tables.fact_ventas;
    const req = reqOf('fact_ventas', 'etl', fact.meta.current ?? 0, kinds[i], changes[i]);
    const res = managedDml(fact, req, io);
    tables.fact_ventas = res.state;
    if (res.outcome.status !== 'committed') return { status: 'rejected', reason: `${kinds[i]} falló: ${res.outcome.detail}` };
    traceSteps(s, res.trace, req, `${kinds[i].toUpperCase()} atómico`);
    s.query(Q_TOTAL, `consulta tras el ${kinds[i].toUpperCase()}`, oracle, { oracleVersion: i + 2 });
  }
  s.query({ ...Q_TOTAL, version: 1 }, 'consulta a la versión 1', oracle, { oracleVersion: 1 });
  return done(s);
}

export function buildD3(opts: ScenarioOptions): RunResult {
  return guard(() => {
    const p = prepare(opts, D3_VARIANTS);
    if (typeof p === 'string') return { status: 'rejected', reason: p };
    if (p.variant === 'estrella') return buildEstrella(opts, p.seed);
    if (p.variant === 'schema-on-write') return buildSchemaOnWrite(opts, p.seed);
    return buildDmlRetencion(opts, p.seed);
  });
}

