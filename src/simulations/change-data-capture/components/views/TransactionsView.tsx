import { fmtDiff, fmtInt } from '../../content/format';
import type { TxView } from '../../state/view';
import { NarrativeCard } from '../NarrativeCard';
import type { StageViewDef, StageViewProps } from './types';

const STATUS: Readonly<Record<TxView['status'], { glyph: string; text: string }>> = {
  pending: { glyph: '○', text: 'sin iniciar' }, open: { glyph: '▸', text: 'abierta' }, committed: { glyph: '✓', text: 'confirmada (COMMIT)' }, aborted: { glyph: '✕', text: 'abortada (ROLLBACK)' },
};

/** Origen y transacciones: estado confirmado, sentencias de cada transacción, desenlace y efecto neto sobre el total confirmado. */
export function TransactionsView({ view, hidden, locked, reducedMotion }: StageViewProps) {
  void reducedMotion;
  const rows = Object.keys(view.state.source.rows).length;
  const sum = Object.values(view.state.source.rows).reduce((n, r) => n + r.importe, 0);
  const statusOf = (t: TxView) => (hidden.has('transactions:outcome') && (t.status === 'committed' || t.status === 'aborted') ? { glyph: '■', text: 'terminada' } : STATUS[t.status]);
  return (
    <>
      <p className="cdc-compare-head" data-testid="source-summary">
        <b>Estado confirmado del origen.</b>{' '}
        {hidden.has('source:table') ? 'oculto en evaluación' : <><span data-testid="source-rows">{fmtInt(rows)}</span> filas · <span data-testid="source-sum">{fmtInt(sum)}</span> COP.</>}{hidden.has('transactions:outcome') ? '' : ' Solo las transacciones terminadas con COMMIT lo cambian.'}
      </p>
      <section className="cdc-tx" aria-label="Transacciones del origen" data-testid="transactions">
        <div className="cdc-recon-scroll" tabIndex={0} role="region" aria-label="Transacciones (desplazable)">
          <table className="cdc-table">
            <caption className="sr-only">Transacciones del origen con sus sentencias, desenlace y efecto neto</caption>
            <thead><tr><th scope="col">Transacción</th><th scope="col">Estado</th><th scope="col">Sentencias</th><th scope="col">Posiciones del log</th><th scope="col" className="num">Efecto en el total</th></tr></thead>
            <tbody>
              {view.txs.map((t) => {
                const st = statusOf(t);
                return (
                  <tr key={t.txId} data-tx={t.txId} data-status={hidden.has('transactions:outcome') ? undefined : t.status}>
                    <th scope="row" className="mono">{t.txId}</th>
                    <td data-testid={`tx-${t.txId}-status`}><span aria-hidden="true">{st.glyph}</span> {st.text}</td>
                    <td>
                      {hidden.has('source:statements') ? <span className="muted">ocultas en evaluación</span> : (
                        <ol className="cdc-stmts">{t.statements.map((s) => <li key={s.lsn} data-applied={s.applied} className={s.applied ? '' : 'muted'}>{s.text}</li>)}</ol>
                      )}
                    </td>
                    <td className="mono">{t.beginLsn === null ? '—' : t.endLsn === null || !(view.log.some((r) => r.lsn === t.endLsn)) ? `${t.beginLsn} → …` : `${t.beginLsn} → ${t.endLsn}`}</td>
                    <td className="num mono" data-testid={`tx-${t.txId}-net`}>{hidden.has('transactions:effect') ? '—' : t.net === null ? 'sin terminar' : fmtDiff(t.net)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </>
  );
}

export const transactionsView: StageViewDef = { id: 'transactions', label: 'Transacciones', hint: 'Sentencias, desenlace y efecto neto de cada transacción del origen', Component: TransactionsView };
