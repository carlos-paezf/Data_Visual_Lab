import { useState } from 'react';
import { Tabs } from '../../../shared/ui/Tabs';
import { metricsOf, type Metric, type MetricGroup } from '../domain/metrics';
import { cop } from '../domain/rules';
import type { LaneView, View } from '../state/view';

const value = (m: Metric | undefined): string => {
  if (!m || m.value === null) return 'sin evaluar';
  if (m.unit === 'COP') return cop(m.value);
  if (m.unit === '%') return `${m.value.toLocaleString('es-CO')} %`;
  return `${m.value.toLocaleString('es-CO')} ${m.unit}`;
};
const ratio = (m: Metric | undefined): string => (m && m.value !== null && m.num !== undefined && m.den !== undefined ? `${m.num.toLocaleString('es-CO')} ÷ ${m.den.toLocaleString('es-CO')}` : '');
const groupsOf = (view: View, lane: LaneView): MetricGroup[] => metricsOf(view.scenario, lane.state, lane.trace.ops.slice(0, lane.applied));

/**
 * Métricas de las dos tuberías en el paso actual. Cada proporción muestra numerador y denominador, fórmula y
 * alcance. No hay índice global de calidad ni métrica de exactitud: el escenario no tiene referencia externa.
 */
export function MetricsPanel({ view }: { view: View }) {
  const [group, setGroup] = useState<MetricGroup['id']>('quality');
  const etl = groupsOf(view, view.etl);
  const elt = groupsOf(view, view.elt);
  const current = etl.find((g) => g.id === group) ?? etl[0];
  const other = elt.find((g) => g.id === current.id);
  return (
    <section className="metrics etl-metrics" aria-label="Métricas de ETL y ELT" tabIndex={-1} data-testid="metrics">
      <Tabs items={etl.map((g) => ({ id: g.id, label: g.label, testId: `metrics-${g.id}` }))} value={current.id} onChange={setGroup} label="Grupo de métricas" panelId="etl-metrics-panel" />
      <div id="etl-metrics-panel" role="tabpanel" className="metric-table-wrap" tabIndex={0} aria-label={`Métricas de ${current.label}`}>
        <table className="mini metric-table">
          <caption className="sr-only">Métricas de {current.label} en el paso actual</caption>
          <thead><tr><th scope="col">Métrica</th><th scope="col">ETL</th><th scope="col">ELT</th><th scope="col">Fórmula</th><th scope="col">Alcance</th></tr></thead>
          <tbody>
            {current.metrics.map((m) => {
              const o = other?.metrics.find((x) => x.id === m.id);
              return (
                <tr key={m.id} data-metric={m.id}>
                  <th scope="row">{m.label}</th>
                  <td data-testid={`metric-etl-${m.id}`}>{value(m)}{ratio(m) && <small>{ratio(m)}</small>}</td>
                  <td data-testid={`metric-elt-${m.id}`}>{value(o)}{ratio(o) && <small>{ratio(o)}</small>}</td>
                  <td className="prose">{m.formula}</td><td className="prose">{m.scope}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {current.id === 'quality' && <p className="muted">Sin métrica de exactitud ni índice global: el escenario no dispone de una referencia externa contra la que medirlos. «Sin evaluar» indica que la operación que mide esa dimensión aún no se ha ejecutado.</p>}
      </div>
    </section>
  );
}
