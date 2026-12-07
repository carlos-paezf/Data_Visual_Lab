import { useState } from 'react';
import { costsNote } from '../content/conclusions';
import { LATENCY_NOTE } from '../content/explain';
import { fmt, fmtMoney as money, fmtMs } from '../content/format';
import type { CostBreakdown } from '../domain/costs';
import { COST_FIELDS, costsFor, costSweep, DEFAULT_COST_REQUEST, routeMetrics, sanitizeCosts } from '../state/operate';
import { useIvf } from '../state/store';
import type { IvfView } from '../state/view';

const shown = (n: number): string => (Number.isInteger(n) ? fmt(n) : String(n).replace('.', ','));

const PARTS: readonly { key: keyof Omit<CostBreakdown, 'label'>; label: string }[] = [
  { key: 'update', label: 'Actualización (carga)' }, { key: 'transfer', label: 'Transferencia' }, { key: 'storage', label: 'Almacenamiento' },
  { key: 'requests', label: 'Solicitudes a las fuentes' }, { key: 'processing', label: 'Procesamiento' }, { key: 'total', label: 'Total' },
];

/**
 * Capítulo 11: rendimiento y costos con tres clases de cifra separadas y rotuladas: OBSERVADO (bytes y filas que cuenta el
 * motor), ESTIMADO por el modelo (latencia por camino crítico y suma de trabajo) y SUPUESTO (precios, horizonte). Los
 * parámetros se muestran como solicitados y aceptados: el modelo nunca recibe un valor fuera de rango.
 */
export function CostsView({ view, hidden, locked = false }: { view: IvfView; hidden: ReadonlySet<string>; locked?: boolean }) {
  const requested = useIvf((s) => s.costRequest);
  const set = useIvf((s) => s.set);
  const [resetKey, setResetKey] = useState(0);
  const { accepted, adjustments } = sanitizeCosts(requested);
  const pushdown = view.variant.pushdown;
  const m = routeMetrics(view.join, pushdown);
  const costs = costsFor(accepted, pushdown);
  const sweep = costSweep(accepted, pushdown);
  const fedLabel = pushdown === 'full' ? 'Federación (con delegación)' : 'Federación (sin delegación)';
  const rows: { id: string; label: string; value: (x: typeof m.integration) => string }[] = [
    { id: 'rows-read', label: 'Filas leídas en las fuentes', value: (x) => fmt(x.observed.rowsRead) },
    { id: 'rows-transferred', label: 'Filas transferidas', value: (x) => fmt(x.observed.rowsTransferred) },
    { id: 'load-bytes', label: 'Bytes de carga', value: (x) => `${fmt(x.observed.loadBytes)} B` },
    { id: 'query-bytes', label: 'Bytes de consulta', value: (x) => `${fmt(x.observed.queryBytes)} B` },
    { id: 'sources', label: 'Fuentes leídas', value: (x) => fmt(x.observed.sourcesRead) },
  ];
  return (
    <div className="costs operate" data-testid="costs-view" {...(locked ? {} : { 'data-variant': view.variant.id })}>
      {!hidden.has('costs:observed') && (
        <section className="pl-card" aria-label="Cifras observadas" data-kind="observed">
          <h3><span className="badge-kind" data-kind="observed"><i className="glyph" aria-hidden="true">■</i> Observado</span> lo cuenta el motor <small>volúmenes de una ejecución</small></h3>
          <div className="rel-wrap">
            <table className="mini counts" data-testid="costs-observed">
              <caption>Volúmenes por ruta con la consulta del escenario</caption>
              <thead><tr><th scope="col">Cifra</th><th scope="col">Integración</th><th scope="col">{fedLabel}</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}><th scope="row">{r.label}</th><td data-testid={`co-integration-${r.id}`}>{r.value(m.integration)}</td><td data-testid={`co-federation-${r.id}`}>{r.value(m.federation)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {!hidden.has('costs:estimated') && (
        <section className="pl-card" aria-label="Cifras estimadas por el modelo" data-kind="estimated">
          <h3><span className="badge-kind" data-kind="estimated"><i className="glyph" aria-hidden="true">◧</i> Estimado por el modelo</span> latencia <small>no es una medición</small></h3>
          <div className="rel-wrap">
            <table className="mini counts" data-testid="costs-estimated">
              <caption>Latencia estimada por ruta (unidades simuladas)</caption>
              <thead><tr><th scope="col">Cifra</th><th scope="col">Integración</th><th scope="col">{fedLabel}</th></tr></thead>
              <tbody>
                <tr><th scope="row">Latencia de consulta (camino crítico)</th><td data-testid="ce-integration-latency">{fmtMs(m.integration.estimated.latencyMs)} ms</td><td data-testid="ce-federation-latency">{fmtMs(m.federation.estimated.latencyMs)} ms</td></tr>
                <tr><th scope="row">Latencia de carga</th><td>{fmtMs(m.integration.estimated.loadLatencyMs)} ms</td><td>no aplica</td></tr>
                <tr><th scope="row">Suma de trabajo (no es la latencia)</th><td data-testid="ce-integration-sum">{fmtMs(m.integration.estimated.sumOfWorkMs)} ms</td><td data-testid="ce-federation-sum">{fmtMs(m.federation.estimated.sumOfWorkMs)} ms</td></tr>
              </tbody>
            </table>
          </div>
          {!hidden.has('text:latency') && <p className="muted note">{LATENCY_NOTE}</p>}
        </section>
      )}

      {!hidden.has('costs:params') && (
        <section className="pl-card wide" aria-label="Parámetros supuestos" data-kind="assumed">
          <h3><span className="badge-kind" data-kind="assumed"><i className="glyph" aria-hidden="true">◌</i> Supuesto</span> horizonte y precios <small>unidades ilustrativas, no son tarifas de ningún proveedor</small>
            <button type="button" className="pp-node" data-testid="cost-reset" onClick={() => { set({ costRequest: { ...DEFAULT_COST_REQUEST } }); setResetKey((k) => k + 1); }}>Restablecer</button></h3>
          <div className="rel-wrap">
            <table className="mini counts params" data-testid="cost-params">
              <caption>Valor solicitado y valor aceptado por el modelo</caption>
              <thead><tr><th scope="col">Parámetro</th><th scope="col">Solicitado</th><th scope="col">Aceptado</th><th scope="col">Rango</th><th scope="col">Ajuste</th></tr></thead>
              <tbody>
                {COST_FIELDS.map((f) => {
                  const adj = adjustments.find((a) => a.key === f.key)!;
                  return (
                    <tr key={f.key} data-key={f.key} data-adjusted={adj.adjusted ? 'true' : 'false'}>
                      <th scope="row">{f.label} <small>({f.unit})</small></th>
                      <td><input key={`${f.key}-${resetKey}`} type="number" step="any" defaultValue={requested[f.key]} data-testid={`cost-in-${f.key}`} aria-label={`${f.label}: valor solicitado`}
                        onChange={(e) => { if (e.target.value !== '') set({ costRequest: { ...useIvf.getState().costRequest, [f.key]: Number(e.target.value) } }); }} /></td>
                      <td data-testid={`cost-acc-${f.key}`}>{shown(adj.accepted)}</td>
                      <td>{shown(f.min)} a {shown(f.max)}</td>
                      <td className="txt" data-testid={`cost-adj-${f.key}`}><i className="glyph" aria-hidden="true">{adj.adjusted ? '▲' : '✓'}</i> {adj.adjusted ? 'ajustado' : 'sin ajuste'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {!hidden.has('costs:table') && (
        <section className="pl-card wide" aria-label="Costo ilustrativo" data-kind="assumed">
          <h3><span className="badge-kind" data-kind="assumed"><i className="glyph" aria-hidden="true">◌</i> Supuesto</span> costo = volumen observado × precio supuesto <small>unidades ilustrativas</small></h3>
          <div className="rel-wrap">
            <table className="mini counts" data-testid="cost-table">
              <caption>Costo por concepto con los parámetros aceptados</caption>
              <thead><tr><th scope="col">Concepto</th><th scope="col">Integración</th><th scope="col">{fedLabel}</th></tr></thead>
              <tbody>
                {PARTS.filter((p) => p.key !== 'total').map((p) => (
                  <tr key={p.key}><th scope="row">{p.label}</th><td>{money(costs.integration[p.key])}</td><td>{money(costs.federation[p.key])}</td></tr>
                ))}
              </tbody>
              <tfoot><tr data-total="true"><th scope="row">Total</th><td data-testid="cost-total-integration">{money(costs.integration.total)}</td><td data-testid="cost-total-federation">{money(costs.federation.total)}</td></tr></tfoot>
            </table>
          </div>
          <div className="rel-wrap">
            <table className="mini counts" data-testid="cost-sweep">
              <caption>Costo total según el número de consultas (resto de parámetros aceptados)</caption>
              <thead><tr><th scope="col">Consultas</th><th scope="col">Integración</th><th scope="col">{fedLabel}</th><th scope="col">Menor costo</th></tr></thead>
              <tbody>
                {sweep.map((s) => (
                  <tr key={s.queries} data-queries={s.queries}>
                    <th scope="row">{fmt(s.queries)}</th><td>{money(s.integration)}</td><td>{money(s.federation)}</td>
                    <td className="txt">{s.integration === s.federation ? 'igual' : s.integration < s.federation ? 'integración' : 'federación'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="decision-list" data-testid="cost-assumptions">{costs.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
        </section>
      )}

      {!hidden.has('text:costs') && <p className="diff wide" data-testid="costs-note">{costsNote(accepted, costs, sweep)}</p>}
    </div>
  );
}
