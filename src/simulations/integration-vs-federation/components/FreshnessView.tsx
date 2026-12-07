import { freshnessNote } from '../content/conclusions';
import { fmt } from '../content/format';
import { FRESHNESS_VARIANTS } from '../domain/freshness';
import { freshnessPair, type FreshnessRoute } from '../state/operate';
import { useIvf } from '../state/store';
import type { IvfView } from '../state/view';

const secs = (ms: number): string => `${String(ms / 1000).replace('.', ',')} s`;

/**
 * Con el candado (`verdict` oculto) se conserva la evidencia (versiones leídas y vigentes, instantes de modificación y de
 * lectura) y se retiran los veredictos: lecturas coordinadas, instantánea consistente y desactualizada/vigente, tanto el texto
 * como los atributos `data-*`.
 */
function Route({ route, title, own, verdict }: { route: FreshnessRoute; title: string; own: boolean; verdict: boolean }) {
  const r = route.report;
  return (
    <section className="pl-card" aria-label={title} data-testid={`fresh-${r.strategy}`} {...(verdict ? { 'data-own': own ? 'true' : 'false' } : {})}>
      <h3>{title} {verdict && <small>{own ? 'la de la variante elegida' : 'mismos cambios y misma consulta, lectura coordinada'}</small>}</h3>
      <dl className="facts-list">
        <div><dt>Consulta en</dt><dd data-testid={`fresh-${r.strategy}-query-at`}>t = {secs(r.queryAt)}</dd></div>
        <div><dt>Sincronización</dt><dd>{r.syncAt === null ? 'no aplica (se lee en origen)' : `t = ${secs(r.syncAt)}`}</dd></div>
        {verdict && <div><dt>Lecturas coordinadas</dt><dd><i className="glyph" aria-hidden="true">{r.coordinated ? '✓' : '✕'}</i> {r.coordinated ? 'sí' : 'no'}</dd></div>}
        {verdict && <div><dt>Instantánea consistente</dt><dd data-testid={`fresh-${r.strategy}-consistent`} data-consistent={r.consistentSnapshot ? 'true' : 'false'}><i className="glyph" aria-hidden="true">{r.consistentSnapshot ? '✓' : '✕'}</i> {r.consistentSnapshot ? 'sí' : 'no'}</dd></div>}
      </dl>
      <div className="rel-wrap">
        <table className="mini counts" data-testid={`fresh-${r.strategy}-table`}>
          <caption>Tablas leídas por la {title.toLowerCase()} (reloj simulado)</caption>
          <thead><tr><th scope="col">Tabla</th><th scope="col">Versión leída</th><th scope="col">Versión vigente</th><th scope="col">Modificada en</th><th scope="col">Leída en</th><th scope="col">Antigüedad</th>{verdict && <th scope="col">Estado</th>}</tr></thead>
          <tbody>
            {r.reads.map((x) => (
              <tr key={x.table} data-table={x.table} {...(verdict ? { 'data-stale': x.stale ? 'true' : 'false' } : {})}>
                <th scope="row">{x.table}</th><td>v{x.versionRead}</td><td>v{x.versionCurrent}</td><td>{secs(x.modifiedAt)}</td><td>{secs(x.readAt)}</td><td>{secs(x.ageMs)}</td>
                {verdict && <td className="txt"><i className="glyph" aria-hidden="true">{x.stale ? '▲' : '✓'}</i> {x.stale ? 'desactualizada' : 'vigente'}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/**
 * Capítulo 9: comparador de instantáneas. Por cada ruta: versión leída y vigente, hora de modificación y de lectura de cada
 * tabla y si las lecturas forman una instantánea consistente. Los instantes son del reloj simulado; las cifras las calcula
 * `runFreshness` del dominio.
 */
export function FreshnessView({ view, hidden }: { view: IvfView; hidden: ReadonlySet<string> }) {
  const id = useIvf((s) => s.freshnessId);
  const set = useIvf((s) => s.set);
  const pair = freshnessPair(id, view.join);
  const v = pair.variant;
  const own = v.strategy;
  // Con el candado se conserva la evidencia y se retiran los veredictos (y el atributo data-variant). El escenario se sigue
  // eligiendo por su título porque la propia pregunta lo nombra.
  const verdict = !hidden.has('fresh:verdict');
  return (
    <div className="freshness operate" data-testid="freshness-view" {...(verdict ? { 'data-variant': v.id } : {})}>
      <div className="join-controls" role="group" aria-label="Escenario de vigencia">
        <label>Escenario <select value={v.id} data-testid="fresh-select" onChange={(e) => set({ freshnessId: e.target.value })}>
          {FRESHNESS_VARIANTS.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
        </select></label>
        <span className="muted" data-testid="fresh-description">{v.description}</span>
      </div>

      {!hidden.has('freshness:table') && (
        <>
          <Route route={pair.integration} title="Integración" own={own === 'integration'} verdict={verdict} />
          <Route route={pair.federation} title="Federación" own={own === 'federation'} verdict={verdict} />
        </>
      )}

      {!hidden.has('freshness:routes') && (
        <section className="pl-card wide" aria-label="Cifras de las dos rutas">
          <h3>Cifras con los mismos cambios <small>observado: lo calcula el motor</small></h3>
          <div className="rel-wrap">
            <table className="mini counts" data-testid="fresh-routes">
              <caption>Resultado de cada ruta en el instante de consulta</caption>
              <thead><tr><th scope="col">Ruta</th><th scope="col">Transacciones</th><th scope="col">Ventas</th>{verdict && <><th scope="col">Tablas desactualizadas</th><th scope="col">Instantánea consistente</th></>}</tr></thead>
              <tbody>
                {([['integration', 'Integración', pair.integration, pair.staleIntegration], ['federation', 'Federación', pair.federation, pair.staleFederation]] as const).map(([rid, label, route, stale]) => (
                  <tr key={rid} data-route={rid}>
                    <th scope="row">{label}</th><td data-testid={`fresh-${rid}-count`}>{route.report.total.transacciones}</td><td data-testid={`fresh-${rid}-sales`}>{fmt(route.report.total.ventas)}</td>
                    {verdict && <><td className="txt">{stale.length ? stale.join(', ') : 'ninguna'}</td>
                    <td className="txt"><i className="glyph" aria-hidden="true">{route.report.consistentSnapshot ? '✓' : '✕'}</i> {route.report.consistentSnapshot ? 'sí' : 'no'}</td></>}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr data-total="true"><th scope="row">Diferencia (federación − integración)</th>
                  <td data-testid="fresh-diff-count">{pair.diff.transacciones}</td><td data-testid="fresh-diff-sales">{fmt(pair.diff.ventas)}</td>{verdict && <><td /><td /></>}</tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}

      {!hidden.has('text:freshness') && <p className="diff wide" data-testid="freshness-note">{freshnessNote(pair)}</p>}
    </div>
  );
}
