import type { DbRow, Run } from './types';
import type { SourceScript } from './script';
import { initialUpdatedAt } from './script';
import { trunc } from './util';

/**
 * Derivaciones puras de la línea L1 (capítulos 4 y 9): consultas con watermark y tabla visible del origen ordenada por cursor.
 * Se leen de las operaciones y del log que ya emitió el motor; las pruebas comprueban que la partición «se lee / no se lee» coincide con
 * las filas que el motor devolvió en cada consulta.
 */

export type CursorKind = 'timestamp' | 'sequence' | 'composite';
export type Cursor = number | string | null;

export interface QueryTrace {
  /** Índice (1-based) de la operación de la consulta. */
  readonly opIndex: number;
  readonly at: number;
  /** Texto de la consulta tal como lo emite el motor (sin el recuento). */
  readonly sql: string;
  readonly watermarkBefore: Cursor;
  readonly watermarkAfter: Cursor;
  readonly rowsRead: number;
  readonly keys: readonly string[];
  /** Filas leídas acumuladas hasta esta consulta inclusive. */
  readonly cumulativeRead: number;
}

export function queryTraces(run: Run, position: number): QueryTrace[] {
  const out: QueryTrace[] = [];
  let total = 0;
  const n = Math.min(Math.max(0, position), run.operations.length);
  for (let i = 0; i < n; i++) {
    const op = run.operations[i];
    if (op.actor !== 'extractor' || op.kind !== 'query' || !op.detail) continue;
    const d = op.detail as { watermarkBefore: Cursor; watermarkAfter: Cursor; rowsRead: number; keys: string[] };
    total += d.rowsRead;
    out.push({ opIndex: op.index, at: op.at, sql: op.effect.split(' → ')[0], watermarkBefore: d.watermarkBefore, watermarkAfter: d.watermarkAfter, rowsRead: d.rowsRead, keys: d.keys, cumulativeRead: total });
  }
  return out;
}

/** Una fila de la tabla visible del origen (o de la tabla de borrados) con el valor de su cursor. */
export interface CursorChip {
  readonly key: string;
  readonly cliente: string;
  readonly importe: number;
  readonly updatedAt: number;
  readonly changeSeq: number;
  /** Valor del cursor (marca temporal o secuencia, según el cursor de la estrategia). */
  readonly cursor: number;
  readonly deleted: boolean;
  /** Fila de la tabla auxiliar de borrados (`ventas_deleted`). */
  readonly tombstone: boolean;
  /** Escrita por una transacción que aún no termina: no la ve ninguna consulta. */
  readonly pending: boolean;
  readonly commitAt: number | null;
  /** La consulta con el watermark vigente la leería. */
  readonly ahead: boolean;
}

export interface CursorSetup {
  readonly cursorKind: CursorKind;
  readonly comparison: 'strict' | 'inclusive';
  readonly lookbackMs: number;
  readonly deleteHandling: 'none' | 'soft-delete' | 'tombstone-table';
  readonly skips: readonly string[];
}

export function cursorSetupOf(run: Run): CursorSetup | null {
  const c = run.config;
  if (!c || c.strategy !== 'incremental') return null;
  return { cursorKind: c.cursorKind, comparison: c.comparison, lookbackMs: c.lookbackMs, deleteHandling: c.deleteHandling, skips: c.source.appSkipsUpdatedAt };
}

const parseWm = (wm: Cursor, kind: CursorKind): [number, string] | null => {
  if (wm === null) return null;
  if (kind === 'composite') {
    const [t, k] = String(wm).split('|');
    return [Number(t), k ?? ''];
  }
  return [Number(wm), ''];
};

/**
 * ¿La consulta con watermark `wm` leería la fila? Misma regla que describe la consulta emitida (`>` o `>=`, ventana hacia atrás y
 * cursor compuesto lexicográfico). Un watermark nulo lee todo.
 */
export function readsRow(setup: CursorSetup, wm: Cursor, row: Pick<CursorChip, 'cursor' | 'key'>): boolean {
  const w = parseWm(wm, setup.cursorKind);
  if (w === null) return true;
  const back = setup.cursorKind === 'sequence' ? 0 : setup.lookbackMs;
  const lo: [number, string] = setup.cursorKind === 'composite' && back > 0 ? [w[0] - back, ''] : [w[0] - back, w[1]];
  const c = row.cursor !== lo[0] ? row.cursor - lo[0] : setup.cursorKind === 'composite' ? (row.key < lo[1] ? -1 : row.key > lo[1] ? 1 : 0) : 0;
  return setup.comparison === 'strict' ? c > 0 : c >= 0;
}

/** Tabla visible del origen en el instante virtual `at` (filas confirmadas, borrados según el tratamiento y escrituras sin confirmar). */
export function originChips(run: Run, script: SourceScript, at: number, setup: CursorSetup, wm: Cursor): CursorChip[] {
  const res = script.resolutionMs;
  interface Rec { cliente: string; importe: number; updatedAt: number; changeSeq: number; deleted: boolean; tombstone: boolean; commitAt: number | null }
  const rows = new Map<string, Rec>();
  const aux = new Map<string, Rec>();
  for (const r of script.initial) rows.set(r.txn, { cliente: r.cliente, importe: r.importe, updatedAt: initialUpdatedAt(r, script.initialAt, res), changeSeq: 0, deleted: false, tombstone: false, commitAt: null });
  const byTx = new Map<string, typeof run.log[number][]>();
  for (const rec of run.log) if (rec.type === 'INSERT' || rec.type === 'UPDATE' || rec.type === 'DELETE') (byTx.get(rec.txId) ?? byTx.set(rec.txId, []).get(rec.txId)!).push(rec);
  const ends = new Map<string, { type: 'COMMIT' | 'ROLLBACK'; at: number }>();
  for (const rec of run.log) if (rec.type === 'COMMIT' || rec.type === 'ROLLBACK') ends.set(rec.txId, { type: rec.type, at: rec.at });
  const pending: Array<{ key: string; row: DbRow }> = [];
  for (const [txId, recs] of byTx) {
    const end = ends.get(txId);
    if (!end || end.at > at) {
      for (const rec of recs) if (rec.at <= at && rec.after) pending.push({ key: rec.key as string, row: rec.after });
    }
  }
  const committed = [...ends.entries()].filter(([, e]) => e.type === 'COMMIT' && e.at <= at).sort((a, b) => a[1].at - b[1].at);
  for (const [txId, e] of committed) {
    for (const rec of byTx.get(txId) ?? []) {
      const key = rec.key as string;
      if (rec.type === 'DELETE') {
        const b = rec.before as DbRow;
        const touched = setup.skips.includes(txId) ? b.updated_at : trunc(rec.at, res);
        if (setup.deleteHandling === 'soft-delete') rows.set(key, { cliente: b.cliente, importe: b.importe, updatedAt: touched, changeSeq: rec.changeSeq ?? 0, deleted: true, tombstone: false, commitAt: e.at });
        else {
          rows.delete(key);
          if (setup.deleteHandling === 'tombstone-table') aux.set(key, { cliente: b.cliente, importe: b.importe, updatedAt: trunc(rec.at, res), changeSeq: rec.changeSeq ?? 0, deleted: true, tombstone: true, commitAt: e.at });
        }
      } else {
        const a = rec.after as DbRow;
        rows.set(key, { cliente: a.cliente, importe: a.importe, updatedAt: a.updated_at, changeSeq: a.change_seq, deleted: false, tombstone: false, commitAt: e.at });
      }
    }
  }
  const chips: CursorChip[] = [];
  const push = (key: string, r: Rec, isPending: boolean): void => {
    const cursor = setup.cursorKind === 'sequence' ? r.changeSeq : r.updatedAt;
    const base = { key, cliente: r.cliente, importe: r.importe, updatedAt: r.updatedAt, changeSeq: r.changeSeq, cursor, deleted: r.deleted, tombstone: r.tombstone, pending: isPending, commitAt: r.commitAt };
    chips.push({ ...base, ahead: !isPending && readsRow(setup, wm, base) });
  };
  for (const [key, r] of rows) push(key, r, false);
  for (const [key, r] of aux) push(key, r, false);
  for (const p of pending) push(p.key, { cliente: p.row.cliente, importe: p.row.importe, updatedAt: p.row.updated_at, changeSeq: p.row.change_seq, deleted: false, tombstone: false, commitAt: null }, true);
  return chips.sort((a, b) => a.cursor - b.cursor || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) || Number(a.pending) - Number(b.pending));
}
