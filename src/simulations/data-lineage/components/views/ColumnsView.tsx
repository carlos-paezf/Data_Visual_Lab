import { CLASSIFICATION_LABEL, plural } from '../../content/format';
import type { DatasetId } from '../../domain';
import type { ColumnChain, ColumnEdgeRow, TableDep } from '../../state/model';
import { useDl } from '../../state/store';
import { Masked, StatusBadge } from '../bits';
import type { StageViewProps } from './types';

/** Transformación con una marca que no depende del color: «sí aporta valor» o «no aporta valor». */
function Transformation({ e }: { e: Pick<ColumnEdgeRow | TableDep, 'transformation' | 'bearsValue' | 'kind'> }) {
  return (
    <span className={`dl-tf k-${e.kind} ${e.bearsValue ? 'carries' : 'decides'}`} data-kind={e.kind} data-carries={e.bearsValue ? 'true' : 'false'}>
      <b>{e.transformation}</b> <span className="muted">· {e.bearsValue ? 'aporta valor' : 'no aporta valor'}</span>
    </span>
  );
}

function Chain({ title, chain, testId, endsLabel }: { title: string; chain: ColumnChain; testId: string; endsLabel: string }) {
  return (
    <section className="dl-box" aria-label={title} data-testid={testId}>
      <h4>{title}</h4>
      {chain.hops.length === 0 ? <p className="muted">Ninguna columna en este sentido (o todavía no se emite).</p> : (
        <>
          <ol className="dl-hops">
            {chain.hops.map((h) => (
              <li key={h.id} data-depth={h.depth} data-kind={h.kind} data-role={h.role}>
                <span className="muted">{h.depth}.</span> <code>{h.from}</code> → <code>{h.to}</code> <Transformation e={h} /> <StatusBadge status={h.status} />
              </li>
            ))}
          </ol>
          <p className="muted">{endsLabel}: {chain.ends.length === 0 ? '—' : chain.ends.join(', ')}.</p>
        </>
      )}
    </section>
  );
}

/** Explorador de columnas: de dónde sale cada columna de un dataset y con qué transformación (copia, renombre, cálculo, clave, filtro, agregado). */
export function ColumnsView({ view, hidden }: StageViewProps) {
  const m = view.columns;
  const sel = useDl((s) => s.column);
  const setColumn = useDl((s) => s.setColumn);
  if (!m) return null;
  const columns = m.choices.find((c) => c.dataset === sel.dataset)?.columns ?? [];
  return (
    <div className="dl-columns" data-testid="columns-view">
      <div className="dl-toolbar" role="group" aria-label="Columna a explorar">
        <label>Dataset{' '}
          <select value={sel.dataset} data-testid="column-dataset" onChange={(e) => { const d = e.target.value as DatasetId; setColumn({ dataset: d, column: m.choices.find((c) => c.dataset === d)?.columns[0] ?? '' }); }}>
            {m.choices.map((c) => <option key={c.dataset} value={c.dataset}>{c.dataset}</option>)}
          </select>
        </label>
        <label>Columna{' '}
          <select value={sel.column} data-testid="column-name" onChange={(e) => setColumn({ dataset: sel.dataset, column: e.target.value })}>
            {columns.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      </div>
      {m.status !== 'ok' ? <p className="muted" data-testid="columns-pending">{m.reason ?? 'Todavía no hay columnas en este paso.'}</p> : (
        <>
          {hidden.has('columns:summary') ? <p className="dl-summary" data-testid="columns-summary"><Masked what="Recuento de columnas" /></p> : <p className="dl-summary" data-testid="columns-summary">
            <b>{sel.dataset}.{sel.column}</b>: {plural(m.incoming.length, 'columna de entrada directa', 'columnas de entrada directas')}; hacia las fuentes alcanza {plural(m.up.nodes, 'columna', 'columnas')} y hacia los consumidores {plural(m.down.nodes, 'columna', 'columnas')}.
            {m.pendingEdges > 0 ? <> <span data-testid="columns-pending-edges">{plural(m.pendingEdges, 'arista de columna aún no emitida', 'aristas de columna aún no emitidas')}</span> en este paso.</> : null}
          </p>}
          <section className="dl-box" aria-label={`Columnas de ${sel.dataset}`} data-testid="columns-overview">
            <h4>Cómo se obtiene cada columna de {sel.dataset}</h4>
            {hidden.has('columns:overview') ? <Masked what="Transformaciones" /> : (
              <table className="dl-table">
                <thead><tr><th scope="col">Columna</th><th scope="col">Clasificación</th><th scope="col">Entra desde</th><th scope="col">Transformación</th><th scope="col">Estado</th></tr></thead>
                <tbody>
                  {m.overview.map((o) => (
                    o.incoming.length === 0 ? (
                      <tr key={o.column} className={o.column === sel.column ? 'on' : ''} data-column={o.column}>
                        <th scope="row"><button type="button" className="dl-linkbtn" aria-pressed={o.column === sel.column} onClick={() => setColumn({ dataset: sel.dataset, column: o.column })}>{o.column}</button></th>
                        <td>{CLASSIFICATION_LABEL[o.classification]}</td><td className="muted" colSpan={3}>Columna de origen: ninguna arista de columna llega a ella.</td>
                      </tr>
                    ) : o.incoming.map((e, i) => (
                      <tr key={e.id} className={o.column === sel.column ? 'on' : ''} data-column={o.column}>
                        {i === 0 && <th scope="row" rowSpan={o.incoming.length}><button type="button" className="dl-linkbtn" aria-pressed={o.column === sel.column} onClick={() => setColumn({ dataset: sel.dataset, column: o.column })}>{o.column}</button></th>}
                        {i === 0 && <td rowSpan={o.incoming.length}>{CLASSIFICATION_LABEL[o.classification]}</td>}
                        <td><code>{e.from}</code></td><td><Transformation e={e} /></td><td><StatusBadge status={e.status} /></td>
                      </tr>
                    ))
                  ))}
                </tbody>
              </table>
            )}
          </section>
          <section className="dl-box" aria-label="Dependencias de la tabla" data-testid="columns-table-deps">
            <h4>Dependencias de tabla de {sel.dataset}</h4>
            {hidden.has('columns:roles') ? <Masked what="Dependencias" /> : m.tableDeps.length === 0 ? <p className="muted">Ninguna arista de tabla llega a este dataset todavía.</p> : (
              <ul className="dl-evidence">
                {m.tableDeps.map((d) => <li key={d.id} data-kind={d.kind}><code>{d.from}</code> → <code>{d.to}</code> <Transformation e={d} /> <StatusBadge status={d.status} /></li>)}
              </ul>
            )}
          </section>
          {hidden.has('columns:chain') ? <section className="dl-box" aria-label="Recorridos de la columna"><Masked what="Recorridos de la columna" /></section> : (
            <div className="dl-columns-chains">
              <Chain title={`Hacia las fuentes desde ${sel.column}`} chain={m.up} testId="columns-up" endsLabel="Termina en las columnas de origen" />
              <Chain title={`Hacia los consumidores desde ${sel.column}`} chain={m.down} testId="columns-down" endsLabel="Termina en las columnas finales" />
            </div>
          )}
        </>
      )}
    </div>
  );
}
