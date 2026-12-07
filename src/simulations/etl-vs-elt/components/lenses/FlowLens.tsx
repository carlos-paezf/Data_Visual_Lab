import { CATEGORY_LABEL, explainOp, FIELD_LABEL, ISSUE_LABEL, show, STATUS_LABEL } from '../../content/explain';
import { ruleById } from '../../domain/rules';
import type { OpResult } from '../../domain/types';
import { useEtl } from '../../state/store';
import type { LaneView, View } from '../../state/view';
import { STRATEGY_LABEL } from '../format';

const MAX_ROWS = 6;

/** Lo que una operación hizo a los datos: celdas cambiadas y registros apartados, con su regla. */
function Effects({ lane, locked }: { lane: LaneView; locked: boolean }) {
  const set = useEtl((s) => s.set);
  const op = lane.op as OpResult;
  const pick = (rid: string, field: string) => set({ selected: { rid, field }, focus: lane.strategy });
  if (!op.changes.length && !op.issues.length) return null;
  return (
    <div className="effects">
      {op.changes.length > 0 && (
        <table className="mini" data-testid={`changes-${lane.strategy}`}>
          <caption>Celdas modificadas ({op.changes.length})</caption>
          <thead><tr><th scope="col">Registro</th><th scope="col">Campo</th><th scope="col">Antes</th><th scope="col">Después</th><th scope="col">Clase de cambio</th></tr></thead>
          <tbody>
            {op.changes.slice(0, MAX_ROWS).map((c, i) => (
              <tr key={i}>
                <td>{/^R/.test(c.rid) ? <button type="button" className="link" onClick={() => pick(c.rid, c.field)}>{c.rid}</button> : c.rid}</td>
                <td>{c.field}</td><td>{show(c.before)} <small>{c.beforeType}</small></td><td>{show(c.after)} <small>{c.afterType}</small></td>
                <td>{locked ? '—' : CATEGORY_LABEL[c.category]}</td>
              </tr>
            ))}
          </tbody>
          {op.changes.length > MAX_ROWS && <tfoot><tr><td colSpan={5}>… y {op.changes.length - MAX_ROWS} más (véase la vista Tablas)</td></tr></tfoot>}
        </table>
      )}
      {op.issues.length > 0 && (
        <table className="mini" data-testid={`issues-${lane.strategy}`}>
          <caption>Registros apartados ({op.issues.length})</caption>
          <thead><tr><th scope="col">Registro</th><th scope="col">Estado</th><th scope="col">Regla</th><th scope="col">Encontrado</th><th scope="col">Esperado</th></tr></thead>
          <tbody>
            {op.issues.slice(0, MAX_ROWS).map(({ rid, issue }) => (
              <tr key={rid}>
                <td><button type="button" className="link" onClick={() => pick(rid, issue.field)}>{rid}</button></td>
                <td>{locked ? 'Apartado' : ISSUE_LABEL[issue.kind]}</td><td title={locked ? undefined : ruleById(issue.ruleId).statement}>{issue.ruleId} v{issue.ruleVersion}</td>
                <td>{FIELD_LABEL[issue.field] ?? issue.field}: {show(issue.found)}</td><td>{locked ? '—' : issue.expected}</td>
              </tr>
            ))}
          </tbody>
          {op.issues.length > MAX_ROWS && <tfoot><tr><td colSpan={5}>… y {op.issues.length - MAX_ROWS} más (véase la vista Cuarentena)</td></tr></tfoot>}
        </table>
      )}
    </div>
  );
}

function Column({ lane, locked }: { lane: LaneView; locked: boolean }) {
  const { op, strategy } = lane;
  if (!op) return <article className={`flow-col lane-${strategy}`}><h3>{STRATEGY_LABEL[strategy]}</h3><p className="muted">Todavía no se ha ejecutado ninguna operación.</p></article>;
  const x = explainOp(op, locked);
  return (
    <article className={`flow-col lane-${strategy} op-${op.status}`} data-testid={`flow-${strategy}`}>
      <h3>
        <span className="lane-tag">{STRATEGY_LABEL[strategy]}</span> {op.title}
        <span className={`op-status ${op.status}`}>{STATUS_LABEL[op.status]}</span>
      </h3>
      <p className="where"><b>Dónde:</b> {op.where} · <b>Fase:</b> {op.phase}{op.ruleId ? <> · <b>Regla:</b> {op.ruleId}</> : null}</p>
      <dl className="eos">
        <div><dt>Entrada</dt><dd>{x.input}</dd></div>
        <div><dt>Operación</dt><dd>{locked ? op.title : x.operation}</dd></div>
        <div><dt>Salida</dt><dd>{op.kind !== 'aggregate' && <b className="count">{op.inputCount} → {op.outputCount}</b>} {x.output}</dd></div>
        {!locked && <div className="why"><dt>Explicación</dt><dd>{x.why}</dd></div>}
      </dl>
      <Effects lane={lane} locked={locked} />
    </article>
  );
}

/** Vista de operación: qué entra, qué se hace, qué sale y por qué, en las dos tuberías a la vez. */
export function FlowLens({ view, locked }: { view: View; locked: boolean }) {
  if (!view.etl.op && !view.elt.op) {
    return (
      <div className="flow-start" data-testid="flow-start">
        <p><b>Misma entrada, mismas reglas, distinto orden.</b> Las dos tuberías reciben los mismos {view.scenario.batches.reduce((n, b) => n + b.records.length, 0)} registros y aplican las mismas reglas de negocio.</p>
        <p>ETL transforma <em>antes</em> de cargar, en un motor externo. ELT carga <em>primero</em> los datos originales en el destino y transforma allí.</p>
        <p className="muted">Pulse «Siguiente operación» (→) o «Reproducir» (Espacio). Cada ficha es un registro: selecciónela para inspeccionarlo.</p>
      </div>
    );
  }
  return (
    <div className="flow" data-testid="flow">
      <Column lane={view.etl} locked={locked} />
      <Column lane={view.elt} locked={locked} />
    </div>
  );
}
