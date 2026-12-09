import { fmtDiff, fmtInt, RECON_GLYPH, RECON_LABEL } from '../../../content/format';
import { QUALITY_NOTICE } from '../../../domain/l5-governance';
import type { ReconRow, ReconStatus } from '../../../domain';
import type { TargetView } from '../../../state/view';
import { NarrativeCard } from '../../NarrativeCard';
import { ReconChip } from '../CompareView';
import { ReconView } from '../ReconView';
import type { StageViewDef, StageViewProps } from '../types';

const LEGEND: readonly (ReconStatus | 'not-evaluable')[] = ['match', 'missing', 'extra', 'different', 'duplicate', 'pending', 'not-evaluable'];
const MAX_ROWS = 40;

const sumActual = (r: ReconRow): number => r.actual.reduce((n, x) => n + (typeof x.importe === 'number' ? x.importe : 0), 0);
/** Diferencia monetaria de la clave: lo que el destino suma menos lo esperado (una clave sobrante aporta su importe completo). */
export const keyDiff = (r: ReconRow): number => sumActual(r) - (r.expected?.importe ?? 0);
const actualText = (r: ReconRow): string => (r.actual.length === 0 ? '—' : r.actual.map((x) => (typeof x.importe === 'number' ? fmtInt(x.importe) : String(x.importe))).join(' + '));

function Detail({ t }: { t: TargetView }) {
  const r = t.recon;
  if (r.verdict === 'not-evaluable') {
    return (
      <section className="cdc-l5-block" data-testid={`recon-detail-${t.id}`} aria-label={`Detalle de ${t.label}`}>
        <h4>{t.label}</h4>
        <p className="cdc-l5-na" data-testid={`recon-detail-${t.id}-na`}><ReconChip status="not-evaluable" /> No se emite veredicto ni diferencia: {r.reason}. Sin veredicto no se puede decir que el destino coincide ni que difiere.</p>
      </section>
    );
  }
  const rows = r.rows.filter((x) => x.status !== 'match');
  return (
    <section className="cdc-l5-block" data-testid={`recon-detail-${t.id}`} aria-label={`Detalle de ${t.label}`}>
      <h4>{t.label}</h4>
      {rows.length === 0 ? (
        <p className="cdc-l5-ok" data-testid={`recon-detail-${t.id}-ok`}><ReconChip status="match" /> Todas las claves coinciden con el esperado.</p>
      ) : (
        <div className="cdc-recon-scroll" tabIndex={0} role="region" aria-label={`Claves divergentes de ${t.label} (desplazable)`}>
          <table className="cdc-table">
            <caption className="sr-only">Claves que no coinciden con el esperado, con su diferencia en COP</caption>
            <thead><tr><th scope="col">Clave</th><th scope="col">Categoría</th><th scope="col" className="num">Esperado</th><th scope="col" className="num">Destino</th><th scope="col" className="num">Diferencia (COP)</th></tr></thead>
            <tbody>
              {rows.slice(0, MAX_ROWS).map((x) => (
                <tr key={x.key} data-key={x.key} data-recon={x.status}>
                  <th scope="row" className="mono">{x.key}</th>
                  <td><ReconChip status={x.status} /></td>
                  <td className="num mono">{x.expected ? fmtInt(x.expected.importe) : '—'}</td>
                  <td className="num mono">{actualText(x)}</td>
                  <td className="num mono" data-testid={`recon-detail-${t.id}-${x.key}-diff`}>{fmtDiff(keyDiff(x))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > MAX_ROWS && <p className="muted">Se muestran {MAX_ROWS} de {fmtInt(rows.length)} claves divergentes.</p>}
      {r.aggregates && <p className="cdc-l5-agg" data-testid={`recon-detail-${t.id}-agg`}>Esperado {fmtInt(r.aggregates.expectedRows)} filas y {fmtInt(r.aggregates.expectedSum)} COP · destino {fmtInt(r.aggregates.actualRows)} filas y {fmtInt(r.aggregates.actualSum)} COP · diferencia <b className="mono">{fmtDiff(r.aggregates.diffCOP)} COP</b>.</p>}
    </section>
  );
}

/** Matriz de reconciliación (reutiliza la del módulo) con el detalle monetario por clave y el aviso de que CDC no sustituye la calidad. */
export function ReconMatrixView(props: StageViewProps) {
  const { view, hidden, locked } = props;
  const masked = hidden.has('recon:verdict');
  return (
    <>
      <ReconView {...props} />
      {!masked && (
        <ul className="cdc-legend" aria-label="Categorías de la reconciliación" data-testid="recon-legend">
          {LEGEND.map((s) => <li key={s}><span className="glyph" aria-hidden="true">{RECON_GLYPH[s]}</span>{RECON_LABEL[s]}</li>)}
        </ul>
      )}
      <section className="cdc-l5-details" aria-label="Detalle monetario por clave" data-testid="recon-details">
        {masked ? <p className="muted" data-testid="recon-details-hidden">Detalle por clave: oculto en evaluación.</p> : view.targets.map((t) => <Detail key={t.id} t={t} />)}
      </section>
      <p className="muted cdc-l5-quality" data-testid="quality-notice">{QUALITY_NOTICE}</p>
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </>
  );
}

export const reconMatrixView: StageViewDef = {
  id: 'recon-matrix', label: 'Matriz y diferencia', hint: 'Matriz de reconciliación por clave con categoría, diferencia monetaria y detalle por clave divergente', Component: ReconMatrixView,
};
