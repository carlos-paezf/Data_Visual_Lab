import type { JoinChoice } from '../content/chapters';
import { fmt, plural } from '../content/format';
import { joinDifference } from '../state/scenario';
import { useIvf } from '../state/store';
import type { IvfView, ResultView } from '../state/view';

/** Tabla de resultado por grupo con la fila de totales. Reutilizada por el escenario y por el comparador. */
export function ResultTable({ result, testId, caption }: { result: ResultView; testId: string; caption: string }) {
  return (
    <table className="mini counts" data-testid={testId}>
      <caption>{caption}</caption>
      <thead><tr><th scope="col">Ciudad</th><th scope="col">Transacc.</th><th scope="col">Ventas</th></tr></thead>
      <tbody>
        {result.rows.map((r) => (
          <tr key={r.label} data-city={r.label}><th scope="row">{r.label}</th><td>{r.transacciones}</td><td>{fmt(r.ventas)}</td></tr>
        ))}
      </tbody>
      <tfoot><tr data-total="true"><th scope="row">Total</th><td data-testid={`${testId}-count`}>{result.totals.transacciones}</td><td data-testid={`${testId}-sales`}>{fmt(result.totals.ventas)}</td></tr></tfoot>
    </table>
  );
}

const JOIN_OPTIONS: readonly { id: JoinChoice; label: string }[] = [{ id: 'left', label: 'LEFT' }, { id: 'inner', label: 'INNER' }];

/**
 * Resultado a la derecha del diagrama: tabla por ciudad (aparece al completarse el operador raíz), conmutador LEFT/INNER y
 * explicación de la diferencia entre ambos. Las cifras vienen del motor; la diferencia, de dos ejecuciones suyas.
 */
export function ResultCard({ view, hidden }: { view: IvfView; hidden: ReadonlySet<string> }) {
  const setJoin = useIvf((s) => s.setJoin);
  const d = joinDifference(view.strategy, view.variant.pushdown, view.variant.shape);
  const unmatched = d.unmatchedCustomers.join(', ');
  // La consulta de la variante semántica es fija (INNER con filtro de texto): el conmutador LEFT/INNER no la cambia.
  const fixed = view.variant.shape === 'bogota';
  return (
    <section className="result" aria-label="Resultado" data-testid="result" data-join={fixed ? 'inner' : view.join}>
      <header>
        <span className="eyebrow">Resultado</span>
        {fixed
          ? <span className="muted">INNER JOIN con filtro «Bogotá»</span>
          : (
            <div className="segmented" role="group" aria-label="Tipo de join">
              {JOIN_OPTIONS.map((o) => (
                <button key={o.id} type="button" className={view.join === o.id ? 'on' : ''} aria-pressed={view.join === o.id} data-testid={`join-${o.id}`} onClick={() => setJoin(o.id)}>{o.label}</button>
              ))}
            </div>
          )}
      </header>
      {view.result
        ? <ResultTable result={view.result} testId="result-table" caption={fixed ? 'Ventas por ciudad (INNER JOIN, filtro «Bogotá»)' : `Ventas por ciudad (${view.join === 'left' ? 'LEFT' : 'INNER'} JOIN)`} />
        : <p className="muted result-wait" data-testid="result-wait">El resultado aparece cuando se completa el último operador del plan.</p>}
      {view.result && !fixed && !hidden.has('text:difference') && (
        <p className="diff" data-testid="join-explain">
          {view.join === 'left'
            ? `LEFT conserva las ${plural(d.left.transacciones, 'transacción', 'transacciones')}: la de ${unmatched} no tiene cliente en el CRM y queda en «${d.unmatchedLabel}». Con INNER serían ${d.inner.transacciones} y ${fmt(d.inner.ventas)}.`
            : `INNER descarta ${plural(d.dropped.transacciones, 'transacción', 'transacciones')} (${fmt(d.dropped.ventas)}): la de ${unmatched}, sin cliente en el CRM. No es un error: con LEFT serían ${d.left.transacciones} y ${fmt(d.left.ventas)}.`}
        </p>
      )}
    </section>
  );
}
