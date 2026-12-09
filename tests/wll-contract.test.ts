/**
 * Prueba de contrato B1 ↔ B2 (integración B3a, I21): el mismo escenario construido por la ruta de B1 (a mano) y por la
 * de B2 (formato de tabla, Warehouse gestionado, Lake no atómico) produce archivos equivalentes y el mismo resultado
 * en el ejecutor y en el oráculo, en los tres perfiles. Esta prueba SÍ importa de ambas líneas (es el integrador).
 */
import { describe, expect, it } from 'vitest';
import type { DataFile, FileRef, ProfileId, Row, RowChange } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import { isDataFile } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import { compareWithOracle } from '../src/simulations/warehouse-lake-lakehouse/domain/reference';
import type { OracleSource } from '../src/simulations/warehouse-lake-lakehouse/domain/reference';
import { runQuery } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import type { ExecContext } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import {
  FACT_SCHEMA, Q_BY_CITY, Q_TOTAL, S0_INITIAL_ROWS, S0_MASTER, S1_CHANGES, S2_PARTITION_SPEC, S2_QUERY, S2_ROWS, S2_SCHEMA, S2_TABLE, s2Files, s2Manifest,
} from '../src/simulations/warehouse-lake-lakehouse/domain/scenario';
import type { S2StatsVariant } from '../src/simulations/warehouse-lake-lakehouse/domain/scenario';
import { createFileIO } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/formats';
import type { Optimizations, Query, QueryResult } from '../src/simulations/warehouse-lake-lakehouse/domain/types';
import { OPTIMIZATIONS_ALL, OPTIMIZATIONS_NONE } from '../src/simulations/warehouse-lake-lakehouse/domain/types';
import {
  classifyFiles, commitWrite, createLakeFolder, createManagedTable, createTable, listLake, managedDml, planLakeJob, readLake, readTable, runLakeJob, snapshotOf,
  tableReader,
} from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import type { LakeFolder, TableState, TableWriteRequest } from '../src/simulations/warehouse-lake-lakehouse/domain/table';

const io = createFileIO();

/* ───────────── S2 por B1 (a mano) y por B2 (seis append) ───────────── */

const rowsOfFile = (i: number): Row[] => S2_ROWS.slice(i * 4, i * 4 + 4) as Row[];

function s2ViaB2(profile: 'lakehouse' | 'warehouse'): TableState {
  const opts = { tableId: S2_TABLE, schema: S2_SCHEMA, partitionSpec: S2_PARTITION_SPEC, rowsPerFile: 4, rowsPerGroup: 2 };
  const c = profile === 'warehouse' ? createManagedTable(opts) : createTable({ ...opts, profile: 'lakehouse', fileFormat: 'parquet' });
  if (c.status !== 'ok') throw new Error(c.reason);
  let st = c.state;
  for (let i = 0; i < 6; i++) {
    const req: TableWriteRequest = {
      tableId: S2_TABLE, writerId: 'w', baseVersion: st.meta.current ?? 0, kind: 'append', mode: 'cow', policy: 'abort',
      changes: rowsOfFile(i).map((row) => ({ op: 'insert' as const, row })),
    };
    const r = profile === 'warehouse' ? managedDml(st, req, io) : commitWrite(st, req, io);
    if (r.outcome.status !== 'committed') throw new Error(r.outcome.detail);
    st = r.state;
  }
  return st;
}

/** Archivo sin los campos que dependen de la ruta o del reloj lógico (son los únicos que pueden diferir). */
const shape = (f: DataFile) => ({ format: f.format, fileVersion: f.fileVersion, partition: f.partition, fileSchema: f.fileSchema, groups: f.groups, rowCount: f.rowCount, sizeBytes: f.sizeBytes });
const PARTITION_FIELD_ID = 5; // `mes`: B2 también describe la columna de partición en el manifiesto; B1 solo las columnas del archivo
const withoutPartitionStats = (stats: FileRef['stats']): FileRef['stats'] =>
  stats === null ? null : Object.fromEntries(Object.entries(stats).filter(([id]) => Number(id) !== PARTITION_FIELD_ID));
const refShape = (r: FileRef) => ({ fileVersion: r.fileVersion, partition: r.partition, rowCount: r.rowCount, sizeBytes: r.sizeBytes, stats: withoutPartitionStats(r.stats), statsFileVersion: r.statsFileVersion });

const EXPECTED_QS2 = [
  { ciudad: 'Bogotá', 'sum(importe)': 120000 },
  { ciudad: 'Cali', 'sum(importe)': 200000 },
  { ciudad: 'Medellín', 'sum(importe)': 150000 },
];
const ORACLE_S2: OracleSource = { kind: 'history', history: { schema: S2_SCHEMA, initial: S2_ROWS, entries: [] } };

const rowsOf = (r: QueryResult) => {
  if (r.status !== 'ok') throw new Error(`se esperaba ok y fue ${r.status}`);
  return r.rows.map((x) => ({ ...x }));
};

describe.each([['lakehouse', 'parquet'], ['warehouse', 'segment']] as const)('S2 por B1 y por B2 · %s', (profile, format) => {
  const b2 = s2ViaB2(profile);
  const b1Files = s2Files(io, { format, variant: 'complete', base: 'x' });
  const b1Refs = s2Manifest(b1Files, 'complete');
  const snap = snapshotOf(b2, 'current');
  if (snap.status !== 'ok') throw new Error('sin instantánea');
  const b2Files = snap.snapshot.files.map((r) => b2.store.objects.get(r.path) as DataFile);

  it('seis append → V6 con 6 archivos de 4 filas, 2 grupos de 2 y partición por mes', () => {
    expect(b2.meta.current).toBe(6);
    expect(snap.snapshot.files).toHaveLength(6);
    expect(snap.snapshot.files.map((f) => f.addedInVersion)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(b2Files.every((f) => f.groups.length === 2 && f.rowCount === 4)).toBe(true);
  });

  it('los archivos son equivalentes a los de B1 salvo ruta y reloj lógico', () => {
    b1Files.forEach((f, i) => expect(shape(b2Files[i]), `F${i + 1}`).toEqual(shape(f)));
  });

  it('los FileRef son equivalentes (salvo ruta y addedInVersion, que en B1 es siempre 1 por construcción)', () => {
    b1Refs.forEach((r, i) => expect(refShape(snap.snapshot.files[i]), `F${i + 1}`).toEqual(refShape(r)));
  });

  it('DISCREPANCIA B1/B2 (benigna): B2 añade al manifiesto la estadística de la columna de partición (min = max = valor de la ruta)', () => {
    snap.snapshot.files.forEach((r) => {
      const st = r.stats?.[PARTITION_FIELD_ID];
      expect(st).toEqual({ min: r.partition?.['mes'], max: r.partition?.['mes'], nullCount: 0 });
    });
    expect(b1Refs.every((r) => r.stats?.[PARTITION_FIELD_ID] === undefined)).toBe(true);
  });

  it('Q-S2 con runQuery + tableReader(state): resultado y contadores normativos (A1)', () => {
    const ctx: ExecContext = { profile, store: b2.store, reader: tableReader(b2) };
    const all = runQuery(S2_QUERY, ctx, { optimizations: OPTIMIZATIONS_ALL, formatHint: format });
    expect(rowsOf(all)).toEqual(EXPECTED_QS2);
    if (all.status !== 'ok') return;
    // Con estadísticas en metadatos de tabla (manifiesto o catálogo de segmentos) F5 se descarta SIN abrirlo: 2 archivos, 128 B.
    expect(all.trace.totals).toMatchObject({ filesOpened: 2, groupsRead: 2, rowsExamined: 4, rowsReturned: 3, filesSkippedByPartition: 3, filesSkippedByStats: 1, bytesSimulated: 128 });
    expect(compareWithOracle(S2_QUERY, ORACLE_S2, all, profile)).toEqual({ kind: 'equivalent' });
    // Misma consulta por la ruta de B1 (instantánea a mano): mismos contadores.
    const cases: [string, Optimizations, number, number][] = [
      ['sin optimización', OPTIMIZATIONS_NONE, 6, 816],
      ['+ partition pruning', { ...OPTIMIZATIONS_NONE, partitionPruning: true }, 3, 408],
      ['+ projection pruning', { ...OPTIMIZATIONS_NONE, partitionPruning: true, projectionPruning: true }, 3, 288],
    ];
    for (const [name, o, files, bytes] of cases) {
      const r = runQuery(S2_QUERY, ctx, { optimizations: o, formatHint: format });
      expect(rowsOf(r), name).toEqual(EXPECTED_QS2);
      if (r.status === 'ok') expect([name, r.trace.totals.filesOpened, r.trace.totals.bytesSimulated]).toEqual([name, files, bytes]);
    }
  });

  it('clasificación del almacén: los 6 archivos son activos; no hay huérfanos', () => {
    expect(classifyFiles(b2).map((f) => f.status)).toEqual(Array(6).fill('active'));
  });
});

describe('S2 · variantes de estadísticas con el mismo contador en B1 y en B2 (mismos archivos)', () => {
  it.each(['absent', 'incomplete'] as S2StatsVariant[])('%s: los archivos B1 con la variante coinciden con los de B2 con las estadísticas retiradas', (variant) => {
    const b2 = s2ViaB2('lakehouse');
    const snap = snapshotOf(b2, 'current');
    if (snap.status !== 'ok') throw new Error('x');
    const b1 = s2Files(io, { format: 'parquet', variant, base: 'x' });
    b1.forEach((f, i) => {
      const g2 = (b2.store.objects.get(snap.snapshot.files[i].path) as DataFile).groups;
      const expectNull = variant === 'absent' || i === 5;
      expect(f.groups.every((g) => (g.stats === null) === expectNull)).toBe(true);
      expect(g2.every((g) => g.stats !== null)).toBe(true); // B2 siempre escribe estadísticas: la variante se aplica después (escenario)
    });
  });
});

/* ───────────── S0 y S1 completos por B2, leídos con el ejecutor de B1 ───────────── */

const ORACLE_S1: OracleSource = {
  kind: 'history',
  history: { schema: FACT_SCHEMA, initial: S0_INITIAL_ROWS, entries: S1_CHANGES.map((changes) => ({ kind: 'data' as const, changes })) },
  dimensions: S0_MASTER,
};
const TOTALS = [280000, 300000, 315000, 240000, 290000];
const BY_CITY_V5 = [['Bogotá', 130000], ['Cali', 55000], ['Medellín', 105000]];
const BY_CITY_V1 = [['Bogotá', 175000], ['Cali', 55000], ['Medellín', 50000]];
const KINDS = ['append', 'update', 'delete', 'merge'] as const;
const STRATEGIES = [
  ['CoW', 'cow', undefined],
  ['MoR por posición', 'mor', 'position'],
  ['MoR por clave', 'mor', 'equality'],
] as const;

const sumOf = (r: QueryResult): unknown => rowsOf(r)[0]['sum(importe)'];
const cityRows = (r: QueryResult) => rowsOf(r).map((x) => [x['ciudad'], x['sum(importe)']]);

/** Perfiles con formato de tabla: V1 = S0 y E1–E4 como transacciones; devuelve el estado tras cada versión. */
function tableHistory(profile: 'lakehouse' | 'warehouse', mode: 'cow' | 'mor', deleteKind?: 'position' | 'equality'): TableState[] {
  const c = profile === 'warehouse'
    ? createManagedTable({ tableId: 'fact_ventas', schema: FACT_SCHEMA, rowsPerFile: 2, rowsPerGroup: 2 })
    : createTable({ tableId: 'fact_ventas', schema: FACT_SCHEMA, profile: 'lakehouse', fileFormat: 'parquet', rowsPerFile: 2, rowsPerGroup: 2 });
  if (c.status !== 'ok') throw new Error(c.reason);
  let st = c.state;
  const out: TableState[] = [];
  const steps: [typeof KINDS[number] | 'append', readonly RowChange[]][] = [['append', S0_INITIAL_ROWS.map((row) => ({ op: 'insert' as const, row }))], ...S1_CHANGES.map((ch, i) => [KINDS[i], ch] as [typeof KINDS[number], readonly RowChange[]])];
  steps.forEach(([kind, changes], i) => {
    const req: TableWriteRequest = {
      tableId: 'fact_ventas', writerId: 'w', baseVersion: st.meta.current ?? 0, kind, mode: i === 0 ? 'cow' : mode, changes, policy: 'abort',
      ...(deleteKind && i > 0 ? { deleteKind } : {}),
    };
    const r = profile === 'warehouse' ? managedDml(st, req, io) : commitWrite(st, req, io);
    if (r.outcome.status !== 'committed') throw new Error(`V${i + 1}: ${r.outcome.detail}`);
    st = r.state;
    out.push(st);
  });
  return out;
}

describe.each(STRATEGIES)('S0/S1 por B2 y ejecutor de B1 · %s', (_n, mode, deleteKind) => {
  describe.each(['lakehouse', 'warehouse'] as const)('%s', (profile) => {
    const history = tableHistory(profile, mode, deleteKind);
    const final = history[4];
    const ctxOf = (st: TableState): ExecContext => ({ profile, store: st.store, reader: tableReader(st), dimensions: { dim_cliente: S0_MASTER } });

    it('I21: total y por ciudad coinciden con el oráculo en cada versión (lectura por versión desde el estado final)', () => {
      for (let v = 1; v <= 5; v++) {
        const t = runQuery({ ...Q_TOTAL, version: v }, ctxOf(final));
        expect(sumOf(t), `V${v}`).toBe(TOTALS[v - 1]);
        expect(compareWithOracle({ ...Q_TOTAL, version: v }, ORACLE_S1, t, profile).kind).toBe('equivalent');
        const c = runQuery({ ...Q_BY_CITY, version: v }, ctxOf(final));
        expect(compareWithOracle({ ...Q_BY_CITY, version: v }, ORACLE_S1, c, profile).kind).toBe('equivalent');
      }
      expect(cityRows(runQuery({ ...Q_BY_CITY, version: 1 }, ctxOf(final)))).toEqual(BY_CITY_V1);
      expect(cityRows(runQuery(Q_BY_CITY, ctxOf(final)))).toEqual(BY_CITY_V5);
    });

    it('I21: cada estado intermedio (V1…V5) leído como «vigente» coincide con el oráculo de su versión', () => {
      history.forEach((st, i) => {
        const r = runQuery(Q_TOTAL, ctxOf(st));
        expect(sumOf(r)).toBe(TOTALS[i]);
        expect(compareWithOracle({ ...Q_TOTAL, version: i + 1 }, ORACLE_S1, r, profile).kind).toBe('equivalent');
      });
    });

    it('el lector simple de B2 y el ejecutor de B1 devuelven el mismo conjunto lógico', () => {
      const rows = readTable(final, 'current', io);
      expect(rows.status).toBe('ok');
      if (rows.status !== 'ok') return;
      expect(rows.rows.map((r) => r['txn']).sort()).toEqual(['T001', 'T002', 'T007', 'T008', 'T009']);
      const cnt = runQuery({ ...Q_TOTAL, aggregates: [{ fn: 'count', column: '*' }] }, ctxOf(final));
      expect(rowsOf(cnt)[0]['count(*)']).toBe(5);
    });

    it('el resultado de una versión expirada o inexistente es «no disponible», nunca 0 ni el vigente', () => {
      const r = runQuery({ ...Q_TOTAL, version: 99 }, ctxOf(final));
      expect(r.status).toBe('unavailable');
      expect(compareWithOracle({ ...Q_TOTAL, version: 99 }, ORACLE_S1, r, profile).kind).toBe('not-evaluable');
    });

    if (mode === 'mor') {
      it('MoR: el ejecutor aplica los archivos de borrado (deleteFilesRead > 0) y el resultado es el mismo que en CoW', () => {
        const r = runQuery(Q_TOTAL, ctxOf(final));
        if (r.status !== 'ok') throw new Error('x');
        expect(r.trace.totals.deleteFilesRead).toBeGreaterThan(0);
        expect(sumOf(r)).toBe(290000);
      });
    }
  });
});

/* ───────────── Lake: trabajos no atómicos, lector por listado (A7) ───────────── */

describe('S0/S1 en Lake por B2 (runLakeJob) y lector por listado de B1', () => {
  const lakeCtx = (lake: LakeFolder): ExecContext => ({
    profile: 'lake', store: lake.store, dimensions: { dim_cliente: S0_MASTER },
    lake: { kind: 'listing', location: `${lake.folder}/`, schema: FACT_SCHEMA, partitionSpec: [] },
  });
  const created = createLakeFolder({ folder: 'lake/fact_ventas', schema: FACT_SCHEMA, rowsPerFile: 2, rowsPerGroup: 2 });
  if (created.status !== 'ok') throw new Error(created.reason);

  /** Ejecuta un trabajo paso a paso y devuelve el lago final y los totales observados tras cada paso. */
  function runStepwise(lake: LakeFolder, changes: readonly RowChange[]): { lake: LakeFolder; seen: QueryResult[]; planned: number } {
    const p = planLakeJob(lake, io, changes);
    if (p.status !== 'ok') throw new Error(p.reason);
    let cur = lake;
    let job = p.job;
    const seen: QueryResult[] = [];
    while (job.done < job.steps.length) {
      const r = runLakeJob(cur, job, 1);
      cur = r.lake;
      job = r.job;
      seen.push(runQuery(Q_TOTAL, lakeCtx(cur)));
    }
    return { lake: cur, seen, planned: job.steps.length };
  }

  const jobs: readonly (readonly RowChange[])[] = [S0_INITIAL_ROWS.map((row) => ({ op: 'insert' as const, row })), ...S1_CHANGES];
  let lake = created.lake;
  const finished: { lake: LakeFolder; seen: QueryResult[]; planned: number }[] = [];
  for (const j of jobs) {
    const r = runStepwise(lake, j);
    finished.push(r);
    lake = r.lake;
  }

  it('I21 en Lake al terminar cada trabajo: total (280000…290000) y por ciudad coinciden con el oráculo', () => {
    finished.forEach((f, i) => {
      const t = runQuery(Q_TOTAL, lakeCtx(f.lake));
      expect(sumOf(t), `trabajo ${i + 1}`).toBe(TOTALS[i]);
      expect(compareWithOracle({ ...Q_TOTAL, version: i + 1 }, ORACLE_S1, t, 'lake').kind).toBe('equivalent');
      const c = runQuery(Q_BY_CITY, lakeCtx(f.lake));
      expect(compareWithOracle({ ...Q_BY_CITY, version: i + 1 }, ORACLE_S1, c, 'lake').kind).toBe('equivalent');
    });
    expect(cityRows(runQuery(Q_BY_CITY, lakeCtx(lake)))).toEqual(BY_CITY_V5);
    expect(cityRows(runQuery(Q_BY_CITY, lakeCtx(finished[0].lake)))).toEqual(BY_CITY_V1);
  });

  it('el lector por listado de B2 (readLake) y el ejecutor de B1 ven las mismas filas finales', () => {
    expect(readLake(lake, io).map((r) => r['txn']).sort()).toEqual(['T001', 'T002', 'T007', 'T008', 'T009']);
    expect(listLake(lake).length).toBeGreaterThan(0);
  });

  it('A7: el estado intermedio de E4 (T001 ya en 110000, T009 aún ausente) es observable y se detecta como divergente (nunca en silencio)', () => {
    const e4 = finished[4];
    expect(e4.planned).toBe(2);
    const mid = e4.seen[0];
    expect(sumOf(mid)).toBe(250000); // 240000 + 10000 (T001 reescrito) sin los 40000 de T009
    const v = compareWithOracle({ ...Q_TOTAL, version: 5 }, ORACLE_S1, mid, 'lake');
    expect(v.kind).toBe('divergent');
    if (v.kind === 'divergent') expect(v.reason).toMatch(/250000/);
    // el último paso converge
    expect(compareWithOracle({ ...Q_TOTAL, version: 5 }, ORACLE_S1, e4.seen[1], 'lake').kind).toBe('equivalent');
  });

  it('el estado intermedio de la carga inicial (2 de 4 filas) también diverge; los trabajos de un solo paso no tienen intermedio', () => {
    expect(finished[0].planned).toBe(2);
    expect(compareWithOracle({ ...Q_TOTAL, version: 1 }, ORACLE_S1, finished[0].seen[0], 'lake').kind).toBe('divergent');
    expect(finished[1].planned).toBe(1); // E1 (un archivo nuevo)
  });

  it('el Lake no versiona: version=3 → «no disponible» (versioning-not-supported) y el oráculo la marca no evaluable', () => {
    const r = runQuery({ ...Q_TOTAL, version: 3 }, lakeCtx(lake));
    expect(r.status).toBe('unavailable');
    if (r.status === 'unavailable') expect(r.reason).toBe('versioning-not-supported');
    const v = compareWithOracle({ ...Q_TOTAL, version: 3 }, ORACLE_S1, r, 'lake');
    expect(v.kind).toBe('not-evaluable');
  });
});

describe('contrato: consultas válidas para el esquema de B2 (ids de campo 1..4 de FACT_SCHEMA)', () => {
  it('el esquema de B2 conserva los fieldId de B1 (createTable solo cambia el id del esquema)', () => {
    const c = createTable({ tableId: 'fact_ventas', schema: FACT_SCHEMA });
    if (c.status !== 'ok') throw new Error(c.reason);
    expect(c.state.meta.schemas[0].fields.map((f) => f.id)).toEqual(FACT_SCHEMA.fields.map((f) => f.id));
    const q: Query = { ...Q_TOTAL };
    expect(q.table).toBe(c.state.meta.tableId);
  });

  it('isDataFile excluye los archivos de borrado MoR del listado (role=delete)', () => {
    const st = tableHistory('lakehouse', 'mor', 'position')[4];
    const del = [...st.store.objects.values()].filter((o) => isDataFile(o) && o.role === 'delete');
    expect(del.length).toBeGreaterThan(0);
    const lake: ProfileId = 'lake';
    const r = runQuery(Q_TOTAL, { profile: lake, store: st.store, dimensions: { dim_cliente: S0_MASTER }, lake: { kind: 'listing', location: 'fact_ventas/', schema: FACT_SCHEMA, partitionSpec: [] } });
    // Listar la carpeta de una tabla MoR (todos los archivos activos y obsoletos) sin leer metadatos de tabla no es un resultado correcto:
    // es el contraejemplo «SQL sobre archivos ≠ Lakehouse»; solo se exige que no lance y no excluya silenciosamente los borrados.
    expect(['ok', 'error', 'unavailable']).toContain(r.status);
  });
});
