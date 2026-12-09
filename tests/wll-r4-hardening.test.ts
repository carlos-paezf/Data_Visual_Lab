/** Regresiones R4-01, R4-03 a R4-08 (QA adversarial): entradas hostiles → resultado controlado, nunca una excepción ni un bucle. */
import { describe, expect, it } from 'vitest';
import { chapterById, variantsOf } from '../src/simulations/warehouse-lake-lakehouse/content/chapters';
import { DEFAULT_COST_MODEL, withPrice } from '../src/simulations/warehouse-lake-lakehouse/domain/cost';
import { validateComputeConfig } from '../src/simulations/warehouse-lake-lakehouse/domain/compute';
import type { LabMeasured } from '../src/simulations/warehouse-lake-lakehouse/domain/lab';
import { evaluateHypothesis } from '../src/simulations/warehouse-lake-lakehouse/domain/lab';
import { runIncident } from '../src/simulations/warehouse-lake-lakehouse/domain/incidents';
import { gcd, reduceRatio } from '../src/simulations/warehouse-lake-lakehouse/domain/numeric';
import { runQuery } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import { validateQueryShape } from '../src/simulations/warehouse-lake-lakehouse/domain/query/validate';
import { compareWithOracle } from '../src/simulations/warehouse-lake-lakehouse/domain/reference';
import type { OracleSource } from '../src/simulations/warehouse-lake-lakehouse/domain/reference';
import type { Row, Schema } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import { createFileIO, coerceValue } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/formats';
import { commitWrite, createTable, tableReader } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import type { Query } from '../src/simulations/warehouse-lake-lakehouse/domain/types';
import { E_BUILDERS_16 } from '../src/simulations/warehouse-lake-lakehouse/integration/scenarios-e16';
import { labRunFor } from '../src/simulations/warehouse-lake-lakehouse/state/lab';
import { playback, useWll } from '../src/simulations/warehouse-lake-lakehouse/state/store';

const hostile = (): never => new Proxy({}, { get() { throw new Error('getter hostil'); }, ownKeys() { throw new Error('claves hostiles'); }, has() { throw new Error('has hostil'); } }) as never;
const evilText = { toString() { throw new Error('toString hostil'); } } as never;

describe('R4-01 · constructores del capítulo 16', () => {
  it.each(['E16-lab', 'E16-incident'] as const)('%s con opciones hostiles devuelve rejected y no lanza', (k) => {
    expect(() => E_BUILDERS_16[k]!(hostile())).not.toThrow();
    expect(E_BUILDERS_16[k]!(hostile()).status).toBe('rejected');
  });
});

describe('R4-03 · el oráculo no declara divergencia por una consulta inválida', () => {
  const SCHEMA: Schema = {
    id: 0, keyIds: [0],
    fields: [{ id: 0, name: 'txn', type: 'string', required: true }, { id: 1, name: 'activo', type: 'bool', required: true }, { id: 2, name: 'importe', type: 'long', required: true }],
  };
  const ROWS: Row[] = [{ txn: 'A', activo: true, importe: 1 }, { txn: 'B', activo: false, importe: 2 }];
  const ORACLE: OracleSource = { kind: 'history', history: { schema: SCHEMA, initial: ROWS, entries: [] } };
  const c = createTable({ tableId: 't', schema: SCHEMA });
  if (c.status !== 'ok') throw new Error(c.reason);
  const w = commitWrite(c.state, { tableId: 't', writerId: 'w', baseVersion: 0, kind: 'append', mode: 'cow', policy: 'abort', changes: ROWS.map((row) => ({ op: 'insert' as const, row })) }, createFileIO());
  const ctx = { profile: 'lakehouse' as const, store: w.state.store, reader: tableReader(w.state) };
  const base: Query = { table: 't', select: [], filters: [], groupBy: [], aggregates: [] };
  const CASES: Record<string, Query> = {
    'filtro < sobre bool': { ...base, select: ['txn'], filters: [{ column: 'activo', op: '<', value: true }] },
    'max sobre bool': { ...base, aggregates: [{ fn: 'max', column: 'activo' }] },
    'salidas duplicadas sin alias': { ...base, aggregates: [{ fn: 'count', column: '*' }, { fn: 'count', column: '*' }] },
    'in vacío': { ...base, select: ['txn'], filters: [{ column: 'txn', op: 'in', value: [] }] },
  };
  for (const [label, q] of Object.entries(CASES)) {
    it(`${label}: not-evaluable con motivo`, () => {
      const r = runQuery(q, ctx);
      expect(r.status).toBe('error');
      const v = compareWithOracle(q, ORACLE, r);
      expect(v.kind).toBe('not-evaluable');
      expect(v.kind === 'not-evaluable' && v.reason.length).toBeGreaterThan(10);
    });
  }
});

describe('R4-04 · gcd', () => {
  it('con no enteros seguros devuelve NaN sin iterar; con enteros funciona', () => {
    expect(gcd(1.5, 2)).toBeNaN();
    expect(gcd(2 ** 60, 3)).toBeNaN();
    expect(gcd(Number.NaN, 3)).toBeNaN();
    expect(gcd(Infinity, 3)).toBeNaN();
    expect(gcd(12, -18)).toBe(6);
    expect(reduceRatio(6, 4)).toEqual({ num: 3, den: 2 });
  });
});

describe('R4-05 · puntos de entrada con parámetro unknown', () => {
  it('validateComputeConfig, validateQueryShape, runIncident y coerceValue no lanzan', () => {
    expect(validateComputeConfig(hostile()).ok).toBe(false);
    expect(validateQueryShape(hostile()).ok).toBe(false);
    expect(runIncident(evilText).status).toBe('error');
    const r = coerceValue({ toString() { throw new Error('x'); } } as never, 'text', 'string');
    expect(r.ok).toBe(false);
  });
});

describe('R4-06 · runLab descarta el resultado si cambió el contexto', () => {
  it('cambiar de capítulo mientras corre no reposiciona la reproducción ni cambia la selección', async () => {
    const st = useWll.getState();
    st.setChapter(16);
    const pending = useWll.getState().runLab();
    useWll.getState().setChapter(1);
    const labAfter = useWll.getState().lab;
    const pos = playback.getSnapshot().position;
    await pending;
    expect(useWll.getState().chapterId).toBe(1);
    expect(useWll.getState().lab).toBe(labAfter);
    expect(playback.getSnapshot().position).toBe(pos);
    expect(useWll.getState().labRunning).toBe(false);
  });
  it('resetLab durante la ejecución tampoco se pisa', async () => {
    useWll.getState().setChapter(16);
    useWll.getState().setLabDraft({ params: { records: 321 } });
    const pending = useWll.getState().runLab();
    useWll.getState().resetLab();
    const labAfter = useWll.getState().lab;
    await pending;
    expect(useWll.getState().lab).toBe(labAfter);
    expect(useWll.getState().labDraft.params['records']).not.toBe(321);
  });
});

describe('R4-07 · withPrice', () => {
  it.each([Number.NaN, Infinity, -1, 1.5, 2 ** 60])('rechaza %s con motivo', (v) => {
    expect(() => withPrice(DEFAULT_COST_MODEL, 'storage', null, v)).toThrow(/precio no válido/);
  });
  it('acepta 0 y enteros seguros', () => {
    expect(withPrice(DEFAULT_COST_MODEL, 'storage', 'lake', 0).prices.storage.lake).toBe(0);
    expect(withPrice(DEFAULT_COST_MODEL, 'storage', 'lake', 7).prices.storage.lake).toBe(7);
  });
});

describe('R4-08 · store y laboratorio ante valores no primitivos', () => {
  it('setChapter con un valor hostil no lanza y devuelve false', () => {
    expect(() => useWll.getState().setChapter(evilText)).not.toThrow();
    expect(useWll.getState().setChapter(evilText)).toBe(false);
    expect(useWll.getState().setChapter({} as never)).toBe(false);
  });
  it('setLabDraft con parches hostiles no lanza y la hipótesis se valida contra la lista de métricas', () => {
    useWll.getState().setChapter(16);
    expect(() => useWll.getState().setLabDraft(hostile())).not.toThrow();
    expect(() => useWll.getState().setLabDraft({ params: hostile() })).not.toThrow();
    useWll.getState().setLabDraft({ hypothesis: { metric: '__proto__', expect: 'lower' } as never });
    expect(useWll.getState().labDraft.hypothesis).toBeNull();
    useWll.getState().setLabDraft({ hypothesis: { metric: 'filesOpened', expect: 'lower' } });
    expect(useWll.getState().labDraft.hypothesis).toEqual({ metric: 'filesOpened', expect: 'lower' });
  });
  it('evaluateHypothesis con una métrica heredada no evalúa', () => {
    const m = { filesOpened: 1, bytesSimulated: 1, simulatedMs: 1, totalCostMilli: 1 } as unknown as LabMeasured;
    expect(evaluateHypothesis({ metric: 'toString', expect: 'equal' } as never, m, m).holds).toBeNull();
    expect(evaluateHypothesis({ metric: 'filesOpened', expect: 'raro' } as never, m, m).holds).toBeNull();
    expect(evaluateHypothesis({ metric: 'filesOpened', expect: 'equal' }, m, m).holds).toBe(true);
  });
  it('labRunFor no depende de JSON.stringify de los parámetros crudos (un BigInt no rompe la clave)', () => {
    const variant = variantsOf(chapterById(16))[0]!;
    let message = '';
    try {
      labRunFor(variant, { params: { records: 10n, ciclo: (() => { const o: Record<string, unknown> = {}; o['o'] = o; return o; })() }, hypothesis: null, incidentId: 1 } as never);
    } catch (e) {
      message = e instanceof Error ? e.message : String(e);
    }
    expect(message).not.toMatch(/BigInt|circular/i);
  });
});
