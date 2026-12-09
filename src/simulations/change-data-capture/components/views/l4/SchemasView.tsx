import { useMemo } from 'react';
import { fmtDiff, fmtInt, RECON_LABEL } from '../../../content/format';
import { consumerEntries, decisionOf, diffParts, emittedEvents, fieldChanges, SCHEMA_KIND_INFO, type DecisionKind } from '../../../domain/l4-derive';
import type { LogCdcCfg } from '../../../domain';
import { NarrativeCard } from '../../NarrativeCard';
import type { StageViewDef, StageViewProps } from '../types';

const DECISION_TEXT: Readonly<Record<DecisionKind, { glyph: string; text: string }>> = {
  applied: { glyph: '✓', text: 'aplicado' },
  rejected: { glyph: '✕', text: 'rechazado' },
  held: { glyph: '◔', text: 'conservado, sin aplicar' },
  waiting: { glyph: '·', text: 'aún sin entregar' },
  skipped: { glyph: '–', text: 'omitido' },
};

const metricOf = (t: { metrics: readonly { id: string; value: number | null }[] }, id: string): number | null => t.metrics.find((m) => m.id === id)?.value ?? null;
const show = (n: number | null): string => (n === null ? 'no disponible' : fmtInt(n));

/** Esquemas (capítulo 13): versión del esquema por evento, campos, decisión de cada consumidor y lo que detecta la reconciliación. */
export function SchemasView({ view, hidden, locked }: StageViewProps) {
  const primaryRun = view.primary.run;
  const cfg = primaryRun.config?.strategy === 'log-cdc' ? (primaryRun.config as LogCdcCfg) : null;
  const changes = cfg?.schemaChanges ?? [];
  const events = useMemo(() => emittedEvents(primaryRun, view.primary.position), [primaryRun, view.primary.position]);
  const logs = useMemo(() => view.targets.map((t) => consumerEntries(t.run, t.position)), [view.targets]);
  const decisionHidden = hidden.has('schemas:decision');
  const detectHidden = hidden.has('schemas:detect');
  const eventsHidden = hidden.has('schemas:events');
  const current = events.reduce((v, e) => Math.max(v, e.schemaVersion), 1);

  return (
    <section className="cdc-l4 cdc-l4-schemas" aria-label="Esquemas: versión por evento y decisión de cada consumidor" data-testid="schemas">
      <div className="cdc-l4-card" data-testid="schemas-producer">
        <h3>Esquema del productor</h3>
        {changes.length === 0 ? <p className="muted">Sin cambios de esquema en este escenario: todos los eventos llevan la versión 1.</p> : (
          <ul className="cdc-l4-list">
            {changes.map((c) => (
              <li key={`${c.atLsn}-${c.kind}`}>
                <strong>Desde la posición {c.atLsn} del log:</strong> {SCHEMA_KIND_INFO[c.kind].label}. DDL declarada (PostgreSQL): <code className="mono">{SCHEMA_KIND_INFO[c.kind].ddl}</code>
              </li>
            ))}
          </ul>
        )}
        <p className="muted" data-testid="schemas-current">Versión más reciente del esquema entre los eventos emitidos: v{current}. Todos los consumidores de esta variante conocen v{cfg?.consumer.knownSchemaVersion ?? 1}.</p>
        <p className="muted">La DDL no viaja como cambio de datos: el productor anuncia la relación nueva antes del primer evento con el esquema nuevo. El simulador no incluye un Schema Registry; la versión que conoce cada consumidor se fija en su configuración.</p>
      </div>

      <div className="cdc-l4-card">
        <h3>Eventos emitidos y su esquema</h3>
        {eventsHidden ? <p className="muted">Eventos ocultos en evaluación.</p> : (
          <div className="cdc-l4-scroll" tabIndex={0} role="region" aria-label="Eventos con versión de esquema y campos (desplazable)">
            <table className="cdc-table cdc-l4-table" data-testid="schemas-events">
              <caption className="sr-only">Eventos emitidos con su versión de esquema, posición del log y campos</caption>
              <thead><tr><th scope="col">Evento</th><th scope="col">Op.</th><th scope="col">Clave</th><th scope="col" className="num">Posición</th><th scope="col" className="num">Esquema</th><th scope="col">Cambios de campos</th></tr></thead>
              <tbody>
                {events.length === 0 && <tr><td colSpan={6} className="muted">Aún no se emitió ningún evento.</td></tr>}
                {events.map((e) => {
                  const f = fieldChanges(e);
                  const parts = [...f.added.map((x) => `+${x}`), ...f.removed.map((x) => `−${x}`), ...(f.importeAsText ? ['importe como texto'] : [])];
                  return (
                    <tr key={e.eventId} data-event={e.eventId} data-version={e.schemaVersion}>
                      <th scope="row" className="mono">{e.eventId}</th>
                      <td className="mono">{e.operation}</td>
                      <td className="mono">{e.businessKey}</td>
                      <td className="num mono">{e.logPosition ?? 'snapshot'}</td>
                      <td className="num mono" data-testid={`schemas-version-${e.eventId}`}>v{e.schemaVersion}</td>
                      <td>{parts.length === 0 ? <span className="muted">sin cambios respecto de v1</span> : <span className="mono">{parts.join(' · ')}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="cdc-l4-card">
        <h3>Decisión de cada consumidor</h3>
        {decisionHidden ? <p className="muted" data-testid="schemas-decision-hidden">Decisiones ocultas en evaluación.</p> : (
          <div className="cdc-l4-scroll" tabIndex={0} role="region" aria-label="Decisión por evento y consumidor (desplazable)">
            <table className="cdc-table cdc-l4-table" data-testid="schemas-decisions">
              <caption className="sr-only">Decisión de cada consumidor sobre cada evento emitido</caption>
              <thead><tr><th scope="col">Evento</th>{view.targets.map((t) => <th scope="col" key={t.id}>{t.label}</th>)}</tr></thead>
              <tbody>
                {events.filter((e) => e.logPosition !== null).map((e) => (
                  <tr key={e.eventId} data-event={e.eventId}>
                    <th scope="row" className="mono">{e.eventId} · v{e.schemaVersion}</th>
                    {view.targets.map((t, i) => {
                      const d = decisionOf(logs[i], e.eventId, t.state.consumer.status === 'blocked');
                      return (
                        <td key={t.id} data-testid={`decision-${t.id}-${e.eventId}`} data-decision={d.kind}>
                          <span aria-hidden="true">{DECISION_TEXT[d.kind].glyph}</span> {DECISION_TEXT[d.kind].text}
                          {d.reason ? <small className="muted"> · {d.reason}</small> : null}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted cdc-l4-note">Se listan los eventos leídos del log (no los del snapshot inicial). Los eventos originales se conservan siempre, en la cola y en el log, aunque el consumidor no los aplique.</p>
        {decisionHidden ? null : (
          <dl className="cdc-l4-kv" data-testid="schemas-kept">
            {view.targets.map((t) => (
              <div key={t.id} data-testid={`kept-${t.id}`}>
                <dt>{t.label}</dt>
                <dd>capturados {show(metricOf(t, 'events.captured'))} · aplicados {show(metricOf(t, 'events.applied'))} · rechazados {show(metricOf(t, 'events.rejected'))} · pendientes conservados {show(metricOf(t, 'events.pending'))} · checkpoint en offset {t.state.consumer.checkpoint?.offset ?? '—'}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      <div className="cdc-l4-card">
        <h3>Interpretación en el destino y reconciliación</h3>
        {detectHidden ? <p className="muted" data-testid="schemas-detect-hidden">Reconciliación oculta en evaluación.</p> : (
          <div className="cdc-l4-scroll" tabIndex={0} role="region" aria-label="Resultado de la reconciliación por consumidor (desplazable)">
            <table className="cdc-table cdc-l4-table" data-testid="schemas-detect">
              <caption className="sr-only">Resultado de la reconciliación contra el oráculo, por consumidor</caption>
              <thead><tr><th scope="col">Consumidor</th><th scope="col" className="num">Filas</th><th scope="col" className="num">Suma (COP)</th><th scope="col" className="num">Diferencia (COP)</th><th scope="col">Claves con {RECON_LABEL.different}</th></tr></thead>
              <tbody>
                {view.targets.map((t) => {
                  const bad = t.recon.rows.filter((r) => r.status === 'different');
                  return (
                    <tr key={t.id} data-testid={`detect-${t.id}`}>
                      <th scope="row">{t.label}</th>
                      <td className="num mono">{fmtInt(t.count)}</td>
                      <td className="num mono">{fmtInt(t.sum)}</td>
                      <td className="num mono" data-testid={`detect-${t.id}-diff`}>{t.recon.verdict === 'not-evaluable' || !t.recon.aggregates ? 'no evaluable' : fmtDiff(t.recon.aggregates.diffCOP)}</td>
                      <td>
                        {t.recon.verdict === 'not-evaluable' ? <span className="muted">no evaluable: {t.recon.reason ?? 'sin motivo'}</span>
                          : bad.length === 0 ? <span>ninguna: todas las claves coinciden</span>
                            : <ul className="cdc-l4-list">{bad.map((r) => <li key={r.key}><span className="mono">{r.key}</span>: {diffParts(r).join('; ') || 'valores distintos'}</li>)}</ul>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </section>
  );
}

export const schemasView: StageViewDef = {
  id: 'schemas', label: 'Esquemas', hint: 'Versión del esquema por evento, decisión de cada consumidor y lo que detecta la reconciliación', Component: SchemasView,
};
