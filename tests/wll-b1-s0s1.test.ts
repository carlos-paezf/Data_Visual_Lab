/** S0 (reglas, totales, por ciudad), S1 con el oráculo, numérico (I16), catálogo (D.7) y evidencia de rechazo (I14). */
import { describe, expect, it } from 'vitest';
import type { DeleteFileRef, FileRef, Row } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import { EMPTY_CATALOG, inspectCatalog, registerFromStore } from '../src/simulations/warehouse-lake-lakehouse/domain/catalog';
import { aggregateValues, formatRatio, reduceRatio } from '../src/simulations/warehouse-lake-lakehouse/domain/numeric';
import { runQuery } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import type { ExecContext } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import { compareWithOracle, oracleEvaluate, oracleS0Summary } from '../src/simulations/warehouse-lake-lakehouse/domain/reference';
import type { HistoryEntry, OracleSource } from '../src/simulations/warehouse-lake-lakehouse/domain/reference';
import { applyRules, parseBrutoDate } from '../src/simulations/warehouse-lake-lakehouse/domain/rules';
import {
  FACT_SCHEMA,
  Q_BY_CITY,
  Q_TOTAL,
  S0_INITIAL_ROWS,
  S0_MASTER,
  S0_RECORDS,
  S1_CHANGES,
  S2_PARTITION_SPEC,
  S2_ROWS,
  S2_SCHEMA,
  S2_TABLE,
  s2Files,
} from '../src/simulations/warehouse-lake-lakehouse/domain/scenario';
import { deleteObject, storeFrom } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/objectStore';
import type { Query, RawRecord } from '../src/simulations/warehouse-lake-lakehouse/domain/types';
import { fakeReader, io, okRows, snapshotOf, totalsOf } from './wll-helpers';

const S0_ORACLE: OracleSource = { kind: 'raw', records: S0_RECORDS, master: S0_MASTER };

/** Construye S0 en un perfil: las filas válidas (del motor de reglas) se escriben como un archivo del formato dado. */
function s0Ctx(profile: 'lake' | 'lakehouse' | 'warehouse'): ExecContext {
  const out = applyRules(S0_RECORDS, S0_MASTER);
  const rows = out.valid.map((v) => v.row);
  const format = profile === 'lake' ? 'csv' : profile === 'warehouse' ? 'segment' : 'parquet';
  const file = io.build({ path: `${profile}/fact_ventas/part-1.${format}`, format, schema: FACT_SCHEMA, rows, partitionSpec: [], rowsPerGroup: 2, fileVersion: 1, writtenAt: 1 });
  const store = storeFrom([file]);
  const dimensions = { dim_cliente: S0_MASTER };
  if (profile === 'lake') return { profile, store, dimensions, lake: { kind: 'listing', location: `${profile}/fact_ventas/`, schema: FACT_SCHEMA, partitionSpec: [] } };
  const ref: FileRef = { path: file.path, fileVersion: 1, addedInVersion: 1, partition: null, rowCount: file.rowCount, sizeBytes: file.sizeBytes, stats: null, statsFileVersion: null };
  return { profile, store, dimensions, reader: fakeReader([snapshotOf({ tableId: 'fact_ventas', schema: FACT_SCHEMA, files: [ref] })]) };
}

describe('S0 · reglas R-FEC, R-IMP, R-CLI, R-DUP (D.1) con evidencia (I14)', () => {
  const out = applyRules(S0_RECORDS, S0_MASTER);
  it('4 válidas, 3 rechazadas con su regla, 1 duplicado', () => {
    expect(out.total).toBe(8);
    expect(out.valid.map((v) => v.recordId)).toEqual(['R01', 'R02', 'R04', 'R08']);
    expect(out.valid.map((v) => v.row.txn)).toEqual(['T001', 'T002', 'T003', 'T007']);
    expect(out.rejected.map((r) => [r.recordId, r.rule])).toEqual([['R05', 'R-IMP'], ['R06', 'R-FEC'], ['R07', 'R-CLI']]);
    expect(out.duplicates.map((r) => [r.recordId, r.rule, r.txn])).toEqual([['R03', 'R-DUP', 'T002']]);
    expect(out.duplicates[0].reason).toContain('R02');
  });
  it('I14: cada rechazo conserva campo, valor y motivo', () => {
    for (const r of out.rejected) {
      expect(r.field.length).toBeGreaterThan(0);
      expect(r.reason.length).toBeGreaterThan(0);
    }
    expect(out.rejected[0]).toMatchObject({ field: 'importe', value: -5000 });
    expect(out.rejected[1]).toMatchObject({ field: 'fecha', value: '31/11/2026' });
    expect(out.rejected[1].reason).toContain('31');
    expect(out.rejected[2]).toMatchObject({ field: 'cliente', value: 'C99' });
  });
  it('orden de evaluación: R-FEC primero; varias fallas quedan registradas; R-DUP solo entre válidos', () => {
    const recs: RawRecord[] = [
      { id: 'X1', txn: 'A', cliente: 'C99', importe: -1, fecha: '32/01/2026' },
      { id: 'X2', txn: 'B', cliente: 'C01', importe: 1, fecha: '01/01/2026' },
      { id: 'X3', txn: 'B', cliente: 'C01', importe: 1.5, fecha: '01/01/2026' }, // inválido (R-IMP): no cuenta como duplicado
      { id: 'X4', txn: 'B', cliente: 'C02', importe: 2, fecha: '29/02/2024' }, // duplicado de X2
      { id: 'X5', txn: 'C', cliente: 'C01', importe: 3, fecha: '29/02/2025' }, // 2025 no es bisiesto
      { id: 'X6', txn: 'D', cliente: 'C01', importe: Number.NaN, fecha: '1/1/2026' },
    ];
    const o = applyRules(recs, S0_MASTER);
    expect(o.rejected[0]).toMatchObject({ recordId: 'X1', rule: 'R-FEC', failedRules: ['R-FEC', 'R-IMP', 'R-CLI'] });
    expect(o.rejected.map((r) => r.recordId)).toEqual(['X1', 'X3', 'X5', 'X6']);
    expect(o.duplicates.map((r) => r.recordId)).toEqual(['X4']);
    expect(parseBrutoDate('29/02/2024').ok).toBe(true);
    expect(parseBrutoDate(42).ok).toBe(false);
    expect(() => applyRules([{ id: 'Z', txn: 1 as never, cliente: null as never, importe: 'x', fecha: null as never }], S0_MASTER)).not.toThrow();
  });
  it('el oráculo, con sus propias reglas, coincide con el motor de reglas (contraste de implementaciones)', () => {
    const o = oracleS0Summary(S0_RECORDS, S0_MASTER);
    expect(o.validIds).toEqual(out.valid.map((v) => v.recordId));
    expect(o.rejected).toEqual(out.rejected.map((r) => ({ id: r.recordId, rule: r.rule })));
    expect(o.duplicateIds).toEqual(out.duplicates.map((r) => r.recordId));
  });
  it('determinismo y congelación', () => {
    expect(JSON.stringify(applyRules(S0_RECORDS, S0_MASTER))).toBe(JSON.stringify(out));
    expect(Object.isFrozen(out)).toBe(true);
    expect(Object.isFrozen(S0_RECORDS[0])).toBe(true);
  });
});

describe('S0 · consultas en los tres perfiles (I21) y contra el oráculo', () => {
  for (const profile of ['lake', 'lakehouse', 'warehouse'] as const) {
    it(`${profile}: total 280000, promedio 70000 exacto, por ciudad`, () => {
      const ctx = s0Ctx(profile);
      expect(okRows(runQuery(Q_TOTAL, ctx))).toEqual([{ 'sum(importe)': 280000 }]);
      const avg: Query = { ...Q_TOTAL, aggregates: [{ fn: 'avg', column: 'importe' }, { fn: 'count', column: '*' }] };
      const ra = runQuery(avg, ctx);
      expect(okRows(ra)).toEqual([{ 'avg(importe)': { num: 70000, den: 1 }, 'count(*)': 4 }]);
      expect(formatRatio({ num: 70000, den: 1 }, 0)).toBe('70000');
      const byCity = runQuery(Q_BY_CITY, ctx);
      expect(okRows(byCity)).toEqual([
        { ciudad: 'Bogotá', 'sum(importe)': 175000 },
        { ciudad: 'Cali', 'sum(importe)': 55000 },
        { ciudad: 'Medellín', 'sum(importe)': 50000 },
      ]);
      for (const q of [Q_TOTAL, avg, Q_BY_CITY]) expect(compareWithOracle(q, S0_ORACLE, runQuery(q, ctx), profile).kind).toBe('equivalent');
      // BigInt independiente (I16)
      const big = S0_INITIAL_ROWS.reduce((a, r) => a + BigInt(r.importe as number), 0n);
      expect(big).toBe(280000n);
      expect(BigInt(okRows(runQuery(Q_TOTAL, ctx))[0]['sum(importe)'] as number)).toBe(big);
    });
  }
  it('el oráculo evalúa S0 por sí solo: 280000, 70000 y ciudades', () => {
    const r = oracleEvaluate(Q_BY_CITY, S0_ORACLE);
    expect(r.status === 'ok' && r.rows.map((x) => [x.ciudad, x['sum(importe)']])).toEqual([['Bogotá', 175000], ['Cali', 55000], ['Medellín', 50000]]);
    expect(oracleEvaluate({ ...Q_TOTAL, aggregates: [{ fn: 'avg', column: 'importe' }] }, S0_ORACLE)).toMatchObject({ rows: [{ 'avg(importe)': { num: 70000, den: 1 } }] });
  });
});

describe('S1 · evolución con el oráculo (D.2)', () => {
  const entries: HistoryEntry[] = S1_CHANGES.map((changes) => ({ kind: 'data', changes }));
  const hist = (extra: HistoryEntry[] = []): OracleSource => ({ kind: 'history', history: { schema: FACT_SCHEMA, initial: S0_INITIAL_ROWS, entries: [...entries, ...extra] }, dimensions: S0_MASTER });
  const sums = (version: number | 'current', src = hist()) => {
    const r = oracleEvaluate({ ...Q_TOTAL, version }, src);
    if (r.status !== 'ok') throw new Error(r.reason);
    return r.rows[0]['sum(importe)'];
  };
  it('totales por versión: 280000, 300000, 315000, 240000, 290000', () => {
    expect([1, 2, 3, 4, 5].map((v) => sums(v))).toEqual([280000, 300000, 315000, 240000, 290000]);
    expect(sums('current')).toBe(290000);
    const rows = (v: number) => {
      const r = oracleEvaluate({ ...Q_TOTAL, aggregates: [{ fn: 'count', column: '*' }], version: v }, hist());
      return r.status === 'ok' ? r.rows[0]['count(*)'] : null;
    };
    expect([1, 2, 3, 4, 5].map(rows)).toEqual([4, 5, 5, 4, 5]);
  });
  it('estado final por ciudad: Bogotá 130000, Medellín 105000, Cali 55000', () => {
    const r = oracleEvaluate(Q_BY_CITY, hist());
    expect(r.status === 'ok' && r.rows.map((x) => [x.ciudad, x['sum(importe)']])).toEqual([['Bogotá', 130000], ['Cali', 55000], ['Medellín', 105000]]);
  });
  it('versión inexistente → not-evaluable; restore, noop y evolución de esquema', () => {
    expect(oracleEvaluate({ ...Q_TOTAL, version: 6 }, hist()).status).toBe('not-evaluable');
    expect(sums('current', hist([{ kind: 'noop' }]))).toBe(290000);
    expect(sums('current', hist([{ kind: 'restore', toVersion: 3 }]))).toBe(315000);
    expect(sums(6, hist([{ kind: 'restore', toVersion: 3 }]))).toBe(315000);
    expect(sums(5, hist([{ kind: 'restore', toVersion: 3 }]))).toBe(290000); // el historial no se borra
    const evo = hist([
      { kind: 'schema', change: { op: 'rename', id: 3, name: 'monto' } },
      { kind: 'schema', change: { op: 'add', field: { id: 9, name: 'canal', type: 'string', required: false } } },
    ]);
    const q: Query = { table: 'fact_ventas', select: [], filters: [], groupBy: ['canal'], aggregates: [{ fn: 'sum', column: 'monto' }, { fn: 'count', column: 'canal' }] };
    const r = oracleEvaluate(q, evo);
    expect(r.status === 'ok' && r.rows).toEqual([{ canal: null, 'sum(monto)': 290000, 'count(canal)': 0 }]);
    expect(oracleEvaluate({ ...q, aggregates: [{ fn: 'sum', column: 'importe' }] }, evo).status).toBe('not-evaluable'); // el nombre viejo ya no existe
    expect(oracleEvaluate({ ...Q_TOTAL, version: 5 }, evo).status).toBe('ok'); // en V5 sí se llama importe
  });

  it('I7/I21: cadena de snapshots a mano (apend + borrados equality) = oráculo en cada versión; actual = 290000', () => {
    const mk = (path: string, rows: Row[], v: number) => io.build({ path, format: 'parquet', schema: FACT_SCHEMA, rows, partitionSpec: [], rowsPerGroup: 2, fileVersion: 1, writtenAt: v });
    const A = mk('lh/A', [...S0_INITIAL_ROWS], 1);
    const B = mk('lh/B', [{ txn: 'T008', cliente: 'C01', importe: 20000, fecha: '2026-12-04' }], 2);
    const C = mk('lh/C', [{ txn: 'T002', cliente: 'C02', importe: 65000, fecha: '2026-12-01' }], 3);
    const D = mk('lh/D', [{ txn: 'T001', cliente: 'C01', importe: 110000, fecha: '2026-12-01' }, { txn: 'T009', cliente: 'C02', importe: 40000, fecha: '2026-12-05' }], 5);
    const ref = (f: typeof A, added: number): FileRef => ({ path: f.path, fileVersion: 1, addedInVersion: added, partition: null, rowCount: f.rowCount, sizeBytes: f.sizeBytes, stats: null, statsFileVersion: null });
    const eq = (path: string, key: string, before: number): DeleteFileRef => ({ kind: 'equality', path, keyFieldIds: [1], keys: [[key]], appliesBeforeVersion: before, sizeBytes: 16 });
    const snaps = [
      snapshotOf({ tableId: 'fact_ventas', schema: FACT_SCHEMA, versionId: 1, files: [ref(A, 1)] }),
      snapshotOf({ tableId: 'fact_ventas', schema: FACT_SCHEMA, versionId: 2, parentId: 1, operation: 'append', files: [ref(A, 1), ref(B, 2)] }),
      snapshotOf({ tableId: 'fact_ventas', schema: FACT_SCHEMA, versionId: 3, parentId: 2, operation: 'update', files: [ref(A, 1), ref(B, 2), ref(C, 3)], deleteFiles: [eq('d3', 'T002', 3)] }),
      snapshotOf({ tableId: 'fact_ventas', schema: FACT_SCHEMA, versionId: 4, parentId: 3, operation: 'delete', files: [ref(A, 1), ref(B, 2), ref(C, 3)], deleteFiles: [eq('d3', 'T002', 3), eq('d4', 'T003', 4)] }),
      snapshotOf({ tableId: 'fact_ventas', schema: FACT_SCHEMA, versionId: 5, parentId: 4, operation: 'merge', files: [ref(A, 1), ref(B, 2), ref(C, 3), ref(D, 5)], deleteFiles: [eq('d3', 'T002', 3), eq('d4', 'T003', 4), eq('d5', 'T001', 5)] }),
    ];
    const ctx: ExecContext = { profile: 'lakehouse', store: storeFrom([A, B, C, D]), reader: fakeReader(snaps), dimensions: { dim_cliente: S0_MASTER } };
    const expectedTotals = [280000, 300000, 315000, 240000, 290000];
    for (let v = 1; v <= 5; v++) {
      for (const q of [Q_TOTAL, Q_BY_CITY]) {
        const r = runQuery({ ...q, version: v }, ctx);
        expect(compareWithOracle({ ...q, version: v }, hist(), r, 'lakehouse').kind).toBe('equivalent');
      }
      expect(okRows(runQuery({ ...Q_TOTAL, version: v }, ctx))[0]['sum(importe)']).toBe(expectedTotals[v - 1]);
    }
    expect(okRows(runQuery(Q_TOTAL, ctx))[0]['sum(importe)']).toBe(290000);
    expect(totalsOf(runQuery({ ...Q_TOTAL, version: 5 }, ctx)).deleteFilesRead).toBe(3);
  });
});

describe('I16 · numérico exacto', () => {
  it('suma comprobada: nunca devuelve un valor inexacto ni 0; avg racional reducido; den 0 → null con motivo', () => {
    expect(aggregateValues('sum', [Number.MAX_SAFE_INTEGER, 1])).toEqual({ value: null, reason: expect.stringContaining('entero seguro') });
    expect(aggregateValues('sum', [])).toMatchObject({ value: null });
    expect(aggregateValues('avg', [1, 2])).toEqual({ value: { num: 3, den: 2 }, reason: null });
    expect(aggregateValues('avg', [2, 4, 6, 8])).toEqual({ value: { num: 5, den: 1 }, reason: null });
    expect(aggregateValues('avg', [-1, -2])).toEqual({ value: { num: -3, den: 2 }, reason: null });
    expect(aggregateValues('avg', [null, null]).value).toBeNull();
    expect(aggregateValues('count', [null, 1], true).value).toBe(2);
    expect(aggregateValues('count', [null, 1]).value).toBe(1);
    expect(aggregateValues('sum', ['a' as never]).value).toBeNull();
    expect(reduceRatio(1, 0)).toBeNull();
    expect(formatRatio({ num: 3, den: 2 })).toBe('1.50');
    expect(formatRatio({ num: -1, den: 3 }, 3)).toBe('-0.333');
    expect(formatRatio({ num: 2, den: 3 }, 0)).toBe('1');
  });
  it('importes grandes (10^11 × 20 000 filas) coinciden con una suma BigInt de la propia prueba', () => {
    const rows: Row[] = Array.from({ length: 5000 }, (_, i) => ({ txn: `L${i}`, ciudad: 'Cali', importe: 100_000_000_000 - (i % 7), fecha: '2026-12-01', mes: '2026-12' }));
    const files = [io.build({ path: 'x/mes=2026-12/f.parquet', format: 'parquet', schema: S2_SCHEMA, rows, partitionSpec: ['mes'], rowsPerGroup: 500, fileVersion: 1, writtenAt: 1 })];
    const ctx: ExecContext = { profile: 'lake', store: storeFrom(files), lake: { kind: 'listing', location: 'x/', schema: S2_SCHEMA, partitionSpec: ['mes'] } };
    const q: Query = { table: 't', select: [], filters: [], groupBy: [], aggregates: [{ fn: 'sum', column: 'importe' }, { fn: 'avg', column: 'importe' }] };
    const r = runQuery(q, ctx);
    const big = rows.reduce((a, x) => a + BigInt(x.importe as number), 0n);
    const got = okRows(r)[0];
    expect(BigInt(got['sum(importe)'] as number)).toBe(big);
    const o = oracleEvaluate(q, { kind: 'history', history: { schema: S2_SCHEMA, initial: rows, entries: [] } });
    expect(o.status === 'ok' && BigInt(o.rows[0]['sum(importe)'] as number)).toBe(big);
    const avg = got['avg(importe)'] as { num: number; den: number };
    expect(BigInt(avg.num) * 5000n).toBe(big * BigInt(avg.den)); // exacto: num/den = big/5000
    expect(compareWithOracle(q, { kind: 'history', history: { schema: S2_SCHEMA, initial: rows, entries: [] } }, r, 'lake').kind).toBe('equivalent');
  });
  it('un total no representable es null con motivo en el resultado, no un número aproximado', () => {
    const rows: Row[] = [1, 2].map((i) => ({ txn: `L${i}`, ciudad: 'Cali', importe: Number.MAX_SAFE_INTEGER, fecha: '2026-12-01', mes: '2026-12' }));
    const f = io.build({ path: 'y/mes=2026-12/f.parquet', format: 'parquet', schema: S2_SCHEMA, rows, partitionSpec: ['mes'], rowsPerGroup: 2, fileVersion: 1, writtenAt: 1 });
    const q: Query = { table: 't', select: [], filters: [], groupBy: [], aggregates: [{ fn: 'sum', column: 'importe' }] };
    const r = runQuery(q, { profile: 'lake', store: storeFrom([f]), lake: { kind: 'listing', location: 'y/', schema: S2_SCHEMA, partitionSpec: ['mes'] } });
    expect(okRows(r)).toEqual([{ 'sum(importe)': null }]);
    expect(r.status === 'ok' && r.nullReasons[0].reason).toContain('entero seguro');
  });
});

describe('Catálogo (D.7, A12): estados demostrables', () => {
  const lake = () => storeFrom(s2Files(io));
  const spec = { tableId: S2_TABLE, location: 'lake/ventas_lectura/', schema: S2_SCHEMA, partitionSpec: S2_PARTITION_SPEC };
  it('sin metadatos suficientes y catalogada', () => {
    expect(inspectCatalog({ catalog: EMPTY_CATALOG, tableId: S2_TABLE, store: lake() })[0].kind).toBe('insufficient-metadata');
    const noSchema = registerFromStore(EMPTY_CATALOG, lake(), { ...spec, schema: null }, 1);
    expect(inspectCatalog({ catalog: noSchema, tableId: S2_TABLE, store: lake() })[0].kind).toBe('insufficient-metadata');
    const cat = registerFromStore(EMPTY_CATALOG, lake(), spec, 1);
    expect(inspectCatalog({ catalog: cat, tableId: S2_TABLE, store: lake() }).map((f) => f.kind)).toEqual(['cataloged']);
    expect(cat.entries[0].registeredPartitions).toEqual(['mes=2026-11', 'mes=2026-12']);
  });
  it('archivo fuera del mecanismo de publicación: visible al listar, invisible por catálogo (divergencia con el oráculo)', () => {
    const base = lake();
    const cat = registerFromStore(EMPTY_CATALOG, base, spec, 1);
    const extra = io.build({ path: 'lake/ventas_lectura/mes=2026-12/F7.parquet', format: 'parquet', schema: S2_SCHEMA, rows: [{ txn: 'L25', ciudad: 'Cali', importe: 300000, fecha: '2026-12-02', mes: '2026-12' }], partitionSpec: ['mes'], rowsPerGroup: 2, fileVersion: 1, writtenAt: 9 });
    const store = storeFrom([...s2Files(io), extra]);
    const f = inspectCatalog({ catalog: cat, tableId: S2_TABLE, store });
    expect(f.map((x) => x.kind)).toEqual(['file-outside-publication']);
    expect(f[0].paths).toEqual([extra.path]);
    const q = { table: S2_TABLE, select: [], filters: [{ column: 'mes', op: '=' as const, value: '2026-12' }], groupBy: [], aggregates: [{ fn: 'sum' as const, column: 'importe' }] };
    const byList = runQuery(q, { profile: 'lake', store, lake: { kind: 'listing', location: 'lake/ventas_lectura/', schema: S2_SCHEMA, partitionSpec: ['mes'] } });
    const byCatalog = runQuery(q, { profile: 'lake', store, lake: { kind: 'catalog', catalog: cat, tableId: S2_TABLE } });
    const hist = (rows: Row[]): OracleSource => ({ kind: 'history', history: { schema: S2_SCHEMA, initial: rows, entries: [] } });
    expect(okRows(byList)[0]['sum(importe)']).toBe(okRows(byCatalog)[0]['sum(importe)'] as number + 300000);
    expect(compareWithOracle(q, hist([...S2_ROWS, { txn: 'L25', ciudad: 'Cali', importe: 300000, fecha: '2026-12-02', mes: '2026-12' }]), byList, 'lake').kind).toBe('equivalent');
    expect(compareWithOracle(q, hist([...S2_ROWS, { txn: 'L25', ciudad: 'Cali', importe: 300000, fecha: '2026-12-02', mes: '2026-12' }]), byCatalog, 'lake').kind).toBe('divergent');
  });
  it('catálogo desactualizado (partición nueva sin registrar) y versión rezagada', () => {
    const cat = registerFromStore(EMPTY_CATALOG, lake(), { ...spec, registeredVersion: 1 }, 1);
    const jan = io.build({ path: 'lake/ventas_lectura/mes=2027-01/F7.parquet', format: 'parquet', schema: S2_SCHEMA, rows: [{ txn: 'L25', ciudad: 'Cali', importe: 1, fecha: '2027-01-02', mes: '2027-01' }], partitionSpec: ['mes'], rowsPerGroup: 2, fileVersion: 1, writtenAt: 9 });
    const f = inspectCatalog({ catalog: cat, tableId: S2_TABLE, store: storeFrom([...s2Files(io), jan]), currentVersion: 1 });
    expect(f.map((x) => x.kind)).toEqual(['file-outside-publication', 'stale-catalog']);
    expect(f[1].paths).toEqual(['mes=2027-01']);
    const lag = inspectCatalog({ catalog: cat, tableId: S2_TABLE, store: lake(), currentVersion: 3 });
    expect(lag.map((x) => x.kind)).toEqual(['stale-catalog']);
    expect(lag[0].detail).toContain('3');
  });
  it('archivo existente pero no visible en el snapshot; referencia a archivo inexistente', () => {
    const files = s2Files(io);
    const store = storeFrom(files);
    const cat = registerFromStore(EMPTY_CATALOG, store, spec, 1);
    const snapPaths = files.slice(0, 5).map((f) => f.path);
    const hidden = inspectCatalog({ catalog: cat, tableId: S2_TABLE, store, snapshotPaths: snapPaths, otherVersionPaths: [files[5].path] });
    expect(hidden.map((x) => x.kind)).toEqual(['existing-not-in-snapshot']);
    expect(hidden[0].paths).toEqual([files[5].path]);
    const dangling = inspectCatalog({ catalog: cat, tableId: S2_TABLE, store: deleteObject(store, files[2].path).store });
    expect(dangling.map((x) => x.kind)).toContain('dangling-reference');
    expect(dangling.find((x) => x.kind === 'dangling-reference')!.paths).toEqual([files[2].path]);
  });
  it('sin metadatos de tabla el motor por catálogo informa «no disponible», no cero', () => {
    const cat = registerFromStore(EMPTY_CATALOG, lake(), { ...spec, schema: null }, 1);
    const r = runQuery({ table: S2_TABLE, select: [], filters: [], groupBy: [], aggregates: [{ fn: 'count', column: '*' }] }, { profile: 'lake', store: lake(), lake: { kind: 'catalog', catalog: cat, tableId: S2_TABLE } });
    expect(r.status === 'unavailable' && r.reason).toBe('no-table-metadata');
  });
});
