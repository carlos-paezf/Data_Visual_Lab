/** R1-03: OpenFile compara la versión de la referencia con la del objeto del almacén y la deja en la traza y en el veredicto. */
import { describe, expect, it } from 'vitest';
import type { DataFile } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import { isDataFile } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import { compareWithOracle } from '../src/simulations/warehouse-lake-lakehouse/domain/reference';
import type { OracleSource } from '../src/simulations/warehouse-lake-lakehouse/domain/reference';
import { runQuery } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import { FACT_SCHEMA, S0_INITIAL_ROWS } from '../src/simulations/warehouse-lake-lakehouse/domain/scenario';
import { createFileIO } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/formats';
import { commitWrite, createTable, tableReader } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import type { TableState } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import type { Query } from '../src/simulations/warehouse-lake-lakehouse/domain/types';

function loaded(): TableState {
  const c = createTable({ tableId: 'fact_ventas', schema: FACT_SCHEMA, rowsPerFile: 2, rowsPerGroup: 2 });
  if (c.status !== 'ok') throw new Error(c.reason);
  const r = commitWrite(c.state, { tableId: 'fact_ventas', writerId: 'w', baseVersion: 0, kind: 'append', mode: 'cow', policy: 'abort', changes: S0_INITIAL_ROWS.map((row) => ({ op: 'insert' as const, row })) }, createFileIO());
  if (r.outcome.status !== 'committed') throw new Error(r.outcome.detail);
  return r.state;
}
/** Reescribe un objeto FUERA del protocolo: sube su fileVersion y cambia (o no) los datos; el manifiesto no se entera. */
function rewrite(s: TableState, firstPath: boolean, change: (f: DataFile) => DataFile): TableState {
  const path = s.meta.versions.find((v) => v.id === s.meta.current)!.manifest[firstPath ? 0 : 1]!.path;
  const o = s.store.objects.get(path);
  if (!o || !isDataFile(o)) throw new Error('sin archivo');
  const objects = new Map(s.store.objects);
  objects.set(path, change({ ...o, fileVersion: o.fileVersion + 1 }));
  return { ...s, store: { objects } };
}
const sumQ: Query = { table: 'fact_ventas', select: [], filters: [], groupBy: [], aggregates: [{ fn: 'sum', column: 'importe' }] };
const ctxOf = (s: TableState) => ({ profile: 'lakehouse' as const, store: s.store, reader: tableReader(s) });
const oracleOf = (rows: readonly Record<string, unknown>[]): OracleSource => ({ kind: 'history', history: { schema: FACT_SCHEMA, initial: rows as never, entries: [] } });

describe('R1-03 · versión del archivo abierto frente a la declarada', () => {
  it('un archivo reescrito fuera del protocolo que SE ABRE queda en la traza y en el veredicto (equivalente con nota)', () => {
    const s = rewrite(loaded(), true, (f) => f); // misma información, otra versión
    const r = runQuery(sumQ, ctxOf(s));
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.trace.versionMismatches?.length).toBe(1);
    const v = compareWithOracle(sumQ, oracleOf(S0_INITIAL_ROWS), r);
    expect(v.kind).toBe('equivalent');
    expect(v.kind === 'equivalent' && v.notes?.[0]).toMatch(/versión del archivo distinta/);
  });
  it('si además cambió el contenido, el veredicto es divergente y su motivo cita la versión', () => {
    const s = rewrite(loaded(), true, (f) => ({ ...f, groups: f.groups.map((g, i) => (i === 0 ? { ...g, columns: { ...g.columns, importe: g.columns['importe']!.map(() => 1) } } : g)) }));
    const r = runQuery(sumQ, ctxOf(s));
    const v = compareWithOracle(sumQ, oracleOf(S0_INITIAL_ROWS), r);
    expect(v.kind).toBe('divergent');
    expect(v.kind === 'divergent' && v.reason).toMatch(/versión del archivo distinta/);
  });
  it('sin reescritura no hay nota ni campo en la traza', () => {
    const r = runQuery(sumQ, ctxOf(loaded()));
    expect(r.status === 'ok' && r.trace.versionMismatches).toBeUndefined();
    expect(compareWithOracle(sumQ, oracleOf(S0_INITIAL_ROWS), r)).toEqual({ kind: 'equivalent' });
  });
  it('LIMITACIÓN declarada: un archivo reescrito que se descarta SIN abrirse no se registra; solo lo detecta el oráculo', () => {
    // El manifiesto dice que el segundo archivo no contiene la fecha 2026-12-05; fuera del protocolo ahora sí la contiene.
    const base = loaded();
    const s = rewrite(base, false, (f) => ({ ...f, groups: f.groups.map((g, i) => (i === 0 ? { ...g, columns: { ...g.columns, fecha: g.columns['fecha']!.map(() => '2026-12-05') } } : g)) }));
    const q: Query = { ...sumQ, filters: [{ column: 'fecha', op: '=', value: '2026-12-05' }] };
    const r = runQuery(q, ctxOf(s));
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.trace.versionMismatches).toBeUndefined(); // no se abrió: la política segura no puede verlo
    const truth = S0_INITIAL_ROWS.map((row, i) => (i >= 2 ? { ...row, fecha: '2026-12-05' } : row));
    expect(compareWithOracle(q, oracleOf(truth), r).kind).toBe('divergent');
  });
});
