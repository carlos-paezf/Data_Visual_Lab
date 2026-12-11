import { fmtInt } from '../../content/format';
import { Masked } from '../bits';
import type { StageViewProps } from './types';

/** Causa raíz: de la celda anómala, hacia arriba, hasta las filas de origen candidatas y su propagación a los consumidores. */
export function RootCauseView({ view, hidden }: StageViewProps) {
  const m = view.rootCause;
  if (!m) return null;
  if (m.status !== 'ok') return <p className="muted" data-testid="rootcause-invalid">{m.reason}</p>;
  return (
    <div className="dl-an dl-rootcause" data-testid="rootcause-view">
      <p className="dl-summary" data-testid="rootcause-cell">
        Celda anómala: <b>{m.cell.dataset}</b>{m.cell.rowKey === '*' ? '' : ` · ${m.cell.rowKey}`} · {m.cell.column}. Observado <b data-testid="rootcause-observed">{m.observed}</b>; esperado <b data-testid="rootcause-expected">{m.expected}</b> ({m.reference.text}).
      </p>
      {hidden.has('rootcause:summary') ? <p className="dl-summary" data-testid="rootcause-summary"><Masked what="Diferencia" /></p> : (
        <p className="dl-summary" data-testid="rootcause-summary">
          Diferencia: <b>{m.delta === null ? '—' : fmtInt(m.delta)}</b>. {m.candidates.length === 0 ? 'No hay filas candidatas: el valor coincide con la referencia.' : <>{m.candidates.length === 1 ? 'Hay una fila candidata' : `Hay ${fmtInt(m.totalCandidates)} filas candidatas${m.truncated ? ` (se muestran ${m.candidates.length})` : ''}`}; {m.candidates.filter((c) => c.explains).length === 1 ? 'una explica' : `${m.candidates.filter((c) => c.explains).length} explican`} exactamente la diferencia{m.truncated ? ' entre las mostradas' : ''}.</>}
        </p>
      )}
      <div className="dl-an-grid">
        <section className="dl-box" aria-label="Recorrido ascendente" data-testid="rootcause-ascent">
          <h4>Recorrido ascendente</h4>
          {hidden.has('rootcause:ascent') ? <Masked what="Recorrido ascendente" /> : (
            m.ascent.length === 0 ? <p className="muted">No hay recorrido ascendente para esta celda.</p> : (
              <ol className="dl-evidence">
                {m.ascent.map((a) => <li key={a.depth} data-depth={a.depth}><b>{a.depth === 0 ? 'La celda' : `${a.depth} ${a.depth === 1 ? 'paso' : 'pasos'} arriba`}</b>: <code>{a.labels.slice(0, 6).join(', ')}</code>{a.labels.length > 6 && <span className="muted"> y {a.labels.length - 6} más</span>}</li>)}
              </ol>
            )
          )}
        </section>
        <section className="dl-box" aria-label="Filas candidatas" data-testid="rootcause-candidates">
          <h4>Filas de origen candidatas</h4>
          {hidden.has('rootcause:candidates') ? <Masked what="Candidatas" /> : (
            m.candidates.length === 0 ? <p className="muted" data-testid="rootcause-none">Ninguna.</p> : (
              <>
              {m.truncated && <p className="muted" role="note" data-testid="rootcause-truncated">Se muestran {m.candidates.length} de {fmtInt(m.totalCandidates)} candidatas; el resto aporta menos al desvío.</p>}
              <table className="dl-table">
                <thead><tr><th scope="col">Fila</th><th scope="col">Columna</th><th scope="col">Antes</th><th scope="col">Ahora</th><th scope="col">¿Explica la diferencia?</th></tr></thead>
                <tbody>
                  {m.candidates.map((c) => (
                    <tr key={c.where} data-key={c.identity} data-explains={c.explains}><th scope="row">{c.identity}<span className="muted"> · {c.where}</span></th><td>{c.column}</td><td>{c.before}</td><td>{c.after}</td><td>{c.explains ? 'Sí' : 'No'}</td></tr>
                  ))}
                </tbody>
              </table>
              </>
            )
          )}
        </section>
      </div>
      <section className="dl-box" aria-label="Propagación" data-testid="rootcause-propagation">
        <h4>Propagación hacia los consumidores</h4>
        {hidden.has('rootcause:propagation') ? <Masked what="Propagación" /> : (
          <p data-testid="rootcause-consumers">La causa alcanza {m.propagatedNodes === 1 ? '1 nodo' : `${fmtInt(m.propagatedNodes)} nodos`} aguas abajo{m.consumers.length > 0 && <>, entre ellos los consumidores <b>{m.consumers.join(' y ')}</b></>}.</p>
        )}
      </section>
    </div>
  );
}
