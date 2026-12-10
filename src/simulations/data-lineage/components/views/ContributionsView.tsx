import { fmtInt, plural } from '../../content/format';
import type { Reconstruction } from '../../domain';
import { COUNT_COLUMN } from '../../state/model';
import { useDl } from '../../state/store';
import { Masked, StatusBadge } from '../bits';
import type { StageViewProps } from './types';

const reconText = (r: Reconstruction | null): string => {
  if (!r) return 'Sin reconstrucción en este paso.';
  if (r.kind === 'exact') return `Exacta: la suma de los aportes (${fmtInt(r.sum)}) coincide con el valor de la celda, comprobada a nivel ${r.level === 'silver' ? 'Silver' : 'de las filas de origen (raw)'}.`;
  if (r.kind === 'mismatch') return `No coincide: los aportes suman ${fmtInt(r.sum)} y la celda vale ${fmtInt(r.expected)}.`;
  return `No evaluable: ${r.reason}.`;
};

/** Celda de Gold o de un indicador y las filas de origen que la forman (contribuyentes distintos frente a aportes). */
export function ContributionsView({ view, hidden }: StageViewProps) {
  const m = view.contributions;
  const sel = useDl((s) => s.cell);
  const setCell = useDl((s) => s.setCell);
  if (!m) return null;
  const isCount = sel.column === COUNT_COLUMN;
  const key = `${sel.dataset}|${sel.rowKey}|${sel.column}`;
  const value = m.value && m.value.kind === 'value' ? fmtInt(m.value.value) : m.value ? 'sin valor' : '—';
  return (
    <div className="dl-contrib" data-testid="contributions-view">
      <div className="dl-toolbar" role="group" aria-label="Celda a explicar">
        <label>Celda{' '}
          <select value={key} data-testid="cell-select" onChange={(e) => { const c = m.choices.find((x) => `${x.dataset}|${x.rowKey}|${x.column}` === e.target.value); if (c) setCell(c); }}>
            {m.choices.map((c) => <option key={`${c.dataset}|${c.rowKey}|${c.column}`} value={`${c.dataset}|${c.rowKey}|${c.column}`}>{c.label}</option>)}
          </select>
        </label>
      </div>
      {m.status !== 'ok' ? <p className="muted" data-testid="contrib-pending">{m.reason ?? 'Todavía no hay valor para esta celda en este paso.'}</p> : (
        <>
          <p className="dl-summary" data-testid="contrib-summary"><b>Valor de la celda:</b> {value} {isCount ? 'ventas' : 'COP'}.{' '}
            {hidden.has('contrib:list') ? <Masked what="Aportes" /> : <>Tiene <b>{plural(m.distinct, 'contribuyente distinto', 'contribuyentes distintos')}</b> y <b>{plural(m.contributions, 'aporte', 'aportes')}</b>; suman {m.sum === null ? '—' : fmtInt(m.sum)}.</>}
          </p>
          <section className="dl-box" aria-label="Contribuyentes de la celda" data-testid="contrib-list">
            <h4>Contribuyentes</h4>
            {hidden.has('contrib:list') ? <Masked what="Contribuyentes" /> : (
              <table className="dl-table">
                <thead><tr><th scope="col">Fila de origen</th><th scope="col">{isCount ? 'Cuenta' : 'Importe'}</th><th scope="col">Multiplicidad</th><th scope="col">Aporte</th><th scope="col">Estado</th></tr></thead>
                <tbody>{m.items.map((i) => (
                  <tr key={`${i.dataset}-${i.ordinal}`}><th scope="row">{i.dataset} #{i.ordinal} ({i.identity})</th><td>{fmtInt(i.amount)}</td><td>×{i.multiplicity}</td><td>{fmtInt(i.contribution)}</td><td><StatusBadge status={i.status} /></td></tr>
                ))}</tbody>
              </table>
            )}
          </section>
          <section className="dl-box" aria-label="Reconstrucción" data-testid="contrib-reconstruction">
            <h4>Reconstrucción</h4>
            {hidden.has('contrib:reconstruction') ? <Masked what="Reconstrucción" /> : <p>{reconText(m.reconstruction)}</p>}
            {m.related.length > 0 && !hidden.has('contrib:reconstruction') && (
              <div data-testid="contrib-related">
                <h5>Filas relacionadas que no aportan ({m.related.length})</h5>
                <ul className="dl-evidence">
                  {m.related.map((r) => (
                    <li key={`${r.identity}|${r.relation}`} data-relation={r.relation}><b>{r.identity}</b>: {r.headline.toLowerCase()}; {r.reason}. <span className="muted">Apartada en {r.where.join(', ')}.</span></li>
                  ))}
                </ul>
              </div>
            )}
            {m.related.length === 0 && !hidden.has('contrib:reconstruction') && <p className="muted" data-testid="contrib-related-none">Ninguna fila apartada habría contribuido a esta celda.</p>}
          </section>
        </>
      )}
    </div>
  );
}
