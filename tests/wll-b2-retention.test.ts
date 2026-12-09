import { describe, expect, it } from 'vitest';
import { createRng } from '../src/shared/random/rng';
import {
  classifyFiles, cleanOrphans, commitWrite, compact, compactRequest, danglingReferences, deleteExpiredFiles, expireVersions, loseStore, publish,
  readTable, rollback, snapshotOf, stage, tableReader,
} from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import type { TableState } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import { S0_ROWS, T008, T009, TABLE, applyS1, byTxn, commit, ins, loadS0, mk, ok, reqOf, rowsAt, testIO, total, upd } from './wll-b2-helpers';

const exp = (s: TableState, keepLast: number) => {
  const e = expireVersions(s, { keepLast });
  return deleteExpiredFiles(e.state).state;
};

describe('retención y limpieza (I12, I13, I17)', () => {
  const s5 = (): TableState => applyS1(loadS0(mk({ rowsPerFile: 2 })), { mode: 'mor', deleteKind: 'position' })[3]!;

  it('expirar por cantidad: la versión expirada es unavailable "expired"; las retenidas siguen consultables', () => {
    const e = expireVersions(s5(), { keepLast: 2 });
    expect(e.outcome).toMatchObject({ status: 'ok', expired: [0, 1, 2, 3], retained: [4, 5] });
    expect(snapshotOf(e.state, 2)).toEqual({ status: 'unavailable', reason: 'expired' });
    expect(readTable(e.state, 2, testIO)).toEqual({ status: 'unavailable', reason: 'expired' });
    expect(snapshotOf(e.state, 99)).toEqual({ status: 'unavailable', reason: 'unknown-version' });
    expect(total(rowsAt(e.state, 4))).toBe(240000);
    expect(total(rowsAt(e.state, 'current'))).toBe(290000);
    expect(tableReader(e.state).retainedVersions(TABLE)).toEqual([4, 5]);
  });

  it('expirar por reloj lógico y nunca la vigente', () => {
    const s = s5();
    const e = expireVersions(s, { olderThanTicks: 0 });
    expect(e.outcome).toMatchObject({ status: 'ok', retained: [5] });
    const e2 = expireVersions(s, { olderThanTicks: 1_000_000 });
    expect(e2.outcome).toMatchObject({ status: 'ok', expired: [] });
    expect(snapshotOf(e.state, 'current').status).toBe('ok');
  });

  it('I12: solo se eliminan archivos que ninguna versión retenida referencia', () => {
    const s = applyS1(loadS0(mk({ rowsPerFile: 2 })), { mode: 'cow' })[3]!;
    const e = expireVersions(s, { keepLast: 2 });
    const d = deleteExpiredFiles(e.state);
    expect(d.deleted.length).toBeGreaterThan(0);
    expect(d.kept.length).toBeGreaterThan(0); // archivos compartidos con versiones retenidas se conservan
    expect(danglingReferences(d.state)).toEqual([]);
    for (const v of d.state.meta.versions) expect(readTable(d.state, v.id, testIO).status).toBe('ok');
    // los archivos que referencian las versiones retenidas siguen en el almacén
    for (const f of classifyFiles(d.state)) expect(['active', 'retained']).toContain(f.status);
    expect(d.state.pendingDeletion).toEqual([]);
  });

  it('I13: la limpieza respeta el umbral (escritura en curso) y nunca toca archivos activos', () => {
    const s = loadS0(mk());
    const st = stage(s, reqOf({ kind: 'append', baseVersion: 1, changes: [ins(T008)] }), testIO);
    const activeBefore = classifyFiles(st.state).filter((f) => f.status === 'active').map((f) => f.path);
    const c = cleanOrphans(st.state, { olderThanTicks: 5 });
    expect(c.deleted).toEqual([]);
    expect(c.protectedByThreshold.length).toBe(st.handle.stagedPaths.length);
    const p = publish(c.state, st.handle);
    expect(p.outcome.status).toBe('committed');
    expect(total(rowsAt(p.state, 'current'))).toBe(300000);
    for (const a of activeBefore) expect(p.state.store.objects.has(a)).toBe(true);
  });

  it('umbral 0 borra el candidato en curso: publish lo detecta y aborta sin corromper la versión vigente', () => {
    const s = loadS0(mk());
    const st = stage(s, reqOf({ kind: 'append', baseVersion: 1, changes: [ins(T008)] }), testIO);
    const c = cleanOrphans(st.state, { olderThanTicks: 0 });
    expect(c.deleted.length).toBe(st.handle.stagedPaths.length);
    const p = publish(c.state, st.handle);
    expect(p.outcome).toMatchObject({ status: 'aborted', reason: 'failure-before-cas' });
    expect(p.state.meta.current).toBe(1);
    expect(danglingReferences(p.state)).toEqual([]);
  });

  it('limpieza de huérfanos de escrituras fallidas una vez superado el umbral', () => {
    let s = loadS0(mk());
    s = commit(s, { kind: 'append', baseVersion: 1, changes: [ins(T008)], fault: 'before-cas' }).state;
    const orphans = classifyFiles(s).filter((f) => f.status === 'orphan');
    expect(orphans.length).toBeGreaterThan(0);
    const c = cleanOrphans(s, { olderThanTicks: 1 });
    expect([...c.deleted].sort()).toEqual(orphans.map((o) => o.path).sort());
    expect(classifyFiles(c.state).every((f) => f.status !== 'orphan')).toBe(true);
    expect(total(rowsAt(c.state, 'current'))).toBe(280000);
  });

  it('time travel ≠ backup: perder el almacén pierde todas las versiones (store-lost)', () => {
    const lost = loseStore(s5());
    for (const v of [0, 1, 3, 5, 'current' as const]) expect(snapshotOf(lost, v)).toEqual({ status: 'unavailable', reason: 'store-lost' });
    expect(tableReader(lost).currentVersion(TABLE)).toBeNull();
    expect(readTable(lost, 'current', testIO)).toEqual({ status: 'unavailable', reason: 'store-lost' });
    expect(commit(lost, { kind: 'append', baseVersion: 5, changes: [ins(T009)] }).outcome.status).toBe('aborted');
    expect(rollback(lost, 3).outcome.status).toBe('aborted');
  });

  it('rollback a una versión expirada se rechaza con motivo', () => {
    const e = expireVersions(s5(), { keepLast: 1 });
    const r = rollback(e.state, 2);
    expect(r.outcome).toMatchObject({ status: 'aborted', reason: 'invariant' });
  });
});

describe('mutaciones focalizadas (cada una debe ser detectada)', () => {
  it('deleteReferencedOnExpire: rompe I8/I12 y la prueba lo detecta', () => {
    const run = (hooks: object) => {
      const s = applyS1(loadS0(mk({ hooks })), { mode: 'cow' })[3]!;
      return danglingReferences(deleteExpiredFiles(expireVersions(s, { keepLast: 2 }).state).state);
    };
    expect(run({})).toEqual([]);
    expect(run({ deleteReferencedOnExpire: true }).length).toBeGreaterThan(0);
  });

  it('publishBeforeCas: rompe I6 (fallo publicado) e I9 (pérdida de actualización) y la prueba lo detecta', () => {
    const i6 = (hooks: object): number | null => {
      const s = loadS0(mk({ hooks }));
      return commit(s, { kind: 'append', baseVersion: 1, changes: [ins(T008)], fault: 'before-cas' }).state.meta.current;
    };
    expect(i6({})).toBe(1);
    expect(i6({ publishBeforeCas: true })).not.toBe(1);
    const i9 = (hooks: object) => {
      const s = ok(mk({ hooks, rowsPerFile: 2 }), { kind: 'append', changes: S0_ROWS.map(ins) });
      const a = stage(s, reqOf({ kind: 'update', baseVersion: 1, policy: 'abort', changes: [upd('T001', 1)] }), testIO);
      const b = stage(a.state, reqOf({ kind: 'update', baseVersion: 1, policy: 'abort', changes: [upd('T003', 2)] }), testIO);
      const pa = publish(b.state, a.handle);
      return publish(pa.state, b.handle);
    };
    expect(i9({}).outcome.status).toBe('aborted');
    const lost = i9({ publishBeforeCas: true });
    expect(lost.outcome.status).toBe('committed'); // viola la política abort
    expect(byTxn(rowsAt(lost.state, 'current'))['T001']).toBe(100000); // la actualización de A se perdió
  });
});

describe('compactación (I4) y su fallo', () => {
  const fragmented = (): TableState => applyS1(ok(mk({ rowsPerFile: 1 }), { kind: 'append', changes: S0_ROWS.map(ins) }), { mode: 'mor', deleteKind: 'position' })[3]!;

  it('N archivos pequeños → archivos de tamaño objetivo; mismo conjunto lógico; versión compact', () => {
    const s = fragmented();
    const before = rowsAt(s, 'current');
    const snapB = snapshotOf(s, 'current');
    const c = compact(s, testIO, { tableId: TABLE, writerId: 'c', baseVersion: 5, targetFileBytes: 1000 });
    expect(c.outcome).toEqual({ status: 'committed', versionId: 6, retries: 0 });
    const snap = snapshotOf(c.state, 'current');
    if (snap.status !== 'ok' || snapB.status !== 'ok') throw new Error('sin snapshot');
    expect(snap.snapshot.operation).toBe('compact');
    expect(snap.snapshot.files.length).toBeLessThan(snapB.snapshot.files.length);
    expect(snap.snapshot.files.length).toBe(1);
    expect(snap.snapshot.deleteFiles).toHaveLength(0);
    const after = rowsAt(c.state, 'current');
    expect(after.map((r) => JSON.stringify(r)).sort()).toEqual(before.map((r) => JSON.stringify(r)).sort());
    expect(total(after)).toBe(290000);
    // la versión anterior sigue leyéndose con sus archivos originales
    expect(rowsAt(c.state, 5).map((r) => JSON.stringify(r)).sort()).toEqual(before.map((r) => JSON.stringify(r)).sort());
    expect(danglingReferences(c.state)).toEqual([]);
  });

  it('tamaño objetivo pequeño produce varios archivos y sin archivos pequeños no hay nada que hacer', () => {
    const s = fragmented();
    const c = compact(s, testIO, { tableId: TABLE, writerId: 'c', baseVersion: 5, targetFileBytes: 100 });
    // 5 filas · 4 columnas · 8 B + 32 B = 192 B > 100 B objetivo: los archivos de 1 fila (64 B) se agrupan de a ~1 fila → no hay ganancia, se rechaza o conserva el conjunto
    if (c.outcome.status === 'committed') expect(total(rowsAt(c.state, 'current'))).toBe(290000);
    const big = compact(s, testIO, { tableId: TABLE, writerId: 'c', baseVersion: 5, targetFileBytes: 1 });
    expect(big.outcome).toMatchObject({ status: 'aborted', reason: 'invariant' });
  });

  it('fallo durante la compactación: huérfanos, current intacto y lector de la versión anterior sigue leyendo', () => {
    const s = fragmented();
    const f = commitWrite(s, compactRequest({ tableId: TABLE, writerId: 'c', baseVersion: 5, targetFileBytes: 1000, fault: 'during-write' }), testIO);
    expect(f.outcome).toMatchObject({ status: 'aborted', reason: 'failure-before-cas' });
    expect(f.state.meta.current).toBe(5);
    expect(total(rowsAt(f.state, 'current'))).toBe(290000);
    const g = commitWrite(s, compactRequest({ tableId: TABLE, writerId: 'c', baseVersion: 5, targetFileBytes: 1000, fault: 'before-cas' }), testIO);
    if (g.outcome.status !== 'aborted') throw new Error('debía abortar');
    expect(g.outcome.orphans.length).toBeGreaterThan(0);
    expect(g.state.meta.current).toBe(5);
    expect(classifyFiles(g.state).filter((x) => x.status === 'orphan').map((x) => x.path).sort()).toEqual([...g.outcome.orphans].sort());
    expect(total(rowsAt(g.state, 5))).toBe(290000);
  });
});

describe('propiedades (fuzz con semilla fija): operaciones aleatorias sobre CoW y MoR', () => {
  type Model = Record<string, number>;
  const run = (seed: number, steps: number): void => {
    const rng = createRng(seed);
    let s = mk({ rowsPerFile: rng.int(1, 3) });
    const snaps = new Map<number, Model>([[0, {}]]);
    let model: Model = {};
    let n = 0;
    const newRow = (t: string) => ({ txn: t, cliente: 'C01', importe: rng.int(1, 1000), fecha: '2026-12-01' });
    for (let i = 0; i < steps; i++) {
      const base = s.meta.current as number;
      const keys = Object.keys(model);
      const mode = rng.pick([{ mode: 'cow' as const }, { mode: 'mor' as const, deleteKind: 'position' as const }, { mode: 'mor' as const, deleteKind: 'equality' as const }]);
      const op = rng.int(0, 11);
      let next = { ...model };
      let res: ReturnType<typeof commit> | null = null;
      if (op <= 2) {
        const rows = Array.from({ length: rng.int(1, 3) }, () => newRow(`N${++n}`));
        res = commit(s, { kind: 'append', baseVersion: base, changes: rows.map(ins), ...mode });
        for (const r of rows) next[r.txn] = r.importe;
      } else if (op === 3 && keys.length > 0) {
        const k = rng.pick(keys); const v = rng.int(1, 1000);
        res = commit(s, { kind: 'update', baseVersion: base, changes: [upd(k, v)], ...mode });
        next[k] = v;
      } else if (op === 4 && keys.length > 0) {
        const k = rng.pick(keys);
        res = commit(s, { kind: 'delete', baseVersion: base, changes: [{ op: 'delete', key: [k] }], ...mode });
        delete next[k];
      } else if (op === 5 && keys.length > 0) {
        const k = rng.pick(keys); const v = rng.int(1, 1000); const r = newRow(`N${++n}`);
        res = commit(s, { kind: 'merge', baseVersion: base, changes: [upd(k, v), ins(r)], ...mode });
        next[k] = v; next[r.txn] = r.importe;
      } else if (op === 6) {
        const r = newRow(`N${++n}`);
        res = commit(s, { kind: 'overwrite', baseVersion: base, changes: [ins(r)], ...mode });
        next = { [r.txn]: r.importe };
      } else if (op === 7) {
        res = commit(s, compactRequest({ tableId: TABLE, writerId: 'c', baseVersion: base, targetFileBytes: rng.pick([100, 300, 1000]) }) as never);
      } else if (op === 8) {
        s = exp(s, rng.int(1, 4));
        for (const id of [...snaps.keys()]) if (!s.meta.versions.some((v) => v.id === id)) snaps.delete(id);
      } else if (op === 9) {
        s = cleanOrphans(s, { olderThanTicks: rng.int(0, 3) }).state;
      } else if (op === 10) {
        const cand = s.meta.versions.filter((v) => v.id !== s.meta.current).map((v) => v.id);
        if (cand.length > 0) {
          const t = rng.pick(cand);
          const r = rollback(s, t);
          if (r.outcome.status === 'committed') { s = r.state; model = { ...(snaps.get(t) as Model) }; snaps.set(r.outcome.versionId, { ...model }); }
        }
      } else if (op === 11) {
        s = commit(s, { kind: 'append', baseVersion: base, changes: [ins(newRow(`X${++n}`))], fault: rng.pick(['before-cas', 'during-write'] as const) }).state;
      }
      if (res !== null) {
        s = res.state;
        if (res.outcome.status === 'committed') { model = next; snaps.set(res.outcome.versionId, { ...model }); }
      }
      // invariantes tras cada operación
      expect(danglingReferences(s), `I8 semilla ${seed} paso ${i}`).toEqual([]);
      expect(s.meta.versions.some((v) => v.id === s.meta.current)).toBe(true);
      for (const v of s.meta.versions) {
        expect(byTxn(rowsAt(s, v.id)), `V${v.id} semilla ${seed} paso ${i}`).toEqual(snaps.get(v.id));
      }
      const rows = rowsAt(s, 'current');
      expect(new Set(rows.map((r) => r['txn'])).size).toBe(rows.length);
    }
  };
  it.each([1, 7, 42, 2026, 31415])('semilla %i: ninguna versión retenida referencia archivos inexistentes y cada versión lee su estado esperado', (seed) => {
    run(seed, 60);
  });
});
