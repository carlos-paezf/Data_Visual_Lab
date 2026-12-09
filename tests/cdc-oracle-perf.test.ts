import { describe, expect, it } from 'vitest';
import {
  compareWithExpected,
  expectedState,
  type ExpectedState,
  type OracleRow,
  type OracleScript,
  type OracleStatement,
  type OracleTx,
} from '../src/simulations/change-data-capture/domain/reference';

/* ---- Implementación anterior (copia de trabajo completa por transacción), conservada solo como referencia diferencial ---- */
interface LegacyRow { cliente: string; importe: number; rowVersion: number }
const legacyFinish = (
  live: Map<string, LegacyRow>, committed: string[], aborted: string[], effects: Map<string, string[]>, error: ExpectedState['error'],
): ExpectedState => {
  let total = 0;
  for (const r of live.values()) total += r.importe;
  return {
    rows: Object.fromEntries([...live].map(([k, r]) => [k, { cliente: r.cliente, importe: r.importe, rowVersion: r.rowVersion }])),
    count: live.size,
    total,
    totalReason: null,
    committedTxIds: committed,
    abortedTxIds: aborted,
    txEffects: Object.fromEntries(effects),
    error,
  };
};
function legacyExpectedState(script: OracleScript, cut: { at: number }): ExpectedState {
  const live = new Map<string, LegacyRow>();
  const committed: string[] = [];
  const aborted: string[] = [];
  const effects = new Map<string, string[]>();
  for (const r of script.initial) {
    if (live.has(r.txn)) {
      return legacyFinish(live, committed, aborted, effects, { txId: 'initial', statementIndex: -1, reason: `clave inicial duplicada: ${r.txn}` });
    }
    live.set(r.txn, { cliente: r.cliente, importe: r.importe, rowVersion: 1 });
  }
  const inCut = script.transactions
    .map((tx, order) => ({ tx, order }))
    .filter(({ tx }) => tx.endAt <= cut.at)
    .sort((a, b) => a.tx.endAt - b.tx.endAt || a.order - b.order);
  for (const { tx } of inCut) {
    if (tx.outcome === 'rollback') {
      aborted.push(tx.txId);
      continue;
    }
    const work = new Map<string, LegacyRow>();
    for (const [k, r] of live) work.set(k, { ...r });
    const touched: string[] = [];
    const touch = (k: string): void => {
      if (!touched.includes(k)) touched.push(k);
    };
    for (let i = 0; i < tx.statements.length; i++) {
      const st = tx.statements[i];
      const fail = (reason: string): ExpectedState => legacyFinish(live, committed, aborted, effects, { txId: tx.txId, statementIndex: i, reason });
      if (st.kind === 'insert') {
        if (work.has(st.row.txn)) return fail(`INSERT de clave ya existente: ${st.row.txn}`);
        work.set(st.row.txn, { cliente: st.row.cliente, importe: st.row.importe, rowVersion: 1 });
        touch(st.row.txn);
      } else if (st.kind === 'update') {
        const cur = work.get(st.key);
        if (!cur) return fail(`UPDATE de clave inexistente: ${st.key}`);
        if (st.set.cliente !== undefined) cur.cliente = st.set.cliente;
        if (st.set.importe !== undefined) cur.importe = st.set.importe;
        cur.rowVersion += 1;
        touch(st.key);
      } else {
        if (!work.delete(st.key)) return fail(`DELETE de clave inexistente: ${st.key}`);
        touch(st.key);
      }
    }
    live.clear();
    for (const [k, r] of work) live.set(k, r);
    committed.push(tx.txId);
    effects.set(tx.txId, touched);
  }
  return legacyFinish(live, committed, aborted, effects, null);
}

/* ---- Generador determinista de guiones ---- */
const rng = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const RESERVED = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', 'prototype'];

function randomScript(seed: number, opts: { keys?: number; txs?: number; dupInitial?: boolean } = {}): { script: OracleScript; cut: { at: number } } {
  const r = rng(seed);
  const int = (n: number) => Math.floor(r() * n);
  const nKeys = opts.keys ?? 4 + int(10);
  const pool = [...RESERVED.slice(0, 1 + int(RESERVED.length)), ...Array.from({ length: nKeys }, (_, i) => `K${i}`)];
  const key = () => pool[int(pool.length)];
  const row = (txn: string): OracleRow => ({ txn, cliente: `C${int(5)}`, importe: int(1000) });
  const initial: OracleRow[] = [];
  for (const k of pool) if (r() < 0.5) initial.push(row(k));
  if (opts.dupInitial && initial.length > 0) initial.push(row(initial[int(initial.length)].txn));
  const transactions: OracleTx[] = [];
  const nTx = opts.txs ?? int(14);
  for (let t = 0; t < nTx; t++) {
    const statements: OracleStatement[] = [];
    const nSt = int(5);
    for (let s = 0; s < nSt; s++) {
      const p = r();
      const at = t * 10 + s;
      if (p < 0.35) statements.push({ kind: 'insert', at, row: row(key()) });
      else if (p < 0.75) {
        const set: { cliente?: string; importe?: number } = {};
        if (r() < 0.6) set.cliente = `C${int(5)}`;
        if (r() < 0.6) set.importe = int(1000);
        statements.push({ kind: 'update', at, key: key(), set, ...(r() < 0.3 ? { touchUpdatedAt: true } : {}) });
      } else statements.push({ kind: 'delete', at, key: key() });
    }
    transactions.push({ txId: `${r() < 0.1 ? 'A' : 'T'}${t}`, statements, outcome: r() < 0.25 ? 'rollback' : 'commit', endAt: int(8) * 10 });
  }
  const script: OracleScript = { id: `fuzz-${seed}`, initial, initialAt: 0, transactions, resolutionMs: 1 };
  return { script, cut: { at: int(10) * 10 } };
}

/** Serialización que distingue el orden de iteración de las claves (también `__proto__` como clave propia). */
const fingerprint = (e: ExpectedState): string =>
  JSON.stringify({
    rows: Object.entries(e.rows),
    count: e.count,
    total: e.total,
    totalReason: e.totalReason,
    committed: e.committedTxIds,
    aborted: e.abortedTxIds,
    effects: Object.entries(e.txEffects),
    error: e.error,
  });

describe('oráculo de CDC: equivalencia con la implementación de copia completa', () => {
  it('fuzz determinista: ≥ 2000 guiones aleatorios producen exactamente la misma salida', () => {
    let withError = 0;
    let withAbort = 0;
    let withCommit = 0;
    let clean = 0;
    const N = 3000;
    for (let seed = 1; seed <= N; seed++) {
      const { script, cut } = randomScript(seed, { dupInitial: seed % 50 === 0 });
      const a = legacyExpectedState(script, cut);
      const b = expectedState(script, cut);
      expect(fingerprint(b)).toBe(fingerprint(a));
      if (a.error) withError++;
      if (a.abortedTxIds.length) withAbort++;
      if (a.committedTxIds.length) withCommit++;
      if (!a.error && a.committedTxIds.length > 0) clean++;
    }
    // El generador cubre de verdad los casos pedidos.
    expect(withError).toBeGreaterThan(N * 0.1);
    expect(withAbort).toBeGreaterThan(N * 0.2);
    expect(withCommit).toBeGreaterThan(N * 0.2);
    expect(clean).toBeGreaterThan(N * 0.05);
  });

  it('fuzz con muchas transacciones por guion y pocas claves (borrado y reinserción dentro de una transacción)', () => {
    for (let seed = 10_001; seed <= 10_400; seed++) {
      const { script, cut } = randomScript(seed, { keys: 3, txs: 40 });
      expect(fingerprint(expectedState(script, cut))).toBe(fingerprint(legacyExpectedState(script, cut)));
    }
  });

  it('claves reservadas como __proto__ se tratan como claves ordinarias y la transacción inválida no deja efectos', () => {
    const script: OracleScript = {
      id: 'reserved', initialAt: 0, resolutionMs: 1,
      initial: [{ txn: '__proto__', cliente: 'X', importe: 5 }],
      transactions: [
        { txId: 'T1', outcome: 'commit', endAt: 1, statements: [{ kind: 'update', at: 0, key: '__proto__', set: { importe: 9 } }, { kind: 'insert', at: 0, row: { txn: 'constructor', cliente: 'Y', importe: 1 } }] },
        { txId: 'T2', outcome: 'commit', endAt: 2, statements: [{ kind: 'delete', at: 0, key: '__proto__' }, { kind: 'delete', at: 0, key: '__proto__' }] },
      ],
    };
    const e = expectedState(script, { at: 5 });
    expect(e.error).toEqual({ txId: 'T2', statementIndex: 1, reason: 'DELETE de clave inexistente: __proto__' });
    expect(Object.keys(e.rows)).toEqual(['__proto__', 'constructor']);
    expect(e.rows['__proto__']).toEqual({ cliente: 'X', importe: 9, rowVersion: 2 });
    expect(e.committedTxIds).toEqual(['T1']);
    expect(fingerprint(e)).toBe(fingerprint(legacyExpectedState(script, { at: 5 })));
  });

  it('no muta el guion de entrada', () => {
    const { script, cut } = randomScript(77);
    const before = JSON.stringify(script);
    expectedState(script, cut);
    expect(JSON.stringify(script)).toBe(before);
  });
});

describe('oráculo de CDC: totales comprobados', () => {
  const mk = (rows: OracleRow[]): OracleScript => ({ id: 't', initial: rows, initialAt: 0, transactions: [], resolutionMs: 1 });
  it('importe no entero o total inseguro produce total null con motivo', () => {
    const frac = expectedState(mk([{ txn: 'A', cliente: 'c', importe: 1.5 }]), { at: 0 });
    expect(frac.total).toBeNull();
    expect(frac.totalReason).toContain('A');
    const big = expectedState(mk([{ txn: 'A', cliente: 'c', importe: Number.MAX_SAFE_INTEGER }, { txn: 'B', cliente: 'c', importe: 1 }]), { at: 0 });
    expect(big.total).toBeNull();
    const ok = expectedState(mk([{ txn: 'A', cliente: 'c', importe: 2 }, { txn: 'B', cliente: 'c', importe: 3 }]), { at: 0 });
    expect(ok.total).toBe(5);
    expect(ok.totalReason).toBeNull();
    const cmp = compareWithExpected(frac, [{ txn: 'A', cliente: 'c', importe: 1 }]);
    expect(cmp.expectedTotal).toBeNull();
    expect(cmp.difference).toBeNull();
    expect(cmp.totalReason).not.toBeNull();
    const cmp2 = compareWithExpected(ok, [{ txn: 'A', cliente: 'c', importe: NaN }]);
    expect(cmp2.targetTotal).toBeNull();
    expect(cmp2.difference).toBeNull();
  });
});

describe('oráculo de CDC: coste', () => {
  const big = (txs: number): OracleScript => {
    const initial: OracleRow[] = Array.from({ length: 50 }, (_, i) => ({ txn: `I${i}`, cliente: 'C', importe: 1 }));
    const transactions: OracleTx[] = [];
    for (let t = 0; t < txs; t++) {
      transactions.push({
        txId: `T${t}`, outcome: 'commit', endAt: t,
        statements: [
          { kind: 'insert', at: t, row: { txn: `N${t}`, cliente: 'C', importe: 2 } },
          { kind: 'update', at: t, key: `I${t % 50}`, set: { importe: t } },
        ],
      });
    }
    return { id: 'big', initial, initialAt: 0, transactions, resolutionMs: 1 };
  };
  const time = (f: () => unknown, reps = 3): number => {
    f();
    let best = Infinity;
    for (let i = 0; i < reps; i++) {
      const t = performance.now();
      f();
      best = Math.min(best, performance.now() - t);
    }
    return best;
  };

  it('el estado de trabajo no depende del tamaño del estado vigente: misma salida que la anterior y mucho más rápido', () => {
    const s = big(3000);
    const cut = { at: 1e9 };
    expect(fingerprint(expectedState(s, cut))).toBe(fingerprint(legacyExpectedState(s, cut)));
    const tNew = time(() => expectedState(s, cut));
    const tOld = time(() => legacyExpectedState(s, cut), 1);
    expect(tNew * 3).toBeLessThan(tOld);
  }, 120_000);

  it('crecimiento casi lineal: 4× transacciones cuesta bastante menos de 16×', () => {
    const small = big(5000);
    const large = big(20000);
    const cut = { at: 1e9 };
    const t1 = time(() => expectedState(small, cut));
    const t2 = time(() => expectedState(large, cut));
    expect(t2).toBeLessThan(t1 * 10 + 20);
  }, 120_000);
});
