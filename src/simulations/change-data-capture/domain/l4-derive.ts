import { metricsAt } from './metrics';
import { consumerLog } from './run';
import { stateAt } from './state';
import type { ChangeEvent, ConnectorStatus, ConsumerLogEntry, EventRow, Operation, ReconRow, Run, SchemaKind } from './types';

/**
 * Derivaciones puras de la línea de trabajo L4 (capítulos 13 y 14): lecturas del `Run` sin recalcular el dominio.
 * No modifican el motor; solo organizan lo que ya calculó (`stateAt`, `metricsAt`, `consumerLog`) para las vistas.
 */

// ───────────────────────── Esquemas (capítulo 13) ─────────────────────────

/** Columnas del esquema v1 del origen, en orden. */
export const BASE_COLUMNS: readonly string[] = ['txn', 'cliente', 'importe', 'row_version'];

/** Texto de cada cambio de esquema (D.9, A11) y la DDL PostgreSQL declarada que lo produciría en el origen. */
export const SCHEMA_KIND_INFO: Readonly<Record<SchemaKind, { label: string; ddl: string }>> = {
  'add-optional': { label: 'columna opcional canal', ddl: 'ALTER TABLE ventas ADD COLUMN canal text;' },
  'add-required': { label: "columna obligatoria canal (NOT NULL DEFAULT 'web')", ddl: "ALTER TABLE ventas ADD COLUMN canal text NOT NULL DEFAULT 'web';" },
  'change-type': { label: 'importe pasa a decimal con dos cifras', ddl: 'ALTER TABLE ventas ALTER COLUMN importe TYPE numeric(12,2);' },
  rename: { label: 'cliente se renombra a customer_id', ddl: 'ALTER TABLE ventas RENAME COLUMN cliente TO customer_id;' },
  'drop-column': { label: 'se elimina la columna cliente', ddl: 'ALTER TABLE ventas DROP COLUMN cliente;' },
};

/** Eventos ya emitidos a la cola en la posición `position` de la ejecución (incluye los del snapshot). */
export function emittedEvents(run: Run, position: number): readonly ChangeEvent[] {
  const emitted = stateAt(run, position).queue.emitted;
  return run.events.filter((e) => e.offset <= emitted);
}

const rowOf = (ev: ChangeEvent): EventRow | null => ev.after ?? ev.before;

/** Campos del evento (columnas de su imagen posterior o, si no hay, de la anterior), en orden. */
export function eventFields(ev: ChangeEvent): string[] {
  const row = rowOf(ev);
  return row ? Object.keys(row) : [];
}

/** Diferencias del evento respecto del esquema v1: columnas añadidas, quitadas y si `importe` viaja como texto. */
export function fieldChanges(ev: ChangeEvent): { added: string[]; removed: string[]; importeAsText: boolean } {
  const row = rowOf(ev);
  if (!row) return { added: [], removed: [], importeAsText: false };
  const fields = Object.keys(row);
  return {
    added: fields.filter((f) => !BASE_COLUMNS.includes(f)),
    removed: BASE_COLUMNS.filter((f) => !fields.includes(f)),
    importeAsText: typeof row.importe === 'string',
  };
}

export type DecisionKind = 'applied' | 'rejected' | 'held' | 'waiting' | 'skipped';

/** Decisión de un consumidor sobre un evento a partir de su bitácora; `blocked` indica que la replicación está bloqueada. */
export function decisionOf(entries: readonly ConsumerLogEntry[], eventId: string, blocked: boolean): { kind: DecisionKind; reason: string | null } {
  const e = [...entries].reverse().find((x) => x.eventId === eventId);
  if (!e) return { kind: 'waiting', reason: null };
  if (e.outcome === 'applied') return { kind: 'applied', reason: null };
  if (e.outcome === 'rejected') return { kind: 'rejected', reason: e.reason };
  if (e.outcome === 'pending' || e.outcome === 'delivered' || e.outcome === 'buffered') return { kind: blocked ? 'held' : 'waiting', reason: null };
  return { kind: 'skipped', reason: e.reason };
}

export const consumerEntries = (run: Run, position: number): readonly ConsumerLogEntry[] => consumerLog(run, position);

/** Texto de lo que difiere en una fila de reconciliación: solo las columnas que no coinciden con lo esperado. */
export function diffParts(row: ReconRow): string[] {
  const e = row.expected;
  const a = row.actual[0];
  if (!e || !a) return [];
  const out: string[] = [];
  const show = (v: string | number | null): string => (v === null ? 'nulo' : typeof v === 'string' ? `«${v}»` : String(v));
  if (a.cliente !== e.cliente) out.push(`cliente = ${show(a.cliente)} (esperado ${e.cliente})`);
  if (a.importe !== e.importe) out.push(`importe = ${show(a.importe)} (esperado ${e.importe})`);
  if (a.rowVersion !== null && a.rowVersion !== e.rowVersion) out.push(`row_version = ${a.rowVersion} (esperado ${e.rowVersion})`);
  return out;
}

// ───────────────────────── Retención y recuperación (capítulo 14) ─────────────────────────

export interface RetentionPoint {
  /** Número de operaciones aplicadas (0 = antes de la primera). */
  readonly position: number;
  /** Reloj virtual en ms. */
  readonly clock: number;
  readonly status: ConnectorStatus;
  readonly lastLsn: number;
  readonly readLsn: number;
  readonly restartLsn: number | null;
  readonly retainedFrom: number;
  /** Posiciones del log pendientes de leer (métrica `distance.positions`); `null` si el conector está detenido. */
  readonly positionsBehind: number | null;
  /** Métrica `lag.unappliedMs`: ms desde el último COMMIT del origen cuando aún no se aplicó. */
  readonly unappliedMs: number | null;
  /** Antigüedad (ms virtuales) del cambio confirmado más antiguo que el destino todavía no aplicó; 0 si no hay ninguno. */
  readonly oldestPendingMs: number;
  /** Comprobación de retención (A2): `restartLsn ≥ retainedFrom`; `null` sin `restartLsn`. */
  readonly windowOk: boolean | null;
}

const seriesCache = new WeakMap<Run, readonly RetentionPoint[]>();

/** Serie de puntos de retención de la ejecución, una por posición (0…n). Se calcula una vez por `Run`. */
export function retentionSeries(run: Run): readonly RetentionPoint[] {
  const hit = seriesCache.get(run);
  if (hit) return hit;
  const commits = run.log.filter((r) => r.type === 'COMMIT');
  const out: RetentionPoint[] = [];
  for (let k = 0; k <= run.operations.length; k++) {
    const s = stateAt(run, k);
    const ms = metricsAt(run, k);
    const metric = (id: string): number | null => ms.find((m) => m.id === id)?.value ?? null;
    const appliedLsn = s.target.lastApplied?.commitLsn ?? 0;
    const firstPending = commits.find((c) => c.lsn > appliedLsn && c.at <= s.clock);
    out.push({
      position: k, clock: s.clock, status: s.connector.status, lastLsn: s.source.lastLsn, readLsn: s.connector.readLsn,
      restartLsn: s.connector.restartLsn, retainedFrom: s.source.retainedFrom,
      positionsBehind: metric('distance.positions'), unappliedMs: metric('lag.unappliedMs'),
      oldestPendingMs: firstPending ? Math.max(0, s.clock - firstPending.at) : 0,
      windowOk: s.connector.restartLsn === null ? null : s.connector.restartLsn >= s.source.retainedFrom,
    });
  }
  seriesCache.set(run, out);
  return out;
}

export type RetentionVerdict = 'normal' | 'delayed' | 'window-exceeded' | 'resumed' | 'window-lost' | 'recovered';

export const VERDICT_LABEL: Readonly<Record<RetentionVerdict, string>> = {
  normal: 'Sin desconexión en curso',
  delayed: 'Retraso recuperable: la posición necesaria sigue retenida',
  'window-exceeded': 'La posición necesaria ya no está retenida (se detectará al reconectar)',
  resumed: 'Retraso recuperado: el conector reconectó y leyó desde la posición necesaria',
  'window-lost': 'Ventana de recuperación perdida: recovery-required, el conector se detiene',
  recovered: 'Recuperado con un nuevo snapshot consistente y reanudación desde su corte',
};

const PHASE_IDS: ReadonlySet<string> = new Set([
  'connector.disconnect', 'connector.reconnect', 'connector.recovery-required', 'retention.advance', 'snapshot.start', 'checkpoint.persist',
]);

export interface PhaseEntry {
  readonly index: number;
  readonly at: number;
  readonly id: string;
  readonly effect: string;
}

/** Hitos de retención y recuperación hasta la posición `position`: desconexión, avances de retención, reconexión, recovery-required y nuevo snapshot. */
export function phasesUpTo(run: Run, position: number): readonly PhaseEntry[] {
  const out: PhaseEntry[] = [];
  let seenDisconnect = false;
  let recoverySnapshot = false;
  for (const op of run.operations.slice(0, position) as readonly Operation[]) {
    const id = `${op.actor}.${op.kind}`;
    if (!PHASE_IDS.has(id)) continue;
    if (id === 'connector.disconnect') seenDisconnect = true;
    if (id === 'snapshot.start' && seenDisconnect) recoverySnapshot = true;
    if (id === 'snapshot.start' && !seenDisconnect) continue; // el snapshot inicial no es parte de la recuperación
    if (id === 'retention.advance' && !seenDisconnect) continue;
    if (id === 'checkpoint.persist' && !recoverySnapshot) continue; // solo el checkpoint reiniciado tras el nuevo snapshot
    out.push({ index: op.index, at: op.at, id, effect: op.effect });
  }
  return out;
}

/** Veredicto de retención en la posición `position` (derivado del estado del conector y de los hitos). */
export function verdictAt(run: Run, position: number): RetentionVerdict {
  const pt = retentionSeries(run)[Math.max(0, Math.min(position, run.operations.length))];
  const ph = phasesUpTo(run, position);
  const has = (id: string): boolean => ph.some((p) => p.id === id);
  if (pt.status === 'recovery-required') return 'window-lost';
  if (has('connector.recovery-required') && has('snapshot.start')) return 'recovered';
  if (pt.status === 'disconnected') return pt.windowOk === false ? 'window-exceeded' : 'delayed';
  if (has('connector.reconnect')) return 'resumed';
  return 'normal';
}

/** Punto de mayor retraso (en posiciones) de la ejecución y de mayor espera (en ms): cifras para conclusiones. */
export function peakLag(run: Run): { positions: number; atPositions: number; ms: number; atMs: number } {
  const s = retentionSeries(run);
  let positions = 0; let atPositions = 0; let ms = 0; let atMs = 0;
  for (const p of s) {
    if (p.positionsBehind !== null && p.positionsBehind > positions) { positions = p.positionsBehind; atPositions = p.position; }
    if (p.oldestPendingMs > ms) { ms = p.oldestPendingMs; atMs = p.position; }
  }
  return { positions, atPositions, ms, atMs };
}
