import { qual, STATUS_GLYPH, STATUS_LABEL } from '../../content/format';
import type { GraphModel } from '../../state/model';

/** Alternativa textual del grafo: caminos hasta los extremos del recorrido y lista de aristas (seleccionables con teclado). */
export function PathList({ model, edgeId, onEdge }: { model: GraphModel; edgeId: string | null; onEdge: (id: string | null) => void }) {
  const name = qual;
  return (
    <div className="dl-paths" data-testid="graph-paths">
      <h4>Caminos hasta los extremos del recorrido ({model.paths.length})</h4>
      {model.paths.length === 0 ? <p className="muted">Todavía no hay caminos: avance la reproducción o elija otro nodo.</p> : (
        <ol>{model.paths.map((p) => <li key={p.terminal}>{p.nodeIds.map(name).join(' → ')}</li>)}</ol>
      )}
      <h4>Aristas visibles ({model.edges.length})</h4>
      {model.edges.length === 0 ? <p className="muted">Sin aristas visibles en este paso.</p> : (
        <ul className="dl-edge-list">
          {model.edges.map((e) => (
            <li key={e.id}>
              <button type="button" className={e.id === edgeId ? 'on' : ''} aria-pressed={e.id === edgeId} data-edge-button={e.id} onClick={() => onEdge(e.id === edgeId ? null : e.id)}>
                {name(e.from)} → {name(e.to)} <span className={`dl-status s-${e.status}`}><b aria-hidden="true">{STATUS_GLYPH[e.status]}</b> {STATUS_LABEL[e.status]}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
