import { describe, expect, it } from 'vitest';
import {
  classifyFiles, createTable, publish, renderTableJson, snapshotOf, stage, tableReader,
} from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import { VENTAS, S0_ROWS, TABLE, bigTotal, commit, ins, loadS0, mk, reqOf, rowsAt, testIO, total, txns } from './wll-b2-helpers';

describe('B2-α · createTable, append (stage + publish) y snapshotOf', () => {
  it('createTable publica V0 vacía y rechaza entradas inválidas sin lanzar', () => {
    const s = mk();
    expect(s.meta.current).toBe(0);
    const look = snapshotOf(s, 0);
    expect(look.status).toBe('ok');
    if (look.status === 'ok') { expect(look.snapshot.operation).toBe('create'); expect(look.snapshot.files).toEqual([]); }
    expect(createTable({ tableId: '', schema: VENTAS }).status).toBe('rejected');
    expect(createTable({ tableId: 'a', schema: { id: 0, fields: [], keyIds: [] } }).status).toBe('rejected');
  });

  it('append carga S0 como V1: 4 filas válidas y 280000 (contraste BigInt)', () => {
    const s = loadS0(mk());
    expect(s.meta.current).toBe(1);
    const rows = rowsAt(s, 1);
    expect(txns(rows)).toEqual(['T001', 'T002', 'T003', 'T007']);
    expect(total(rows)).toBe(280000);
    expect(BigInt(total(rows))).toBe(bigTotal(rows));
    const snap = snapshotOf(s, 1);
    expect(snap.status === 'ok' && snap.snapshot.summary['totalRows']).toBe(4);
    expect(snap.status === 'ok' && snap.snapshot.operation).toBe('append');
    expect(snap.status === 'ok' && snap.snapshot.parentId).toBe(0);
  });

  it('I5: stage escribe archivos candidatos visibles pero NO publica', () => {
    const s0 = mk();
    const st = stage(s0, reqOf({ kind: 'append', baseVersion: 0, changes: S0_ROWS.map(ins) }), testIO);
    expect(st.handle.status).toBe('staged');
    expect(st.state.meta.current).toBe(0);
    expect(snapshotOf(st.state, 'current')).toMatchObject({ status: 'ok', snapshot: { versionId: 0 } });
    expect(snapshotOf(st.state, 1)).toEqual({ status: 'unavailable', reason: 'unknown-version' });
    expect(st.handle.stagedPaths.length).toBeGreaterThan(0);
    for (const p of st.handle.stagedPaths) expect(st.state.store.objects.has(p)).toBe(true);
    expect(classifyFiles(st.state).every((f) => f.status === 'orphan')).toBe(true);
    const pub = publish(st.state, st.handle);
    expect(pub.outcome).toEqual({ status: 'committed', versionId: 1, retries: 0 });
    expect(classifyFiles(pub.state).every((f) => f.status === 'active')).toBe(true);
    expect(st.trace.some((t) => t.operation === 'write-candidate-files')).toBe(true);
  });

  it('I6: un fallo antes del CAS deja current intacto y archivos huérfanos', () => {
    const s = loadS0(mk());
    const x = commit(s, { kind: 'append', baseVersion: 1, changes: [ins({ txn: 'T008', cliente: 'C01', importe: 20000, fecha: '2026-12-04' })], fault: 'before-cas' });
    expect(x.outcome.status).toBe('aborted');
    if (x.outcome.status === 'aborted') {
      expect(x.outcome.reason).toBe('failure-before-cas');
      expect(x.outcome.orphans.length).toBeGreaterThan(0);
    }
    expect(x.state.meta.current).toBe(1);
    expect(total(rowsAt(x.state, 'current'))).toBe(280000);
    expect(classifyFiles(x.state).filter((f) => f.status === 'orphan').length).toBeGreaterThan(0);
  });

  it('tableReader implementa el contrato y distingue los motivos de no disponibilidad', () => {
    const s = loadS0(mk());
    const rd = tableReader(s);
    expect(rd.currentVersion(TABLE)).toBe(1);
    expect(rd.currentVersion('otra')).toBeNull();
    expect(rd.retainedVersions(TABLE)).toEqual([0, 1]);
    expect(rd.snapshotOf('otra', 'current')).toEqual({ status: 'unavailable', reason: 'unknown-table' });
    expect(rd.snapshotOf(TABLE, 99)).toEqual({ status: 'unavailable', reason: 'unknown-version' });
    expect(rd.snapshotOf(TABLE, 'current').status).toBe('ok');
  });

  it('render: JSON educativo rotulado', () => {
    const j = JSON.parse(renderTableJson(loadS0(mk())));
    expect(j.formato).toBe('formato educativo, no Iceberg/Delta/Hudi');
    expect(j.versions).toHaveLength(2);
    expect(j.current).toBe(1);
  });
});
