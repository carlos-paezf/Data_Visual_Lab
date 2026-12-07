import { EQUIVALENCE_FAIL, EQUIVALENCE_OK } from '../content/explain';
import { fmt, fmtMs } from '../content/format';
import type { RunResult } from '../domain/types';
import { equivalenceFor } from '../state/scenario';
import { resultOf, type IvfView } from '../state/view';
import { ResultTable } from './ResultCard';

function Route({ title, run, id }: { title: string; run: RunResult; id: 'integration' | 'federation' }) {
  const o = run.metrics.observed;
  const e = run.metrics.estimated;
  return (
    <section className="route" aria-label={title} data-testid={`route-${id}`}>
      <h3>{title}</h3>
      <p className="route-snap"><b>Instantánea</b> {run.snapshot.label}</p>
      <ResultTable result={resultOf(run)} testId={`route-${id}-table`} caption="Ventas por ciudad" />
      <dl className="facts-list">
        <div><dt>Estado</dt><dd>{run.status === 'complete' ? 'Completo' : run.status}</dd></div>
        <div><dt>Bytes de carga</dt><dd data-testid={`route-${id}-load`}>{fmt(o.loadBytes)} B</dd></div>
        <div><dt>Bytes de consulta</dt><dd data-testid={`route-${id}-query`}>{fmt(o.queryBytes)} B</dd></div>
        <div><dt>Filas transferidas</dt><dd>{fmt(o.rowsTransferred)} de {fmt(o.rowsRead)} leídas</dd></div>
        <div><dt>Latencia de consulta <small>(estimado por el modelo)</small></dt><dd data-testid={`route-${id}-latency`}>{fmtMs(e.latencyMs)} ms</dd></div>
        {run.plan.strategy === 'integration' && <div><dt>Latencia de carga <small>(estimado por el modelo)</small></dt><dd>{fmtMs(e.loadLatencyMs)} ms</dd></div>}
      </dl>
    </section>
  );
}

/**
 * Comparador integración ↔ federación con la misma instantánea. Cada ruta se compara con la referencia independiente
 * (`referenceResult`): la marca de equivalencia solo se pone si las dos coinciden con ella y leyeron las mismas versiones.
 */
export function Comparator({ view, hidden }: { view: IvfView; hidden: ReadonlySet<string> }) {
  const eq = equivalenceFor(view.join, view.variant.pushdown, view.variant.shape);
  const federationTitle = `Federación${view.variant.pushdown === 'full' ? ' (con delegación)' : ' (sin delegación)'}`;
  return (
    <div className="comparator" data-testid="comparator" data-join={view.join}>
      {hidden.has('routes:equivalence')
        ? <p className="equivalence locked" data-testid="equivalence-locked">La marca de equivalencia se oculta durante la evaluación.</p>
        : (
          <p className="equivalence" data-testid="equivalence" data-equal={eq.equal ? 'true' : 'false'}>
            <i className="glyph" aria-hidden="true">{eq.equal ? '✓' : '✕'}</i> <b>{eq.equal ? EQUIVALENCE_OK : EQUIVALENCE_FAIL}</b>
          </p>
        )}
      {!hidden.has('routes:table') && (
        <div className="routes">
          <Route id="integration" title="Integración (copia en el DWH)" run={eq.integration} />
          <Route id="federation" title={federationTitle} run={eq.federation} />
        </div>
      )}
    </div>
  );
}
