import { CLASSIFICATION_LABEL, ROLE_LABEL, fmtInt, plural } from '../../content/format';
import { ROLES } from '../../domain';
import type { RoleVisibility } from '../../state/analysis';
import { Masked, ValueText } from '../bits';
import type { StageViewProps } from './types';

const VISIBILITY_LABEL: Readonly<Record<RoleVisibility, string>> = { visible: 'Valor', masked: 'Enmascarado', hidden: 'Oculto' };

/**
 * Gobierno y redacción: la misma fila vista por cada rol. Todo valor que llega aquí salió de `resolveValue` / `redactResult` del dominio para el
 * rol vigente: la interfaz no recibe el original de una columna restringida (solo el texto de su visibilidad) y no lo escribe en ningún atributo.
 */
export function GovernanceView({ view, hidden }: StageViewProps) {
  const m = view.governance;
  if (!m) return null;
  if (m.status !== 'ok') return <p className="muted" data-testid="gov-invalid">{m.reason}</p>;
  return (
    <div className="dl-an dl-gov" data-testid="governance-view" data-role={m.role}>
      {hidden.has('governance:summary') ? <p className="dl-summary" data-testid="gov-summary"><Masked what="Resumen de gobierno" /></p> : (
        <p className="dl-summary" data-testid="gov-summary">
          Rol vigente: <b>{ROLE_LABEL[m.role]}</b>. La fila {m.record} tiene <b>{plural(m.restrictedColumns, 'columna restringida', 'columnas restringidas')}</b>
          {' '}y la clasificación restringida llega a Gold en <b data-testid="gov-gold">{fmtInt(m.restrictedInGold)}</b> {m.restrictedInGold === 1 ? 'columna' : 'columnas'}.
        </p>
      )}
      <section className="dl-box" aria-label="La fila según el rol vigente" data-testid="gov-record">
        <h4>Esta fila, con el rol {ROLE_LABEL[m.role]}</h4>
        {hidden.has('governance:record') ? <Masked what="Valores de la fila" /> : (
          <table className="dl-table">
            <thead><tr><th scope="col">Columna</th><th scope="col">Clasificación</th><th scope="col">Lo que recibe este rol</th></tr></thead>
            <tbody>
              {m.columns.map((c) => (
                <tr key={c.name} data-column={c.name} data-classification={c.classification}>
                  <th scope="row">{c.name}</th><td>{CLASSIFICATION_LABEL[c.classification]}</td><td><ValueText view={c.own} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <div className="dl-an-grid">
        <section className="dl-box" aria-label="Qué recibe cada rol" data-testid="gov-roles">
          <h4>Qué recibe cada rol</h4>
          {hidden.has('governance:roles') ? <Masked what="Visibilidad por rol" /> : (
            <table className="dl-table">
              <thead><tr><th scope="col">Columna</th>{ROLES.map((r) => <th key={r} scope="col" data-current={r === m.role}>{ROLE_LABEL[r]}</th>)}</tr></thead>
              <tbody>
                {m.columns.map((c) => (
                  <tr key={c.name} data-column={c.name}><th scope="row">{c.name}</th>{ROLES.map((r) => <td key={r} data-visibility={c.byRole[r]}>{VISIBILITY_LABEL[c.byRole[r]]}</td>)}</tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <section className="dl-box" aria-label="Propagación de la columna restringida" data-testid="gov-propagation">
          <h4>Hasta dónde llega «documento»</h4>
          {hidden.has('governance:propagation') ? <Masked what="Propagación" /> : (
            <>
              {m.propagation.length === 0 ? <p className="muted" data-testid="gov-propagation-empty">Ninguna columna de Gold recibe el valor de «documento»: la restricción se queda aguas arriba.</p> : (
                <ul className="dl-evidence">
                  {m.propagation.map((p) => <li key={p.node} data-classification={p.classification ?? ''}><code>{p.node}</code> · {p.classification ? CLASSIFICATION_LABEL[p.classification] : 'sin clasificar'}</li>)}
                </ul>
              )}
            </>
          )}
        </section>
      </div>
      <p className="muted" data-testid="gov-echo">{hidden.has('governance:echo') ? <Masked what="Eco de la consulta" /> : <>Una consulta de impacto sobre ese valor repite el literal al responder; el eco que recibe este rol es: <b>{m.echo}</b>.</>}</p>
    </div>
  );
}
