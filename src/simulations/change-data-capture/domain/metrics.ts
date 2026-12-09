import type { ExpectedState, Metric, MetricUnit, Run } from './types';
import { stateAt } from './state';
import { reconcileAt } from './reconcile';

type Scope = Metric['scope'];

/** Métricas D.13 en la posición `k`. `value === null` ⇔ `reason` presente (I15). */
export function metricsAt(run: Run, k: number, expected?: ExpectedState): Metric[] {
  const s = stateAt(run, k);
  const c = s.counters;
  const out: Metric[] = [];
  const nul = (id: string, unit: MetricUnit, scope: Scope, reason: string): void => void out.push({ id, value: null, unit, scope, reason });
  // Un valor que no es entero seguro no se publica (nunca se sustituye por 0): «no disponible» con motivo.
  const m = (id: string, value: number, unit: MetricUnit, scope: Scope): void =>
    Number.isSafeInteger(value) ? void out.push({ id, value: value === 0 ? 0 : value, unit, scope }) : nul(id, unit, scope, 'el valor no es un entero seguro: no se puede representar con exactitud');
  const g = (k2: string): number => c[k2] ?? 0;
  const strategy = run.config?.strategy ?? null;
  const cdc = strategy === 'log-cdc';

  m('source.keys', Object.keys(s.source.rows).length, 'keys', 'source');
  m('source.lastLsn', s.source.lastLsn, 'lsn', 'source');
  m('source.transactionsCommitted', g('srcCommitted'), 'transactions', 'source');
  m('source.transactionsAborted', g('srcAborted'), 'transactions', 'source');
  if (strategy === 'trigger') m('source.triggerWrites', g('triggerWrites'), 'effects', 'source');
  else nul('source.triggerWrites', 'effects', 'source', 'solo la captura por triggers escribe en ventas_changes');

  m('transfer.rowsRead', g('rowsRead'), 'rows', 'transfer');
  m('target.keys', Object.keys(s.target.rows).length, 'keys', 'target');
  m('target.rows', Object.values(s.target.rows).reduce((n, r) => n + r.length, 0), 'rows', 'target');
  m('target.inserted', g('tgtInserted'), 'effects', 'target');
  m('target.updated', g('tgtUpdated'), 'effects', 'target');
  m('target.deleted', g('tgtDeleted'), 'effects', 'target');
  m('target.checkpoints', g('checkpoints'), 'checkpoints', 'target');

  if (cdc) {
    m('events.captured', g('captured'), 'events', 'events');
    m('events.delivered', g('delivered'), 'events', 'events');
    m('events.applied', g('applied'), 'events', 'events');
    m('events.duplicatesDiscarded', g('skippedDuplicate') + g('skippedStale'), 'events', 'events');
    m('events.pending', s.queue.pending, 'events', 'events');
    m('events.rejected', g('rejected'), 'events', 'events');
    m('events.buffered', s.consumer.buffered, 'events', 'events');
    m('events.uncommittedApplied', g('uncommittedApplied'), 'events', 'events');
    if (s.connector.status === 'recovery-required') nul('distance.positions', 'positions', 'events', 'conector detenido en recovery-required: no avanza');
    else m('distance.positions', Math.max(0, s.source.lastLsn - s.connector.readLsn), 'positions', 'events');
  } else {
    for (const id of ['events.captured', 'events.delivered', 'events.applied', 'events.duplicatesDiscarded', 'events.pending', 'events.rejected', 'events.buffered', 'events.uncommittedApplied']) {
      nul(id, 'events', 'events', 'la estrategia no emite eventos de cambio');
    }
    nul('distance.positions', 'positions', 'events', 'la estrategia no lee posiciones del log');
  }

  const last = s.source.lastCommit;
  const la = s.target.lastApplied;
  if (!last) nul('lag.ms', 'ms', 'time', 'aún no hay cambios confirmados en el origen');
  else if (!la || la.commitLsn !== last.commitLsn) nul('lag.ms', 'ms', 'time', 'el último cambio confirmado aún no se aplicó en el destino');
  else m('lag.ms', la.appliedAt - (la.commitAt ?? last.commitAt), 'ms', 'time');
  if (!last) nul('lag.unappliedMs', 'ms', 'time', 'aún no hay cambios confirmados en el origen');
  else if (la && la.commitLsn === last.commitLsn) m('lag.unappliedMs', 0, 'ms', 'time');
  else m('lag.unappliedMs', Math.max(0, s.clock - last.commitAt), 'ms', 'time');

  if (!expected) {
    for (const id of ['divergences', 'missing', 'extra', 'different', 'duplicate', 'diffCOP']) nul(`reconcile.${id}`, id === 'diffCOP' ? 'COP' : 'keys', 'reconciliation', 'no se proporcionó el estado esperado (oráculo)');
  } else {
    const r = reconcileAt(run, k, expected);
    if (r.verdict === 'not-evaluable' || !r.counts || !r.aggregates) {
      for (const id of ['divergences', 'missing', 'extra', 'different', 'duplicate', 'diffCOP']) nul(`reconcile.${id}`, id === 'diffCOP' ? 'COP' : 'keys', 'reconciliation', r.reason ?? 'no evaluable');
    } else {
      m('reconcile.divergences', r.counts.missing + r.counts.extra + r.counts.different + r.counts.duplicate, 'keys', 'reconciliation');
      m('reconcile.missing', r.counts.missing, 'keys', 'reconciliation');
      m('reconcile.extra', r.counts.extra, 'keys', 'reconciliation');
      m('reconcile.different', r.counts.different, 'keys', 'reconciliation');
      m('reconcile.duplicate', r.counts.duplicate, 'keys', 'reconciliation');
      m('reconcile.diffCOP', r.aggregates.diffCOP, 'COP', 'reconciliation');
    }
  }
  return out;
}
