/**
 * R5 · N3: un borrado Merge-on-Read por IGUALDAD no tiene archivo objetivo, pero su huella debe incluir las particiones de las filas
 * que coinciden. Así «overwrite contra cualquier escritura en la misma partición» (A5) aplica en ambos órdenes y con todas las
 * políticas. Decisión documentada: retry NO rebasa un overwrite concurrente sobre la misma partición; aborta por conflicto
 * (reconciliar semánticamente un borrado con filas nuevas del overwrite no es seguro: podría borrar datos que el borrador nunca vio).
 */
import { describe, expect, it } from 'vitest';
import type { ConflictPolicy, Row } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import { createTable, publish, stage } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import type { TableState, TableWriteRequest } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import { TABLE, VENTAS, ins, ok, reqOf, rowsAt, testIO, txns } from './wll-b2-helpers';

const row = (txn: string, importe: number, fecha: string): Row => ({ txn, cliente: 'C01', importe, fecha });
const P1 = '2026-10-01', P2 = '2026-10-02';

function v1(): TableState {
  const c = createTable({ tableId: TABLE, schema: VENTAS, partitionSpec: ['fecha'], rowsPerFile: 10 });
  if (c.status !== 'ok') throw new Error(c.reason);
  return ok(c.state, { kind: 'append', changes: [ins(row('A1', 10, P1)), ins(row('A2', 20, P1)), ins(row('B1', 5, P2))] });
}

type Mode = { mode: 'cow' | 'mor'; deleteKind?: 'position' | 'equality' };
const MODES: Array<[string, Mode]> = [
  ['CoW', { mode: 'cow' }], ['MoR posición', { mode: 'mor', deleteKind: 'position' }], ['MoR igualdad', { mode: 'mor', deleteKind: 'equality' }],
];
const POLICIES: ConflictPolicy[] = ['abort', 'retry', 'fail-on-any'];

const overwriteReq = (policy: ConflictPolicy): Partial<TableWriteRequest> & Pick<TableWriteRequest, 'kind' | 'changes'> => ({
  kind: 'overwrite', baseVersion: 1, writerId: 'OW', policy, overwritePartition: { fecha: P1 }, changes: [ins(row('A2', 99, P1)), ins(row('A3', 30, P1))],
});
const deleteReq = (m: Mode, policy: ConflictPolicy): Partial<TableWriteRequest> & Pick<TableWriteRequest, 'kind' | 'changes'> => ({
  kind: 'delete', baseVersion: 1, writerId: 'DEL', policy, changes: [{ op: 'delete', key: ['A2'] }], ...m,
});

describe('R5 N3 · overwrite de partición vs borrado en la misma partición (ambos órdenes × políticas × modos)', () => {
  for (const [label, m] of MODES) {
    for (const policy of POLICIES) {
      it(`${label} · ${policy}: el borrado preparado sobre V1 no se confirma tras el overwrite y no borra filas nuevas`, () => {
        const s0 = v1();
        const d = stage(s0, reqOf(deleteReq(m, policy)), testIO);
        const o = stage(d.state, reqOf(overwriteReq('abort')), testIO);
        const po = publish(o.state, o.handle);
        expect(po.outcome).toMatchObject({ status: 'committed', versionId: 2 });
        const pd = publish(po.state, d.handle);
        expect(pd.outcome.status).toBe('aborted');
        expect(pd.outcome).toMatchObject({ reason: 'conflict' });
        expect(pd.state.meta.current).toBe(2);
        // La fila A2 NUEVA del overwrite sigue viva (importe 99).
        const rows = rowsAt(pd.state, 'current');
        expect(txns(rows)).toEqual(['A2', 'A3', 'B1']);
        expect(rows.find((r) => r['txn'] === 'A2')!['importe']).toBe(99);
        // Evidencia: nunca «sin conflicto lógico» ni conflictKeys vacío.
        const detail = (pd.outcome as { detail: string }).detail;
        expect(detail).not.toContain('sin conflicto lógico');
        expect((pd.outcome as { conflictKeys?: string[] }).conflictKeys?.length ?? 0).toBeGreaterThan(0);
        if (policy !== 'fail-on-any') expect(((pd.outcome as unknown as { conflictKeys: string[] }).conflictKeys).join('|')).toMatch(/partición fecha=2026-10-01|clave/);
      });
      it(`${label} · ${policy}: orden inverso (borrado primero, overwrite después) también conflicta salvo fail-on-any/abort que ya abortan`, () => {
        const s0 = v1();
        const o = stage(s0, reqOf(overwriteReq(policy)), testIO);
        const d = stage(o.state, reqOf(deleteReq(m, 'abort')), testIO);
        const pd = publish(d.state, d.handle);
        expect(pd.outcome).toMatchObject({ status: 'committed', versionId: 2 });
        const po = publish(pd.state, o.handle);
        expect(po.outcome.status).toBe('aborted');
        expect(po.outcome).toMatchObject({ reason: 'conflict' });
        expect(po.state.meta.current).toBe(2);
        expect(txns(rowsAt(po.state, 'current'))).toEqual(['A1', 'B1']);
        expect((po.outcome as { detail: string }).detail).not.toContain('sin conflicto lógico');
        expect((po.outcome as { conflictKeys?: string[] }).conflictKeys?.length ?? 0).toBeGreaterThan(0);
      });
    }
  }

  it('la huella del borrado MoR por igualdad incluye la partición de las filas coincidentes y el overwrite registra sus claves', () => {
    const s0 = v1();
    const d = stage(s0, reqOf(deleteReq({ mode: 'mor', deleteKind: 'equality' }, 'retry')), testIO);
    expect(d.handle.footprint.targetFiles).toEqual([]);
    expect(d.handle.footprint.partitions).toEqual(['fecha=2026-10-01']);
    const o = stage(s0, reqOf(overwriteReq('retry')), testIO);
    expect([...o.handle.footprint.insertKeys].sort()).toEqual([JSON.stringify(['A2']), JSON.stringify(['A3'])]);
  });

  it('un borrado por igualdad en OTRA partición no conflicta con el overwrite y se rebasa (retry) sin tocar las filas del overwrite', () => {
    const s0 = v1();
    const d = stage(s0, reqOf({ kind: 'delete', baseVersion: 1, writerId: 'DEL', policy: 'retry', mode: 'mor', deleteKind: 'equality', changes: [{ op: 'delete', key: ['B1'] }] }), testIO);
    const o = stage(d.state, reqOf(overwriteReq('abort')), testIO);
    const po = publish(o.state, o.handle);
    const pd = publish(po.state, d.handle);
    expect(pd.outcome).toMatchObject({ status: 'committed', retries: 1 });
    const rows = rowsAt(pd.state, 'current');
    expect(txns(rows)).toEqual(['A2', 'A3']);
    expect(rows.find((r) => r['txn'] === 'A2')!['importe']).toBe(99);
  });
});

describe('R5 N3 · overwrite sin partición (tabla completa) y borrado por igualdad', () => {
  it('overwrite de tabla completa vs borrado MoR por igualdad con retry conflicta', () => {
    const s0 = v1();
    const d = stage(s0, reqOf(deleteReq({ mode: 'mor', deleteKind: 'equality' }, 'retry')), testIO);
    const o = stage(d.state, reqOf({ kind: 'overwrite', baseVersion: 1, writerId: 'OW', policy: 'abort', changes: [ins(row('A2', 77, P1))] }), testIO);
    const po = publish(o.state, o.handle);
    const pd = publish(po.state, d.handle);
    expect(pd.outcome).toMatchObject({ status: 'aborted', reason: 'conflict' });
    expect(rowsAt(pd.state, 'current').map((r) => r['importe'])).toEqual([77]);
  });
});
