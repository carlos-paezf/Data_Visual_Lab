import { ROLE_LABEL, fmtInt, plural } from '../../content/format';
import { EXPORT_NOTICE } from '../../state/lineageExport';
import { useDl } from '../../state/store';
import { Masked } from '../bits';
import type { StageViewProps } from './types';

/** Exportación de eventos en un formato inspirado en OpenLineage: el JSON sale de las ejecuciones del motor y pasa por la redacción del rol. */
export function ExportView({ view, hidden }: StageViewProps) {
  const m = view.exportDoc;
  const sel = useDl((s) => s.run);
  const setRun = useDl((s) => s.setRun);
  if (!m) return null;
  const runIds = view.trace.run.runs.map((r) => r.runId);
  return (
    <div className="dl-an dl-export" data-testid="export-view" data-role={view.role}>
      <p className="dl-warn" data-testid="export-notice">{EXPORT_NOTICE}</p>
      {hidden.has('export:summary') ? <p className="dl-summary" data-testid="export-summary"><Masked what="Resumen de la exportación" /></p> : (
        <p className="dl-summary" data-testid="export-summary">
          La ejecución <b>{m.runId}</b> genera <b>{plural(m.counts.events, 'evento', 'eventos')}</b> con {plural(m.counts.inputs, 'dataset de entrada', 'datasets de entrada')} y {plural(m.counts.outputs, 'de salida', 'de salida')};
          {' '}las facetas de columna recogen <b data-testid="export-cols">{fmtInt(m.counts.columnFields)}</b> aristas de columna ({fmtInt(m.counts.declaredFields)} sin confirmar). Vista del rol <b>{ROLE_LABEL[view.role]}</b>.
        </p>
      )}
      <label className="dl-field" htmlFor="export-run">Ejecución a exportar
        <select id="export-run" data-testid="export-run" value={sel} onChange={(e) => setRun(e.target.value)}>
          {runIds.map((id) => <option key={id} value={id}>{id}</option>)}
        </select>
      </label>
      <section className="dl-box" aria-label="Eventos de la ejecución en JSON" data-testid="export-json-box">
        <h4>JSON de los eventos</h4>
        {m.status !== 'ok' ? <p className="muted">{m.reason}</p> : hidden.has('export:json') ? <Masked what="JSON de los eventos" /> : (
          <pre className="dl-json" tabIndex={0} aria-label={`JSON de los eventos de la ejecución ${m.runId}`} data-testid="export-json">{m.json}</pre>
        )}
      </section>
    </div>
  );
}
