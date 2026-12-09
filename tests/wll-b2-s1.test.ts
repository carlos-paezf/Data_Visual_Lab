import { describe, expect, it } from 'vitest';
import { readTable, rollback, snapshotOf } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import { S0_ROWS, T008, T009, applyS1, bigTotal, byTxn, commit, del, ins, loadS0, mk, rowsAt, testIO, total, txns, upd } from './wll-b2-helpers';
import type { Mode } from './wll-b2-helpers';

const MODES: Array<[string, Mode]> = [
  ['CoW', { mode: 'cow' }], ['MoR por posición', { mode: 'mor', deleteKind: 'position' }], ['MoR por clave', { mode: 'mor', deleteKind: 'equality' }],
];
const TOTALS = [300000, 315000, 240000, 290000];

describe('S0 / S1 · E1–E4 → V2..V5', () => {
  it('V1 = S0: T001, T002, T003, T007 y 280000', () => {
    const s = loadS0(mk());
    expect(txns(rowsAt(s, 1))).toEqual(['T001', 'T002', 'T003', 'T007']);
    expect(total(rowsAt(s, 1))).toBe(280000);
  });

  describe.each(MODES)('%s', (_n, m) => {
    const v1 = loadS0(mk());
    const vs = applyS1(v1, m);
    const last = vs[3]!;

    it('totales 300000, 315000, 240000, 290000 (contraste BigInt)', () => {
      vs.forEach((s, i) => {
        const rows = rowsAt(s, 'current');
        expect(total(rows)).toBe(TOTALS[i]);
        expect(bigTotal(rows)).toBe(BigInt(TOTALS[i]!));
        expect(s.meta.current).toBe(i + 2);
      });
    });

    it('estado final: T001 110000, T002 65000, T007 55000, T008 20000, T009 40000', () => {
      expect(byTxn(rowsAt(last, 'current'))).toEqual({ T001: 110000, T002: 65000, T007: 55000, T008: 20000, T009: 40000 });
    });

    it('time travel a cada versión devuelve el contenido de esa versión (I7)', () => {
      const exp = [280000, ...TOTALS];
      exp.forEach((t, i) => expect(total(rowsAt(last, i + 1))).toBe(t));
      expect(txns(rowsAt(last, 2))).toEqual(['T001', 'T002', 'T003', 'T007', 'T008']);
      expect(rowsAt(last, 3).find((r) => r['txn'] === 'T002')?.['importe']).toBe(65000);
      expect(txns(rowsAt(last, 3))).toContain('T003');
      expect(txns(rowsAt(last, 4))).not.toContain('T003');
      expect(byTxn(rowsAt(last, 4))['T001']).toBe(100000);
      expect(byTxn(rowsAt(last, 5))['T001']).toBe(110000);
      expect(rowsAt(last, 2)).not.toEqual(rowsAt(last, 'current'));
    });

    it('I10: ninguna estrategia duplica efectos (una fila por txn, T002 una sola vez)', () => {
      for (const s of vs) {
        const t = rowsAt(s, 'current').map((r) => r['txn']);
        expect(new Set(t).size).toBe(t.length);
      }
      expect(total(rowsAt(vs[1]!, 'current'))).toBe(315000);
    });

    it('I11: el borrado retira el registro del estado vigente y lo conserva en la versión anterior', () => {
      expect(txns(rowsAt(vs[2]!, 'current'))).not.toContain('T003');
      expect(txns(rowsAt(vs[1]!, 3))).toContain('T003');
    });

    it('métricas de escritura por estrategia', () => {
      const snapE2 = snapshotOf(last, 3);
      if (snapE2.status !== 'ok') throw new Error('sin V3');
      if (m.mode === 'cow') {
        expect(snapE2.snapshot.summary['filesRemoved']).toBe(1);
        expect(snapE2.snapshot.summary['deleteFilesAdded']).toBe(0);
        expect(snapE2.snapshot.deleteFiles).toHaveLength(0);
      } else {
        expect(snapE2.snapshot.summary['filesRemoved']).toBe(0);
        expect(snapE2.snapshot.summary['deleteFilesAdded']).toBe(1);
        expect(snapE2.snapshot.deleteFiles.length).toBeGreaterThan(0);
        expect(snapE2.snapshot.deleteFiles[0]?.kind).toBe(m.deleteKind);
      }
      expect(snapE2.snapshot.summary['bytesWritten']).toBeGreaterThan(0);
      expect(snapE2.snapshot.summary['rowsUpdated']).toBe(1);
    });
  });

  it('CoW y MoR producen el mismo conjunto lógico en cada versión (I21 en el formato de tabla)', () => {
    const v1 = loadS0(mk());
    const [cow, morP, morE] = MODES.map(([, m]) => applyS1(v1, m)[3]!);
    for (let v = 1; v <= 5; v++) {
      const a = rowsAt(cow!, v).map((r) => JSON.stringify(r)).sort();
      expect(rowsAt(morP!, v).map((r) => JSON.stringify(r)).sort()).toEqual(a);
      expect(rowsAt(morE!, v).map((r) => JSON.stringify(r)).sort()).toEqual(a);
    }
  });

  it('E4 es atómico: ninguna versión intermedia con T001 actualizado y T009 ausente', () => {
    const vs = applyS1(loadS0(mk()), { mode: 'cow' });
    const v5 = rowsAt(vs[3]!, 5);
    expect(byTxn(v5)['T001']).toBe(110000);
    expect(txns(v5)).toContain('T009');
    expect(vs[3]!.meta.versions.filter((v) => v.operation === 'merge')).toHaveLength(1);
  });

  it('rollback publica una versión nueva con el manifiesto de una anterior sin borrar historial', () => {
    const last = applyS1(loadS0(mk()), { mode: 'mor', deleteKind: 'position' })[3]!;
    const r = rollback(last, 3);
    expect(r.outcome).toEqual({ status: 'committed', versionId: 6, retries: 0 });
    expect(total(rowsAt(r.state, 'current'))).toBe(315000);
    expect(total(rowsAt(r.state, 5))).toBe(290000);
    const s6 = snapshotOf(r.state, 6);
    expect(s6.status === 'ok' && s6.snapshot.operation).toBe('rollback');
    expect(s6.status === 'ok' && s6.snapshot.parentId).toBe(5);
    expect(rollback(r.state, 99).outcome.status).toBe('aborted');
  });

  it('claves duplicadas, claves inexistentes y valores fuera de cota se rechazan con motivo', () => {
    const s = loadS0(mk());
    const dup = commit(s, { kind: 'append', baseVersion: 1, changes: [ins(S0_ROWS[0]!)] });
    expect(dup.outcome).toMatchObject({ status: 'aborted', reason: 'invariant' });
    const ghost = commit(s, { kind: 'update', baseVersion: 1, changes: [upd('T999', 1)] });
    expect(ghost.outcome).toMatchObject({ status: 'aborted', reason: 'invariant' });
    const big = commit(s, { kind: 'append', baseVersion: 1, changes: [ins({ ...T008, importe: 10 ** 12 })] });
    expect(big.outcome).toMatchObject({ status: 'aborted', reason: 'invariant' });
    const nan = commit(s, { kind: 'append', baseVersion: 1, changes: [ins({ ...T008, importe: Number.NaN })] });
    expect(nan.outcome).toMatchObject({ status: 'aborted', reason: 'invariant' });
    expect(s.meta.current).toBe(1);
  });

  it('merge hace upsert por clave sin duplicar', () => {
    const s = loadS0(mk());
    const x = commit(s, { kind: 'merge', baseVersion: 1, changes: [ins({ ...S0_ROWS[0]!, importe: 1 }), ins(T009)] });
    expect(x.outcome.status).toBe('committed');
    const rows = rowsAt(x.state, 'current');
    expect(byTxn(rows)).toEqual({ T001: 1, T002: 50000, T003: 75000, T007: 55000, T009: 40000 });
    expect(rows).toHaveLength(5);
  });

  it('overwrite de tabla reemplaza todo y desreferencia los archivos de borrado', () => {
    const [, , , v5] = applyS1(loadS0(mk()), { mode: 'mor' });
    const x = commit(v5!, { kind: 'overwrite', baseVersion: 5, changes: [ins(T008)] });
    expect(x.outcome.status).toBe('committed');
    expect(txns(rowsAt(x.state, 'current'))).toEqual(['T008']);
    expect(readTable(x.state, 5, testIO).status).toBe('ok');
    const snap = snapshotOf(x.state, 'current');
    expect(snap.status === 'ok' && snap.snapshot.deleteFiles).toEqual([]);
  });

  it('el borrado total de un archivo en CoW no deja archivos vacíos', () => {
    const s = loadS0(mk());
    const x = commit(s, { kind: 'delete', baseVersion: 1, changes: S0_ROWS.map((r) => del(r['txn'] as string)) });
    expect(x.outcome.status).toBe('committed');
    const snap = snapshotOf(x.state, 'current');
    expect(snap.status === 'ok' && snap.snapshot.files).toEqual([]);
    expect(rowsAt(x.state, 'current')).toEqual([]);
  });
});
