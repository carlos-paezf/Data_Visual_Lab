import { describe, expect, it } from 'vitest';
import { classifyFiles, compactRequest, createTable, publish, snapshotOf, stage, readTagged } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import type { ConflictPolicy, Row } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import type { TableState, TableWriteRequest } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import { S0_ROWS, T008, TABLE, VENTAS, byTxn, ins, mk, ok, reqOf, rowsAt, testIO, total, txns, upd, del } from './wll-b2-helpers';

/** V1 con dos archivos: A = {T001, T002}, B = {T003, T007}. */
const base = (): TableState => ok(mk({ rowsPerFile: 2 }), { kind: 'append', changes: S0_ROWS.map(ins) });
type P = Partial<TableWriteRequest> & Pick<TableWriteRequest, 'kind' | 'changes'>;

/** Dos escritores preparan desde la misma base; A publica primero; luego B. */
function race(s: TableState, a: P, b: P, policy: ConflictPolicy) {
  const sa = stage(s, reqOf({ baseVersion: 1, writerId: 'A', policy, ...a }), testIO);
  const sb = stage(sa.state, reqOf({ baseVersion: 1, writerId: 'B', policy, ...b }), testIO);
  const pa = publish(sb.state, sa.handle);
  const pb = publish(pa.state, sb.handle);
  return { pa, pb, sa, sb };
}
const POLICIES: ConflictPolicy[] = ['abort', 'retry', 'fail-on-any'];

describe('concurrencia · dos escritores desde V1', () => {
  describe.each(POLICIES)('política %s', (policy) => {
    it('claves y archivos disjuntos: abort/fail-on-any abortan; retry publica V3', () => {
      const { pa, pb } = race(base(), { kind: 'update', changes: [upd('T001', 1)] }, { kind: 'update', changes: [upd('T003', 2)] }, policy);
      expect(pa.outcome).toMatchObject({ status: 'committed', versionId: 2 });
      if (policy === 'retry') {
        expect(pb.outcome).toMatchObject({ status: 'committed', versionId: 3, retries: 1 });
        expect(byTxn(rowsAt(pb.state, 'current'))).toMatchObject({ T001: 1, T003: 2, T002: 50000, T007: 55000 });
        expect(total(rowsAt(pb.state, 'current'))).toBe(1 + 50000 + 2 + 55000);
      } else {
        expect(pb.outcome).toMatchObject({ status: 'aborted', reason: 'conflict' });
        expect(pb.state.meta.current).toBe(2);
        expect(byTxn(rowsAt(pb.state, 'current'))['T003']).toBe(75000);
      }
    });

    it('misma clave: siempre conflicto y current queda en la versión de A', () => {
      const { pb } = race(base(), { kind: 'update', changes: [upd('T001', 1)] }, { kind: 'update', changes: [upd('T001', 2)] }, policy);
      expect(pb.outcome).toMatchObject({ status: 'aborted', reason: 'conflict' });
      if (pb.outcome.status === 'aborted' && policy === 'retry') expect(pb.outcome.conflictKeys).toContain('clave ["T001"]');
      expect(pb.state.meta.current).toBe(2);
      expect(byTxn(rowsAt(pb.state, 'current'))['T001']).toBe(1);
    });

    it('mismo archivo con claves disjuntas: conflicto por archivo (CoW)', () => {
      const { pb } = race(base(), { kind: 'update', changes: [upd('T001', 1)] }, { kind: 'update', changes: [upd('T002', 2)] }, policy);
      expect(pb.outcome).toMatchObject({ status: 'aborted', reason: 'conflict' });
      if (pb.outcome.status === 'aborted' && policy === 'retry') expect(pb.outcome.conflictKeys.some((k) => k.startsWith('archivo '))).toBe(true);
    });
  });

  it('MoR: mismo archivo objetivo con claves disjuntas conflictúa; archivos distintos no', () => {
    const mor = { mode: 'mor' as const };
    const same = race(base(), { kind: 'update', changes: [upd('T001', 1)], ...mor }, { kind: 'update', changes: [upd('T002', 2)], ...mor }, 'retry');
    expect(same.pb.outcome).toMatchObject({ status: 'aborted', reason: 'conflict' });
    const diff = race(base(), { kind: 'update', changes: [upd('T001', 1)], ...mor }, { kind: 'update', changes: [upd('T003', 2)], ...mor }, 'retry');
    expect(diff.pb.outcome).toMatchObject({ status: 'committed', retries: 1 });
    expect(byTxn(rowsAt(diff.pb.state, 'current'))).toMatchObject({ T001: 1, T003: 2 });
  });

  it('MoR por clave vs CoW sobre la misma clave: conflicto por clave', () => {
    const r = race(base(), { kind: 'delete', changes: [del('T001')], mode: 'mor', deleteKind: 'equality' }, { kind: 'update', changes: [upd('T001', 5)] }, 'retry');
    expect(r.pb.outcome).toMatchObject({ status: 'aborted', reason: 'conflict' });
  });

  it('appends: claves distintas no conflictúan (retry); la misma clave aborta por invariante tras el rebase', () => {
    const okRace = race(base(), { kind: 'append', changes: [ins(T008)] }, { kind: 'append', changes: [ins({ ...T008, txn: 'T010' })] }, 'retry');
    expect(okRace.pb.outcome).toMatchObject({ status: 'committed', versionId: 3, retries: 1 });
    expect(txns(rowsAt(okRace.pb.state, 'current'))).toEqual(['T001', 'T002', 'T003', 'T007', 'T008', 'T010']);
    const same = race(base(), { kind: 'append', changes: [ins(T008)] }, { kind: 'append', changes: [ins({ ...T008, importe: 1 })] }, 'retry');
    expect(same.pb.outcome).toMatchObject({ status: 'aborted', reason: 'invariant' });
    expect(same.pb.state.meta.current).toBe(2);
    expect(total(rowsAt(same.pb.state, 'current'))).toBe(300000);
  });

  it('abort sin conflicto lógico informa que la base cambió (conflictKeys vacío)', () => {
    const r = race(base(), { kind: 'append', changes: [ins(T008)] }, { kind: 'append', changes: [ins({ ...T008, txn: 'T010' })] }, 'abort');
    expect(r.pb.outcome).toMatchObject({ status: 'aborted', reason: 'conflict', conflictKeys: [] });
  });

  it('fallo del CAS deja los archivos de B como huérfanos y los reporta', () => {
    const r = race(base(), { kind: 'append', changes: [ins(T008)] }, { kind: 'append', changes: [ins({ ...T008, txn: 'T010' })] }, 'abort');
    if (r.pb.outcome.status !== 'aborted') throw new Error('debía abortar');
    expect(r.pb.outcome.orphans.length).toBeGreaterThan(0);
    const orphans = classifyFiles(r.pb.state).filter((f) => f.status === 'orphan').map((f) => f.path);
    expect(orphans.sort()).toEqual([...r.pb.outcome.orphans].sort());
  });

  describe('overwrite de partición contra append en la misma partición', () => {
    const PART = {
      ...VENTAS, fields: [...VENTAS.fields, { id: 4, name: 'mes', type: 'string' as const, required: true }],
    };
    const row = (t: string, mes: string): Row => ({ txn: t, cliente: 'C01', importe: 10, fecha: '2026-12-01', mes });
    const start = (): TableState => {
      const c = createTable({ tableId: TABLE, schema: PART, partitionSpec: ['mes'] });
      if (c.status !== 'ok') throw new Error(c.reason);
      return ok(c.state, { kind: 'append', changes: [ins(row('A1', '2026-11')), ins(row('A2', '2026-12'))] });
    };
    it('misma partición: conflicto (retry) en ambos órdenes; otra partición: publica', () => {
      const ow = { kind: 'overwrite' as const, overwritePartition: { mes: '2026-12' }, changes: [ins(row('N1', '2026-12'))] };
      const r1 = race(start(), ow, { kind: 'append', changes: [ins(row('N2', '2026-12'))] }, 'retry');
      expect(r1.pb.outcome).toMatchObject({ status: 'aborted', reason: 'conflict' });
      const r2 = race(start(), { kind: 'append', changes: [ins(row('N2', '2026-12'))] }, ow, 'retry');
      expect(r2.pb.outcome).toMatchObject({ status: 'aborted', reason: 'conflict' });
      const r3 = race(start(), ow, { kind: 'append', changes: [ins(row('N3', '2026-11'))] }, 'retry');
      expect(r3.pb.outcome).toMatchObject({ status: 'committed', retries: 1 });
      expect(txns(rowsAt(r3.pb.state, 'current'))).toEqual(['A1', 'N1', 'N3']);
    });
    it('el overwrite de partición solo toca esa partición y rechaza filas ajenas', () => {
      const s = start();
      const good = stage(s, reqOf({ kind: 'overwrite', baseVersion: 1, overwritePartition: { mes: '2026-12' }, changes: [ins(row('N1', '2026-12'))] }), testIO);
      expect(publish(good.state, good.handle).outcome.status).toBe('committed');
      const bad = stage(s, reqOf({ kind: 'overwrite', baseVersion: 1, overwritePartition: { mes: '2026-12' }, changes: [ins(row('N1', '2026-11'))] }), testIO);
      expect(bad.handle.status).toBe('rejected');
    });
  });

  it('compactación contra update/delete que reescribe un archivo que reemplaza (ambos órdenes) y contra append', () => {
    const small = (): TableState => ok(mk({ rowsPerFile: 1 }), { kind: 'append', changes: S0_ROWS.map(ins) });
    const c = { kind: 'compact' as const, changes: [], targetFileBytes: 1000 };
    const r1 = race(small(), { kind: 'update', changes: [upd('T001', 1)] }, c, 'retry');
    expect(r1.pb.outcome).toMatchObject({ status: 'aborted', reason: 'conflict' });
    const r2 = race(small(), c, { kind: 'update', changes: [upd('T001', 1)] }, 'retry');
    expect(r2.pb.outcome).toMatchObject({ status: 'aborted', reason: 'conflict' });
    const r3 = race(small(), { kind: 'append', changes: [ins(T008)] }, c, 'retry');
    expect(r3.pb.outcome).toMatchObject({ status: 'committed', retries: 1 });
    expect(total(rowsAt(r3.pb.state, 'current'))).toBe(300000);
    const mor = race(small(), { kind: 'update', changes: [upd('T001', 1)], mode: 'mor' }, c, 'retry');
    expect(mor.pb.outcome).toMatchObject({ status: 'aborted', reason: 'conflict' });
  });

  it('lector que fija V1 mientras se prepara y publica V2 sigue leyendo V1 (aislamiento por snapshot)', () => {
    const s = base();
    const pinned = snapshotOf(s, 1);
    if (pinned.status !== 'ok') throw new Error('sin V1');
    const sa = stage(s, reqOf({ kind: 'update', baseVersion: 1, changes: [upd('T001', 1)] }), testIO);
    // mientras se prepara: el lector fijado y el vigente siguen viendo V1
    const mid = readTagged(sa.state.store, pinned.snapshot, testIO);
    expect(mid.ok && mid.rows.some((r) => r.row['importe'] === 1)).toBe(false);
    expect(total(rowsAt(sa.state, 'current'))).toBe(280000);
    const pa = publish(sa.state, sa.handle);
    const after = readTagged(pa.state.store, pinned.snapshot, testIO);
    expect(after.ok && after.rows.map((r) => r.row['importe'] as number).sort((x, y) => x - y)).toEqual([50000, 55000, 75000, 100000]);
    expect(byTxn(rowsAt(pa.state, 'current'))['T001']).toBe(1);
  });

  it('un tercer escritor con base expirada o inexistente es rechazado con motivo', () => {
    const s = base();
    const x = stage(s, reqOf({ kind: 'append', baseVersion: 42, changes: [ins(T008)] }), testIO);
    expect(x.handle.status).toBe('rejected');
    expect(publish(x.state, x.handle).outcome).toMatchObject({ status: 'aborted', reason: 'invariant' });
  });

  it('compactRequest se acepta como solicitud de compactación', () => {
    const r = compactRequest({ tableId: TABLE, writerId: 'c', baseVersion: 1 });
    expect(r.kind).toBe('compact');
  });
});

describe('contrato v2: evidencia y huérfanos', () => {
  it('fail-on-any lista todas las claves y archivos de los commits concurrentes; abort solo las del conflicto', () => {
    const racing = (policy: ConflictPolicy) => race(base(), { kind: 'update', changes: [upd('T001', 1)] }, { kind: 'update', changes: [upd('T003', 2)] }, policy).pb.outcome;
    const f = racing('fail-on-any');
    const a = racing('abort');
    if (f.status !== 'aborted' || a.status !== 'aborted') throw new Error('debían abortar');
    expect(f.conflictKeys).toContain('clave ["T001"]');
    expect(f.conflictKeys.some((k) => k.startsWith('archivo '))).toBe(true);
    expect(a.conflictKeys).toEqual([]);
  });
  it('un rebase de retry informa en committed.orphans los candidatos descartados', () => {
    const r = race(base(), { kind: 'update', changes: [upd('T001', 1)] }, { kind: 'update', changes: [upd('T003', 2)] }, 'retry');
    if (r.pb.outcome.status !== 'committed') throw new Error('debía confirmar');
    expect(r.pb.outcome.orphans).toEqual(r.sb.handle.stagedPaths);
    expect(classifyFiles(r.pb.state).filter((f) => f.status === 'orphan').map((f) => f.path).sort()).toEqual([...r.sb.handle.stagedPaths].sort());
  });
  it('los archivos de borrado MoR llevan role "delete" y los de datos "data"', () => {
    const r = race(base(), { kind: 'update', changes: [upd('T001', 1)], mode: 'mor' }, { kind: 'append', changes: [ins(T008)] }, 'retry');
    const objs = [...r.pb.state.store.objects.values()] as Array<{ path: string; role?: string }>;
    expect(objs.filter((o) => o.path.includes('/deletes/')).every((o) => o.role === 'delete')).toBe(true);
    expect(objs.filter((o) => o.path.includes('/deletes/')).length).toBeGreaterThan(0);
    expect(objs.filter((o) => !o.path.includes('/deletes/')).every((o) => o.role === 'data')).toBe(true);
  });
});
