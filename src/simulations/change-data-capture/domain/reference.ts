/**
 * Oráculo independiente del simulador CDC (§D.11, Apéndice A3/A5/A9).
 *
 * Reconstruye el estado esperado del origen aplicando SOLO las transacciones confirmadas con `endAt ≤ cut.at`,
 * ordenadas por `endAt` (desempate: orden del guion). No usa log, conector, checkpoint ni funciones del motor:
 * no importa nada del dominio del simulador. Los tipos de entrada son propios y estructuralmente compatibles con
 * el contrato K (`SourceScript`).
 */

import { checkedAdd } from '../../../shared/numeric';

/* ------------------------------ Tipos de entrada ------------------------------ */

export interface OracleRow {
  txn: string;
  cliente: string;
  importe: number;
}

export type OracleStatement =
  | { kind: 'insert'; at: number; row: OracleRow }
  | { kind: 'update'; at: number; key: string; set: Partial<Omit<OracleRow, 'txn'>>; touchUpdatedAt?: boolean }
  | { kind: 'delete'; at: number; key: string };

export interface OracleTx {
  txId: string;
  statements: readonly OracleStatement[];
  outcome: 'commit' | 'rollback';
  endAt: number;
}

export interface OracleScript {
  id: string;
  initial: readonly OracleRow[];
  initialAt: number;
  transactions: readonly OracleTx[];
  resolutionMs: number;
}

/* ------------------------------ Estado esperado ------------------------------ */

export interface ExpectedRow {
  cliente: string;
  importe: number;
  rowVersion: number;
}

export interface OracleError {
  /** Transacción donde se detectó la incoherencia (`'initial'` para el estado inicial). */
  txId: string;
  /** Índice de la sentencia (−1 para el estado inicial). */
  statementIndex: number;
  reason: string;
}

export interface ExpectedState {
  rows: Record<string, ExpectedRow>;
  count: number;
  /** Suma comprobada de los importes vigentes; `null` si algún importe no es entero seguro o la suma no es segura (ver `totalReason`). */
  total: number | null;
  /** Motivo por el que `total` es `null` (no evaluable); `null` si el total es válido. */
  totalReason: string | null;
  /** Transacciones confirmadas al corte, en el orden en que se aplicaron. */
  committedTxIds: string[];
  /** Transacciones abortadas con `endAt ≤ cut.at` (sin efecto), en orden de `endAt`. */
  abortedTxIds: string[];
  /** Por transacción confirmada: claves que toca (sin repetir, en orden de primera aparición). */
  txEffects: Record<string, string[]>;
  /** `null` si el guion es coherente; si no, el motivo. Con error, `rows` refleja el estado hasta antes del fallo. */
  error: OracleError | null;
}

interface MutableRow {
  cliente: string;
  importe: number;
  rowVersion: number;
}

const finish = (
  live: Map<string, MutableRow>,
  committed: string[],
  aborted: string[],
  effects: Map<string, string[]>,
  error: OracleError | null,
): ExpectedState => {
  let total: number | null = 0;
  let totalReason: string | null = null;
  for (const [k, r] of live) {
    const s = checkedAdd(total, r.importe);
    if (!s.ok) {
      total = null;
      totalReason = `total no evaluable (clave ${k}): ${s.reason}`;
      break;
    }
    total = s.value;
  }
  return {
    rows: Object.fromEntries([...live].map(([k, r]) => [k, { cliente: r.cliente, importe: r.importe, rowVersion: r.rowVersion }])),
    count: live.size,
    total,
    totalReason,
    committedTxIds: committed,
    abortedTxIds: aborted,
    txEffects: Object.fromEntries(effects),
    error,
  };
};

/**
 * Algoritmo: pliegue sobre `Map` con registro temporal de cambios (overlay) por transacción. Cada transacción se
 * valida entera sobre el overlay, que solo guarda las claves que toca (coste proporcional a sus sentencias, no al
 * tamaño del estado); si es coherente se aplica de forma atómica al mapa base, y si no, el cálculo se detiene con
 * `error` (nunca una excepción opaca) dejando el mapa base intacto. El orden de iteración del mapa base es el mismo
 * que produciría una copia completa: supervivientes en su posición y claves nuevas (o reinsertadas tras un borrado)
 * al final, en orden de inserción.
 */
export function expectedState(script: OracleScript, cut: { at: number }): ExpectedState {
  const live = new Map<string, MutableRow>();
  const committed: string[] = [];
  const aborted: string[] = [];
  const effects = new Map<string, string[]>();

  for (const r of script.initial) {
    if (live.has(r.txn)) {
      return finish(live, committed, aborted, effects, { txId: 'initial', statementIndex: -1, reason: `clave inicial duplicada: ${r.txn}` });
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
    // Overlay de la transacción: claves del mapa base modificadas (copia), claves del base borradas y filas nuevas.
    const modified = new Map<string, MutableRow>();
    const removed = new Set<string>();
    const added = new Map<string, MutableRow>();
    const touched = new Set<string>();
    const present = (k: string): boolean => added.has(k) || (live.has(k) && !removed.has(k));
    let failure: OracleError | null = null;
    for (let i = 0; i < tx.statements.length && failure === null; i++) {
      const st = tx.statements[i];
      if (st.kind === 'insert') {
        const k = st.row.txn;
        if (present(k)) {
          failure = { txId: tx.txId, statementIndex: i, reason: `INSERT de clave ya existente: ${k}` };
          break;
        }
        modified.delete(k);
        added.set(k, { cliente: st.row.cliente, importe: st.row.importe, rowVersion: 1 });
        touched.add(k);
      } else if (st.kind === 'update') {
        let cur = added.get(st.key) ?? modified.get(st.key);
        if (!cur && live.has(st.key) && !removed.has(st.key)) {
          cur = { ...(live.get(st.key) as MutableRow) };
          modified.set(st.key, cur);
        }
        if (!cur) {
          failure = { txId: tx.txId, statementIndex: i, reason: `UPDATE de clave inexistente: ${st.key}` };
          break;
        }
        if (st.set.cliente !== undefined) cur.cliente = st.set.cliente;
        if (st.set.importe !== undefined) cur.importe = st.set.importe;
        cur.rowVersion += 1;
        touched.add(st.key);
      } else {
        if (!present(st.key)) {
          failure = { txId: tx.txId, statementIndex: i, reason: `DELETE de clave inexistente: ${st.key}` };
          break;
        }
        if (!added.delete(st.key)) {
          removed.add(st.key);
          modified.delete(st.key);
        }
        touched.add(st.key);
      }
    }
    if (failure !== null) return finish(live, committed, aborted, effects, failure);
    // Aplicación atómica: la transacción es válida y está confirmada.
    for (const k of removed) live.delete(k);
    for (const [k, r] of modified) live.set(k, r);
    for (const [k, r] of added) live.set(k, r);
    committed.push(tx.txId);
    effects.set(tx.txId, [...touched]);
  }
  return finish(live, committed, aborted, effects, null);
}

/* ------------------------------ Comparación ------------------------------ */

export interface TargetRow {
  txn: string;
  cliente: string;
  importe: number;
  rowVersion?: number;
}

export type KeyStatus = 'match' | 'missing' | 'extra' | 'different' | 'duplicate';

export interface FieldDiff {
  field: 'cliente' | 'importe' | 'rowVersion';
  expected: string | number;
  actual: string | number;
}

export interface KeyVerdict {
  status: KeyStatus;
  /** Solo en `different`. */
  fields?: FieldDiff[];
  /** Número de copias en el destino (`duplicate`, y `extra` con repetidas). */
  copies?: number;
}

export interface Comparison {
  perKey: Record<string, KeyVerdict>;
  expectedRows: number;
  targetRows: number;
  /** `null` si el total esperado no es evaluable (`expected.total`). */
  expectedTotal: number | null;
  /** `null` si algún importe del destino no es entero seguro o la suma no es segura. */
  targetTotal: number | null;
  /** destino − esperado; `null` si alguno de los totales no es evaluable. */
  difference: number | null;
  /** Motivo de que `expectedTotal`, `targetTotal` o `difference` sean `null`. */
  totalReason: string | null;
  missing: string[];
  extra: string[];
  different: string[];
  duplicates: string[];
  matches: number;
  /** `true` si todas las claves son `match`. */
  converged: boolean;
}

export function compareWithExpected(expected: ExpectedState, target: readonly TargetRow[]): Comparison {
  const groups = new Map<string, TargetRow[]>();
  let targetTotal: number | null = 0;
  let totalReason: string | null = expected.totalReason;
  for (const r of target) {
    if (targetTotal !== null) {
      const s = checkedAdd(targetTotal, r.importe);
      if (s.ok) targetTotal = s.value;
      else {
        targetTotal = null;
        totalReason ??= `total del destino no evaluable (clave ${r.txn}): ${s.reason}`;
      }
    }
    const g = groups.get(r.txn);
    if (g) g.push(r);
    else groups.set(r.txn, [r]);
  }

  const keys = [...new Set([...Object.keys(expected.rows), ...groups.keys()])].sort();
  const perKey = new Map<string, KeyVerdict>();
  const missing: string[] = [];
  const extra: string[] = [];
  const different: string[] = [];
  const duplicates: string[] = [];
  let matches = 0;

  for (const k of keys) {
    const exp = Object.prototype.hasOwnProperty.call(expected.rows, k) ? expected.rows[k] : undefined;
    const got = groups.get(k) ?? [];
    let v: KeyVerdict;
    if (exp === undefined) {
      v = { status: 'extra', copies: got.length };
      extra.push(k);
    } else if (got.length === 0) {
      v = { status: 'missing' };
      missing.push(k);
    } else if (got.length > 1) {
      v = { status: 'duplicate', copies: got.length };
      duplicates.push(k);
    } else {
      const row = got[0];
      const fields: FieldDiff[] = [];
      if (row.cliente !== exp.cliente) fields.push({ field: 'cliente', expected: exp.cliente, actual: row.cliente });
      if (row.importe !== exp.importe) fields.push({ field: 'importe', expected: exp.importe, actual: row.importe });
      if (row.rowVersion !== undefined && row.rowVersion !== exp.rowVersion) {
        fields.push({ field: 'rowVersion', expected: exp.rowVersion, actual: row.rowVersion });
      }
      if (fields.length === 0) {
        v = { status: 'match' };
        matches++;
      } else {
        v = { status: 'different', fields };
        different.push(k);
      }
    }
    perKey.set(k, v);
  }

  return {
    perKey: Object.fromEntries(perKey),
    expectedRows: expected.count,
    targetRows: target.length,
    expectedTotal: expected.total,
    targetTotal,
    difference: targetTotal === null || expected.total === null ? null : targetTotal - expected.total,
    totalReason,
    missing,
    extra,
    different,
    duplicates,
    matches,
    converged: matches === keys.length,
  };
}

/* ------------------------------ Atomicidad (I9) ------------------------------ */

export interface DestCommit {
  commitId: string;
  /** Transacciones de origen cuyos efectos pretende contener el commit. */
  txIds: string[];
  effects: { txId: string; key: string }[];
}

export type AtomicityViolationKind =
  | 'partial-transaction' // faltan efectos de una transacción tocada
  | 'unexpected-effect' // efecto de una transacción no declarada en el commit, o clave que la transacción no toca
  | 'unknown-transaction' // txId inexistente en el guion
  | 'aborted-transaction' // la transacción terminó en ROLLBACK
  | 'split-transaction'; // la transacción aparece en más de un commit

export interface AtomicityViolation {
  commitId: string;
  txId: string;
  kind: AtomicityViolationKind;
  keys: string[];
}

export function checkAtomicity(commitLog: readonly DestCommit[], script: OracleScript): AtomicityViolation[] {
  const txById = new Map<string, OracleTx>();
  for (const t of script.transactions) txById.set(t.txId, t);
  const keysOf = (t: OracleTx): Set<string> =>
    new Set(t.statements.map((s) => (s.kind === 'insert' ? s.row.txn : s.key)));

  const out: AtomicityViolation[] = [];
  const seenIn = new Map<string, string>();

  for (const c of commitLog) {
    for (const txId of c.txIds) {
      const tx = txById.get(txId);
      if (!tx) {
        out.push({ commitId: c.commitId, txId, kind: 'unknown-transaction', keys: [] });
        continue;
      }
      const prev = seenIn.get(txId);
      if (prev !== undefined && prev !== c.commitId) out.push({ commitId: c.commitId, txId, kind: 'split-transaction', keys: [] });
      seenIn.set(txId, c.commitId);
      if (tx.outcome === 'rollback') {
        out.push({ commitId: c.commitId, txId, kind: 'aborted-transaction', keys: [...keysOf(tx)] });
        continue;
      }
      const required = keysOf(tx);
      const present = new Set(c.effects.filter((e) => e.txId === txId).map((e) => e.key));
      const absent = [...required].filter((k) => !present.has(k));
      if (absent.length > 0) out.push({ commitId: c.commitId, txId, kind: 'partial-transaction', keys: absent });
      const stray = [...present].filter((k) => !required.has(k));
      if (stray.length > 0) out.push({ commitId: c.commitId, txId, kind: 'unexpected-effect', keys: stray });
    }
    const declared = new Set(c.txIds);
    const undeclared = new Map<string, string[]>();
    for (const e of c.effects) {
      if (declared.has(e.txId)) continue;
      const l = undeclared.get(e.txId);
      if (l) l.push(e.key);
      else undeclared.set(e.txId, [e.key]);
    }
    for (const [txId, keys] of undeclared) out.push({ commitId: c.commitId, txId, kind: 'unexpected-effect', keys });
  }
  return out;
}
