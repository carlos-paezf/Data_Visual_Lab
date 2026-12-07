import { num } from '../../content/programs';
import { nodeDetail, nodeLabel } from '../../content/programs2';
import { roleInfo } from '../../domain/governance';
import type { Layer } from '../../domain/propagation';
import type { ViewProps } from '../ViewArea';

const LAYERS: readonly Layer[] = ['fuente', 'transformación', 'tabla', 'indicador', 'decisión'];

/**
 * Causa raíz. En la cadena del CRM los eslabones aparecen en el orden de la investigación (del síntoma hacia la
 * fuente). Con el candado se muestran los eslabones y sus datos, pero no su clasificación (síntoma, causa inmediata,
 * causa raíz, hipótesis), ni la evidencia, ni los enlaces: eso es lo que el estudiante debe razonar.
 */
export function CauseView({ view, locked }: ViewProps) {
  const f = view.cause;
  if (!f) return null;
  if (f.mode === 'incidents') {
    return (
      <div className="cause-view" data-testid="cause-view">
        {f.traces.length === 0 ? <p className="verdict" data-testid="cause-empty">Avance un paso para rastrear la primera incidencia hasta su origen.</p> : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Incidencias rastreadas">
            <table className="grid" data-testid="cause-traces">
              <thead><tr><th scope="col">Registro</th><th scope="col">Regla</th><th scope="col">Columnas</th>{!locked && <><th scope="col">Fuente</th><th scope="col">Indicadores afectados</th><th scope="col">Responsable</th><th scope="col">Tratamiento sugerido</th></>}</tr></thead>
              <tbody>
                {f.traces.map((t) => (
                  <tr key={t.incident.id}>
                    <th scope="row">{t.incident.recordId}</th><td>{t.incident.ruleId}</td><td>{t.columns}</td>
                    {!locked && <><td>{t.source}</td><td>{t.indicators}</td><td>{roleInfo(t.owner).label}</td><td>{t.mitigation}</td></>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }
  const p = f.propagation;
  const shown = new Set(f.revealed.map((n) => n.id));
  const edges = p.edges.filter(([a, b]) => shown.has(a) && shown.has(b));
  const label = (id: string) => p.nodes.find((n) => n.id === id)?.label ?? id;
  return (
    <div className="cause-view" data-testid="cause-view">
      <table className="mini cause-numbers" data-testid="cause-numbers">
        <caption>Indicador reportado frente a las ventas</caption>
        <thead><tr><th scope="col">Medida</th><th scope="col">Reportado</th><th scope="col">Recalculado sobre ventas</th></tr></thead>
        <tbody>
          <tr><th scope="row">Ventas de {p.city.name}</th><td data-testid="cause-city-reported">{num(p.city.reported)}</td><td data-testid="cause-city-expected">{num(p.city.expected)}</td></tr>
          <tr><th scope="row">Total de ventas</th><td data-testid="cause-total-reported">{num(p.total.reported)}</td><td data-testid="cause-total-expected">{num(p.total.expected)}</td></tr>
        </tbody>
      </table>
      {f.revealed.length === 0 ? <p className="verdict" data-testid="cause-empty">Avance un paso: la investigación empieza por el indicador que se ve mal.</p> : (
        <div className="layers" data-testid="cause-graph">
          {LAYERS.map((layer) => {
            const nodes = f.revealed.filter((n) => n.layer === layer);
            return (
              <section key={layer} className="layer" aria-label={`Capa ${layer}`}>
                <h3>{layer}</h3>
                {nodes.length === 0 ? <p className="muted">—</p> : nodes.map((n) => (
                  <article key={n.id} className={`cause-node ${locked ? '' : `r-${n.role.replace(/\s/g, '-')} ${n.evidence}`}`} data-testid={`cause-node-${n.id}`} aria-current={f.current?.id === n.id ? 'step' : undefined}>
                    <b>{nodeLabel(n, locked)}</b>
                    <span>{nodeDetail(n, locked)}</span>
                    {!locked && <span className="chips"><i className="chip">{n.role}</i><i className="chip">{n.evidence}</i></span>}
                  </article>
                ))}
              </section>
            );
          })}
        </div>
      )}
      {!locked && edges.length > 0 && (
        <ul className="edges" data-testid="cause-edges" aria-label="Enlaces causa → efecto">
          {edges.map(([a, b]) => <li key={`${a}-${b}`}>{label(a)} → {label(b)}</li>)}
        </ul>
      )}
    </div>
  );
}
