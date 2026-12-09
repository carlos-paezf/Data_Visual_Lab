/** Fuzz con semilla fija: ≥ 500 consultas aleatorias válidas, motor vs. oráculo, optimizaciones on/off, tres perfiles. */
import { describe, expect, it } from 'vitest';
import { createRng } from '../src/shared/random/rng';
import type { DataFile, DeleteFileRef, FileRef, Row, Scalar, Schema, StatsByField } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import { planMatchesTrace } from '../src/simulations/warehouse-lake-lakehouse/domain/query/metrics';
import { runQuery } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import type { ExecContext } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import { compareWithOracle } from '../src/simulations/warehouse-lake-lakehouse/domain/reference';
import type { OracleSource } from '../src/simulations/warehouse-lake-lakehouse/domain/reference';
import { S0_MASTER } from '../src/simulations/warehouse-lake-lakehouse/domain/scenario';
import { statsOfRows, stripGroupStats } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/formats';
import { storeFrom } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/objectStore';
import { buildPartitionedFiles } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/partitioning';
import type { AggregateSpec, FileFormat, Optimizations, Predicate, Query } from '../src/simulations/warehouse-lake-lakehouse/domain/types';
import { OPTIMIZATIONS_ALL, OPTIMIZATIONS_NONE } from '../src/simulations/warehouse-lake-lakehouse/domain/types';
import { fakeReader, io, snapshotOf } from './wll-helpers';

const SCHEMA: Schema = {
  id: 1,
  keyIds: [1],
  fields: [
    { id: 1, name: 'txn', type: 'string', required: true },
    { id: 2, name: 'cliente', type: 'string', required: true },
    { id: 3, name: 'importe', type: 'long', required: false },
    { id: 4, name: 'fecha', type: 'date', required: true },
    { id: 5, name: 'mes', type: 'string', required: true },
  ],
};
const MONTHS = ['2026-10', '2026-11', '2026-12'];
const CLIENTS = ['C01', 'C02', 'C03', 'C04', 'C05', 'C06']; // C06 no está en el maestro (el join interno la descarta)
const DIM = [...S0_MASTER, { cliente: 'C04', ciudad: 'Bogotá' }, { cliente: 'C05', ciudad: 'Cali' }];

type Rng = ReturnType<typeof createRng>;

interface Dataset {
  readonly rows: readonly Row[];
  readonly deletedTxns: readonly string[];
  readonly ctxs: Readonly<Record<'lake' | 'lakehouse' | 'warehouse', ExecContext>>;
  readonly oracle: OracleSource;
  readonly fullOracle: OracleSource;
  readonly hasStale: boolean;
}

function genRows(rng: Rng, n: number): Row[] {
  const rows: Row[] = [];
  for (let i = 0; i < n; i++) {
    const mes = rng.pick(MONTHS);
    rows.push({
      txn: `Z${String(i).padStart(4, '0')}`,
      cliente: rng.pick(CLIENTS),
      importe: rng.random() < 0.06 ? null : rng.int(0, 300000),
      fecha: `${mes}-${String(rng.int(1, 28)).padStart(2, '0')}`,
      mes,
    });
  }
  return rows;
}

function buildDataset(seed: number): Dataset {
  const rng = createRng(seed);
  const rows = genRows(rng, rng.int(25, 120));
  const lakeFormat: FileFormat = rng.pick(['parquet', 'csv', 'json', 'avro'] as const);
  const rowsPerFile = rng.int(3, 14);
  const rowsPerGroup = rng.int(1, 5);
  const mk = (base: string, format: FileFormat): DataFile[] => {
    const files = [...buildPartitionedFiles(io, { base, format, schema: SCHEMA, rows, partitionSpec: ['mes'], rowsPerFile, rowsPerGroup, fileVersion: 1, writtenAt: 1 })];
    return files.map((f) => (format === 'parquet' || format === 'segment') && rng.random() < 0.25 ? stripGroupStats(f) : f);
  };
  // Lake
  const lakeFiles = mk('lake/t', lakeFormat);
  const lakeStore = storeFrom(lakeFiles);
  // Lakehouse / Warehouse: mismas filas, manifiesto con estadísticas completas, ausentes o desactualizadas
  let hasStale = false;
  const manifest = (files: readonly DataFile[]): FileRef[] =>
    files.map((f) => {
      const back = io.read(f, SCHEMA);
      const kind = rng.random();
      let stats: StatsByField | null = statsOfRows(back, SCHEMA, ['mes']);
      let statsFileVersion: number | null = f.fileVersion;
      if (kind < 0.2) {
        stats = null;
        statsFileVersion = null;
      } else if (kind < 0.4) {
        // desactualizadas: dicen un rango que NO describe el archivo actual
        stats = { ...(stats ?? {}), 3: { min: -1, max: -1, nullCount: 0 } };
        statsFileVersion = 0;
        hasStale = true;
      }
      return { path: f.path, fileVersion: f.fileVersion, addedInVersion: 1, partition: f.partition, rowCount: f.rowCount, sizeBytes: f.sizeBytes, stats, statsFileVersion };
    });
  const lhFiles = mk('lh/t', 'parquet');
  const whFiles = mk('wh/t', 'segment');
  // borrados por posición sobre algunos archivos
  const deletedTxns: string[] = [];
  const posDeletes = (files: readonly DataFile[], tag: string): DeleteFileRef[] => {
    const out: DeleteFileRef[] = [];
    files.forEach((f, i) => {
      if (rng.random() < 0.15 && f.rowCount > 0) {
        const pos = rng.int(0, f.rowCount - 1);
        out.push({ kind: 'position', path: `${tag}/del${i}`, target: f.path, positions: [pos], sizeBytes: 24 });
        const txn = io.read(f, SCHEMA)[pos].txn as string;
        if (tag === 'lh') deletedTxns.push(txn);
      }
    });
    return out;
  };
  // los mismos borrados lógicos en LH y WH: se derivan de las posiciones de LH
  const lhDel = posDeletes(lhFiles, 'lh');
  const whDel: DeleteFileRef[] = lhDel.map((d) => {
    const idx = lhFiles.findIndex((f) => d.kind === 'position' && f.path === d.target);
    return { ...(d as Extract<DeleteFileRef, { kind: 'position' }>), path: `wh/del${idx}`, target: whFiles[idx].path };
  });
  const mkCtx = (profile: 'lakehouse' | 'warehouse', files: readonly DataFile[], dels: DeleteFileRef[]): ExecContext => {
    const snap = snapshotOf({ tableId: 't', schema: SCHEMA, partitionSpec: ['mes'], files: manifest(files), deleteFiles: dels });
    return { profile, store: storeFrom(files), reader: fakeReader([snap]), dimensions: { dim_cliente: DIM } };
  };
  const ctxs = {
    lake: { profile: 'lake', store: lakeStore, dimensions: { dim_cliente: DIM }, lake: { kind: 'listing', location: 'lake/t/', schema: SCHEMA, partitionSpec: ['mes'] } } as ExecContext,
    lakehouse: mkCtx('lakehouse', lhFiles, lhDel),
    warehouse: mkCtx('warehouse', whFiles, whDel),
  } as const;
  // Lake no aplica borrados (no hay archivos de borrado): su oráculo es el conjunto completo; LH/WH el reducido.
  const full: OracleSource = { kind: 'history', history: { schema: SCHEMA, initial: rows, entries: [] }, dimensions: DIM };
  const reduced: OracleSource = { kind: 'history', history: { schema: SCHEMA, initial: rows, entries: [{ kind: 'data', changes: deletedTxns.map((t) => ({ op: 'delete' as const, key: [t] })) }] }, dimensions: DIM };
  return { rows, deletedTxns, ctxs, oracle: deletedTxns.length > 0 ? reduced : full, fullOracle: full, hasStale };
}

/* ───────────── generador de consultas ───────────── */

function genPredicate(rng: Rng): Predicate {
  const pick = rng.int(0, 5);
  const ops = ['=', '!=', '<', '<=', '>', '>='] as const;
  switch (pick) {
    case 0:
      return { column: 'mes', op: rng.pick(['=', '!=', 'in', '>=', '<'] as const), value: 0 } as unknown as Predicate;
    case 1:
      return { column: 'importe', op: rng.pick(ops), value: rng.int(0, 300000) };
    case 2:
      return { column: 'cliente', op: rng.pick(['=', '!=', 'in'] as const), value: 0 } as unknown as Predicate;
    case 3:
      return { column: 'txn', op: rng.pick(['>=', '<', '='] as const), value: `Z${String(rng.int(0, 120)).padStart(4, '0')}` };
    case 4:
      return { column: 'fecha', op: rng.pick(['>=', '<', '<=', '>'] as const), value: `${rng.pick(MONTHS)}-${String(rng.int(1, 28)).padStart(2, '0')}` };
    default:
      return { column: 'importe', op: 'in', value: [rng.int(0, 300000), rng.int(0, 300000), 0] };
  }
}

function fixPredicate(rng: Rng, p: Predicate): Predicate {
  if (p.column === 'mes') {
    const m = rng.random() < 0.1 ? '2027-01' : rng.pick(MONTHS);
    return p.op === 'in' ? { ...p, value: [m, rng.pick(MONTHS)] } : { ...p, value: m };
  }
  if (p.column === 'cliente') {
    const c = rng.pick(CLIENTS);
    return p.op === 'in' ? { ...p, value: [c, rng.pick(CLIENTS)] } : { ...p, value: c };
  }
  return p;
}

function genQuery(rng: Rng): Query {
  const filters = Array.from({ length: rng.int(0, 3) }, () => fixPredicate(rng, genPredicate(rng)));
  const wantCity = rng.random() < 0.3;
  const groupable = ['mes', 'cliente', ...(wantCity ? ['ciudad'] : [])];
  const mode = rng.int(0, 3); // 0 plano, 1-3 agregado
  const aggs: AggregateSpec[] = [];
  if (mode > 0) {
    const pool: AggregateSpec[] = [
      { fn: 'sum', column: 'importe' },
      { fn: 'count', column: '*' },
      { fn: 'count', column: 'importe' },
      { fn: 'avg', column: 'importe' },
      { fn: 'min', column: 'importe' },
      { fn: 'max', column: 'importe' },
      { fn: 'min', column: 'fecha' },
      { fn: 'max', column: 'cliente' },
    ];
    const n = rng.int(1, 3);
    for (const a of rng.shuffle(pool).slice(0, n)) aggs.push(a);
  }
  const groupBy = mode === 0 ? [] : rng.shuffle(groupable).slice(0, rng.int(0, 2));
  const select = mode === 0 ? rng.shuffle(['txn', 'cliente', 'importe', 'mes', ...(wantCity ? ['ciudad'] : [])]).slice(0, rng.int(1, 3)) : groupBy.slice();
  const usesCity = [...select, ...groupBy].includes('ciudad');
  const q: Query = {
    table: 't',
    select,
    filters,
    groupBy,
    aggregates: aggs,
    ...(usesCity || (wantCity && rng.random() < 0.5) ? { join: { dim: 'dim_cliente' as const, on: 'cliente' as const } } : {}),
    ...(groupBy.length > 0 && rng.random() < 0.4 ? { orderBy: [{ column: groupBy[0], direction: rng.pick(['asc', 'desc'] as const) }] } : {}),
  };
  return q;
}

function randomOpts(rng: Rng): Optimizations {
  return { partitionPruning: rng.random() < 0.6, projectionPruning: rng.random() < 0.6, dataSkipping: rng.random() < 0.6, predicatePushdown: rng.random() < 0.6, statsPolicy: 'safe' };
}

describe('fuzz motor vs. oráculo (semilla fija)', () => {
  const DATASETS = 14;
  const PER = 45; // 14 × 45 = 630 consultas, cada una en 3 perfiles × (aleatorias, todo activo, nada activo)

  it(`≥ 500 consultas válidas sin divergencias; plan = trace; resultado idéntico con optimizaciones on/off`, () => {
    let queries = 0;
    let runs = 0;
    let bytesNotWorse = 0;
    for (let d = 0; d < DATASETS; d++) {
      const data = buildDataset(20261209 + d * 7919);
      const rng = createRng(777 + d);
      for (let i = 0; i < PER; i++) {
        const q = genQuery(rng);
        queries++;
        for (const profile of ['lake', 'lakehouse', 'warehouse'] as const) {
          const src = profile === 'lake' ? data.fullOracle : data.oracle;
          const ctx = data.ctxs[profile];
          const rOn = runQuery(q, ctx, { optimizations: OPTIMIZATIONS_ALL });
          const rOff = runQuery(q, ctx, { optimizations: OPTIMIZATIONS_NONE });
          const rRnd = runQuery(q, ctx, { optimizations: randomOpts(rng) });
          for (const r of [rOn, rOff, rRnd]) {
            const v = compareWithOracle(q, src, r, profile);
            if (v.kind !== 'equivalent') throw new Error(`divergencia en ${profile} seed ${d} #${i}: ${JSON.stringify(v)} consulta ${JSON.stringify(q)}`);
            if (r.status !== 'ok' || !planMatchesTrace(r.plan, r)) throw new Error('I22: plan y traza no coinciden');
            runs++;
          }
          if (rOn.status === 'ok' && rOff.status === 'ok') {
            if (JSON.stringify(rOn.rows) !== JSON.stringify(rOff.rows)) throw new Error('I2: las optimizaciones alteran el resultado'); // mismas filas y mismo orden
            if (rOn.trace.totals.bytesSimulated <= rOff.trace.totals.bytesSimulated) bytesNotWorse++;
            if (rOn.trace.totals.rowsReturned !== rOff.trace.totals.rowsReturned) throw new Error('rowsReturned difiere');
          }
        }
      }
    }
    expect(queries).toBeGreaterThanOrEqual(500);
    expect(runs).toBe(queries * 9);
    expect(bytesNotWorse).toBe(queries * 3); // las optimizaciones nunca leen más bytes simulados
  }, 120_000);

  it('los conjuntos de datos aleatorios son reproducibles con la misma semilla (I20)', () => {
    const a = buildDataset(42);
    const b = buildDataset(42);
    expect(JSON.stringify(a.rows)).toBe(JSON.stringify(b.rows));
    expect(a.deletedTxns).toEqual(b.deletedTxns);
    const q = genQuery(createRng(5));
    expect(JSON.stringify(runQuery(q, a.ctxs.lakehouse))).toBe(JSON.stringify(runQuery(q, b.ctxs.lakehouse)));
    expect(JSON.stringify(genQuery(createRng(5)))).toBe(JSON.stringify(genQuery(createRng(5))));
    expect(JSON.stringify(buildDataset(43).rows)).not.toBe(JSON.stringify(a.rows));
  });

  it('mutación: sin la comprobación de statsFileVersion el fuzz detecta divergencias con estadísticas desactualizadas', () => {
    let divergences = 0;
    let stale = 0;
    for (let d = 0; d < DATASETS; d++) {
      const data = buildDataset(20261209 + d * 7919);
      if (!data.hasStale) continue;
      stale++;
      const rng = createRng(777 + d);
      for (let i = 0; i < PER; i++) {
        const q = genQuery(rng);
        for (const profile of ['lakehouse', 'warehouse'] as const) {
          const ctx = { ...data.ctxs[profile], hooks: { skipStatsVersionCheck: true } };
          const r = runQuery(q, ctx, { optimizations: OPTIMIZATIONS_ALL });
          if (compareWithOracle(q, data.oracle, r, profile).kind === 'divergent') divergences++;
        }
      }
    }
    expect(stale).toBeGreaterThan(0);
    expect(divergences).toBeGreaterThan(0);
  }, 120_000);
});

export type { Scalar };
