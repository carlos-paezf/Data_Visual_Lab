import { consumerLog, isUncommitted } from './run';
import type { ChangeEvent, DeliveryOutcome, Run } from './types';

/**
 * Derivación pura del Change Event Inspector (capítulo 8): eventos emitidos hasta la posición `k`, JSON ilustrativo de uno de ellos,
 * campos ausentes (con su motivo según la operación y la imagen anterior configurada), identidades y tiempos diferenciados.
 * `appliedAt` no viaja en el evento: lo registra el destino al aplicarlo (se lee de la operación que lo aplicó).
 */

export type FieldPresence = 'present' | 'absent' | 'not-applicable';

export interface EventField {
  readonly path: string;
  readonly presence: FieldPresence;
  readonly reason: string | null;
}

export interface EventTimes {
  readonly modifiedAt: number;
  readonly commitTime: number | null;
  readonly capturedAt: number;
  /** Instante en que el destino aplicó el evento; `null` si todavía no lo aplicó. */
  readonly appliedAt: number | null;
}

export interface EventListItem {
  readonly offset: number;
  readonly eventId: string;
  readonly operation: ChangeEvent['operation'];
  readonly key: string;
  readonly source: 'snapshot' | 'log';
  readonly active: boolean;
}

export interface EventInspection {
  readonly event: ChangeEvent;
  readonly origin: 'snapshot' | 'log';
  readonly times: EventTimes;
  readonly outcome: DeliveryOutcome;
  /** Emitido en `as-read` por una transacción que terminó en ROLLBACK. */
  readonly uncommitted: boolean;
  readonly fields: readonly EventField[];
  readonly absent: readonly EventField[];
  readonly beforeImage: 'full' | 'key-only';
  readonly jsonLines: readonly JsonLine[];
}

const OP_NAME: Readonly<Record<ChangeEvent['operation'], string>> = { c: 'create (INSERT)', u: 'update (UPDATE)', d: 'delete (DELETE)', r: 'read (lectura de snapshot)' };
export const opName = (op: ChangeEvent['operation']): string => OP_NAME[op];

const BEFORE_COLS = ['txn', 'cliente', 'importe', 'row_version'] as const;

/** Eventos emitidos (del snapshot o del log) hasta la posición `k`, en orden de offset. */
export function emittedEvents(run: Run, position: number): EventListItem[] {
  const k = Math.max(0, Math.min(run.operations.length, Math.floor(position)));
  const active = k > 0 ? run.operations[k - 1].refs.eventId ?? null : null;
  const out: EventListItem[] = [];
  const seen = new Set<string>();
  for (const o of run.operations.slice(0, k)) {
    const id = `${o.actor}.${o.kind}`;
    if ((id !== 'snapshot.row' && id !== 'connector.emit') || !o.refs.eventId || seen.has(o.refs.eventId)) continue;
    const ev = run.events.find((e) => e.eventId === o.refs.eventId);
    if (!ev) continue;
    seen.add(ev.eventId);
    out.push({ offset: ev.offset, eventId: ev.eventId, operation: ev.operation, key: ev.businessKey, source: ev.operation === 'r' ? 'snapshot' : 'log', active: ev.eventId === active });
  }
  return out;
}

function fieldsOf(ev: ChangeEvent, keyOnly: boolean, asRead: boolean): EventField[] {
  const f: EventField[] = [];
  const add = (path: string, presence: FieldPresence, reason: string | null = null): void => void f.push({ path, presence, reason });
  const snapshot = ev.operation === 'r';
  const keyOnlyReason = 'imagen anterior solo con la clave (identidad de réplica por defecto): el log no registra los demás valores previos';
  if (ev.before === null) add('before', 'not-applicable', snapshot ? 'una lectura de snapshot no tiene imagen anterior: no hubo cambio' : 'un INSERT no tiene imagen anterior: la fila no existía');
  else {
    add('before', 'present');
    for (const c of BEFORE_COLS) {
      if (c === 'txn' || !keyOnly) add(`before.${c}`, c in ev.before ? 'present' : 'absent');
      else add(`before.${c}`, 'absent', keyOnlyReason);
    }
  }
  if (ev.after === null) add('after', 'not-applicable', 'un DELETE no tiene imagen posterior: la fila ya no existe');
  else add('after', 'present');
  if (snapshot) {
    add('source.transactionId', 'not-applicable', 'la fila leída en el snapshot no pertenece a una transacción');
    add('source.logPosition', 'not-applicable', 'una lectura de snapshot no tiene posición en el log: lleva el corte (snapshotLsn)');
  } else {
    add('source.snapshotLsn', 'not-applicable', 'solo las lecturas de snapshot llevan el corte');
  }
  if (ev.transactionSize === null) add('transactionSize', 'absent', snapshot ? 'no aplica: no hay transacción' : asRead ? 'el conector emitió antes del COMMIT y todavía no conocía cuántos cambios tendría la transacción' : 'no disponible');
  if (ev.commitTime === null) add('commitTime', 'absent', snapshot ? 'la fila no cambió desde el inicio: no hay un COMMIT asociado' : 'el evento se emitió antes de conocer el COMMIT (as-read)');
  return f;
}

const inline = (v: unknown): string => {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(inline).join(', ')}]`;
  return `{ ${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`).join(', ')} }`;
};

export interface JsonLine {
  readonly path: string;
  readonly text: string;
}

/** Líneas del JSON ilustrativo del evento (una por campo de primer nivel); no es el formato de Debezium ni de ningún producto. */
export function eventJsonLines(ev: ChangeEvent): readonly JsonLine[] {
  const fields: Array<[string, unknown]> = [
    ['eventId', ev.eventId], ['op', ev.operation], ['businessKey', ev.businessKey], ['before', ev.before], ['after', ev.after],
    ['source', { table: ev.table, transactionId: ev.transactionId, logPosition: ev.logPosition, snapshotLsn: ev.snapshotLsn }],
    ['transactionSequence', ev.transactionSequence], ['transactionSize', ev.transactionSize], ['version', ev.version], ['schemaVersion', ev.schemaVersion],
    ['modifiedAt', ev.modifiedAt], ['commitTime', ev.commitTime], ['capturedAt', ev.capturedAt],
  ];
  const body = fields.map(([k, v], i) => ({ path: k, text: `  ${JSON.stringify(k)}: ${inline(v)}${i < fields.length - 1 ? ',' : ''}` }));
  return [{ path: '{', text: '{' }, ...body, { path: '}', text: '}' }];
}

export function inspectEvent(run: Run, position: number, offset: number): EventInspection | null {
  const k = Math.max(0, Math.min(run.operations.length, Math.floor(position)));
  const ev = run.events.find((e) => e.offset === offset);
  if (!ev || !emittedEvents(run, k).some((e) => e.eventId === ev.eventId)) return null;
  const cfg = run.config?.strategy === 'log-cdc' ? run.config : null;
  const keyOnly = cfg?.connector.beforeImage === 'key-only';
  const asRead = cfg?.connector.emitMode === 'as-read';
  const entry = [...consumerLog(run, k)].reverse().find((e) => e.eventId === ev.eventId && e.outcome === 'applied') ?? [...consumerLog(run, k)].reverse().find((e) => e.eventId === ev.eventId);
  const outcome: DeliveryOutcome = entry?.outcome ?? 'pending';
  const appliedAt = entry?.outcome === 'applied' ? run.operations[entry.opIndex - 1].at : null;
  const fields = fieldsOf(ev, keyOnly, asRead);
  return {
    event: ev, origin: ev.operation === 'r' ? 'snapshot' : 'log', times: { modifiedAt: ev.modifiedAt, commitTime: ev.commitTime, capturedAt: ev.capturedAt, appliedAt }, outcome,
    uncommitted: isUncommitted(run, ev.eventId), fields, absent: fields.filter((x) => x.presence !== 'present'), beforeImage: keyOnly ? 'key-only' : 'full', jsonLines: eventJsonLines(ev),
  };
}
