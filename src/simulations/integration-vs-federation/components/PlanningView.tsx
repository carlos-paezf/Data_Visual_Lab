import { physicalNote } from '../content/conclusions';
import { LOCATION_LABEL, OP_STATE } from '../content/format';
import { logicalPlan, physicalSummary } from '../state/explore';
import { codeFor, queryFor } from '../state/scenario';
import { playback } from '../state/store';
import type { IvfView } from '../state/view';

/**
 * Capítulo 5: plan lógico (qué se pide) frente a plan físico (dónde corre cada operador), con las decisiones del
 * planificador y el EXPLAIN ilustrativo enlazado a los nodos. Pulsar un nodo salta a ese operador y resalta sus líneas.
 */
export function PlanningView({ view, hidden }: { view: IvfView; hidden: ReadonlySet<string> }) {
  const shape = view.variant.shape ?? 'base';
  const logical = logicalPlan(queryFor(view.join, shape));
  const summary = physicalSummary(view.run);
  const explain = codeFor(view.strategy, view.join, view.variant.pushdown, shape).explain;
  const decisionsHidden = hidden.has('plan:decisions');
  const cut = explain.lines.indexOf('Decisiones del planificador:');
  const lines = decisionsHidden && cut >= 0 ? explain.lines.slice(0, Math.max(0, cut - 1)) : explain.lines;
  const active = view.active ? explain.nodeLines[view.active.step.node.id] ?? [] : [];
  const indexOf = new Map(view.ops.map((o) => [o.step.node.id, o.index + 1]));
  return (
    <div className="planning" data-testid="planning-view">
      <section className="pl-card" aria-label="Plan lógico">
        <h3>Plan lógico <small>qué se pide</small></h3>
        <ol className="logical" data-testid="logical-plan">
          {logical.map((s) => <li key={s.id} data-step={s.id}>{s.label}</li>)}
        </ol>
      </section>
      <section className="pl-card wide" aria-label="Plan físico">
        <h3>Plan físico <small>dónde corre cada operador · {summary.total} operadores</small></h3>
        <div className="rel-wrap">
          <table className="mini physical" data-testid="physical-plan">
            <caption>Operadores del plan físico, en el orden de la traza (pulse uno para saltar a él)</caption>
            <thead><tr><th scope="col">N.º</th><th scope="col">Operador</th><th scope="col">Ubicación</th><th scope="col">Delegado</th><th scope="col">Entradas</th><th scope="col">Estado</th></tr></thead>
            <tbody>
              {view.ops.map((o) => {
                const n = o.step.node;
                const st = OP_STATE[o.state];
                return (
                  <tr key={n.id} data-state={o.state} data-pushed={n.pushed ? 'true' : 'false'} data-location={n.location}>
                    <td>{o.index + 1}</td>
                    <td><button type="button" className="pp-node" data-testid={`pp-${n.id}`} data-index={o.index} aria-current={o.state === 'current' ? 'step' : undefined}
                      onClick={() => playback.seek(o.index + 1)}>{n.label}</button></td>
                    <td>{LOCATION_LABEL[n.location]}</td>
                    <td>{n.pushed ? <><i className="glyph" aria-hidden="true">✓</i> delegado</> : 'no'}</td>
                    <td>{n.inputs.length ? n.inputs.map((i) => indexOf.get(i) ?? '?').join(', ') : '—'}</td>
                    <td><i className="glyph" aria-hidden="true">{st.glyph}</i> {st.label}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      {!decisionsHidden && (
        <section className="pl-card" aria-label="Decisiones del planificador">
          <h3>Decisiones del planificador <small>{view.run.plan.decisions.length}</small></h3>
          {view.run.plan.decisions.length
            ? <ul className="decision-list" data-testid="planning-decisions">{view.run.plan.decisions.map((d) => <li key={d}>{d}</li>)}</ul>
            : <p className="muted" data-testid="planning-decisions">Sin decisiones: no se delegó nada y no hubo nada que rechazar.</p>}
        </section>
      )}
      <section className="pl-card" aria-label="EXPLAIN ilustrativo">
        <h3>EXPLAIN <small>ilustrativo: no es la salida de un motor real</small></h3>
        <ol className="explain-lines" data-testid="explain-lines" tabIndex={0} aria-label="Líneas del EXPLAIN ilustrativo">
          {lines.map((l, i) => <li key={i} data-active={active.includes(i) ? 'true' : 'false'} aria-current={active.includes(i) ? 'true' : undefined}><span>{l || ' '}</span></li>)}
        </ol>
      </section>
      {!hidden.has('text:physical') && <p className="diff wide" data-testid="physical-note">{physicalNote(view.run)}</p>}
    </div>
  );
}
