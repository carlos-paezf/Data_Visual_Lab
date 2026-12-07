import { PLAN_STAGES, stagesOf } from '../content/chapters';
import { LATENCY_NOTE } from '../content/explain';
import { useIvf } from '../state/store';
import { fmt, fmtMs } from '../content/format';
import type { IvfView } from '../state/view';

/**
 * Métricas separadas por su naturaleza. Observado: lo cuenta el motor sobre los operadores ya completados. Estimado por el
 * modelo: la latencia del plan completo según un modelo lineal con supuestos declarados; no es una medición.
 */
export function MetricsPanel({ view, hidden }: { view: IvfView; hidden: ReadonlySet<string> }) {
  const o = view.observed;
  const e = view.estimated;
  const integration = view.strategy === 'integration';
  // Estas métricas son las del plan del escenario del capítulo 1; en las demás vistas se rotulan así.
  const stored = useIvf((s) => s.stage);
  const stages = stagesOf(view.chapter);
  const planStage = PLAN_STAGES.includes(stages.includes(stored) ? stored : stages[0]);
  return (
    <section className="metrics ivf-metrics" aria-label="Métricas del plan" tabIndex={-1} data-testid="metrics">
      <div className="metric-wrap" tabIndex={0} role="region" aria-label="Métricas observadas y estimadas">
        {!hidden.has('metrics:observed') && (
          <section className="metric-block" data-kind="observed" aria-labelledby="m-observed">
            <h3 id="m-observed"><span className="badge-kind" data-kind="observed">Observado</span> lo cuenta el motor <small>{planStage ? '' : 'plan del escenario, '}hasta el operador {view.position} de {view.steps}</small></h3>
            <dl className="facts">
              <div><dt>Filas leídas en las fuentes</dt><dd data-testid="m-rows-read">{fmt(o.rowsRead)}</dd></div>
              <div><dt>Filas transferidas</dt><dd data-testid="m-rows-transferred">{fmt(o.rowsTransferred)}</dd></div>
              <div><dt>Bytes de carga</dt><dd data-testid="m-load-bytes">{fmt(o.loadBytes)} B</dd></div>
              <div><dt>Bytes de consulta</dt><dd data-testid="m-query-bytes">{fmt(o.queryBytes)} B</dd></div>
              <div><dt>Operadores completados</dt><dd data-testid="m-operators">{fmt(o.operators)} de {fmt(view.steps)}</dd></div>
              <div><dt>Fuentes leídas</dt><dd data-testid="m-sources">{fmt(o.sourcesRead)}</dd></div>
            </dl>
          </section>
        )}
        {!hidden.has('metrics:estimated') && (
          <section className="metric-block" data-kind="estimated" aria-labelledby="m-estimated">
            <h3 id="m-estimated"><span className="badge-kind" data-kind="estimated">Estimado por el modelo</span> {planStage ? 'plan completo' : 'plan completo del escenario'}, unidades simuladas</h3>
            <dl className="facts">
              <div><dt>Latencia de consulta (camino crítico)</dt><dd data-testid="e-latency">{fmtMs(e.latencyMs)} ms</dd></div>
              {integration && <div><dt>Latencia de carga</dt><dd data-testid="e-load-latency">{fmtMs(e.loadLatencyMs)} ms</dd></div>}
              <div><dt>Suma de trabajo (no es la latencia)</dt><dd data-testid="e-sum-work">{fmtMs(e.sumOfWorkMs)} ms</dd></div>
            </dl>
            {!hidden.has('text:latency') && <p className="muted note" data-testid="latency-note">{LATENCY_NOTE}</p>}
          </section>
        )}
      </div>
    </section>
  );
}
