import { stateAt } from './state';
import type { LogRecord, LogType, Run } from './types';

/**
 * Derivación pura del Transaction Log Explorer (capítulo 6): qué hay en el log en la posición `k` de la reproducción, cómo
 * se agrupa por transacción y qué hizo el conector con cada registro. No calcula dominio nuevo: lee el `Run` (log y operaciones).
 * Las posiciones del log son enteros sintéticos y consecutivos (convención declarada): aquí se cuentan registros y eventos,
 * nunca se restan posiciones para obtenerlos.
 */

/** Destino de un registro de datos: sin leer, retenido a la espera del desenlace, emitido como evento, descartado o ya cubierto. */
export type RecordFate = 'unread' | 'held' | 'emitted' | 'discarded' | 'covered';

export interface LogRecordRow {
  readonly lsn: number;
  readonly type: LogType;
  readonly txId: string;
  readonly key: string | null;
  readonly beforeImporte: number | null;
  readonly afterImporte: number | null;
  readonly at: number;
  readonly seqInTx: number;
  /** El conector ya leyó esta posición. */
  readonly read: boolean;
  /** Solo en registros de datos (INSERT, UPDATE, DELETE). */
  readonly fate: RecordFate | null;
  readonly eventId: string | null;
  readonly offset: number | null;
  readonly active: boolean;
}

export type LogTxStatus = 'open' | 'committed' | 'aborted';

export interface LogGroup {
  readonly txId: string;
  readonly status: LogTxStatus;
  readonly records: readonly LogRecordRow[];
  /** Registros de datos escritos de la transacción (operaciones). */
  readonly dataRecords: number;
  /** Eventos emitidos desde esos registros (contados). */
  readonly emitted: number;
  readonly beginLsn: number;
  readonly endLsn: number | null;
}

export interface LogPositions {
  /** Última posición escrita en el log. */
  readonly written: number;
  /** Última posición que leyó el conector. */
  readonly read: number;
  /** Primera posición disponible (retención). */
  readonly retainedFrom: number;
  readonly restartLsn: number | null;
  readonly confirmedCommitLsn: number | null;
  /** Último offset emitido a la cola: cuenta eventos, no posiciones del log. */
  readonly lastOffset: number;
  readonly checkpoint: { readonly offset: number; readonly commitLsn: number } | null;
}

export interface LogCounts {
  readonly records: number;
  readonly dataRecords: number;
  readonly controlRecords: number;
  readonly committed: number;
  readonly aborted: number;
  readonly open: number;
  /** Eventos emitidos desde el log (cuenta de operaciones `connector.emit`). */
  readonly events: number;
  /** De ellos, los emitidos antes de conocer el desenlace de una transacción que terminó en ROLLBACK. */
  readonly eventsUncommitted: number;
}

export interface LogExplorerModel {
  readonly groups: readonly LogGroup[];
  readonly positions: LogPositions;
  readonly counts: LogCounts;
  readonly activeLsn: number | null;
}

const DATA: ReadonlySet<LogType> = new Set<LogType>(['INSERT', 'UPDATE', 'DELETE']);
export const isDataRecord = (r: Pick<LogRecord, 'type'>): boolean => DATA.has(r.type);

export function logExplorerAt(run: Run, position: number): LogExplorerModel {
  const k = Math.max(0, Math.min(run.operations.length, Math.floor(position)));
  const state = stateAt(run, k);
  const last = state.source.lastLsn;
  const ops = run.operations.slice(0, k);
  const emitByLsn = new Map<number, { eventId: string; offset: number }>();
  const droppedTx = new Map<string, string>();
  let events = 0;
  for (const o of ops) {
    if (o.actor !== 'connector') continue;
    if (o.kind === 'emit' && o.refs.lsn !== undefined && o.refs.eventId !== undefined) {
      emitByLsn.set(o.refs.lsn, { eventId: o.refs.eventId, offset: o.refs.offset ?? 0 });
      events++;
    } else if (o.kind === 'discard' && o.refs.txId !== undefined) droppedTx.set(o.refs.txId, String(o.detail?.reason ?? 'rollback'));
  }
  const last0 = ops.length > 0 ? ops[ops.length - 1] : null;
  const activeLsn = last0?.refs.lsn ?? null;
  const written = run.log.filter((r) => r.lsn <= last);
  const byTx = new Map<string, LogRecord[]>();
  for (const r of written) {
    const l = byTx.get(r.txId);
    if (l) l.push(r);
    else byTx.set(r.txId, [r]);
  }
  const groups: LogGroup[] = [];
  let committed = 0;
  let aborted = 0;
  let open = 0;
  let uncommitted = 0;
  for (const [txId, recs] of byTx) {
    const end = recs.find((r) => r.type === 'COMMIT' || r.type === 'ROLLBACK');
    const status: LogTxStatus = !end ? 'open' : end.type === 'COMMIT' ? 'committed' : 'aborted';
    if (status === 'committed') committed++;
    else if (status === 'aborted') aborted++;
    else open++;
    const rows: LogRecordRow[] = recs.map((r) => {
      const em = emitByLsn.get(r.lsn);
      let fate: RecordFate | null = null;
      if (isDataRecord(r)) {
        const reason = droppedTx.get(txId);
        if (em) fate = 'emitted';
        else if (reason === 'ya-incluida') fate = 'covered';
        else if (reason === 'rollback') fate = 'discarded';
        else fate = r.lsn <= state.connector.readLsn ? 'held' : 'unread';
      }
      return {
        lsn: r.lsn, type: r.type, txId, key: r.key, beforeImporte: r.before?.importe ?? null, afterImporte: r.after?.importe ?? null, at: r.at, seqInTx: r.seqInTx,
        read: r.lsn <= state.connector.readLsn, fate, eventId: em?.eventId ?? null, offset: em?.offset ?? null, active: r.lsn === activeLsn,
      };
    });
    const emitted = rows.filter((r) => r.fate === 'emitted').length;
    if (status === 'aborted') uncommitted += emitted;
    groups.push({
      txId, status, records: rows, dataRecords: rows.filter((r) => r.fate !== null).length, emitted,
      beginLsn: recs[0].lsn, endLsn: end?.lsn ?? null,
    });
  }
  const data = written.filter(isDataRecord).length;
  return {
    groups,
    positions: {
      written: last, read: state.connector.readLsn, retainedFrom: state.source.retainedFrom, restartLsn: state.connector.restartLsn,
      confirmedCommitLsn: state.connector.confirmedCommitLsn, lastOffset: state.queue.emitted, checkpoint: state.consumer.checkpoint,
    },
    counts: { records: written.length, dataRecords: data, controlRecords: written.length - data, committed, aborted, open, events, eventsUncommitted: uncommitted },
    activeLsn,
  };
}
