import { fmtDiff, fmtInt } from '../../content/format';
import type { ReconStatus } from '../../domain';
import type { TargetView } from '../../state/view';
import { ReconChip } from './CompareView';
import type { StageViewDef, StageViewProps } from './types';

const ORDER: readonly ReconStatus[] = ['match', 'missing', 'extra', 'different', 'duplicate', 'pending'];

/** Matriz de reconciliación: por clave y estrategia, con categoría en texto e icono (no solo color). El esperado lo calcula el oráculo. */
export function ReconView({ view, hidden }: StageViewProps) {
  const verdictHidden = hidden.has('recon:verdict');
  const keys = [...new Set([...Object.keys(view.expected), ...view.targets.flatMap((t) => Object.keys(t.state.target.rows))])].sort();
  const cell = (t: TargetView, key: string) => {
    const r = t.recon.rows.find((x) => x.key === key);
    const a = t.state.target.rows[key];
    const value = a?.length ? `${a.map((x) => (typeof x.importe === 'number' ? fmtInt(x.importe) : String(x.importe))).join(' + ')}` : '—';
    return { value, status: r ? r.status : t.recon.verdict === 'evaluated' ? ('match' as const) : null };
  };
  return (
    <section className="cdc-recon" aria-label="Matriz de reconciliación por clave" data-testid="recon">
      <p className="muted cdc-recon-note">Esperado = estado confirmado del origen según el oráculo, independiente del motor (no usa el log ni el conector).</p>
      <div className="cdc-recon-scroll" tabIndex={0} role="region" aria-label="Matriz (desplazable)">
        <table className="cdc-table cdc-matrix">
          <caption className="sr-only">Matriz de reconciliación: una fila por clave y una columna por estrategia</caption>
          <thead>
            <tr><th scope="col">Clave</th><th scope="col" className="num">Esperado</th>{view.targets.map((t) => <th scope="col" key={t.id} colSpan={1}>{t.label}</th>)}</tr>
          </thead>
          <tbody>
            {keys.map((k) => (
              <tr key={k} data-key={k}>
                <th scope="row" className="mono">{k}</th>
                <td className="num mono">{view.expected[k] ? fmtInt(view.expected[k].importe) : '—'}</td>
                {view.targets.map((t) => {
                  const c = cell(t, k);
                  return (
                    <td key={t.id} data-testid={`recon-${t.id}-${k}`} data-recon={verdictHidden ? undefined : c.status ?? undefined}>
                      <span className="mono">{c.value}</span>{' '}
                      {verdictHidden ? null : t.recon.verdict === 'not-evaluable' ? <ReconChip status="not-evaluable" /> : c.status ? <ReconChip status={c.status} /> : null}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Filas · suma (COP)</th>
              <td className="num mono">{fmtInt(Object.keys(view.expected).length)} · {fmtInt(Object.values(view.expected).reduce((n, r) => n + r.importe, 0))}</td>
              {view.targets.map((t) => <td key={t.id} className="mono">{fmtInt(t.count)} · {fmtInt(t.sum)}</td>)}
            </tr>
            <tr>
              <th scope="row">Diferencia (COP)</th><td />
              {view.targets.map((t) => (
                <td key={t.id} className="mono" data-testid={`recon-${t.id}-diff`}>
                  {verdictHidden ? 'oculta en evaluación' : t.recon.verdict === 'not-evaluable' ? 'no evaluable' : fmtDiff(t.recon.aggregates!.diffCOP)}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">Categorías</th><td />
              {view.targets.map((t) => (
                <td key={t.id}>{verdictHidden || !t.recon.counts ? '—' : ORDER.filter((s) => t.recon.counts![s] > 0 && s !== 'match').map((s) => `${t.recon.counts![s]} ${s === 'missing' ? 'falta(n)' : s === 'extra' ? 'sobra(n)' : s === 'different' ? 'distinta(s)' : s === 'duplicate' ? 'duplicada(s)' : 'pendiente(s)'}`).join(' · ') || 'todas coinciden'}</td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

export const reconView: StageViewDef = { id: 'recon', label: 'Matriz de reconciliación', hint: 'Categoría por clave y estrategia contra el estado esperado del oráculo', Component: ReconView };
