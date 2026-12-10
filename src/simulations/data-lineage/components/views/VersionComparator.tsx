import { fmtInt, plural } from '../../content/format';
import { Masked } from '../bits';
import type { StageViewProps } from './types';

const SIDE_LABEL = { both: 'en ambas (se reutiliza)', from: 'solo en la versión base', to: 'solo en la versión nueva' } as const;

/** Comparador de versiones de un dataset: qué filas, celdas y aristas de ejecución cambian y qué versiones se reutilizan sin cambio. */
export function VersionComparator({ view, hidden }: StageViewProps) {
  const m = view.versions;
  if (!m) return null;
  if (m.status !== 'ok' || !m.from || !m.to) return <p className="muted" data-testid="versions-invalid">{m.reason}</p>;
  const { from, to } = m;
  return (
    <div className="dl-an dl-versions" data-testid="versions-view">
      {hidden.has('versions:summary') ? <p className="dl-summary" data-testid="versions-summary"><Masked what="Resumen de la comparación" /></p> : (
        <p className="dl-summary" data-testid="versions-summary">
          Se compara <b>{m.dataset}</b> v{from.version} con v{to.version}: {m.identical ? 'el contenido es idéntico (misma huella).' : <>cambian <b>{plural(m.rowCounts.changed, 'fila', 'filas')}</b>, se añaden {fmtInt(m.rowCounts.added)} y se retiran {fmtInt(m.rowCounts.removed)}; {fmtInt(m.rowCounts.same)} {m.rowCounts.same === 1 ? 'fila queda' : 'filas quedan'} igual.</>}
        </p>
      )}
      <div className="dl-an-grid">
        <section className="dl-box" aria-label="Versiones comparadas" data-testid="versions-meta">
          <h4>Las dos versiones</h4>
          {hidden.has('versions:meta') ? <Masked what="Metadatos de las versiones" /> : (
            <table className="dl-table">
              <thead><tr><th scope="col">Versión</th><th scope="col">Huella</th><th scope="col">Filas</th><th scope="col">La produjo</th></tr></thead>
              <tbody>
                {[from, to].map((v) => (
                  <tr key={v.version} data-version={v.version}>
                    <th scope="row">v{v.version}</th><td><code>{v.hash}</code></td><td>{fmtInt(v.rows)}</td><td>{v.process ? `${v.producedBy} (${v.process})` : 'la fuente'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {(m.columns.added.length > 0 || m.columns.removed.length > 0) && !hidden.has('versions:meta') && (
            <p className="muted" data-testid="versions-columns">Columnas: {m.columns.removed.length > 0 && <>retiradas {m.columns.removed.join(', ')}</>}{m.columns.removed.length > 0 && m.columns.added.length > 0 && '; '}{m.columns.added.length > 0 && <>nuevas {m.columns.added.join(', ')}</>}.</p>
          )}
        </section>
        <section className="dl-box" aria-label="Filas y celdas que cambian" data-testid="versions-rows">
          <h4>Qué filas y celdas cambian</h4>
          {hidden.has('versions:rows') ? <Masked what="Filas y celdas" /> : (
            <>
              {m.changedRows.length === 0 && m.addedRows.length === 0 && m.removedRows.length === 0 ? <p className="muted" data-testid="versions-no-rows">Ninguna fila ni celda cambia: la versión nueva no aporta contenido distinto.</p> : (
                <table className="dl-table">
                  <thead><tr><th scope="col">Fila</th><th scope="col">Columna</th><th scope="col">Antes</th><th scope="col">Después</th></tr></thead>
                  <tbody>
                    {m.changedRows.flatMap((r) => r.cells.map((c) => (
                      <tr key={`${r.identity}/${c.column}`} data-row={r.identity}><th scope="row">{r.identity.replace(/#1$/, '')}</th><td>{c.column}</td><td>{c.before}</td><td>{c.after}</td></tr>
                    )))}
                  </tbody>
                </table>
              )}
              {m.moreChanged > 0 && <p className="muted" data-testid="versions-more">Y {plural(m.moreChanged, 'fila cambiada más', 'filas cambiadas más')} que este listado no muestra.</p>}
              {m.addedRows.length > 0 && <p className="muted" data-testid="versions-added">Filas nuevas: {m.addedRows.join(', ')}.</p>}
              {m.removedRows.length > 0 && <p className="muted" data-testid="versions-removed">Filas que ya no están: {m.removedRows.join(', ')}.</p>}
            </>
          )}
        </section>
      </div>
      <div className="dl-an-grid">
        <section className="dl-box" aria-label="Aristas de ejecución" data-testid="versions-edges">
          <h4>Aristas de ejecución de cada versión</h4>
          {hidden.has('versions:edges') ? <Masked what="Aristas de ejecución" /> : (
            m.edges.length === 0 ? <p className="muted">Las dos versiones vienen de la fuente: no hay ejecución que las produzca.</p> : (
              <ul className="dl-evidence">
                {m.edges.map((e) => <li key={`${e.side}/${e.label}`} data-side={e.side}><code>{e.label}</code> · <b>{SIDE_LABEL[e.side]}</b></li>)}
              </ul>
            )
          )}
        </section>
        <section className="dl-box" aria-label="Versiones reutilizadas" data-testid="versions-reused">
          <h4>Versiones reutilizadas sin cambio</h4>
          {hidden.has('versions:reused') ? <Masked what="Versiones reutilizadas" /> : (
            <>
              {m.reused.length === 0 ? <p className="muted" data-testid="versions-reused-none">Ninguna: no hay ejecuciones posteriores que lean versiones anteriores.</p> : (
                <ul className="dl-evidence">
                  {m.reused.map((r) => <li key={`${r.runId}/${r.input}`} data-reused={r.input}>{r.runId} ({r.process}) lee <code>{r.input}</code> sin que cambie</li>)}
                </ul>
              )}
              {m.skipped.length > 0 && <p className="muted" data-testid="versions-skipped">Ejecuciones omitidas: {m.skipped.map((s) => `${s.runId} (${s.process}): ${s.reason}`).join('; ')}.</p>}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
