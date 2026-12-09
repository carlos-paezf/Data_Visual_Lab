import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  cleanOrphans, commitWrite, createLakeFolder, createManagedTable, createTable, evolveSchema, expireVersions, managedDml, planLakeJob, publish,
  readTable, rollback, snapshotOf, tableReader,
} from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import type { TableWriteRequest } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import { T008, VENTAS, ins, loadS0, mk, reqOf, rowsAt, testIO, total } from './wll-b2-helpers';

const valid: TableWriteRequest = reqOf({ kind: 'append', baseVersion: 1, changes: [ins(T008)] });
const hostileReqs: Array<[string, unknown]> = [
  ['null', null], ['undefined', undefined], ['cadena', 'append'], ['número', 7], ['lista', []], ['vacío', {}],
  ['otra tabla', { ...valid, tableId: 'otra' }], ['tableId numérico', { ...valid, tableId: 5 }],
  ['writerId vacío', { ...valid, writerId: '' }], ['baseVersion NaN', { ...valid, baseVersion: Number.NaN }],
  ['baseVersion -1', { ...valid, baseVersion: -1 }], ['baseVersion 1.5', { ...valid, baseVersion: 1.5 }],
  ['baseVersion Infinity', { ...valid, baseVersion: Number.POSITIVE_INFINITY }], ['baseVersion cadena', { ...valid, baseVersion: '1' }],
  ['baseVersion enorme', { ...valid, baseVersion: 2 ** 60 }], ['baseVersion inexistente', { ...valid, baseVersion: 77 }],
  ['kind desconocido', { ...valid, kind: 'truncate' }], ['mode desconocido', { ...valid, mode: 'magia' }],
  ['policy desconocida', { ...valid, policy: 'yolo' }], ['changes no lista', { ...valid, changes: 'x' }],
  ['changes vacío', { ...valid, changes: [] }], ['cambio null', { ...valid, kind: 'update', changes: [null] }],
  ['op desconocida', { ...valid, kind: 'merge', changes: [{ op: 'upsert' }] }],
  ['fila no objeto', { ...valid, changes: [{ op: 'insert', row: 'T9' }] }], ['fila null', { ...valid, changes: [{ op: 'insert', row: null }] }],
  ['columna desconocida', { ...valid, changes: [ins({ ...T008, extra: 1 })] }],
  ['importe NaN', { ...valid, changes: [ins({ ...T008, importe: Number.NaN })] }],
  ['importe Infinity', { ...valid, changes: [ins({ ...T008, importe: Number.POSITIVE_INFINITY })] }],
  ['importe fraccionario', { ...valid, changes: [ins({ ...T008, importe: 1.5 })] }],
  ['importe > 10^11', { ...valid, changes: [ins({ ...T008, importe: 10 ** 11 + 1 })] }],
  ['importe cadena', { ...valid, changes: [ins({ ...T008, importe: '5' as never })] }],
  ['importe -0', { ...valid, changes: [ins({ ...T008, importe: -0 })] }],
  ['obligatoria nula', { ...valid, changes: [ins({ ...T008, cliente: null })] }],
  ['update sin set', { ...valid, kind: 'update', changes: [{ op: 'update', key: ['T001'], set: {} }] }],
  ['update clave corta', { ...valid, kind: 'update', changes: [{ op: 'update', key: [], set: { importe: 1 } }] }],
  ['update cambia clave', { ...valid, kind: 'update', changes: [{ op: 'update', key: ['T001'], set: { txn: 'X' } }] }],
  ['delete clave no lista', { ...valid, kind: 'delete', changes: [{ op: 'delete', key: 'T001' }] }],
  ['update en kind delete', { ...valid, kind: 'delete', changes: [{ op: 'update', key: ['T001'], set: { importe: 1 } }] }],
  ['insert en kind update', { ...valid, kind: 'update', changes: [ins(T008)] }],
  ['overwritePartition sin particiones', { ...valid, kind: 'overwrite', overwritePartition: { mes: 'x' } }],
  ['overwritePartition inválida', { ...valid, kind: 'overwrite', overwritePartition: 'x' }],
  ['esquema sin cambio', { ...valid, kind: 'schema', changes: [] }],
  ['esquema cambio basura', { ...valid, kind: 'schema', changes: [], schemaChange: { op: 'explotar' } }],
  ['compact objetivo 0', { ...valid, kind: 'compact', changes: [], targetFileBytes: 0 }],
  ['compact objetivo NaN', { ...valid, kind: 'compact', changes: [], targetFileBytes: Number.NaN }],
  ['fault basura', { ...valid, fault: 'x' }], ['faultAfterFiles NaN', { ...valid, fault: 'during-write', faultAfterFiles: Number.NaN }],
  ['deleteKind basura', { ...valid, kind: 'delete', mode: 'mor', deleteKind: 'otro', changes: [{ op: 'delete', key: ['T001'] }] }],
];

describe('I15 · parámetros inválidos → resultado controlado con motivo, nunca lanza', () => {
  it.each(hostileReqs)('stage + publish: %s', (_n, req) => {
    const s = loadS0(mk());
    let out;
    expect(() => { out = commitWrite(s, req as TableWriteRequest, testIO); }).not.toThrow();
    const r = out as unknown as ReturnType<typeof commitWrite>;
    expect(r.outcome.status).toBe('aborted');
    if (r.outcome.status === 'aborted') {
      expect(['conflict', 'invariant', 'failure-before-cas', 'schema-incompatible']).toContain(r.outcome.reason);
      expect(r.outcome.detail.length).toBeGreaterThan(0);
    }
    expect(r.state.meta.current).toBe(1);
    expect(total(rowsAt(r.state, 'current'))).toBe(280000);
  });

  it('publish con handles basura no lanza', () => {
    const s = loadS0(mk());
    for (const h of [null, undefined, 5, 'x', {}, { stagedPaths: [] }, { stagedPaths: [], status: 'staged', candidate: null }]) {
      let r;
      expect(() => { r = publish(s, h as never); }).not.toThrow();
      expect((r as unknown as { outcome: { status: string } }).outcome.status).toBe('aborted');
    }
  });

  it('createTable y perfiles rechazan opciones inválidas con motivo', () => {
    const bad: unknown[] = [null, undefined, 5, {}, { tableId: 'a' }, { tableId: 'a/b', schema: VENTAS }, { tableId: 'a', schema: VENTAS, rowsPerFile: 0 },
      { tableId: 'a', schema: VENTAS, rowsPerGroup: Number.NaN }, { tableId: 'a', schema: VENTAS, partitionSpec: ['nada'] },
      { tableId: 'a', schema: { ...VENTAS, keyIds: [99] } }, { tableId: 'a', schema: { ...VENTAS, fields: [VENTAS.fields[0], VENTAS.fields[0]] } },
      { tableId: 'a', schema: VENTAS, profile: 'otro' }, { tableId: 'a', schema: { id: 0, keyIds: [], fields: [{ id: 0, name: 'x', type: 'blob' }] } }];
    for (const o of bad) {
      let r;
      expect(() => { r = createTable(o as never); }).not.toThrow();
      expect((r as unknown as { status: string }).status).toBe('rejected');
    }
    expect(createManagedTable({ tableId: 'a', schema: VENTAS, retainVersions: 1.5 }).status).toBe('rejected');
  });

  it('retención, limpieza, rollback, evolución, gestionado y Lake: rechazos con motivo', () => {
    const s = loadS0(mk());
    const same = <T extends { state: unknown }>(x: T): T => { expect(x.state).toBeDefined(); return x; };
    for (const p of [{}, { keepLast: 0 }, { keepLast: -1 }, { keepLast: 1.5 }, { keepLast: Number.NaN }, { olderThanTicks: -1 }, { olderThanTicks: Number.POSITIVE_INFINITY }, null, 7]) {
      const r = same(expireVersions(s, p as never));
      expect(r.outcome.status).toBe('rejected');
      expect(r.state.meta.versions).toHaveLength(2);
    }
    for (const t of [-1, Number.NaN, 1.2, undefined, '3']) expect(cleanOrphans(s, { olderThanTicks: t as never }).status).toBe('rejected');
    for (const v of [99, -1, 1, Number.NaN, 1.5, '0', null]) expect(rollback(s, v as never).outcome.status).toBe('aborted');
    for (const c of [null, {}, { op: 'rename', fieldId: 1, to: '' }, { op: 'rename', fieldId: 1, to: 'txn' }, { op: 'add-column', name: '', type: 'string' }, { op: 'add-column', name: 'z', type: 'xx' }]) {
      const r = evolveSchema(s, testIO, { writerId: 'e', baseVersion: 1, change: c as never });
      expect(r.outcome.status).toBe('aborted');
      expect(r.state.meta.current).toBe(1);
    }
    expect(managedDml(s, null as never, testIO).outcome.status).toBe('aborted');
    expect(createLakeFolder(null as never).status).toBe('rejected');
    const lk = createLakeFolder({ folder: 'l', schema: VENTAS });
    if (lk.status !== 'ok') throw new Error('lake');
    for (const ch of [null, 5, [null], [{ op: 'x' }], [{ op: 'update', key: 'T', set: {} }]]) {
      expect(() => planLakeJob(lk.lake, testIO, ch as never)).not.toThrow();
      expect(planLakeJob(lk.lake, testIO, ch as never).status).toBe('rejected');
    }
  });

  it('lecturas con versiones inválidas devuelven unavailable con motivo (I17: no disponible ≠ 0)', () => {
    const s = loadS0(mk());
    for (const v of [-1, 2, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '1', null, undefined]) {
      expect(snapshotOf(s, v as never)).toEqual({ status: 'unavailable', reason: 'unknown-version' });
      expect(readTable(s, v as never, testIO).status).toBe('unavailable');
    }
    expect(tableReader(s).snapshotOf('nope', 1)).toEqual({ status: 'unavailable', reason: 'unknown-table' });
  });

  it('referencia a un archivo inexistente produce error missing-file, nunca un resultado parcial', () => {
    const s = loadS0(mk());
    const snap = snapshotOf(s, 1);
    if (snap.status !== 'ok') throw new Error('sin V1');
    const lost = { ...s, store: { objects: new Map() } };
    expect(readTable(lost, 1, testIO)).toMatchObject({ status: 'error', reason: 'missing-file' });
  });
});

describe('importaciones de domain/table (K5, A15)', () => {
  const dir = join(__dirname, '..', 'src', 'simulations', 'warehouse-lake-lakehouse', 'domain', 'table');
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
  it('hay archivos de la línea B2', () => { expect(files).toContain('commit.ts'); expect(files.length).toBeGreaterThanOrEqual(12); });
  it.each(files)('%s solo importa de table/, ../contract y shared/numeric', (f) => {
    const src = readFileSync(join(dir, f), 'utf8');
    const specs = [...src.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1] as string);
    for (const sp of specs) {
      const allowed = sp.startsWith('./') || sp === '../contract' || sp === '../../../../shared/numeric';
      expect(allowed, `${f} importa «${sp}»`).toBe(true);
    }
  });
});
