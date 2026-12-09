/** Hito B1-α: FileIO, ObjectStore y S2 (cifras de D.3), más particionamiento (I3). */
import { describe, expect, it } from 'vitest';
import { isDataFile } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import type { DataFile, Row, Schema } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import { S2_ROWS, S2_SCHEMA, s2Files, s2Manifest } from '../src/simulations/warehouse-lake-lakehouse/domain/scenario';
import { FOOTER_BYTES, createFileIO, markCorrupt, readFile } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/formats';
import { createStore, deleteObject, getObject, listObjects, putObject, storeFrom, tickStore } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/objectStore';
import { buildPartitionedFiles, partitionFromPath, partitionMetrics, partitionRows } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/partitioning';
import { io } from './wll-helpers';

describe('B1-α · S2 y tamaños simulados (D.3)', () => {
  it('24 filas, txn L01..L24 y fecha dentro del mes de la partición', () => {
    expect(S2_ROWS).toHaveLength(24);
    expect(S2_ROWS.map((r) => r.txn)).toEqual(Array.from({ length: 24 }, (_, i) => `L${String(i + 1).padStart(2, '0')}`));
    for (const r of S2_ROWS) expect(String(r.fecha).startsWith(String(r.mes))).toBe(true);
    // determinismo
    expect(s2Files(io).map((f) => f.path)).toEqual(s2Files(io).map((f) => f.path));
  });

  it('6 archivos Parquet de 2 grupos de 2 filas; pie 32 B y 26 B por fila: 816 = 6·32 + 24·26', () => {
    const files = s2Files(io, { format: 'parquet' });
    expect(files).toHaveLength(6);
    for (const f of files) {
      expect(f.groups).toHaveLength(2);
      expect(f.groups.every((g) => g.rowCount === 2)).toBe(true);
      expect(f.rowCount).toBe(4);
      expect(f.sizeBytes).toBe(FOOTER_BYTES + 4 * 26);
      expect(f.fileSchema.map((c) => c.name)).toEqual(['txn', 'ciudad', 'importe', 'fecha']); // mes NO está en el archivo
      expect(f.fileSchema.map((c) => c.fieldId)).toEqual([1, 2, 3, 4]);
    }
    expect(files.reduce((a, f) => a + f.sizeBytes, 0)).toBe(816);
    expect(files[0].partition).toEqual({ mes: '2026-11' });
    expect(files[5].partition).toEqual({ mes: '2026-12' });
    expect(files[0].path).toBe('lake/ventas_lectura/mes=2026-11/F1.parquet');
  });

  it('estadísticas min/max por grupo de la tabla D.3', () => {
    const files = s2Files(io);
    const imp = (f: number, g: number) => files[f].groups[g].stats![3];
    expect([imp(0, 0).min, imp(0, 0).max]).toEqual([40000, 300000]);
    expect([imp(3, 0).min, imp(3, 0).max]).toEqual([30000, 120000]);
    expect([imp(4, 0).min, imp(4, 0).max]).toEqual([10000, 60000]);
    expect([imp(4, 1).min, imp(4, 1).max]).toEqual([15000, 90000]);
    expect([imp(5, 0).min, imp(5, 0).max]).toEqual([150000, 200000]);
    expect([imp(5, 1).min, imp(5, 1).max]).toEqual([5000, 99999]);
    expect(imp(5, 1).nullCount).toBe(0);
  });

  it('CSV: sin tipos, sin estadísticas, sin pie; un solo grupo; JSON autodescrito sin ids', () => {
    const csv = s2Files(io, { format: 'csv' })[0];
    expect(csv.fileSchema.every((c) => c.type === 'text' && c.fieldId === null)).toBe(true);
    expect(csv.groups).toHaveLength(1);
    expect(csv.groups[0].stats).toBeNull();
    expect(csv.sizeBytes).toBe(4 * 26);
    const json = s2Files(io, { format: 'json' })[0];
    expect(json.fileSchema.map((c) => c.type)).toEqual(['string', 'string', 'long', 'date']);
    expect(json.fileSchema.every((c) => c.fieldId === null)).toBe(true);
    const avro = s2Files(io, { format: 'avro' })[0];
    expect(avro.groups).toHaveLength(2);
    expect(avro.groups.every((g) => g.stats === null)).toBe(true);
    expect(avro.sizeBytes).toBe(32 + 4 * 26);
    const seg = s2Files(io, { format: 'segment' })[0];
    expect(seg.groups[0].stats).not.toBeNull();
  });

  it('variantes de estadísticas: ausentes, incompletas y S2-stale (versiones 1 / 2)', () => {
    const absent = s2Files(io, { variant: 'absent' });
    expect(absent.every((f) => f.groups.every((g) => g.stats === null))).toBe(true);
    expect(s2Manifest(absent, 'absent').every((r) => r.stats === null && r.statsFileVersion === null)).toBe(true);
    const inc = s2Files(io, { variant: 'incomplete' });
    expect(inc[5].groups.every((g) => g.stats === null)).toBe(true);
    expect(inc[3].groups.every((g) => g.stats !== null)).toBe(true);
    const incM = s2Manifest(inc, 'incomplete');
    expect(incM[5].stats).toBeNull();
    expect(incM[3].stats).not.toBeNull();
    const stale = s2Files(io, { variant: 'stale' });
    const m = s2Manifest(stale, 'stale');
    expect(m[3].fileVersion).toBe(2);
    expect(m[3].statsFileVersion).toBe(1);
    expect(m[3].stats![3].max).toBe(90000); // las estadísticas de metadatos quedaron atrás
    expect(stale[3].groups[0].stats![3].max).toBe(120000); // el pie nuevo es correcto
    expect(m[0].statsFileVersion).toBe(m[0].fileVersion);
  });

  it('read() por fieldId, partición desde la ruta y defaults; CSV por nombre; corrupto → vacío', () => {
    const f = s2Files(io)[3];
    const schemaRenamed: Schema = {
      id: 2,
      keyIds: [1],
      fields: [
        { id: 1, name: 'id_txn', type: 'string', required: true },
        { id: 3, name: 'monto', type: 'long', required: true },
        { id: 5, name: 'mes', type: 'string', required: true },
        { id: 9, name: 'canal', type: 'string', required: false, defaultValue: 'web' },
      ],
    };
    const rows = io.read(f, schemaRenamed);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toEqual({ id_txn: 'L13', monto: 120000, mes: '2026-12', canal: 'web' });
    const csv = s2Files(io, { format: 'csv' })[3];
    expect(io.read(csv, schemaRenamed)[0]).toEqual({ id_txn: null, monto: null, mes: '2026-12', canal: 'web' }); // renombrar por nombre rompe CSV
    expect(readFile(markCorrupt(f), S2_SCHEMA)).toEqual([]);
    expect(createFileIO().read(f, S2_SCHEMA).map((r) => r.txn)).toEqual(['L13', 'L14', 'L15', 'L16']);
  });

  it('build nunca lanza con entradas raras', () => {
    const f = io.build({ path: 'x', format: 'nope' as never, schema: S2_SCHEMA, rows: [], partitionSpec: [], rowsPerGroup: Number.NaN, fileVersion: 1, writtenAt: 1 });
    expect(f.rowCount).toBe(0);
    expect(f.partition).toBeNull();
    expect(f.groups).toHaveLength(0);
  });
});

describe('B1-α · ObjectStore inmutable con reloj lógico', () => {
  it('put/list/get/delete no mutan el valor anterior y avanzan el reloj', () => {
    const files = s2Files(io);
    const s0 = createStore();
    const r1 = putObject(s0, files[0]);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(s0.objects.size).toBe(0);
    expect(r1.store.clock).toBe(1);
    const s2 = storeFrom(files);
    expect(s2.clock).toBe(6);
    expect(listObjects(s2, 'lake/ventas_lectura/mes=2026-12/').map((o) => o.path)).toEqual(files.slice(3).map((f) => f.path));
    expect(isDataFile(getObject(s2, files[0].path)!)).toBe(true);
    const d = deleteObject(s2, files[0].path);
    expect(d.existed).toBe(true);
    expect(d.store.objects.size).toBe(5);
    expect(s2.objects.size).toBe(6);
    expect(d.store.clock).toBe(7);
    expect(tickStore(d.store).clock).toBe(8);
    expect(deleteObject(d.store, 'no/existe').existed).toBe(false);
    expect(putObject(s0, { path: '' } as never).ok).toBe(false);
  });

  it('visible al listar apenas se escribe (sin publicación): lectura intermedia con un solo archivo', () => {
    const files = s2Files(io);
    const mid = putObject(createStore(), files[3]);
    expect(mid.ok && listObjects(mid.store).length).toBe(1);
  });
});

describe('B1-α · particionamiento (I3) y métricas', () => {
  const schema: Schema = S2_SCHEMA;
  const rows: Row[] = S2_ROWS.map((r) => ({ ...r }));

  it('I3: particionar por mes/ciudad no pierde ni duplica registros', () => {
    for (const spec of [['mes'], ['ciudad'], ['mes', 'ciudad'], []]) {
      const parts = partitionRows(rows, spec);
      expect(parts.reduce((a, p) => a + p.rows.length, 0)).toBe(24);
      const txns = parts.flatMap((p) => p.rows.map((r) => r.txn)).sort();
      expect(txns).toEqual(rows.map((r) => r.txn).sort());
      for (const fmt of ['parquet', 'csv'] as const) {
        const files = buildPartitionedFiles(io, { base: 'lake/t', format: fmt, schema, rows, partitionSpec: spec, rowsPerFile: 3, rowsPerGroup: 2, fileVersion: 1, writtenAt: 1 });
        const back = files.flatMap((f: DataFile) => io.read(f, schema).map((r) => r.txn));
        expect([...back].sort()).toEqual(rows.map((r) => r.txn).sort());
      }
    }
  });

  it('métricas: archivos pequeños, particiones vacías, skew máx./mediana y explosión', () => {
    const files = buildPartitionedFiles(io, { base: 'lake/t', format: 'parquet', schema, rows, partitionSpec: ['mes'], rowsPerFile: 5, rowsPerGroup: 2, fileVersion: 1, writtenAt: 1 });
    const m = partitionMetrics(files, ['mes'], { smallFileRows: 3, maxPartitions: 100, declaredPartitions: ['mes=2026-11', 'mes=2026-12', 'mes=2027-01'] });
    expect(m.partitionCount).toBe(3);
    expect(m.emptyPartitions).toBe(1);
    expect(m.smallFiles).toBe(2); // 12 filas por mes en archivos de 5, 5 y 2
    expect(m.skew).toEqual({ num: 1, den: 1 }); // 0, 12, 12 → mediana 12, máx 12
  });

  it('skew desbalanceado y explosión por alta cardinalidad (txn como clave de partición)', () => {
    const skewed: Row[] = [...Array.from({ length: 20 }, (_, i) => ({ txn: `a${i}`, ciudad: 'Bogotá', importe: 1, fecha: '2026-12-01', mes: 'm1' })), { txn: 'b', ciudad: 'Cali', importe: 1, fecha: '2026-12-01', mes: 'm2' }, { txn: 'c', ciudad: 'Cali', importe: 1, fecha: '2026-12-01', mes: 'm3' }, { txn: 'd', ciudad: 'Cali', importe: 1, fecha: '2026-12-01', mes: 'm3' }];
    const f = buildPartitionedFiles(io, { base: 'b', format: 'parquet', schema, rows: skewed, partitionSpec: ['mes'], rowsPerFile: 100, rowsPerGroup: 2, fileVersion: 1, writtenAt: 1 });
    const m = partitionMetrics(f, ['mes'], { smallFileRows: 3, maxPartitions: 100 });
    expect(m.skew).toEqual({ num: 10, den: 1 }); // máx 20 / mediana 2
    const byTxn = buildPartitionedFiles(io, { base: 'b', format: 'parquet', schema, rows, partitionSpec: ['txn'], rowsPerFile: 100, rowsPerGroup: 2, fileVersion: 1, writtenAt: 1 });
    const e = partitionMetrics(byTxn, ['txn'], { smallFileRows: 3, maxPartitions: 100 });
    expect(e.partitionCount).toBe(24);
    expect(e.exploded).toBe(true);
    expect(e.smallFiles).toBe(24);
    expect(partitionFromPath(byTxn[0].path)).toEqual({ txn: 'L01' });
  });
});

describe('contrato v2 · archivos de borrado (role: delete) no son datos', () => {
  it('el lector Lake por listado y dataFilesOf los excluyen', async () => {
    const { runQuery } = await import('../src/simulations/warehouse-lake-lakehouse/domain/query/executor');
    const { dataFilesOf } = await import('../src/simulations/warehouse-lake-lakehouse/domain/storage/objectStore');
    const { S2_QUERY } = await import('../src/simulations/warehouse-lake-lakehouse/domain/scenario');
    const files = s2Files(io);
    const del = { ...files[3], path: 'lake/ventas_lectura/deletes/d1.parquet', role: 'delete' as const };
    const store = storeFrom([...files, del]);
    expect(dataFilesOf(store, 'lake/ventas_lectura/')).toHaveLength(6);
    const r = runQuery(S2_QUERY, { profile: 'lake', store, lake: { kind: 'listing', location: 'lake/ventas_lectura/', schema: S2_SCHEMA, partitionSpec: ['mes'] } });
    expect(r.status === 'ok' && r.trace.totals.filesCandidates).toBe(6);
  });
});
