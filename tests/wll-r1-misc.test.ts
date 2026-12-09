/** Regresiones R1-04, R1-05, R1-06, R1-07, R1-08, R1-09 y R1-13. */
import { describe, expect, it, vi } from 'vitest';
import { ceilDiv1000, quantitiesOf } from '../src/simulations/warehouse-lake-lakehouse/domain/cost';
import type { WorkloadComponent } from '../src/simulations/warehouse-lake-lakehouse/domain/cost';
import { profileDemand } from '../src/simulations/warehouse-lake-lakehouse/domain/cost';
import { runQuery } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import { S2_PARTITION_SPEC, S2_QUERY, S2_ROWS, S2_SCHEMA, S2_TABLE } from '../src/simulations/warehouse-lake-lakehouse/domain/scenario';
import { createFileIO } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/formats';
import { commitWrite, createTable, tableReader } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import type { TableState } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import type { Query } from '../src/simulations/warehouse-lake-lakehouse/domain/types';
import { S0_ROWS, ins, mk, ok, upd, del, reqOf, testIO, txns, rowsAt, byTxn } from './wll-b2-helpers';
import { commit } from './wll-b2-helpers';
import { publish, stage } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import type { TableWriteRequest } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import { s2Context } from '../src/simulations/warehouse-lake-lakehouse/domain/cost';

/* ───── R1-13: cifras A1 recorriendo el formato de tabla B2 real ───── */
function s2Table(profile: 'lakehouse' | 'warehouse'): TableState {
  const c = createTable({
    tableId: S2_TABLE, schema: S2_SCHEMA, partitionSpec: S2_PARTITION_SPEC, rowsPerFile: 4, rowsPerGroup: 2,
    fileFormat: profile === 'warehouse' ? 'segment' : 'parquet',
  } as never);
  if (c.status !== 'ok') throw new Error(c.reason);
  const w = commitWrite(c.state, { tableId: S2_TABLE, writerId: 'w', baseVersion: 0, kind: 'append', mode: 'cow', policy: 'abort', changes: S2_ROWS.map((row) => ({ op: 'insert' as const, row })) }, createFileIO());
  if (w.outcome.status !== 'committed') throw new Error(w.outcome.detail);
  return w.state;
}
describe.each(['lakehouse', 'warehouse'] as const)('R1-13 · A1 sobre la tabla B2 real (%s)', (profile) => {
  it('la tabla real da los mismos contadores que el manifiesto fabricado (s2Context) y el resultado esperado', () => {
    const s = s2Table(profile);
    const real = runQuery(S2_QUERY, { profile, store: s.store, reader: tableReader(s) }, { formatHint: profile === 'warehouse' ? 'segment' : 'parquet' });
    expect(real.status).toBe('ok');
    if (real.status !== 'ok') return;
    const fab = s2Context(profile);
    const sim = runQuery(S2_QUERY, fab.ctx, { formatHint: fab.format });
    expect(sim.status).toBe('ok');
    if (sim.status !== 'ok') return;
    const pick = (t: typeof real.trace.totals) => ({ cand: t.filesCandidates, part: t.filesSkippedByPartition, stats: t.filesSkippedByStats, opened: t.filesOpened });
    expect(pick(real.trace.totals)).toEqual(pick(sim.trace.totals));
    expect(real.rows).toEqual(sim.rows);
    expect(profileDemand(profile, 'selective').filesOpened).toBe(real.trace.totals.filesOpened);
  });
});

/* ───── R1-04: cada operador muestra solo los predicados que usa ───── */
describe('R1-04 · predicados por operador en el plan', () => {
  it('PartitionPrune solo muestra los de partición; FileSkip y RowGroupSkip solo los de estadísticas; Filter todos', () => {
    const s = s2Table('lakehouse');
    const r = runQuery(S2_QUERY, { profile: 'lakehouse', store: s.store, reader: tableReader(s) });
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    const preds = (k: string) => r.plan.operators.find((o) => o.kind === k)?.params['predicates'];
    expect(preds('PartitionPrune')).toEqual(['mes = 2026-12']);
    expect(preds('FileSkip')).toEqual(['importe >= 100000']);
    expect(preds('RowGroupSkip')).toEqual(['importe >= 100000']);
    expect(preds('Filter')).toEqual(['mes = 2026-12', 'importe >= 100000']);
  });
});

/* ───── R1-05: dos merge que insertan la misma clave nueva conflictúan por clave ───── */
const base = (): TableState => ok(mk({ rowsPerFile: 2 }), { kind: 'append', changes: S0_ROWS.map(ins) });
type P = Partial<TableWriteRequest> & Pick<TableWriteRequest, 'kind' | 'changes'>;
function race(s: TableState, a: P, b: P) {
  const sa = stage(s, reqOf({ baseVersion: 1, writerId: 'A', policy: 'retry', ...a }), testIO);
  const sb = stage(sa.state, reqOf({ baseVersion: 1, writerId: 'B', policy: 'retry', ...b }), testIO);
  const pa = publish(sb.state, sa.handle);
  return { pa, pb: publish(pa.state, sb.handle) };
}
describe('R1-05 · merge contra merge con la misma clave nueva', () => {
  const T9 = { txn: 'T009', cliente: 'C02', importe: 40000, fecha: '2026-12-05' };
  it('conflicta por clave (y no deja dos filas T009)', () => {
    const { pa, pb } = race(base(), { kind: 'merge', changes: [ins(T9)] }, { kind: 'merge', changes: [ins({ ...T9, importe: 1 })] });
    expect(pa.outcome.status).toBe('committed');
    expect(pb.outcome).toMatchObject({ status: 'aborted', reason: 'conflict' });
    if (pb.outcome.status === 'aborted') expect(pb.outcome.conflictKeys.some((k) => k.startsWith('clave '))).toBe(true);
    expect(txns(rowsAt(pb.state, 'current')).filter((t) => t === 'T009')).toHaveLength(1);
  });
  it('claves nuevas distintas siguen sin conflicto', () => {
    const { pb } = race(base(), { kind: 'merge', changes: [ins(T9)] }, { kind: 'merge', changes: [ins({ ...T9, txn: 'T010' })] });
    expect(pb.outcome).toMatchObject({ status: 'committed', retries: 1 });
  });
});

/* ───── R1-06: la compactación descarta borrados por igualdad cuyos objetivos se reescribieron ───── */
describe('R1-06 · compactación y archivos de borrado por igualdad', () => {
  it('tras compactar todos los archivos, el borrado por igualdad ya no se conserva y las filas son las mismas', () => {
    let s = ok(mk({ rowsPerFile: 1 }), { kind: 'append', changes: S0_ROWS.map(ins) });
    s = ok(s, { kind: 'delete', changes: [del('T001')], mode: 'mor', deleteKind: 'equality' });
    const before = txns(rowsAt(s, 'current'));
    const c = commit(s, { kind: 'compact', changes: [], baseVersion: s.meta.current ?? 0 });
    expect(c.outcome.status).toBe('committed');
    const cur = c.state.meta.versions.find((v) => v.id === c.state.meta.current)!;
    expect(cur.deleteFiles).toHaveLength(0);
    expect(txns(rowsAt(c.state, 'current'))).toEqual(before);
    expect(before).not.toContain('T001');
  });
  it('si queda algún archivo anterior sin reescribir, el borrado se conserva', () => {
    let s = ok(mk({ rowsPerFile: 1 }), { kind: 'append', changes: S0_ROWS.map(ins) });
    s = ok(s, { kind: 'delete', changes: [del('T001')], mode: 'mor', deleteKind: 'equality' });
    const c = commit(s, { kind: 'compact', changes: [], baseVersion: s.meta.current ?? 0, targetFileBytes: 1 });
    // targetFileBytes mínimo: ningún archivo es «pequeño», no hay nada que compactar.
    expect(c.outcome.status).toBe('aborted');
  });
});

/* ───── R1-07: PartitionPrune no descarta archivos sin valor de partición ───── */
describe('R1-07 · archivo sin valor de partición no se descarta', () => {
  it('un archivo suelto (partition null) se abre aunque el filtro sea sobre la columna de partición', () => {
    const s = s2Table('lakehouse');
    const ver = s.meta.versions.find((v) => v.id === s.meta.current)!;
    const strip = ver.manifest.map((f, i) => (i === 0 ? { ...f, partition: null } : f));
    const mutated: TableState = { ...s, meta: { ...s.meta, versions: s.meta.versions.map((v) => (v.id === ver.id ? { ...v, manifest: strip } : v)) } };
    const q: Query = { table: S2_TABLE, select: [], filters: [{ column: 'mes', op: '=', value: '2026-12' }], groupBy: [], aggregates: [{ fn: 'count', column: '*' }] };
    const r = runQuery(q, { profile: 'lakehouse', store: mutated.store, reader: tableReader(mutated) });
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    const f0 = strip[0]!.path;
    expect(r.trace.files.find((f) => f.path === f0)?.decision).toBe('read');
    expect(r.trace.files.find((f) => f.path === f0)?.mechanism).not.toBe('partition');
  });
});

/* ───── R1-08: cálculo entero de las lecturas ───── */
describe('R1-08 · ceil(consultas × bytes × escala / 1000) sin coma flotante', () => {
  it('100 consultas × 70 B = 7 kB (en coma flotante daba 8)', () => {
    expect(ceilDiv1000(100, 70, 1)).toBe(7);
    expect(100 * ((70 * 1) / 1000)).toBeGreaterThan(7); // el error de representación que se evita
  });
  it('coincide con el cálculo exacto en BigInt para un barrido', () => {
    for (let q = 0; q <= 300; q += 7) for (let b = 0; b <= 400; b += 13) for (let c = 1; c <= 6; c++) {
      const exact = Number((BigInt(q) * BigInt(b) * BigInt(c) + 999n) / 1000n);
      expect(ceilDiv1000(q, b, c)).toBe(exact);
    }
  });
  it('quantitiesOf.read usa el cálculo entero', () => {
    const d = profileDemand('lakehouse', 'selective');
    const comp: WorkloadComponent = { id: 'c', label: 'c', storedKB: 1, writtenKB: 1, queries: 100, queryClass: 'selective', queryScale: 1, peakClients: 1, latencyTargetMs: null } as never;
    const exact = Number((100n * BigInt(d.bytesSimulated) + 999n) / 1000n);
    expect(quantitiesOf(comp, 'lakehouse').read).toBe(exact);
  });
});

/* ───── R1-09: consulta fallida → costo null con motivo ───── */
vi.mock('../src/simulations/warehouse-lake-lakehouse/domain/query/executor', async (orig) => {
  const m = await orig<typeof import('../src/simulations/warehouse-lake-lakehouse/domain/query/executor')>();
  return { ...m, executePlan: (...a: Parameters<typeof m.executePlan>) => ((globalThis as { __failQuery?: boolean }).__failQuery ? ({ status: 'error', kind: 'invalid-query', detail: 'forzada', failedAt: null, plan: a[0] } as never) : m.executePlan(...a)) };
});
describe('R1-09 · laboratorio con consulta fallida', () => {
  it('el costo es null con motivo y sin líneas (no 0 silencioso); con consulta correcta sigue calculándose', async () => {
    const { labExecute, LAB_DEFAULTS } = await import('../src/simulations/warehouse-lake-lakehouse/domain/lab');
    const g = globalThis as { __failQuery?: boolean };
    g.__failQuery = false;
    const good = labExecute({ ...LAB_DEFAULTS, records: 200 });
    expect(good.status).toBe('ok');
    if (good.status === 'ok') expect(good.measured.totalCostMilli).not.toBeNull();
    g.__failQuery = true;
    const bad = labExecute({ ...LAB_DEFAULTS, records: 200 });
    g.__failQuery = false;
    expect(bad.status).toBe('ok');
    if (bad.status !== 'ok') return;
    expect(bad.measured.totalCostMilli).toBeNull();
    expect(bad.measured.costLines).toHaveLength(0);
    expect(bad.measured.costReason).toMatch(/consulta/);
  });
});
void byTxn; void upd;
