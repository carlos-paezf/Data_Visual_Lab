import { useMemo } from 'react';
import { fmtInt } from '../../../content/format';
import { maskedType } from '../../../content/narrative';
import { logExplorerAt, type LogGroup, type LogRecordRow } from '../../../domain/l2-log';
import { NarrativeCard } from '../../NarrativeCard';
import type { StageViewDef, StageViewProps } from '../types';

const plural = (n: number, one: string, many: string): string => `${fmtInt(n)} ${n === 1 ? one : many}`;
const MASKED = <span className="muted">oculto en evaluación</span>;

function valuesOf(r: LogRecordRow): string {
  if (r.type === 'INSERT') return `nueva · ${fmtInt(r.afterImporte ?? 0)}`;
  if (r.type === 'UPDATE') return `${fmtInt(r.beforeImporte ?? 0)} → ${fmtInt(r.afterImporte ?? 0)}`;
  if (r.type === 'DELETE') return `${fmtInt(r.beforeImporte ?? 0)} → eliminada`;
  return '—';
}

function fateText(r: LogRecordRow, group: LogGroup): string {
  if (r.fate === null) return r.read ? 'leído' : 'sin leer';
  if (r.fate === 'unread') return '○ sin leer';
  if (r.fate === 'held') return `⏸ retenido hasta conocer el desenlace de ${r.txId}`;
  if (r.fate === 'emitted') return `→ emitido ${r.eventId} (offset ${r.offset})${group.status === 'aborted' ? ' · la transacción abortó: no debió emitirse' : ''}`;
  if (r.fate === 'covered') return '◇ ya incluido en el snapshot';
  return '✕ descartado: la transacción abortó';
}

function groupTitle(g: LogGroup, hideOutcome: boolean): { glyph: string; text: string } {
  if (g.status === 'open') return { glyph: '▸', text: 'transacción abierta: sus operaciones ya están escritas, pero todavía no es un cambio confirmado' };
  if (hideOutcome) return { glyph: '■', text: 'transacción terminada' };
  if (g.status === 'committed') return { glyph: '✓', text: 'transacción confirmada' };
  return { glyph: '✕', text: 'transacción abortada: sus operaciones constan en el log, pero ningún cambio se confirmó' };
}

/**
 * Transaction Log Explorer: registros del log por posición, agrupados por transacción (BEGIN … COMMIT/ROLLBACK), con lo que hizo el
 * conector con cada uno. Separa la operación escrita de la transacción confirmada y muestra aparte la posición del log, el offset de
 * la cola y el checkpoint. Todo se deriva del `Run` (véase `domain/l2-log.ts`).
 */
export function LogExplorerView({ view, hidden, locked, reducedMotion }: StageViewProps) {
  const m = useMemo(() => logExplorerAt(view.cr.primary.run, view.position), [view.cr, view.position]);
  const hideOutcome = hidden.has('log:outcome');
  const hideFate = hidden.has('log:disposition') || hideOutcome;
  const p = m.positions;
  return (
    <section className="cdc-l2 cdc-logx" aria-label="Transaction Log Explorer" data-testid="log-explorer" data-reduced={reducedMotion}>
      {hidden.has('log:positions') ? <p className="muted" data-testid="log-positions">Las posiciones, el offset y el checkpoint se ocultan en evaluación.</p> : (
        <dl className="cdc-l2-pos" aria-label="Posición del log, offset de la cola y checkpoint" data-testid="log-positions">
          <div><dt>Posición del log</dt><dd>escrita hasta <b data-testid="pos-written">{p.written}</b> · leída por el conector hasta <b data-testid="pos-read">{p.read}</b> · disponible desde <b>{p.retainedFrom}</b></dd></div>
          <div><dt>Offset de la cola</dt><dd>último offset emitido <b data-testid="pos-offset">{p.lastOffset}</b> <small className="muted">(cuenta eventos, no registros del log)</small></dd></div>
          <div><dt>Checkpoint</dt><dd data-testid="pos-checkpoint">{p.checkpoint ? <>offset <b>{p.checkpoint.offset}</b> · commitLsn <b>{p.checkpoint.commitLsn}</b>{p.restartLsn !== null ? <> · restartLsn <b>{p.restartLsn}</b></> : null}</> : 'todavía no hay checkpoint'}</dd></div>
        </dl>
      )}
      {hidden.has('log:counts') || hideOutcome ? <p className="muted cdc-l2-count" data-testid="log-counts">Los conteos de operaciones y transacciones se ocultan en evaluación.</p> : (
        <p className="cdc-l2-count" data-testid="log-counts">
          <b>{plural(m.counts.records, 'registro', 'registros')}</b> en el log: {fmtInt(m.counts.dataRecords)} de datos (operaciones) y {fmtInt(m.counts.controlRecords)} de control (BEGIN, COMMIT, ROLLBACK).{' '}
          Transacciones: <b data-testid="count-committed">{fmtInt(m.counts.committed)}</b> confirmadas, <b data-testid="count-aborted">{fmtInt(m.counts.aborted)}</b> abortadas, {fmtInt(m.counts.open)} abiertas.{' '}
          Eventos emitidos desde el log: <b data-testid="count-events">{fmtInt(m.counts.events)}</b> (contados, no se obtienen restando posiciones).
        </p>
      )}
      <div className="cdc-recon-scroll" tabIndex={0} role="region" aria-label="Registros del log por transacción (desplazable)">
        <table className="cdc-table cdc-logtable">
          <caption className="sr-only">Registros del log por posición, agrupados por transacción, con lo que hizo el conector con cada uno</caption>
          <thead><tr><th scope="col">Posición</th><th scope="col">Registro</th><th scope="col">Clave</th><th scope="col" className="num">Valor (COP)</th><th scope="col">Conector</th></tr></thead>
          {m.groups.length === 0 ? <tbody><tr><td colSpan={5} className="muted" data-testid="log-empty">El log todavía no tiene registros: avance hasta la primera transacción del origen.</td></tr></tbody> : m.groups.map((g) => {
            const t = groupTitle(g, hideOutcome);
            return (
              <tbody key={g.txId} data-tx={g.txId} data-status={hideOutcome ? undefined : g.status}>
                <tr className="cdc-l2-grp">
                  <th scope="rowgroup" colSpan={5}>
                    <span className="mono">{g.txId}</span> <span aria-hidden="true">{t.glyph}</span> {t.text}
                    <span className="muted"> · {plural(g.dataRecords, 'operación', 'operaciones')} de datos{hideFate ? '' : ` · ${plural(g.emitted, 'evento emitido', 'eventos emitidos')}`}</span>
                  </th>
                </tr>
                {g.records.map((r) => (
                  <tr key={r.lsn} data-lsn={r.lsn} data-type={maskedType(r.type, hidden)} data-active={r.active} className={r.active ? 'cdc-l2-active' : ''}>
                    <td className="mono">{r.active ? <span aria-hidden="true">▶ </span> : null}{r.lsn}<span className="sr-only">{r.active ? ' (operación activa)' : ''}</span></td>
                    <td className="mono">{maskedType(r.type, hidden)}</td>
                    <td className="mono">{r.key ?? r.txId}</td>
                    <td className="num mono">{valuesOf(r)}</td>
                    <td data-testid={`fate-${r.lsn}`}>{hideFate ? MASKED : fateText(r, g)}</td>
                  </tr>
                ))}
              </tbody>
            );
          })}
        </table>
      </div>
      <p className="muted cdc-l2-note">Las posiciones son enteros sintéticos y consecutivos por convención declarada; en un motor real son opacas. Aquí se cuentan registros y eventos: no se restan posiciones.</p>
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </section>
  );
}

export const logExplorerView: StageViewDef = {
  id: 'log-explorer', label: 'Log Explorer', hint: 'Registros del log por posición y transacción, con la posición, el offset y el checkpoint', Component: LogExplorerView,
};
