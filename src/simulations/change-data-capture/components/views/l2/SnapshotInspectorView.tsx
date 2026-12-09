import { useMemo } from 'react';
import { fmtInt } from '../../../content/format';
import { snapshotAt, type SnapChange, type SnapRead, type SnapStatus, type SnapVerdict } from '../../../domain/l2-snapshot';
import { NarrativeCard } from '../../NarrativeCard';
import type { StageViewDef, StageViewProps } from '../types';

const MASKED = <span className="muted">oculto en evaluación</span>;

const STATUS: Readonly<Record<SnapStatus, string>> = { 'not-started': 'sin iniciar', reading: 'leyendo filas', interrupted: 'interrumpido', done: 'terminado' };

const VERDICT: Readonly<Record<SnapVerdict, { glyph: string; text: string }>> = {
  pending: { glyph: '◔', text: 'se decide al terminar la lectura' },
  'via-log': { glyph: '→', text: 'llega por el log: cambio normal, sin solapamiento' },
  covered: { glyph: '✓', text: 'cubierto por la fila leída; el log no lo repite' },
  'overlap-absorbed': { glyph: '⧉', text: 'solapamiento absorbido: la versión de la fila descarta el evento repetido' },
  'overlap-effective': { glyph: '⧉', text: 'solapamiento efectivo: el destino aplica dos veces el mismo cambio' },
  'overlap-pending': { glyph: '⧉', text: 'solapamiento: se decide cuando el consumidor aplique el evento' },
  gap: { glyph: '∅', text: 'hueco: ni la fila leída ni el log contienen el cambio' },
};

const READ_TEXT: Readonly<Record<SnapChange['read'], string>> = { unread: 'aún sin leer', included: 'sí', 'not-included': 'no: la fila se leyó antes', 'not-read': 'no: la fila no se leyó' };

function changeText(c: SnapChange): string {
  if (c.type === 'INSERT') return `INSERT ${c.key} · ${fmtInt(c.after ?? 0)}`;
  if (c.type === 'UPDATE') return `UPDATE ${c.key} · ${fmtInt(c.before ?? 0)} → ${fmtInt(c.after ?? 0)}`;
  return `DELETE ${c.key} · ${fmtInt(c.before ?? 0)}`;
}

function seenText(r: SnapRead): string {
  return r.readMode === 'consistente' ? `en el corte (posición ${r.cutLsn})` : `al instante ${fmtInt(r.at)} ms`;
}

/**
 * Snapshot Inspector: filas leídas con su instante, el corte, las transacciones concurrentes y, para cada cambio, si quedó en la fila
 * leída y si llega por el log. De ahí salen el hueco, el solapamiento absorbido y el solapamiento efectivo. Se deriva del `Run`
 * (véase `domain/l2-snapshot.ts`); el veredicto y el modo se ocultan bajo el candado.
 */
export function SnapshotInspectorView({ view, hidden, locked, reducedMotion }: StageViewProps) {
  const m = useMemo(() => snapshotAt(view.cr.primary.run, view.position), [view.cr, view.position]);
  const hideVerdict = hidden.has('snapshot:verdict');
  const hideMode = hidden.has('snapshot:mode');
  const origin = view.state.source.rows;
  const planned = m.plannedRows;
  const current = m.reads.filter((r) => r.current);
  return (
    <section className="cdc-l2 cdc-snapx" aria-label="Snapshot Inspector" data-testid="snapshot-inspector" data-status={m.status} data-reduced={reducedMotion}>
      {hidden.has('snapshot:cut') ? <p className="muted" data-testid="snapshot-cut">El corte y el arranque del streaming se ocultan en evaluación.</p> : (
        <dl className="cdc-l2-pos" aria-label="Estado del snapshot, corte y arranque del streaming" data-testid="snapshot-cut">
          <div><dt>Lectura inicial</dt><dd><b data-testid="snap-status">{STATUS[m.status]}</b>{m.attempt > 0 ? ` · intento ${m.attempt}` : ''}{planned !== null ? ` · ${current.length} de ${planned} filas leídas` : ''}</dd></div>
          <div><dt>Corte registrado</dt><dd>{m.cutLsn === null ? 'aún no se registró' : <>posición del log <b data-testid="snap-cut">{m.cutLsn}</b> (al iniciar el intento, {fmtInt(m.startAt ?? 0)} ms)</>}</dd></div>
          <div><dt>El streaming continúa</dt><dd data-testid="snap-from">{m.streamFrom === null ? (m.status === 'not-started' ? 'se decide al iniciar' : 'se decide al terminar la lectura') : <>desde la posición <b>{m.streamFrom}</b>{m.skipCommitsUpTo ? ` (se omiten los commits hasta la ${m.skipCommitsUpTo})` : ''}</>}</dd></div>
          <div><dt>Protocolo</dt><dd data-testid="snap-mode">{hideMode ? MASKED : m.mode ? m.mode : '—'}</dd></div>
        </dl>
      )}
      <div className="cdc-recon-scroll" tabIndex={0} role="region" aria-label="Filas leídas por el snapshot (desplazable)">
        <table className="cdc-table cdc-snaptable" data-testid="snap-reads">
          <caption className="sr-only">Filas leídas por el snapshot, con su instante de lectura, el corte en que se vieron y el valor actual del origen</caption>
          <thead><tr><th scope="col">Intento</th><th scope="col">Clave</th><th scope="col">Visto</th><th scope="col" className="num">Valor leído</th><th scope="col">Versión</th><th scope="col" className="num">Origen ahora</th></tr></thead>
          <tbody>
            {m.reads.length === 0 ? <tr><td colSpan={6} className="muted" data-testid="snap-reads-empty">Todavía no se leyó ninguna fila.</td></tr> : m.reads.map((r, i) => {
              const now = origin[r.key];
              return (
                <tr key={`${r.attempt}-${r.key}-${i}`} data-key={r.key} data-attempt={r.attempt} data-active={r.active} className={`${r.active ? 'cdc-l2-active' : ''}${r.current ? '' : ' cdc-l2-old'}`}>
                  <td className="mono">{r.active ? <span aria-hidden="true">▶ </span> : null}{r.attempt}{r.current ? '' : ' (interrumpido)'}</td>
                  <td className="mono">{r.key}</td>
                  <td>{seenText(r)}</td>
                  <td className="num mono">{r.importe === null ? 'ya no existía (sin evento)' : fmtInt(r.importe)}</td>
                  <td className="mono">{r.version ? `[${r.version[0]}, ${r.version[1]}]` : '—'}</td>
                  <td className="num mono">{now ? fmtInt(now.importe) : 'eliminada'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="cdc-recon-scroll" tabIndex={0} role="region" aria-label="Transacciones concurrentes con el snapshot (desplazable)">
        <table className="cdc-table cdc-snaptable" data-testid="snap-changes">
          <caption className="sr-only">Transacciones confirmadas durante el snapshot y qué ocurre con cada cambio</caption>
          <thead>
            <tr>
              <th scope="col">Transacción</th><th scope="col">Cambio</th><th scope="col">Commit en</th><th scope="col">Respecto del corte</th>
              <th scope="col">¿Está en la fila leída?</th><th scope="col">¿Llega por el log?</th><th scope="col">Resultado</th>
            </tr>
          </thead>
          <tbody>
            {m.changes.length === 0 ? <tr><td colSpan={7} className="muted" data-testid="snap-changes-empty">Ninguna transacción se ha confirmado desde que empezó el snapshot.</td></tr> : m.changes.map((c) => {
              const v = VERDICT[c.verdict];
              return (
                <tr key={c.dataLsn} data-tx={c.txId} data-key={c.key} data-verdict={hideVerdict ? undefined : c.verdict}>
                  <th scope="row" className="mono">{c.txId}</th>
                  <td className="mono">{changeText(c)}</td>
                  <td className="mono">posición {c.commitLsn}</td>
                  <td>{c.phase === 'before-cut' ? 'antes del corte' : 'después del corte'}</td>
                  <td>{hideVerdict ? MASKED : READ_TEXT[c.read]}</td>
                  <td>{hideVerdict ? MASKED : c.viaLog === null ? 'aún no se sabe' : c.viaLog ? 'sí' : 'no: el streaming parte después'}</td>
                  <td data-testid={`verdict-${c.txId}-${c.key}`}>{hideVerdict ? MASKED : <><span aria-hidden="true">{v.glyph}</span> {v.text}</>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {hideVerdict ? <p className="muted cdc-l2-count" data-testid="snap-summary">El resumen de la transición se oculta en evaluación.</p> : (
        <p className="cdc-l2-count" data-testid="snap-summary">
          {m.status !== 'done' ? 'Resumen provisional: el resultado definitivo se conoce al terminar la lectura. ' : ''}
          Huecos: <b data-testid="snap-gaps">{m.tally.gaps}</b> · Solapamientos: <b data-testid="snap-overlaps">{m.tally.overlaps}</b> (efectivos {m.tally.effective}, absorbidos {m.tally.absorbed}) · Cubiertos por la fila leída: {m.tally.covered} · Llegan por el log sin solaparse: {m.tally.viaLog}.
          {m.mixedCuts ? ' Las filas se leyeron en cortes distintos sin registrar un corte nuevo.' : ''}
        </p>
      )}
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </section>
  );
}

export const snapshotInspectorView: StageViewDef = {
  id: 'snapshot-inspector', label: 'Snapshot Inspector', hint: 'Filas leídas con su instante, corte, transacciones concurrentes y evidencia de hueco o solapamiento', Component: SnapshotInspectorView,
};
