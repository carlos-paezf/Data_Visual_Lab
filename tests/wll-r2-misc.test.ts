/** R2 (revisión independiente): R2-09 lab, R2-11/R2-12 huérfanos, R2-14 incidente 12. */
import { describe, expect, it } from 'vitest';
import { createFileIO } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/formats';
import { INCIDENTS, runIncident } from '../src/simulations/warehouse-lake-lakehouse/domain/incidents';
import { resolveLabParams } from '../src/simulations/warehouse-lake-lakehouse/domain/lab';
import { classifyFiles, createStar, managedDml, publish, stage } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import { S0_ROWS, T008, ins, mk, ok, reqOf, testIO, upd } from './wll-b2-helpers';

describe('R2-09 · los incidentes del laboratorio no se aceptan en silencio', () => {
  it('pedir incidentes produce un ajuste EFECTIVO visible con motivo y los descarta', () => {
    const r = resolveLabParams({ incidents: [3, 5] });
    expect(r.status).toBe('normalized');
    const a = r.adjustments.find((x) => x.param === 'incidents' && x.stage === 'effective');
    expect(a).toBeDefined();
    expect(a?.reason).toMatch(/no aplica/);
    expect(r.accepted?.incidents).toEqual([3, 5]);
    expect(r.effective?.incidents).toEqual([]);
  });
  it('sin incidentes no hay ajuste', () => {
    const r = resolveLabParams({});
    expect(r.adjustments.some((x) => x.param === 'incidents')).toBe(false);
  });
});

describe('R2-12 · el Warehouse limpia los segmentos descartados tras un retry', () => {
  it('commit con retry deja el almacén sin segmentos huérfanos y sin orphans en el resultado', () => {
    const io = createFileIO();
    const star = createStar(io);
    if (star.status !== 'ok') throw new Error(star.reason);
    const t0 = star.tables.fact_ventas;
    const w1 = managedDml(t0, { tableId: 'fact_ventas', writerId: 'a', baseVersion: 1, kind: 'append', mode: 'cow', policy: 'abort', changes: [ins({ txn: 'T100', cliente: 'C01', fecha: '2026-12-01', importe: 1 })] }, io);
    expect(w1.outcome.status).toBe('committed');
    const w2 = managedDml(w1.state, { tableId: 'fact_ventas', writerId: 'b', baseVersion: 1, kind: 'update', mode: 'cow', policy: 'retry', changes: [{ op: 'update', key: ['T003'], set: { importe: 5 } }] }, io);
    expect(w2.outcome).toMatchObject({ status: 'committed', retries: 1 });
    expect(w2.outcome.status === 'committed' && w2.outcome.orphans).toBeFalsy();
    expect(classifyFiles(w2.state).filter((f) => f.status === 'orphan')).toEqual([]);
  });
});

describe('R2-11 · huérfanos tras un rebase abortado', () => {
  it('los huérfanos informados coinciden con los que realmente quedan en el almacén', () => {
    const s = ok(mk({ rowsPerFile: 2 }), { kind: 'append', changes: S0_ROWS.map(ins) });
    const y = stage(s, reqOf({ kind: 'append', baseVersion: 1, writerId: 'Y', policy: 'retry', changes: [ins(T008)] }), testIO);
    const x = stage(y.state, reqOf({ kind: 'append', baseVersion: 1, writerId: 'X', policy: 'retry', changes: [ins(T008)] }), testIO);
    const px = publish(x.state, x.handle);
    const py = publish(px.state, y.handle);
    expect(py.outcome).toMatchObject({ status: 'aborted', reason: 'invariant' });
    if (py.outcome.status !== 'aborted') return;
    const real = classifyFiles(py.state).filter((f) => f.status === 'orphan').map((f) => f.path).sort();
    expect([...py.outcome.orphans].sort()).toEqual(real);
  });
});

describe('R2-14 · incidente 12: la recuperación es «última escritura gana» y muestra el valor releído', () => {
  it('rotula la semántica y relee el valor de A antes de reaplicar', () => {
    const def = INCIDENTS.find((i) => i.id === 12)!;
    expect(def.recovery.summary).toMatch(/ÚLTIMA ESCRITURA GANA/);
    const r = runIncident(12);
    expect(r.status).toBe('ok');
    const rec = (r as unknown as { recovery: Record<string, unknown> }).recovery ?? {};
    expect(JSON.stringify(r)).toContain('rereadT001');
    void rec;
  });
});
void upd;
