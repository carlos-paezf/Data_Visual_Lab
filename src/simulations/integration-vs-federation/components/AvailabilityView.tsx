import { availabilityNote } from '../content/conclusions';
import { fmt, fmtMs, plural } from '../content/format';
import { POLICY_LABEL, type Completeness } from '../domain/incidents';
import type { RunStatus } from '../domain/types';
import { availabilityRun, AVAIL_FACTOR, AVAIL_SOURCES, AVAIL_TIMEOUT, availIncidents, incidentFor, type AvailParams } from '../state/operate';
import { scenarioSources } from '../state/scenario';
import { useIvf } from '../state/store';
import { resultOf, type IvfView } from '../state/view';
import { ResultTable } from './ResultCard';

const STATUS: Record<RunStatus, { glyph: string; label: string }> = {
  complete: { glyph: '✓', label: 'Completo' }, partial: { glyph: '▲', label: 'PARCIAL' }, failed: { glyph: '✕', label: 'FALLIDO: sin cifra' }, cancelled: { glyph: '✕', label: 'Cancelado' },
};
const COMPLETENESS_GLYPH: Record<Completeness, string> = {
  completo: '✓', parcial: '▲', 'versión anterior': '◷', 'excluida por política': '⊘', fallido: '✕', cancelado: '✕', denegado: '⊗',
};
const NAME: Record<string, string> = Object.fromEntries(scenarioSources().map((s) => [s.id, s.name]));

/**
 * Capítulo 12: disponibilidad. Marca fuentes caídas o lentas y un tiempo máximo; el motor responde con un resultado
 * completo, PARCIAL (con su completitud) o un fallo. Un fallo no es «cero filas»: el dato es desconocido. Los incidentes
 * salen de `runIncident`.
 */
export function AvailabilityView({ view, hidden }: { view: IvfView; hidden: ReadonlySet<string> }) {
  const down = useIvf((s) => s.availDown);
  const policy = useIvf((s) => s.availPolicy);
  const slow = useIvf((s) => s.availSlow);
  const factor = useIvf((s) => s.availFactor);
  const timeout = useIvf((s) => s.availTimeout);
  const incidentId = useIvf((s) => s.incidentId);
  const incidentPolicy = useIvf((s) => s.incidentPolicy);
  const set = useIvf((s) => s.set);
  const params: AvailParams = { down, policy, slow, factor, timeoutMs: timeout };
  const toggle = (id: string) => set({ availDown: down.includes(id) ? down.filter((x) => x !== id) : [...down, id] });
  return (
    <div className="availability operate" data-testid="availability-view" data-status={availabilityRun(params, view.join).run.status}>
      <div className="join-controls" role="group" aria-label="Fallos de la consulta">
        <fieldset className="checks">
          <legend>Fuentes caídas</legend>
          {AVAIL_SOURCES.map((id) => (
            <label key={id}><input type="checkbox" checked={down.includes(id)} data-testid={`down-${id}`} onChange={() => toggle(id)}
              // Espacio marca la casilla: el atajo global de reproducción no debe consumirlo.
              onKeyDown={(e) => { if (e.key === ' ') e.stopPropagation(); }} /> {NAME[id]}</label>
          ))}
        </fieldset>
        <div className="segmented" role="group" aria-label="Política ante una fuente caída">
          {(['fail', 'partial'] as const).map((p) => (
            <button key={p} type="button" className={policy === p ? 'on' : ''} aria-pressed={policy === p} data-testid={`apol-${p}`} onClick={() => set({ availPolicy: p })}>{p === 'fail' ? 'Fallar' : 'Parcial identificado'}</button>
          ))}
        </div>
        <label>Fuente lenta <select value={slow} data-testid="slow-source" onChange={(e) => set({ availSlow: e.target.value })}>
          <option value="">Ninguna</option>
          {AVAIL_SOURCES.map((id) => <option key={id} value={id}>{NAME[id]}</option>)}
        </select></label>
        <label>Factor de latencia: <output data-testid="avail-factor-value">×{factor}</output>
          <input type="range" min={AVAIL_FACTOR.min} max={AVAIL_FACTOR.max} step={1} value={factor} data-testid="avail-factor" aria-valuetext={`${factor} veces más lenta`} onChange={(e) => set({ availFactor: Number(e.target.value) })} />
        </label>
        <label>Tiempo máximo por lectura: <output data-testid="avail-timeout-value">{timeout === 0 ? 'sin límite' : `${timeout} ms`}</output>
          <input type="range" min={AVAIL_TIMEOUT.min} max={AVAIL_TIMEOUT.max} step={AVAIL_TIMEOUT.step} value={timeout} data-testid="avail-timeout" aria-valuetext={timeout === 0 ? 'sin límite' : `${timeout} milisegundos`} onChange={(e) => set({ availTimeout: Number(e.target.value) })} />
        </label>
      </div>
      <AvailabilityResults view={view} hidden={hidden} params={params} incidentId={incidentId} incidentPolicy={incidentPolicy} />
    </div>
  );
}

/** Estado de las fuentes, resultado, incidente y lectura para unos parámetros dados (parte de presentación pura). */
export function AvailabilityResults({ view, hidden, params, incidentId, incidentPolicy }: { view: IvfView; hidden: ReadonlySet<string>; params: AvailParams; incidentId: number; incidentPolicy: string }) {
  const set = useIvf((s) => s.set);
  const a = availabilityRun(params, view.join);
  const r = a.run;
  const st = STATUS[r.status];
  const incidents = availIncidents();
  const def = incidents.find((i) => i.id === incidentId) ?? incidents[0];
  const outcome = incidentFor(def.id, incidentPolicy);
  const total = r.status === 'failed' ? null : resultOf(r);
  const refTotal = resultOf(a.reference).totals;
  return (
    <>
      {!hidden.has('avail:sources') && (
        <section className="pl-card" aria-label="Estado de las fuentes">
          <h3>Fuentes <small>observado: lo cuenta el motor</small></h3>
          <div className="rel-wrap">
            <table className="mini counts" data-testid="avail-sources">
              <caption>Qué ocurrió con la lectura de cada fuente</caption>
              <thead><tr><th scope="col">Fuente</th><th scope="col">Estado</th><th scope="col">Filas leídas</th><th scope="col">Duración de la lectura <small>(estimado por el modelo)</small></th></tr></thead>
              <tbody>
                {a.needed.map((id) => {
                  const scan = r.steps.find((s) => s.node.id === `scan:${id}`);
                  const lost = r.missing.includes(id);
                  const timedOut = lost && !!scan && scan.note.includes('timeout');
                  const state = lost ? (timedOut ? { g: '✕', t: 'tiempo agotado', k: 'timeout' } : { g: '✕', t: 'no respondió', k: 'down' }) : scan && scan.status === 'ok' ? { g: '✓', t: 'respondió', k: 'ok' } : { g: '⊘', t: 'no se leyó (la consulta ya había fallado)', k: 'unread' };
                  return (
                    <tr key={id} data-source={id} data-state={state.k}>
                      <th scope="row">{NAME[id]}</th>
                      <td className="txt"><i className="glyph" aria-hidden="true">{state.g}</i> {state.t}</td>
                      <td data-testid={`av-${id}-rows`}>{state.k === 'ok' && scan ? fmt(scan.output.rows.length) : 'desconocido'}</td>
                      <td>{scan ? `${fmtMs(scan.end - scan.start)} ms` : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {!hidden.has('avail:result') && (
        <section className="pl-card" aria-label="Resultado de la consulta" data-status={r.status}>
          <h3>Resultado <small>estado y completitud</small></h3>
          <p className="status-line" data-testid="avail-status" data-status={r.status}><i className="glyph" aria-hidden="true">{st.glyph}</i> <b>{st.label}</b></p>
          <dl className="facts-list">
            <div><dt>Fuentes que respondieron</dt><dd data-testid="avail-answered">{a.answered.length} de {a.needed.length}</dd></div>
            <div><dt>Fuentes ausentes</dt><dd data-testid="avail-missing">{r.missing.length ? r.missing.map((id) => NAME[id] ?? id).join(', ') : 'ninguna'}</dd></div>
            <div><dt>Referencia sin fallo</dt><dd>{plural(refTotal.transacciones, 'transacción', 'transacciones')} por {fmt(refTotal.ventas)}</dd></div>
            <div><dt>Latencia de consulta <small>(estimado por el modelo)</small></dt><dd data-testid="avail-latency">{r.status === 'failed' ? 'no aplica' : `${fmtMs(r.metrics.estimated.latencyMs)} ms`}</dd></div>
          </dl>
          {total
            ? <ResultTable result={total} testId="avail-table" caption={r.status === 'partial' ? 'Ventas por ciudad (PARCIAL: faltan fuentes)' : 'Ventas por ciudad'} />
            : <p className="join-error" data-testid="avail-failed"><i className="glyph" aria-hidden="true">✕</i> No hay cifra: la consulta falló. No es «cero filas»; el dato es desconocido.</p>}
        </section>
      )}

      {!hidden.has('avail:incident') && (
        <section className="pl-card wide" aria-label="Incidente simulado">
          <h3>Incidente <small>{def.description}</small></h3>
          <div className="join-controls" role="group" aria-label="Incidente y política">
            <label>Incidente <select value={def.id} data-testid="incident-select" onChange={(e) => set({ incidentId: Number(e.target.value) })}>
              {incidents.map((i) => <option key={i.id} value={i.id}>{i.id}. {i.title}</option>)}
            </select></label>
            <label>Política <select value={incidentPolicy} data-testid="incident-policy" onChange={(e) => set({ incidentPolicy: e.target.value })}>
              <option value="">{def.defaultPolicy ? `Predeterminada (${POLICY_LABEL[def.defaultPolicy]})` : 'Sin política'}</option>
              {def.policies.map((p) => <option key={p} value={p}>{POLICY_LABEL[p]}</option>)}
            </select></label>
          </div>
          <dl className="facts-list" data-testid="incident-outcome" data-completeness={outcome.completeness}>
            <div><dt>Completitud</dt><dd data-testid="incident-completeness"><i className="glyph" aria-hidden="true">{COMPLETENESS_GLYPH[outcome.completeness]}</i> {outcome.completeness}</dd></div>
            <div><dt>Indicador</dt><dd data-testid="incident-indicator">{outcome.indicator}</dd></div>
            <div><dt>Reintentos</dt><dd data-testid="incident-retries">{outcome.retries}</dd></div>
            <div><dt>Latencia <small>(estimado por el modelo)</small></dt><dd data-testid="incident-latency">{fmtMs(outcome.latencyMs)} ms</dd></div>
            <div><dt>Fuentes ausentes</dt><dd>{outcome.excluded.length ? outcome.excluded.join(', ') : 'ninguna'}</dd></div>
            {!hidden.has('text:availability') && <div><dt>Explicación</dt><dd data-testid="incident-explanation">{outcome.explanation}</dd></div>}
          </dl>
        </section>
      )}

      {!hidden.has('text:availability') && <p className="diff wide" data-testid="availability-note">{availabilityNote(a, params)}</p>}
    </>
  );
}
