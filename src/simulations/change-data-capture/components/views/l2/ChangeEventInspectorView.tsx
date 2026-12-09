import { useMemo, useState } from 'react';
import { fmtInt } from '../../../content/format';
import { emittedEvents, inspectEvent, opName, type EventInspection, type EventListItem } from '../../../domain/l2-event';
import { NarrativeCard } from '../../NarrativeCard';
import type { StageViewDef, StageViewProps } from '../types';

const MASKED = <span className="muted">oculto en evaluación</span>;
const PRESENCE: Readonly<Record<string, string>> = { absent: '∅ ausente', 'not-applicable': '– no aplica', present: '✓ presente' };
const OUTCOME: Readonly<Record<string, string>> = {
  pending: 'en la cola, sin entregar', delivered: 'entregado al consumidor', buffered: 'en el búfer de su transacción', applied: 'aplicado en el destino',
  'skipped-duplicate': 'descartado (ya aplicado)', 'skipped-stale': 'descartado (versión obsoleta)', rejected: 'rechazado', superseded: 'reemplazado por otro snapshot',
};

const ms = (n: number | null, none: string): string => (n === null ? none : `${fmtInt(n)} ms`);
const gap = (a: number | null, b: number | null): string => (a === null || b === null ? '' : ` (+${fmtInt(b - a)} ms)`);

function Times({ t, snapshot }: { t: EventInspection['times']; snapshot: boolean }) {
  return (
    <ol className="cdc-l2-times" data-testid="event-times">
      <li><b>modifiedAt</b> <span className="mono">{ms(t.modifiedAt, '—')}</span><small className="muted"> la sentencia modificó la fila (en el origen){snapshot ? '; en una lectura de snapshot es la última modificación de la fila' : ''}</small></li>
      <li><b>commitTime</b> <span className="mono">{ms(t.commitTime, 'no aplica')}</span>{t.commitTime !== null ? <span className="mono muted">{gap(t.modifiedAt, t.commitTime)}</span> : null}<small className="muted"> la transacción se confirmó</small></li>
      <li><b>capturedAt</b> <span className="mono">{ms(t.capturedAt, '—')}</span><span className="mono muted">{gap(t.commitTime ?? t.modifiedAt, t.capturedAt)}</span><small className="muted"> el conector emitió el evento</small></li>
      <li><b>appliedAt</b> <span className="mono" data-testid="event-applied-at">{ms(t.appliedAt, 'aún no aplicado')}</span><span className="mono muted">{gap(t.capturedAt, t.appliedAt)}</span><small className="muted"> el destino lo aplicó; no viaja en el evento</small></li>
    </ol>
  );
}

function Identities({ e }: { e: EventInspection }) {
  const ev = e.event;
  return (
    <dl className="cdc-l2-ident" data-testid="event-identities">
      <div><dt>eventId · la emisión</dt><dd className="mono">{ev.eventId}</dd></div>
      <div><dt>(logPosition, secuencia) · el cambio</dt><dd className="mono">{ev.logPosition === null ? `sin posición (corte ${ev.snapshotLsn})` : `(${ev.logPosition}, ${ev.transactionSequence})`}</dd></div>
      <div><dt>transactionId · la transacción</dt><dd className="mono">{ev.transactionId ?? 'ninguna'}</dd></div>
      <div><dt>businessKey · la fila</dt><dd className="mono">{ev.businessKey}</dd></div>
      <div><dt>version · el orden de aplicación</dt><dd className="mono">[{ev.version[0]}, {ev.version[1]}] <small className="muted">(commit, secuencia) · esquema v{ev.schemaVersion}</small></dd></div>
    </dl>
  );
}

function Json({ e, hidden }: { e: EventInspection; hidden: ReadonlySet<string> }) {
  const flagged = new Set(e.absent.filter((a) => a.path.startsWith('before.')).map(() => 'before'));
  return (
    <pre className="cdc-json cdc-l2-json" tabIndex={0} aria-label="JSON ilustrativo del evento" data-testid="event-inspector-json">
      {e.jsonLines.map((l, i) => (
        <span key={`${i}-${l.path}`} className={`cdc-l2-jl${!hidden.has('event:absent') && flagged.has(l.path) ? ' warn' : ''}`} data-path={l.path}>{l.text}{!hidden.has('event:absent') && flagged.has(l.path) ? '   ← incompleta' : ''}{'\n'}</span>
      ))}
    </pre>
  );
}

/**
 * Change Event Inspector: JSON ilustrativo de un evento emitido (before, after, op), sus cuatro identidades, la versión y los cuatro
 * tiempos, y los campos ausentes con su motivo. Elige el evento de la operación activa o el que se seleccione. Se deriva del `Run`
 * (véase `domain/l2-event.ts`).
 */
export function ChangeEventInspectorView({ view, hidden, locked, reducedMotion }: StageViewProps) {
  const run = view.cr.primary.run;
  const [picked, setPicked] = useState<number | null>(null);
  const list = useMemo(() => emittedEvents(run, view.position), [run, view.position]);
  const activeItem = list.find((x) => x.active);
  const chosen: EventListItem | undefined = list.find((x) => x.offset === picked) ?? activeItem ?? list[list.length - 1];
  const e = useMemo(() => (chosen ? inspectEvent(run, view.position, chosen.offset) : null), [run, view.position, chosen]);
  const byOp = (op: string): number => list.filter((x) => x.operation === op).length;
  return (
    <section className="cdc-l2 cdc-evx" aria-label="Change Event Inspector" data-testid="event-inspector" data-reduced={reducedMotion}>
      <div className="cdc-l2-evbar">
        <p className="cdc-l2-count" data-testid="event-counts">
          <b>{fmtInt(list.length)}</b> {list.length === 1 ? 'evento emitido' : 'eventos emitidos'} (contados): {byOp('r')} lecturas de snapshot (r), {byOp('c')} creaciones (c), {byOp('u')} actualizaciones (u), {byOp('d')} eliminaciones (d).
        </p>
        {list.length > 0 ? (
          <div className="cdc-l2-evlist" role="group" aria-label="Eventos emitidos: elija uno para inspeccionarlo" data-testid="event-list">
            {list.map((x) => (
              <button key={x.offset} type="button" className={`btn small${chosen?.offset === x.offset ? ' on' : ''}`} aria-pressed={chosen?.offset === x.offset} data-offset={x.offset} onClick={() => setPicked(x.offset)}>
                {x.offset} · {x.operation} · {x.key}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {!e ? (
        <p className="muted cdc-l2-empty" data-testid="event-inspector-empty">Todavía no se emitió ningún evento: avance hasta la lectura de una fila del snapshot o hasta el COMMIT de una transacción.</p>
      ) : (
        <div className="cdc-l2-evgrid" data-testid="event-detail" data-offset={e.event.offset} data-op={e.event.operation}>
          <section className="cdc-l2-card" aria-label="Evento en JSON ilustrativo">
            <h3>{e.event.eventId} · {opName(e.event.operation)}</h3>
            {hidden.has('event:json') ? <p className="muted">El evento se oculta en evaluación.</p> : <Json e={e} hidden={hidden} />}
            <p className="muted cdc-l2-note">JSON ilustrativo: no es el formato de Debezium ni de ningún producto.</p>
            <p className="cdc-l2-state" data-testid="event-delivery">Estado en el consumidor: <b>{OUTCOME[e.outcome] ?? e.outcome}</b>{e.uncommitted ? (hidden.has('event:absent') ? '' : ' · emitido antes del desenlace de una transacción abortada') : ''}</p>
          </section>
          <section className="cdc-l2-card" aria-label="Identidades del evento">
            <h3>Identidades</h3>
            {hidden.has('event:identities') ? MASKED : <Identities e={e} />}
          </section>
          <section className="cdc-l2-card" aria-label="Tiempos del evento">
            <h3>Cuatro tiempos distintos</h3>
            {hidden.has('event:times') ? MASKED : <Times t={e.times} snapshot={e.origin === 'snapshot'} />}
          </section>
          <section className="cdc-l2-card cdc-l2-wide" aria-label="Presencia de los campos del evento">
            <h3>Presencia de los campos <small className="muted">· imagen anterior: {hidden.has('event:capability') ? 'oculta en evaluación' : e.beforeImage === 'full' ? 'completa' : 'solo la clave'}</small></h3>
            {hidden.has('event:absent') ? MASKED : e.absent.length === 0 ? <p data-testid="event-absent-none">Ningún campo ausente: el evento trae todos sus campos.</p> : (
              <ul className="cdc-l2-absent" data-testid="event-absent">
                {e.absent.map((a) => <li key={a.path} data-presence={a.presence}><span className="mono">{a.path}</span> <b>{PRESENCE[a.presence]}</b> <span className="muted">· {a.reason}</span></li>)}
              </ul>
            )}
          </section>
        </div>
      )}
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </section>
  );
}

export const changeEventInspectorView: StageViewDef = {
  id: 'event-inspector', label: 'Change Event Inspector', hint: 'JSON ilustrativo del evento con before, after, operación, identidades, versión y los cuatro tiempos', Component: ChangeEventInspectorView,
};
