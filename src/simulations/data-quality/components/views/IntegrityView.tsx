import { INTEGRITY_LABEL, num } from '../../content/programs';
import { CONSTRAINTS } from '../../domain/integrity';
import type { ViewProps } from '../ViewArea';

/**
 * Escrituras contra la tabla de ventas. La tabla muestra los datos tal como quedaron; la columna «Control» marca las
 * filas que violan una restricción (solo en exploración: con el candado quedan los datos y se omite el diagnóstico).
 */
export function IntegrityView({ view, locked }: ViewProps) {
  const f = view.integrity;
  if (!f) return null;
  const { state, enforcement } = f;
  const bad = new Map<string, string[]>();
  for (const v of state.violations) bad.set(v.recordId, [...(bad.get(v.recordId) ?? []), v.constraint]);
  return (
    <div className="integrity-view" data-testid="integrity-view">
      {!locked && (
        <p className="lens-meta" data-testid="integrity-mode">
          <b>{enforcement === 'constraint' ? 'Con restricciones declaradas' : 'Sin restricciones: solo detección posterior'}</b>
          {enforcement === 'constraint' && <> · borrado de un cliente con ventas: <b>{f.onDelete === 'restrict' ? 'rechazar' : f.onDelete === 'cascade' ? 'en cascada' : 'dejar el cliente nulo'}</b></>}
        </p>
      )}
      <div className="integrity-grid">
        <section aria-label="Restricciones">
          <h3>Restricciones</h3>
          <ul className="constraints" data-testid="constraints">
            {CONSTRAINTS.map((c) => (
              <li key={c.id} data-testid={`constraint-${c.id}`} className={locked ? 'on' : enforcement === 'constraint' ? 'on' : 'off'}>
                <b>{INTEGRITY_LABEL[c.integrity]}</b>
                <code>{c.sql}</code>
                {!locked && <span className="muted">{enforcement === 'constraint' ? 'Declarada' : 'No declarada'}</span>}
              </li>
            ))}
          </ul>
          {!locked && (
            <ol className="ops" data-testid="ops" aria-label="Escrituras ejecutadas">
              {state.outcomes.map((o, i) => (
                <li key={o.op.id} className={o.accepted ? 'ok' : 'rej'}>
                  <i className="glyph" aria-hidden="true">{o.accepted ? '✓' : '✕'}</i>
                  <span>{i + 1}. {o.op.label}: <b>{o.accepted ? 'aceptada' : 'rechazada'}</b></span>
                </li>
              ))}
            </ol>
          )}
        </section>
        <section aria-label="Datos actuales" className="integrity-data">
          <h3>Ventas ahora: {state.sales.length} filas · Clientes: {state.customers.length}</h3>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Filas de ventas tras las escrituras">
            <table className="grid" data-testid="integrity-sales">
              <thead><tr><th scope="col">Id</th><th scope="col">Cliente</th><th scope="col">Importe</th><th scope="col">Pedido</th><th scope="col">Actualizado</th>{!locked && <th scope="col">Control posterior</th>}</tr></thead>
              <tbody>
                {state.sales.map((r, i) => {
                  const id = r.record_id === null || r.record_id === undefined ? '(sin id)' : String(r.record_id);
                  const marks = bad.get(id);
                  return (
                    <tr key={`${id}-${i}`} data-record={id} className={marks && !locked ? 'picked' : ''}>
                      <th scope="row" className={r.record_id === null ? 'null' : undefined}>{id}</th>
                      <td>{r.customer_id === null ? <span className="null">nulo</span> : String(r.customer_id)}</td>
                      <td className="num">{num(Number(r.amount))}</td>
                      <td>{String(r.order_date)}</td>
                      <td>{String(r.updated_at)}</td>
                      {!locked && <td>{marks ? `✕ ${[...new Set(marks)].join(', ')}` : <span className="muted">✓ sin violación</span>}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!locked && (
            <p className={state.violations.length ? 'verdict bad' : 'verdict'} role="status" data-testid="integrity-violations">
              {enforcement === 'detection'
                ? `Control posterior: ${state.violations.length} ${state.violations.length === 1 ? 'violación detectada' : 'violaciones detectadas'} en los datos que ya se escribieron.`
                : 'Con restricciones los datos nunca llegan a violarlas: el control posterior no encuentra nada.'}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
