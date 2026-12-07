import { ROLES, roleInfo, STAGES, type Capability } from '../../domain/governance';
import type { ViewProps } from '../ViewArea';

const CAPS: readonly { id: Capability; label: string }[] = [
  { id: 'define-rule', label: 'Definir reglas' }, { id: 'approve-threshold', label: 'Aprobar umbrales' }, { id: 'operate-pipeline', label: 'Operar el flujo' },
  { id: 'correct-data', label: 'Corregir datos' }, { id: 'approve-exception', label: 'Aprobar excepciones' }, { id: 'analyze-root-cause', label: 'Analizar la causa' },
  { id: 'consume', label: 'Consumir' }, { id: 'audit', label: 'Auditar' },
];

/**
 * Gobernanza: las diez etapas de la incidencia seguida y la matriz de roles y permisos. Quién actúa en cada etapa sale
 * de la bitácora de remediación (`lifecycle`). Con el candado se ven las etapas y su estado, pero no el rol que actúa.
 */
export function GovernanceView({ view, locked }: ViewProps) {
  const f = view.governance;
  if (!f) return null;
  const life = f.lifecycle;
  return (
    <div className="governance-view" data-testid="governance-view">
      <p className="lens-meta" data-testid="gov-incident"><b>Incidencia {f.incident.replace('|', ' · ')}</b>{life && !locked ? ` · tratamiento ${life.treatment}` : ''}</p>
      <div className="gov-grid">
        <section aria-label="Etapas del ciclo de vida">
          <h3>Ciclo de vida</h3>
          <ol className="stages" data-testid="gov-stages">
            {STAGES.map((name, i) => {
              const st = life?.stages[i];
              const seen = i < view.position;
              return (
                <li key={name} data-testid={`gov-stage-${i + 1}`} className={`${seen ? 'seen' : ''} ${seen && st?.done ? 'done' : ''}`} aria-current={i === view.position - 1 ? 'step' : undefined}>
                  <i className="glyph" aria-hidden="true">{seen ? (st?.done ? '✓' : '○') : '·'}</i>
                  <span><b>{i + 1}. {name}</b>{seen && !locked && st ? <small>{st.actor ? roleInfo(st.actor).label : 'Sin responsable'} · {st.detail}</small> : null}</span>
                </li>
              );
            })}
          </ol>
        </section>
        <section aria-label="Roles y permisos">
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
        </section>
      </div>
    </div>
  );
}
