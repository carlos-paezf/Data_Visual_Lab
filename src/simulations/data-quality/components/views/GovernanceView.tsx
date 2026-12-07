import { CAPABILITY_LABEL, esText, treatmentText } from '../../content/labels';
import { STRATEGY_LABEL } from '../../domain/remediation';
import { ROLES, roleInfo, STAGES, type Capability } from '../../domain/governance';
import type { ViewProps } from '../ViewArea';

const CAPS: readonly { id: Capability; label: string }[] = (Object.keys(CAPABILITY_LABEL) as Capability[]).map((id) => ({ id, label: CAPABILITY_LABEL[id] }));

/** El dominio redacta algunas etapas con identificadores en crudo (estrategia, tratamiento): se traducen. */
const detailText = (d: string): string => esText(d, STRATEGY_LABEL);

/**
 * Gobernanza: las diez etapas de la incidencia seguida y la matriz de roles y permisos. Quién actúa en cada etapa sale
 * de la bitácora de remediación (`lifecycle`). Con el candado se ven las etapas y su estado, pero no el rol que actúa ni la matriz de roles (permitiría deducir quién aprueba excepciones).
 */
export function GovernanceView({ view, locked }: ViewProps) {
  const f = view.governance;
  if (!f) return null;
  const life = f.lifecycle;
  return (
    <div className="governance-view" data-testid="governance-view">
      <p className="lens-meta" data-testid="gov-incident"><b>Incidencia {f.incident.replace('|', ' · ')}</b>{life && !locked ? ` · tratamiento: ${treatmentText(life.treatment)}` : ''}</p>
      <div className="gov-grid">
        <section aria-label="Etapas del ciclo de vida">
          <h3>Ciclo de vida</h3>
          <ol className="stages" data-testid="gov-stages">
            {STAGES.map((name, i) => {
              const st = life?.stages[i];
              const seen = i < view.position;
              return (
                <li key={name} data-testid={`gov-stage-${i + 1}`} className={`${seen ? 'seen' : ''} ${seen && st?.done && !locked ? 'done' : ''}`} aria-current={i === view.position - 1 ? 'step' : undefined}>
                  <i className="glyph" aria-hidden="true">{seen ? (locked ? '•' : st?.done ? '✓' : '○') : '·'}</i>
                  <span><b>{i + 1}. {name}</b>{seen && !locked && st ? <small>{st.actor ? roleInfo(st.actor).label : 'Sin responsable'} · {detailText(st.detail)}</small> : null}</span>
                </li>
              );
            })}
          </ol>
        </section>
        {!locked && <section aria-label="Roles y permisos">
          <h3>Roles y permisos</h3>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Matriz de roles y permisos">
            <table className="mini" data-testid="roles-matrix">
              <thead><tr><th scope="col">Rol</th>{CAPS.map((c) => <th key={c.id} scope="col">{c.label}</th>)}</tr></thead>
              <tbody>
                {ROLES.map((r) => (
                  <tr key={r.id} data-testid={`role-${r.id}`}>
                    <th scope="row">{r.label}<small>{r.responsibility}</small></th>
                    {CAPS.map((c) => <td key={c.id}>{r.can.includes(c.id) ? <><span aria-hidden="true">✓</span><span className="sr-only">Puede</span></> : <span className="sr-only">No puede</span>}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>}
      </div>
    </div>
  );
}
