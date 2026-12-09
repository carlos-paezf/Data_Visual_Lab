import type { DbRow, LogRecord, LogType } from './types';
import type { SourceScript } from './script';
import { initialUpdatedAt, skeleton } from './script';
import { firstIndex, trunc } from './util';

/** Cambio confirmado (visible desde el COMMIT). */
export interface CommittedChange {
  key: string;
  op: 'insert' | 'update' | 'delete';
  lsn: number;
  seqInTx: number;
  txId: string;
  commitLsn: number;
  commitAt: number;
  stmtAt: number;
  before: DbRow | null;
  after: DbRow | null;
  changeSeq: number;
  /** `updated_at` que la aplicación habría escrito (truncado a la resolución), también para DELETE (borrado lógico). */
  touchedAt: number;
}

export interface HistoryEntry {
  commitLsn: number;
  commitAt: number;
  seqInTx: number;
  row: DbRow | null;
  changeSeq: number;
}

export interface TxInfo {
  txId: string;
  idx: number;
  beginLsn: number;
  endLsn: number;
  commitLsn: number | null;
  outcome: 'commit' | 'rollback';
  beginAt: number;
  endAt: number;
  dataCount: number;
}

export interface SourceOptions {
  /** Incidente 4: la aplicación no actualiza `updated_at` en estas transacciones. */
  appSkipsUpdatedAt: readonly string[];
}

export interface SourceTimeline {
  readonly scriptId: string;
  readonly resolutionMs: number;
  readonly initialRows: readonly DbRow[];
  readonly log: readonly LogRecord[];
  readonly txs: readonly TxInfo[];
  readonly txById: ReadonlyMap<string, TxInfo>;
  /** Cambios confirmados con commitLsn ≤ cutLsn, en orden de (commitLsn, seqInTx). */
  readonly changes: readonly CommittedChange[];
  readonly history: ReadonlyMap<string, readonly HistoryEntry[]>;
  readonly commitLsns: readonly number[];
  readonly cutAt: number;
  readonly cutLsn: number;
  /** Última posición del log con `at ≤ t` (sin tope de corte). */
  lastLsnAt(t: number): number;
}

/** Construye el log, las transacciones y el historial confirmado de un guion (determinista, puro). */
export function buildTimeline(script: SourceScript, opts: SourceOptions, cutAt: number): SourceTimeline {
  const res = script.resolutionMs;
  const skip = new Set(opts.appSkipsUpdatedAt);
  const initialRows: DbRow[] = script.initial.map((r) => ({
    txn: r.txn,
    cliente: r.cliente,
    importe: r.importe,
    updated_at: initialUpdatedAt(r, script.initialAt, res),
    row_version: 1,
    change_seq: 0,
  }));
  const confirmed = new Map<string, DbRow>(initialRows.map((r) => [r.txn, r]));
  const items = skeleton(script);
  const log: LogRecord[] = [];
  const txInfos: TxInfo[] = script.transactions.map((t, idx) => ({
    txId: t.txId,
    idx,
    beginLsn: 0,
    endLsn: 0,
    commitLsn: null,
    outcome: t.outcome,
    beginAt: t.statements[0].at,
    endAt: t.endAt,
    dataCount: t.statements.length,
  }));
  const overlays = new Map<number, Map<string, DbRow | null>>();
  const pending = new Map<number, Array<Omit<CommittedChange, 'commitLsn' | 'commitAt'>>>();
  const allChanges: CommittedChange[] = [];
  let changeSeq = 0;

  items.forEach((it, i) => {
    const lsn = i + 1;
    const tx = script.transactions[it.txIdx];
    const info = txInfos[it.txIdx];
    if (it.type === 'begin') {
      info.beginLsn = lsn;
      overlays.set(it.txIdx, new Map());
      pending.set(it.txIdx, []);
      log.push({ lsn, type: 'BEGIN', txId: tx.txId, key: null, before: null, after: null, seqInTx: 0, at: it.at, changeSeq: null, dataCount: null });
    } else if (it.type === 'stmt') {
      const s = tx.statements[it.stmtIdx];
      const ov = overlays.get(it.txIdx) as Map<string, DbRow | null>;
      const key = s.kind === 'insert' ? s.row.txn : s.key;
      const cur = ov.has(key) ? (ov.get(key) as DbRow | null) : (confirmed.get(key) ?? null);
      const cs = ++changeSeq;
      const touched = trunc(s.at, res);
      let before: DbRow | null = null;
      let after: DbRow | null = null;
      let type: LogType;
      if (s.kind === 'insert') {
        type = 'INSERT';
        after = { txn: s.row.txn, cliente: s.row.cliente, importe: s.row.importe, updated_at: touched, row_version: 1, change_seq: cs };
      } else if (s.kind === 'update') {
        type = 'UPDATE';
        before = cur;
        const touch = s.touchUpdatedAt !== false && !skip.has(tx.txId);
        const b = cur as DbRow;
        after = {
          txn: b.txn,
          cliente: s.set.cliente ?? b.cliente,
          importe: s.set.importe ?? b.importe,
          updated_at: touch ? touched : b.updated_at,
          row_version: b.row_version + 1,
          change_seq: cs,
        };
      } else {
        type = 'DELETE';
        before = cur;
      }
      ov.set(key, after);
      log.push({ lsn, type, txId: tx.txId, key, before, after, seqInTx: it.stmtIdx + 1, at: it.at, changeSeq: cs, dataCount: null });
      (pending.get(it.txIdx) as unknown[]).push({
        key,
        op: s.kind,
        lsn,
        seqInTx: it.stmtIdx + 1,
        txId: tx.txId,
        stmtAt: s.at,
        before,
        after,
        changeSeq: cs,
        touchedAt: touched,
      });
    } else {
      info.endLsn = lsn;
      if (tx.outcome === 'commit') {
        info.commitLsn = lsn;
        const ov = overlays.get(it.txIdx) as Map<string, DbRow | null>;
        for (const [k, v] of ov) v ? confirmed.set(k, v) : confirmed.delete(k);
        for (const c of pending.get(it.txIdx) as Array<Omit<CommittedChange, 'commitLsn' | 'commitAt'>>) allChanges.push({ ...c, commitLsn: lsn, commitAt: it.at });
      }
      overlays.delete(it.txIdx);
      pending.delete(it.txIdx);
      log.push({
        lsn,
        type: tx.outcome === 'commit' ? 'COMMIT' : 'ROLLBACK',
        txId: tx.txId,
        key: null,
        before: null,
        after: null,
        seqInTx: 0,
        at: it.at,
        changeSeq: null,
        dataCount: tx.statements.length,
      });
    }
  });

  const lastLsnAt = (t: number): number => firstIndex(log, (r) => r.at > t); // nº de registros con at ≤ t = último lsn
  const cutLsn = lastLsnAt(cutAt);
  const changes = allChanges.filter((c) => c.commitLsn <= cutLsn);
  const history = new Map<string, HistoryEntry[]>();
  initialRows.forEach((r) => history.set(r.txn, [{ commitLsn: 0, commitAt: script.initialAt, seqInTx: 0, row: r, changeSeq: 0 }]));
  for (const c of changes) {
    let list = history.get(c.key);
    if (!list) history.set(c.key, (list = []));
    list.push({ commitLsn: c.commitLsn, commitAt: c.commitAt, seqInTx: c.seqInTx, row: c.after, changeSeq: c.changeSeq });
  }
  const commitLsns = txInfos.filter((t) => t.commitLsn !== null && (t.commitLsn as number) <= cutLsn).map((t) => t.commitLsn as number).sort((a, b) => a - b);
  return {
    scriptId: script.id,
    resolutionMs: res,
    initialRows,
    log,
    txs: txInfos,
    txById: new Map(txInfos.map((t) => [t.txId, t])),
    changes,
    history,
    commitLsns,
    cutAt,
    cutLsn,
    lastLsnAt,
  };
}

/** Última entrada del historial de una clave con `commitLsn ≤ lsn` (lectura consistente a una posición). */
export function entryAtLsn(tl: SourceTimeline, key: string, lsn: number): HistoryEntry | null {
  const list = tl.history.get(key);
  if (!list) return null;
  const i = firstIndex(list, (e) => e.commitLsn > lsn);
  return i === 0 ? null : list[i - 1];
}

/** Última entrada con `commitAt ≤ t` (lectura de una fila en un instante, variantes fuzzy). */
export function entryAtTime(tl: SourceTimeline, key: string, t: number): HistoryEntry | null {
  const list = tl.history.get(key);
  if (!list) return null;
  const i = firstIndex(list, (e) => e.commitAt > t);
  return i === 0 ? null : list[i - 1];
}

/** Claves con fila viva, ordenadas, según un predicado de lectura. */
export function liveKeys(tl: SourceTimeline, read: (key: string) => HistoryEntry | null): string[] {
  const out: string[] = [];
  for (const key of tl.history.keys()) {
    const e = read(key);
    if (e && e.row) out.push(key);
  }
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Mayor `commitLsn` de transacción confirmada ≤ lsn (0 si ninguno). */
export function lastCommitAtOrBefore(tl: SourceTimeline, lsn: number): number {
  const i = firstIndex(tl.commitLsns, (c) => c > lsn);
  return i === 0 ? 0 : tl.commitLsns[i - 1];
}

/**
 * Estado confirmado del motor al corte. SOLO para pruebas internas del motor: la reconciliación real usa el oráculo
 * independiente (D.10/D.11), nunca este estado.
 */
export function engineConfirmedState(tl: SourceTimeline): Map<string, { cliente: string; importe: number; rowVersion: number }> {
  const out = new Map<string, { cliente: string; importe: number; rowVersion: number }>();
  for (const key of tl.history.keys()) {
    const list = tl.history.get(key) as HistoryEntry[];
    const e = list[list.length - 1];
    if (e.row) out.set(key, { cliente: e.row.cliente, importe: e.row.importe, rowVersion: e.row.row_version });
  }
  return out;
}
