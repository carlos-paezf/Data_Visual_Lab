import { DIMENSION_LABEL, pct } from '../domain/metrics';
import type { DqView } from '../state/view';

/**
 * Panel de métricas: resumen del dataset (unidades separadas) y resultado por dimensión en el paso actual.
 * Con el candado de evaluación los resultados no se muestran.
 */
export function MetricsPanel({ view, locked }: { view: DqView; locked: boolean }) {
  const s = view.summary;
  if (locked) {
    return (
      <section className="metrics dq-metrics" aria-label="Métricas del dataset" tabIndex={-1} data-testid="metrics">
        <p className="locked">Las métricas se ocultan durante la evaluación.</p>
      </section>
    );
  }
  if (view.program !== 'rules') {
    return (
      <section className="metrics dq-metrics" aria-label="Métricas del paso" tabIndex={-1} data-testid="metrics">
        <div className="metric-table-wrap" tabIndex={0} role="region" aria-label="Resumen del paso">
          {view.band ? <dl className="facts">{view.band.metrics.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : <p className="muted">Avance un paso para ver las cifras.</p>}
        </div>
      </section>
    );
  }
  return (
    <section className="metrics dq-metrics" aria-label="Métricas del dataset" tabIndex={-1} data-testid="metrics">
      <div className="metric-table-wrap" tabIndex={0} role="region" aria-label="Resumen de métricas">
        <dl className="facts">
          <div><dt>Celdas evaluadas</dt><dd data-testid="metric-cells">{s.evaluated} de {s.cells}</dd></div>
          <div><dt>Incidencias</dt><dd data-testid="metric-incidents">{s.incidents}</dd></div>
          <div><dt>Registros afectados</dt><dd data-testid="metric-affected">{s.affected} <small>({pct(s.affectedShare)})</small></dd></div>
          <div><dt>Sin incumplimientos</dt><dd data-testid="metric-clean">{s.clean}</dd></div>
        </dl>
        <table className="mini">
          <caption>Resultado por dimensión (suma de numeradores entre suma de denominadores)</caption>
          <thead><tr><th scope="col">Dimensión</th><th scope="col">Reglas</th><th scope="col">Cumplen / evaluables</th><th scope="col">Resultado</th><th scope="col">Cobertura</th></tr></thead>
          <tbody>
            {view.dimensions.map((d) => (
              <tr key={d.dimension}>
                <th scope="row">{DIMENSION_LABEL[d.dimension]}</th>
                <td>{d.rules.join(', ')}</td>
                <td>{d.denominator ? `${d.numerator} / ${d.denominator}` : '—'}</td>
                <td>{pct(d.value)}</td>
                <td>{pct(d.coverage)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
