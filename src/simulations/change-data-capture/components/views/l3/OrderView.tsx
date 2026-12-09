import { useMemo } from 'react';
import { fmtInt } from '../../../content/format';
import { changeArrivals, DECISION_TEXT, orderingAt, verText, type Arrival, type Ordering } from '../../../domain/l3-order';
import { variantTag, type TargetView } from '../../../state/view';
import { NarrativeCard } from '../../NarrativeCard';
import type { StageViewDef, StageViewProps } from '../types';
import { atText, Pill, targetValue, valueText } from './common';

const impText = (a: Arrival): string => (a.operation === 'd' ? 'DELETE' : a.importe === null ? '—' : fmtInt(a.importe));
const DELIVERY: Readonly<Record<Arrival['delivery'], string>> = { original: 'original', duplicate: 'entrega duplicada', redelivery: 'reentrega' };

function Sequence({ title, offsets, testId }: { title: string; offsets: readonly number[]; testId: string }) {
  return (
    <div className="cdc-seq-row">
      <b>{title}</b>
      <ol className="cdc-seq" data-testid={testId} aria-label={title}>
        {offsets.length === 0 ? <li className="muted">sin llegadas</li> : offsets.map((o, i) => <li key={`${i}-${o}`} className="mono">{o}</li>)}
      </ol>
    </div>
  );
}

function Decisions({ t, ord, hidden }: { t: TargetView; ord: Ordering; hidden: ReadonlySet<string> }) {
  const rows = changeArrivals(ord);
  const counts = { apply: rows.filter((a) => a.decision === 'apply').length, dropped: rows.filter((a) => a.decision === 'stale' || a.decision === 'duplicate').length };
  return (
    <article className="cdc-col" data-testid={`order-decisions-${t.id}`} aria-label={`Decisiones: ${t.label}`}>
      <h3>{t.label}</h3>
      <p className="muted cdc-col-sub">{`operación ${t.position} de ${t.run.operations.length} de esta estrategia`}</p>
      {hidden.has('order:decisions') ? <p className="muted">Decisiones ocultas en evaluación.</p> : rows.length === 0 ? <p className="muted">Todavía no llegan eventos de cambio (las lecturas del snapshot no compiten por versión).</p> : (
        <div className="cdc-recon-scroll" tabIndex={0} role="region" aria-label={`Decisiones de ${t.label} (desplazable)`}>
          <table className="cdc-table">
            <caption className="sr-only">{`Decisión del consumidor por llegada: ${t.label}`}</caption>
            <thead><tr><th scope="col" className="num">Llegada</th><th scope="col">Evento</th><th scope="col">Versión</th><th scope="col">Decisión</th></tr></thead>
            <tbody>
              {rows.map((a) => {
                const d = DECISION_TEXT[a.decision];
                return (
                  <tr key={`${a.n}-${a.offset}`} data-decision={a.decision} data-offset={a.offset}>
                    <td className="num mono">{a.n}</td>
                    <th scope="row" className="mono">{a.key} · #{a.offset}</th>
                    <td className="mono">{verText(a.version)}</td>
                    <td><Pill glyph={d.glyph} text={d.text} tone={a.decision === 'apply' ? 'ok' : a.decision === 'waiting' ? 'info' : 'warn'} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="cdc-col-verdict" data-testid={`order-decisions-${t.id}-count`}>
        {hidden.has('order:decisions') ? '' : <>{counts.apply} aplicada(s) · {counts.dropped} descartada(s) · destino: {t.count} fila(s)</>}
      </p>
    </article>
  );
}

/** Ordenamiento: llegada frente a orden lógico por clave, versión [commitLsn, seq] y decisión del consumidor por evento. */
export function OrderView({ view, hidden, locked }: StageViewProps) {
  const ords = useMemo(() => view.targets.map((t) => orderingAt(t.run, t.position)), [view]);
  const primaryIdx = Math.max(0, view.targets.findIndex((t) => t.primary));
  const ord = ords[primaryIdx];
  const conflicting = ord.tracks.filter((k) => k.arrivals.some((a) => a.operation !== 'r'));
  const quiet = ord.tracks.length - conflicting.length;
  const tied = ord.arrivals.filter((a) => a.tied);
  return (
    <>
      <p className="cdc-compare-head" data-testid="order-head">
        <b>El tiempo de llegada no es el orden de los cambios.</b> {atText(view.clock, view.facts.cutAt)}. {locked ? variantTag(view.chapter, view.variant.id) : view.variant.label}.
        Un evento puede llegar después de otro más reciente de la misma clave; aplicar por llegada solo acierta cuando la llegada respeta el orden. La versión
        [commitLsn, seq] (posición del COMMIT y orden dentro de la transacción) sí lo permite, incluso con marcas de tiempo iguales.
      </p>
      <details className="cdc-scope" data-testid="order-scope">
        <summary>Orden por clave, por partición y global: qué garantiza este simulador</summary>
        <ul>
          <li><b>Por clave</b>: lo garantiza solo la política de aplicación versionada, comparando versiones; el transporte no lo garantiza.</li>
          <li><b>Por partición</b>: en un sistema con varias particiones el orden se garantiza, como mucho, dentro de cada una. El modelo tiene una sola partición y no simula varias.</li>
          <li><b>Global</b>: un orden total entre claves distintas no se garantiza ni se necesita para el estado final de esta tabla única; solo importaría con restricciones entre filas, que no se modelan.</li>
        </ul>
      </details>
      <section className="cdc-order" aria-label="Llegada y orden lógico" data-testid="order">
        <Sequence title="Orden de llegada (offsets)" offsets={ord.arrivalOffsets} testId="order-arrival" />
        {hidden.has('order:logical') ? <p className="muted">Orden lógico oculto en evaluación.</p> : <Sequence title="Orden lógico (por versión)" offsets={ord.logicalOffsets} testId="order-logical" />}
        {hidden.has('order:logical') ? null : <p className="muted" data-testid="order-flags">{ord.late} llegada(s) posterior(es) a una versión mayor de su clave · {ord.repeated} repetida(s) · {tied.length} con la misma marca updated_at que otra transacción.</p>}
        <div className="cdc-recon-scroll" tabIndex={0} role="region" aria-label="Llegadas por clave (desplazable)">
          <table className="cdc-table cdc-order-table">
            <caption className="sr-only">Llegadas por clave con versión, marca updated_at e importe; resultado según el criterio de aplicación</caption>
            <thead>
              <tr>
                <th scope="col">Clave</th><th scope="col">Llegadas (orden de llegada)</th>
                {hidden.has('order:result') ? null : <><th scope="col" className="num">Si se aplicara por llegada</th><th scope="col" className="num">Si se aplicara por versión</th>{view.targets.map((t) => <th scope="col" className="num" key={t.id}>{`Destino: ${t.label}`}</th>)}</>}
              </tr>
            </thead>
            <tbody>
              {conflicting.length === 0 && <tr><td colSpan={hidden.has('order:result') ? 2 : 4 + view.targets.length} className="muted">Todavía no llegan eventos de cambio.</td></tr>}
              {conflicting.map((k) => (
                <tr key={k.key} data-key={k.key} data-diverges={hidden.has('order:result') ? undefined : k.diverges}>
                  <th scope="row" className="mono">{k.key}</th>
                  <td>
                    <ol className="cdc-seq cdc-arrivals">
                      {k.arrivals.map((a) => (
                        <li key={`${a.n}`} className="mono" data-late={hidden.has('order:logical') ? undefined : a.late} data-offset={a.offset}>
                          #{a.offset} {verText(a.version)} {impText(a)}
                          {a.updatedAt !== null && <span className="muted"> · updated_at {fmtInt(a.updatedAt)}{a.tied && !hidden.has('order:logical') ? ' (igual a otra transacción)' : ''}</span>}
                          {a.delivery !== 'original' && <span className="muted"> · {DELIVERY[a.delivery]}</span>}
                          {a.late && !hidden.has('order:logical') ? <span> <Pill glyph="↯" text="llegó después de una versión mayor" tone="warn" /></span> : null}
                        </li>
                      ))}
                    </ol>
                  </td>
                  {hidden.has('order:result') ? null : (
                    <>
                      <td className="num mono" data-testid={`order-${k.key}-by-arrival`}>{valueText(k.byArrival)}</td>
                      <td className="num mono" data-testid={`order-${k.key}-by-version`}>{valueText(k.byVersion)}{k.diverges ? <span> <Pill glyph="≠" text="la llegada difiere de la versión" tone="bad" /></span> : null}</td>
                      {view.targets.map((t) => <td className="num mono" key={t.id} data-testid={`order-${k.key}-${t.id}`}>{targetValue(t, k.key)}</td>)}
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {quiet > 0 && <p className="muted">{quiet} clave(s) sin eventos de cambio todavía (solo lecturas del snapshot).</p>}
      </section>
      <div className="cdc-compare" data-testid="order-targets">
        {view.targets.map((t, i) => <Decisions key={t.id} t={t} ord={ords[i]} hidden={hidden} />)}
      </div>
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </>
  );
}

export const orderView: StageViewDef = { id: 'order', label: 'Ordenamiento', hint: 'Llegada frente a orden lógico por clave, versión y decisión del consumidor por evento', Component: OrderView };
