/** R1-01: un null en una columna de partición opcional se materializa como null (no como '__null__' ni 'null') en B1 y B2 y coincide con el oráculo. */
import { describe, expect, it } from 'vitest';
import type { OracleSource } from '../src/simulations/warehouse-lake-lakehouse/domain/reference';
import { compareWithOracle } from '../src/simulations/warehouse-lake-lakehouse/domain/reference';
import type { Row, Schema } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import { runQuery } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import type { ExecContext } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import { createFileIO } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/formats';
import { createStore, putObject } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/objectStore';
import { partitionPath } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/partitioning';
import { commitWrite, createTable, tableReader } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import type { Query } from '../src/simulations/warehouse-lake-lakehouse/domain/types';

const SCHEMA: Schema = {
  id: 0, keyIds: [0],
  fields: [
    { id: 0, name: 'txn', type: 'string', required: true }, { id: 1, name: 'canal', type: 'string', required: false },
    { id: 2, name: 'importe', type: 'long', required: true },
  ],
};
const ROWS: Row[] = [{ txn: 'A', canal: 'web', importe: 10 }, { txn: 'B', canal: null, importe: 20 }, { txn: 'C', canal: 'tienda', importe: 30 }];
const ORACLE: OracleSource = { kind: 'history', history: { schema: SCHEMA, initial: ROWS, entries: [] } };
const q = (p: Partial<Query>): Query => ({ table: 't', select: [], filters: [], groupBy: [], aggregates: [], ...p });
const QUERIES: Record<string, Query> = {
  'count(*) canal != web': q({ aggregates: [{ fn: 'count', column: '*' }], filters: [{ column: 'canal', op: '!=', value: 'web' }] }),
  'group by canal': q({ select: ['canal'], groupBy: ['canal'], aggregates: [{ fn: 'sum', column: 'importe' }] }),
  'canal = web': q({ aggregates: [{ fn: 'count', column: '*' }], filters: [{ column: 'canal', op: '=', value: 'web' }] }),
  'detalle': q({ select: ['txn', 'canal'] }),
};

function b2(): ExecContext {
  const c = createTable({ tableId: 't', schema: SCHEMA, partitionSpec: ['canal'] });
  if (c.status !== 'ok') throw new Error(c.reason);
  const w = commitWrite(c.state, { tableId: 't', writerId: 'w', baseVersion: 0, kind: 'append', mode: 'cow', policy: 'abort', changes: ROWS.map((row) => ({ op: 'insert' as const, row })) }, createFileIO());
  if (w.outcome.status !== 'committed') throw new Error(w.outcome.detail);
  return { profile: 'lakehouse', store: w.state.store, reader: tableReader(w.state) };
}
function b1(): ExecContext {
  const io = createFileIO();
  let store = createStore();
  ROWS.forEach((row, i) => {
    const value = row['canal'] === null ? '__null__' : String(row['canal']);
    const path = partitionPath('lake/t', { canal: value }, ['canal'], `f${i}.parquet`);
    const file = io.build({ path, format: 'parquet', schema: SCHEMA, rows: [row], partitionSpec: ['canal'], rowsPerGroup: 1, fileVersion: 1, writtenAt: 1 });
    const r = putObject(store, file);
    if (!r.ok) throw new Error(r.reason);
    store = r.store;
  });
  return { profile: 'lake', store, lake: { kind: 'listing', location: 'lake/t/', schema: SCHEMA, partitionSpec: ['canal'] } };
}

describe.each([['B1 (Lake, partición en la ruta)', b1], ['B2 (formato de tabla)', b2]] as const)('R1-01 · %s', (_n, mk) => {
  for (const [label, query] of Object.entries(QUERIES)) {
    it(`${label}: coincide con el oráculo`, () => {
      const r = runQuery(query, mk());
      expect(r.status).toBe('ok');
      expect(compareWithOracle(query, ORACLE, r).kind).toBe('equivalent');
    });
  }
  it('el null de la partición se lee como null, nunca como el texto del centinela', () => {
    const r = runQuery(QUERIES['detalle']!, mk());
    expect(r.status === 'ok' && r.rows.find((x) => x['txn'] === 'B')?.['canal']).toBeNull();
    expect(JSON.stringify(r.status === 'ok' ? r.rows : r)).not.toMatch(/__null__|"null"/);
  });
});
