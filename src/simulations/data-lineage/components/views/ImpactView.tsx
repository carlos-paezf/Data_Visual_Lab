import { fmtInt, plural } from '../../content/format';
import type { ImpactRow } from '../../state/analysis';
import { Masked } from '../bits';
import type { StageViewProps } from './types';

const MAX_LISTED = 8;

function RowList({ rows, testId, empty }: { rows: readonly ImpactRow[]; testId: string; empty: string }) {
  if (rows.length === 0) return <p className="muted" data-testid={`${testId}-empty`}>{empty}</p>;
  const shown = rows.slice(0, MAX_LISTED);
  return (
    <>
      <ul className="dl-evidence" data-testid={testId}>
        {shown.map((r) => <li key={r.id} data-node={r.id}><code>{r.label}</code>{r.group === 'false-positive' ? (r.narrowing === 'column-wide' ? ' (a nivel de columna)' : ' (a nivel de fila)') : ''}{r.delta && <> · {r.before} → {r.after}</>}</li>)}
      </ul>
      {rows.length > shown.length && <p className="muted" data-testid={`${testId}-more`}>Y {plural(rows.length - shown.length, 'nodo más', 'nodos más')} que este listado no muestra.</p>}
    </>
  );
}

/** Impacto potencial (propagación ampliada) frente a efectivo (reejecución completa del dominio): falsos positivos y falsos negativos. */
export function ImpactView({ view, hidden }: StageViewProps) {
  const m = view.impact;
  if (!m) return null;
  if (m.status !== 'ok') return <p className="muted" data-testid="impact-invalid">{m.reason}</p>;
  // Las columnas de falsos positivos y negativos de la tabla son la misma respuesta que las cajas de abajo: se ocultan juntas (hallazgo M7).
  const falseHidden = hidden.has('impact:false');
  return (
    <div className="dl-an dl-impact" data-testid="impact-view">
      <p className="dl-summary" data-testid="impact-change"><b>Cambio hipotético.</b> {m.changeText}{m.restrictedToGold && ' En esta ejecución Gold proyecta el atributo restringido (restrictedToGold).'}</p>
      {hidden.has('impact:summary') ? <p className="dl-summary" data-testid="impact-summary"><Masked what="Resumen del impacto" /></p> : (
        <p className="dl-summary" data-testid="impact-summary">
          El linaje alcanza <b>{plural(m.potential, 'nodo', 'nodos')}</b> (potencial); al reejecutar el pipeline cambian <b>{fmtInt(m.effective)}</b> (efectivo).
          {' '}Falsos positivos: <b data-testid="impact-fp">{fmtInt(m.falsePositives)}</b>. Falsos negativos: <b data-testid="impact-fn">{fmtInt(m.falseNegatives)}</b>.
          {m.precision && <> Precisión: {fmtInt(m.precision.num)} de {fmtInt(m.precision.den)}.</>} Filas a reprocesar: {fmtInt(m.rowsToReprocess)} de {fmtInt(m.rowsTotal)}.
        </p>
      )}
      <section className="dl-box" aria-label="Impacto por dataset" data-testid="impact-table">
        <h4>Potencial y efectivo por dataset</h4>
        {hidden.has('impact:potential') || hidden.has('impact:effective') ? <Masked what="Impacto por dataset" /> : (
          <table className="dl-table">
            <thead><tr><th scope="col">Dataset</th><th scope="col">Potencial</th><th scope="col">Efectivo</th>{!falseHidden && <th scope="col">Falso positivo</th>}{!falseHidden && <th scope="col">Falso negativo</th>}</tr></thead>
            <tbody>
              {m.byDataset.map((d) => (
                <tr key={d.dataset} data-dataset={d.dataset} {...(falseHidden ? {} : { 'data-fn': d.falseNegatives })}><th scope="row">{d.dataset}</th><td>{fmtInt(d.potential)}</td><td>{fmtInt(d.effective)}</td>{!falseHidden && <td>{fmtInt(d.falsePositives)}</td>}{!falseHidden && <td>{fmtInt(d.falseNegatives)}</td>}</tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <div className="dl-an-grid">
        <section className="dl-box" aria-label="Falsos positivos" data-testid="impact-fp-box">
          <h4>Alcanzados que no cambian (falsos positivos)</h4>
          {hidden.has('impact:false') ? <Masked what="Falsos positivos" /> : <RowList rows={m.rows.filter((r) => r.group === 'false-positive')} testId="impact-fp-list" empty="Ninguno: todo lo que el linaje alcanza cambia al reejecutar." />}
        </section>
        <section className="dl-box" aria-label="Falsos negativos" data-testid="impact-fn-box">
          <h4>Cambian sin ser alcanzados (falsos negativos)</h4>
          {hidden.has('impact:false') ? <Masked what="Falsos negativos" /> : (
            <>
              <RowList rows={m.rows.filter((r) => r.group === 'false-negative')} testId="impact-fn-list" empty="Ninguno: el potencial contiene todo lo que cambia." />
              {m.falseNegatives > 0 && <p className="dl-warn" data-testid="impact-incomplete">Hay falsos negativos: el linaje está incompleto, hay una dependencia que no se emitió ni se declaró.</p>}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
