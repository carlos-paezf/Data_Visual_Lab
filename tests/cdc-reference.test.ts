import { describe, expect, it } from 'vitest';
import {
  checkAtomicity,
  compareWithExpected,
  expectedState,
  type OracleRow,
  type OracleScript,
  type OracleStatement,
  type OracleTx,
} from '../src/simulations/change-data-capture/domain/reference';
import { createRng } from '../src/shared/random/rng';

// Guion base reescrito a partir de §D.2 y A4 (instantes en ms virtuales).
const baseScript = (): OracleScript => ({
  id: 'base',
  initialAt: 0,
  resolutionMs: 1,
  initial: [
    { txn: 'T001', cliente: 'C01', importe: 100000 },
    { txn: 'T002', cliente: 'C02', importe: 50000 },
    { txn: 'T003', cliente: 'C01', importe: 75000 },
    { txn: 'T007', cliente: 'C03', importe: 55000 },
  ],
  transactions: [
    { txId: 'C101', outcome: 'commit', endAt: 10500, statements: [{ kind: 'insert', at: 10000, row: { txn: 'T008', cliente: 'C04', importe: 20000 } }] },
    { txId: 'C102', outcome: 'commit', endAt: 20500, statements: [{ kind: 'update', at: 20000, key: 'T002', set: { importe: 65000 } }] },
    { txId: 'A201', outcome: 'rollback', endAt: 25500, statements: [{ kind: 'update', at: 25000, key: 'T007', set: { importe: 99000 } }] },
    { txId: 'C103', outcome: 'commit', endAt: 30500, statements: [{ kind: 'delete', at: 30000, key: 'T003' }] },
    {
      txId: 'C104',
      outcome: 'commit',
      endAt: 42000,
      statements: [
        { kind: 'update', at: 40000, key: 'T001', set: { importe: 110000 } },
        { kind: 'insert', at: 41000, row: { txn: 'T009', cliente: 'C02', importe: 40000 } },
      ],
    },
  ],
});

describe('CDC · oráculo · guion base', () => {
  const s = baseScript();

  it('totales intermedios por corte', () => {
    const totals = [0, 10500, 20500, 25500, 30500, 42000].map((at) => expectedState(s, { at }).total);
    expect(totals).toEqual([280000, 300000, 315000, 315000, 240000, 290000]);
    expect(expectedState(s, { at: 0 }).count).toBe(4);
  });

  it('un corte antes del endAt no incluye la transacción; en el endAt exacto sí', () => {
    expect(expectedState(s, { at: 10499 }).total).toBe(280000);
    expect(expectedState(s, { at: 10500 }).total).toBe(300000);
  });

  it('estado final: 5 filas, 290000, T003 ausente, T001 rowVersion 2, A201 sin efecto', () => {
    const e = expectedState(s, { at: 42000 });
    expect(e.error).toBeNull();
    expect(e.count).toBe(5);
    expect(e.total).toBe(290000);
    expect(Object.keys(e.rows).sort()).toEqual(['T001', 'T002', 'T007', 'T008', 'T009']);
    expect(e.rows.T003).toBeUndefined();
    expect(e.rows.T001).toEqual({ cliente: 'C01', importe: 110000, rowVersion: 2 });
    expect(e.rows.T002).toEqual({ cliente: 'C02', importe: 65000, rowVersion: 2 });
    expect(e.rows.T007).toEqual({ cliente: 'C03', importe: 55000, rowVersion: 1 });
    expect(e.rows.T009).toEqual({ cliente: 'C02', importe: 40000, rowVersion: 1 });
    expect(e.committedTxIds).toEqual(['C101', 'C102', 'C103', 'C104']);
    expect(e.abortedTxIds).toEqual(['A201']);
    expect(e.txEffects.A201).toBeUndefined();
    expect(e.txEffects.C104).toEqual(['T001', 'T009']);
    expect(JSON.parse(JSON.stringify(e))).toEqual(e);
  });

  it('el orden del guion no afecta: se ordena por endAt', () => {
    const rev = { ...s, transactions: [...s.transactions].reverse() };
    expect(expectedState(rev, { at: 42000 })).toEqual({ ...expectedState(s, { at: 42000 }) });
  });

  it('desempate por orden del guion con el mismo endAt (borrar y reinsertar → rowVersion 1)', () => {
    const sc: OracleScript = {
      ...s,
      transactions: [
        { txId: 'X1', outcome: 'commit', endAt: 100, statements: [{ kind: 'delete', at: 90, key: 'T001' }] },
        { txId: 'X2', outcome: 'commit', endAt: 100, statements: [{ kind: 'insert', at: 95, row: { txn: 'T001', cliente: 'C09', importe: 1 } }] },
      ],
    };
    const e = expectedState(sc, { at: 100 });
    expect(e.error).toBeNull();
    expect(e.rows.T001).toEqual({ cliente: 'C09', importe: 1, rowVersion: 1 });
    expect(e.committedTxIds).toEqual(['X1', 'X2']);
  });
});

describe('CDC · oráculo · guiones incoherentes', () => {
  const one = (statements: OracleStatement[], outcome: 'commit' | 'rollback' = 'commit', endAt = 50): OracleScript => ({
    ...baseScript(),
    transactions: [{ txId: 'BAD', outcome, endAt, statements }],
  });

  it('UPDATE de clave inexistente', () => {
    const e = expectedState(one([{ kind: 'update', at: 1, key: 'T999', set: { importe: 1 } }]), { at: 100 });
    expect(e.error).toMatchObject({ txId: 'BAD', statementIndex: 0 });
    expect(e.error?.reason).toContain('T999');
  });
  it('DELETE de clave inexistente', () => {
    expect(expectedState(one([{ kind: 'delete', at: 1, key: 'T999' }]), { at: 100 }).error?.reason).toContain('inexistente');
  });
  it('INSERT duplicado (también contra lo escrito por la propia transacción)', () => {
    expect(expectedState(one([{ kind: 'insert', at: 1, row: { txn: 'T001', cliente: 'C', importe: 1 } }]), { at: 100 }).error).not.toBeNull();
    const dup: OracleStatement[] = [
      { kind: 'insert', at: 1, row: { txn: 'N1', cliente: 'C', importe: 1 } },
      { kind: 'insert', at: 2, row: { txn: 'N1', cliente: 'C', importe: 2 } },
    ];
    expect(expectedState(one(dup), { at: 100 }).error).toMatchObject({ statementIndex: 1 });
  });
  it('UPDATE tras DELETE en la misma transacción es incoherente', () => {
    const st: OracleStatement[] = [
      { kind: 'delete', at: 1, key: 'T001' },
      { kind: 'update', at: 2, key: 'T001', set: { importe: 1 } },
    ];
    expect(expectedState(one(st), { at: 100 }).error).toMatchObject({ statementIndex: 1 });
  });
  it('lo incoherente en un rollback o fuera del corte se ignora', () => {
    const bad: OracleStatement[] = [{ kind: 'delete', at: 1, key: 'T999' }];
    expect(expectedState(one(bad, 'rollback'), { at: 100 }).error).toBeNull();
    expect(expectedState(one(bad, 'commit', 500), { at: 100 }).error).toBeNull();
  });
  it('el error no deja efectos parciales de la transacción fallida', () => {
    const st: OracleStatement[] = [
      { kind: 'update', at: 1, key: 'T001', set: { importe: 1 } },
      { kind: 'delete', at: 2, key: 'T999' },
    ];
    const e = expectedState(one(st), { at: 100 });
    expect(e.error).not.toBeNull();
    expect(e.rows.T001.importe).toBe(100000);
    expect(e.total).toBe(280000);
  });
});

describe('CDC · oráculo · compareWithExpected', () => {
  const expected = expectedState(baseScript(), { at: 42000 });
  const good = (): { txn: string; cliente: string; importe: number; rowVersion?: number }[] =>
    Object.entries(expected.rows).map(([txn, r]) => ({ txn, ...r }));

  it('destino correcto: todo match', () => {
    const c = compareWithExpected(expected, good());
    expect(c.converged).toBe(true);
    expect(c.matches).toBe(5);
    expect(c.difference).toBe(0);
  });

  it('incremental sin borrados: T003 extra, 6 filas, 365000, diferencia +75000', () => {
    const target = [
      { txn: 'T001', cliente: 'C01', importe: 110000 },
      { txn: 'T002', cliente: 'C02', importe: 65000 },
      { txn: 'T003', cliente: 'C01', importe: 75000 },
      { txn: 'T007', cliente: 'C03', importe: 55000 },
      { txn: 'T008', cliente: 'C04', importe: 20000 },
      { txn: 'T009', cliente: 'C02', importe: 40000 },
    ];
    const c = compareWithExpected(expected, target);
    expect(c.targetRows).toBe(6);
    expect(c.targetTotal).toBe(365000);
    expect(c.difference).toBe(75000);
    expect(c.extra).toEqual(['T003']);
    expect(c.missing).toEqual([]);
    expect(c.perKey.T003.status).toBe('extra');
    expect(c.converged).toBe(false);
  });

  it('T002 duplicado → duplicate', () => {
    const t = [...good(), { txn: 'T002', cliente: 'C02', importe: 65000 }];
    const c = compareWithExpected(expected, t);
    expect(c.perKey.T002).toEqual({ status: 'duplicate', copies: 2 });
    expect(c.duplicates).toEqual(['T002']);
    expect(c.difference).toBe(65000);
  });

  it('valor distinto → different con detalle; rowVersion solo se compara si viene', () => {
    const t = good().map((r) => (r.txn === 'T001' ? { ...r, importe: 100000, rowVersion: 1 } : r));
    const c = compareWithExpected(expected, t);
    expect(c.perKey.T001.status).toBe('different');
    expect(c.perKey.T001.fields).toEqual([
      { field: 'importe', expected: 110000, actual: 100000 },
      { field: 'rowVersion', expected: 2, actual: 1 },
    ]);
    expect(c.difference).toBe(-10000);
    const sinVersion = good().map(({ rowVersion: _v, ...r }) => r);
    expect(compareWithExpected(expected, sinVersion).converged).toBe(true);
  });

  it('missing y extra a la vez', () => {
    const t = good().filter((r) => r.txn !== 'T008');
    t.push({ txn: 'T777', cliente: 'C', importe: 5, rowVersion: 1 });
    const c = compareWithExpected(expected, t);
    expect(c.missing).toEqual(['T008']);
    expect(c.extra).toEqual(['T777']);
    expect(c.difference).toBe(5 - 20000);
  });
});

describe('CDC · oráculo · checkAtomicity', () => {
  const s = baseScript();
  it('commit con la mitad de C104 → violación partial-transaction', () => {
    const v = checkAtomicity(
      [
        { commitId: 'D1', txIds: ['C101'], effects: [{ txId: 'C101', key: 'T008' }] },
        { commitId: 'D2', txIds: ['C104'], effects: [{ txId: 'C104', key: 'T001' }] },
      ],
      s,
    );
    expect(v).toEqual([{ commitId: 'D2', txId: 'C104', kind: 'partial-transaction', keys: ['T009'] }]);
  });
  it('commits completos y unión de varias transacciones: sin violaciones', () => {
    const v = checkAtomicity(
      [
        {
          commitId: 'D1',
          txIds: ['C101', 'C104'],
          effects: [
            { txId: 'C101', key: 'T008' },
            { txId: 'C104', key: 'T001' },
            { txId: 'C104', key: 'T009' },
          ],
        },
      ],
      s,
    );
    expect(v).toEqual([]);
  });
  it('efectos no declarados, abortadas, desconocidas y divididas', () => {
    const v = checkAtomicity(
      [
        { commitId: 'D1', txIds: ['C102'], effects: [{ txId: 'C102', key: 'T002' }, { txId: 'C103', key: 'T003' }] },
        { commitId: 'D2', txIds: ['A201', 'ZZZ'], effects: [] },
        { commitId: 'D3', txIds: ['C102'], effects: [{ txId: 'C102', key: 'T002' }] },
      ],
      s,
    );
    const kinds = v.map((x) => `${x.commitId}:${x.txId}:${x.kind}`);
    expect(kinds).toEqual(['D1:C103:unexpected-effect', 'D2:A201:aborted-transaction', 'D2:ZZZ:unknown-transaction', 'D3:C102:split-transaction']);
  });
});

/* ---------- Propiedades: segundo método independiente (lista de eventos + arreglo) ---------- */

interface Generated {
  script: OracleScript;
  cut: number;
}

function generate(seed: number): Generated {
  const rng = createRng(seed);
  const keyPool = Array.from({ length: 8 }, (_, i) => `K${i + 1}`);
  const initial: OracleRow[] = rng
    .shuffle(keyPool)
    .slice(0, rng.int(0, 5))
    .map((k) => ({ txn: k, cliente: `C${rng.int(1, 4)}`, importe: rng.int(1, 100) * 1000 }));
  const model = new Map(initial.map((r) => [r.txn, r.importe]));
  const txs: OracleTx[] = [];
  const n = rng.int(1, 12);
  for (let t = 0; t < n; t++) {
    const endAt = (t + 1) * 100; // endAt estrictamente creciente en el orden de generación
    const outcome: 'commit' | 'rollback' = rng.random() < 0.25 ? 'rollback' : 'commit';
    const work = new Map(model);
    const statements: OracleStatement[] = [];
    const count = rng.int(1, 4);
    for (let i = 0; i < count; i++) {
      const at = endAt - 50 + i;
      const absent = keyPool.filter((k) => !work.has(k));
      const present = [...work.keys()];
      const options: string[] = [];
      if (absent.length) options.push('insert');
      if (present.length) options.push('update', 'delete');
      const kind = rng.pick(options);
      if (kind === 'insert') {
        const k = rng.pick(absent);
        const row = { txn: k, cliente: `C${rng.int(1, 4)}`, importe: rng.int(1, 100) * 1000 };
        work.set(k, row.importe);
        statements.push({ kind: 'insert', at, row });
      } else if (kind === 'update') {
        const k = rng.pick(present);
        const importe = rng.int(1, 100) * 1000;
        work.set(k, importe);
        statements.push({ kind: 'update', at, key: k, set: rng.random() < 0.5 ? { importe } : { importe, cliente: `C${rng.int(1, 4)}` } });
      } else {
        const k = rng.pick(present);
        work.delete(k);
        statements.push({ kind: 'delete', at, key: k });
      }
    }
    if (outcome === 'commit') for (const [k, v] of work) model.set(k, v);
    if (outcome === 'commit') for (const k of [...model.keys()]) if (!work.has(k)) model.delete(k);
    txs.push({ txId: `P${t}`, statements, outcome, endAt });
  }
  return { script: { id: `p${seed}`, initial, initialAt: 0, resolutionMs: 1, transactions: rng.shuffle(txs) }, cut: rng.int(0, (n + 1) * 100) };
}

/** Segundo método: lista plana de eventos ordenada por (endAt, posición en guion, sentencia) sobre un arreglo. */
function viaEvents(script: OracleScript, cutAt: number): { rows: { txn: string; cliente: string; importe: number; rowVersion: number }[]; total: number; committed: string[] } {
  interface Ev { endAt: number; txPos: number; stPos: number; txId: string; st: OracleStatement }
  const events: Ev[] = [];
  const committed: { endAt: number; txPos: number; txId: string }[] = [];
  script.transactions.forEach((tx, txPos) => {
    if (tx.outcome !== 'commit' || tx.endAt > cutAt) return;
    committed.push({ endAt: tx.endAt, txPos, txId: tx.txId });
    tx.statements.forEach((st, stPos) => events.push({ endAt: tx.endAt, txPos, stPos, txId: tx.txId, st }));
  });
  events.sort((a, b) => a.endAt - b.endAt || a.txPos - b.txPos || a.stPos - b.stPos);
  committed.sort((a, b) => a.endAt - b.endAt || a.txPos - b.txPos);
  const arr = script.initial.map((r) => ({ txn: r.txn, cliente: r.cliente, importe: r.importe, rowVersion: 1 }));
  for (const ev of events) {
    const key = ev.st.kind === 'insert' ? ev.st.row.txn : ev.st.key;
    const idx = arr.findIndex((r) => r.txn === key);
    if (ev.st.kind === 'insert') {
      if (idx >= 0) throw new Error('generador incoherente');
      arr.push({ ...ev.st.row, rowVersion: 1 });
    } else if (ev.st.kind === 'update') {
      if (idx < 0) throw new Error('generador incoherente');
      arr[idx] = { ...arr[idx], ...ev.st.set, rowVersion: arr[idx].rowVersion + 1 };
    } else {
      if (idx < 0) throw new Error('generador incoherente');
      arr.splice(idx, 1);
    }
  }
  return { rows: arr, total: arr.reduce((a, r) => a + r.importe, 0), committed: committed.map((c) => c.txId) };
}

describe('CDC · oráculo · propiedades con secuencias aleatorias', () => {
  it('expectedState coincide con la reproducción por lista de eventos (300 semillas)', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const { script, cut } = generate(seed);
      const e = expectedState(script, { at: cut });
      const alt = viaEvents(script, cut);
      expect(e.error, `semilla ${seed}`).toBeNull();
      expect(e.count, `semilla ${seed}`).toBe(alt.rows.length);
      expect(e.total, `semilla ${seed}`).toBe(alt.total);
      expect(e.committedTxIds, `semilla ${seed}`).toEqual(alt.committed);
      for (const r of alt.rows) expect(e.rows[r.txn], `semilla ${seed} ${r.txn}`).toEqual({ cliente: r.cliente, importe: r.importe, rowVersion: r.rowVersion });
      expect(compareWithExpected(e, alt.rows).converged, `semilla ${seed}`).toBe(true);
    }
  });

  it('el estado esperado es monótono en el corte: el corte final aplica todo lo confirmado', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const { script } = generate(seed);
      const last = Math.max(...script.transactions.map((t) => t.endAt));
      const e = expectedState(script, { at: last });
      const nCommit = script.transactions.filter((t) => t.outcome === 'commit').length;
      expect(e.committedTxIds).toHaveLength(nCommit);
      expect(e.abortedTxIds).toHaveLength(script.transactions.length - nCommit);
    }
  });
});
