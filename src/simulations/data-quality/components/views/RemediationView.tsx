import { dimensionsBeforeAfter } from '../../content/programs2';
import { num } from '../../content/programs';
import { roleInfo } from '../../domain/governance';
import { pct } from '../../domain/metrics';
import { STRATEGY_LABEL } from '../../domain/remediation';
import { show } from '../../domain/evaluate';
import type { ViewProps } from '../ViewArea';

/**
 * Remediación: bitácora del plan, versión publicada antes y después, resultado por dimensión y estado de cada
 * incidencia. El resultado técnico (FAIL/PASS) y el tratamiento son columnas distintas. Con el candado se muestran
 * las acciones y los valores originales, pero no sus resultados.
 */
export function RemediationView({ view, locked }: ViewProps) {
  const f = view.remediation;
  if (!f) return null;
  const dims = dimensionsBeforeAfter(f);
  const treatments = Object.entries(f.state.treatments);
  return (
    <div className="remediation-view" data-testid="remediation-view">
      <p className="lens-meta"><b>{f.label}</b> · {f.actions.length} acciones · el original nunca cambia</p>
      {!locked && (
        <div className="rem-top">
          <dl className="facts" data-testid="rem-published">
            <div><dt>Ventas publicadas antes</dt><dd>{f.before.published.records} · {num(f.before.published.amount)} COP</dd></div>
            <div><dt>Ventas publicadas ahora</dt><dd data-testid="rem-published-now">{f.state.published.records} · {num(f.state.published.amount)} COP</dd></div>
          </dl>
          <table className="mini" data-testid="rem-dimensions">
            <caption>Resultado por dimensión: original frente a la versión actual</caption>
            <thead><tr><th scope="col">Dimensión</th><th scope="col">Original</th><th scope="col">Ahora</th><th scope="col">Cobertura</th></tr></thead>
            <tbody>{dims.map((d) => <tr key={d.label}><th scope="row">{d.label}</th><td>{pct(d.before)}</td><td>{pct(d.after)}</td><td>{pct(d.coverage)}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      <h3>Bitácora</h3>
      {f.state.log.length === 0 ? <p className="verdict" data-testid="rem-empty">Avance un paso para aplicar la primera acción del plan.</p> : (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Bitácora de remediación">
          <table className="grid" data-testid="rem-log">
            <thead><tr>
              <th scope="col">N.º</th><th scope="col">Registro</th><th scope="col">Regla</th><th scope="col">Estrategia</th><th scope="col">Actúa</th><th scope="col">Original</th>
              {!locked && <><th scope="col">Resultado</th><th scope="col">Procedencia</th><th scope="col">Técnico</th><th scope="col">Tratamiento</th></>}
            </tr></thead>
            <tbody>
              {f.state.log.map((e) => (
                <tr key={e.n} data-testid={`rem-row-${e.n}`} className={e.rejected && !locked ? 'rejected' : undefined}>
                  <th scope="row">{e.n}</th><td>{e.recordId}</td><td>{e.ruleId}</td><td>{STRATEGY_LABEL[e.strategy]}</td><td>{roleInfo(e.actor).label}</td><td>{show(e.original)}</td>
                  {!locked && <>
                    <td>{e.rejected ? <b>✕ Rechazada: {e.rejected}</b> : show(e.result)}</td>
                    <td>{e.provenance}</td><td>{e.before} → {e.after}</td><td>{e.treatment}</td>
                  </>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!locked && treatments.length > 0 && (
        <table className="mini" data-testid="rem-treatments">
          <caption>Incidencias del original: tratamiento (decisión) distinto del resultado técnico</caption>
          <thead><tr><th scope="col">Incidencia</th><th scope="col">Tratamiento</th><th scope="col">Resultado técnico actual</th></tr></thead>
          <tbody>
            {treatments.map(([k, t]) => {
              const [rid, rule] = k.split('|');
              const cell = f.state.evaluation.cells.find((c) => c.recordId === rid && c.ruleId === rule);
              return <tr key={k}><th scope="row">{rid} · {rule}</th><td>{t}</td><td>{cell ? cell.state : 'fuera de la versión publicada'}</td></tr>;
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
