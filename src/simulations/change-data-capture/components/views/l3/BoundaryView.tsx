import { useMemo } from 'react';
import { fmtInt } from '../../../content/format';
import { boundaryAt, EVENT_STATE_TEXT, type Boundary } from '../../../domain/l3-boundary';
import { variantTag, type TargetView } from '../../../state/view';
import { NarrativeCard } from '../../NarrativeCard';
import type { StageViewDef, StageViewProps } from '../types';
import { atText, Pill, valueText } from './common';

const OP_TEXT: Readonly<Record<string, string>> = { c: 'INSERT', u: 'UPDATE', d: 'DELETE', r: 'lectura' };

function Column({ t, b, hidden }: { t: TargetView; b: Boundary; hidden: ReadonlySet<string> }) {
  const multi = b.txs.filter((x) => x.size > 1);
  const concealed = hidden.has('boundary:consistency');
  const flagged = b.partial.length > 0;
  return (
    <article className="cdc-col cdc-boundary" data-testid={`boundary-${t.id}`} aria-label={`Límite transaccional: ${t.label}`}>
      <h3>{t.label}</h3>
      <p className="muted cdc-col-sub">{`operación ${t.position} de ${t.run.operations.length} de esta estrategia`}{b.checkpointInCommit ? ' · checkpoint en el mismo commit del destino' : ''}</p>
      <p className="cdc-col-verdict" data-testid={`boundary-${t.id}-state`} data-kind={concealed ? 'hidden' : flagged ? 'diff' : 'ok'}>
        {concealed ? 'Consistencia del destino oculta en evaluación'
          : flagged
            ? <><span aria-hidden="true">⚠</span> Destino temporalmente inconsistente: {b.partial.map((x) => `${x.txId} con ${x.applied} de ${x.size} operaciones`).join('; ')}.</>
            : <><span aria-hidden="true">✓</span> Cada transacción visible en el destino está completa o ausente.</>}
      </p>
      {multi.map((x) => (
        <section key={x.txId} aria-label={`Operaciones de ${x.txId}`} data-testid={`boundary-${t.id}-tx-${x.txId}`} data-status={concealed ? undefined : x.status}>
          <h4 className="mono">{x.txId} · {x.size} operaciones en el origen</h4>
          <table className="cdc-table">
            <caption className="sr-only">{`Operaciones de ${x.txId} y su estado en el destino: ${t.label}`}</caption>
            <thead><tr><th scope="col" className="num">Sentencia</th><th scope="col">Operación</th><th scope="col">Estado en el destino</th><th scope="col" className="num">Destino ahora</th></tr></thead>
            <tbody>
              {x.events.map((e) => (
                <tr key={e.offset} data-state={e.state} data-key={e.key}>
                  <td className="num mono">{e.seq}</td>
                  <th scope="row" className="mono">{OP_TEXT[e.operation]} {e.key}{e.importe !== null ? ` · ${fmtInt(e.importe)}` : ''} · #{e.offset}</th>
                  <td><Pill glyph={e.state === 'applied' ? '✓' : e.state === 'interrupted' ? '↯' : '…'} text={EVENT_STATE_TEXT[e.state]} tone={e.state === 'applied' ? 'ok' : e.state === 'interrupted' ? 'bad' : 'info'} /></td>
                  <td className="num mono" data-testid={`boundary-${t.id}-${e.key}`}>{t.state.target.rows[e.key]?.length ? valueText(Number(t.state.target.rows[e.key][t.state.target.rows[e.key].length - 1].importe)) : 'ausente'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      <h4>Commits del destino</h4>
      <div className="cdc-recon-scroll" tabIndex={0} role="region" aria-label={`Commits de ${t.label} (desplazable)`}>
        <table className="cdc-table">
          <caption className="sr-only">{`Commits del destino con los eventos que contienen: ${t.label}`}</caption>
          <thead><tr><th scope="col" className="num">Commit</th><th scope="col">Eventos (offset · clave)</th><th scope="col">Transacciones de origen</th>{concealed ? null : <th scope="col">Tras este commit</th>}</tr></thead>
          <tbody>
            {b.commits.length === 0 && <tr><td colSpan={concealed ? 3 : 4} className="muted">Todavía no hay commits en el destino.</td></tr>}
            {b.commits.map((c, i) => (
              <tr key={c.opIndex} data-commit={i + 1}>
                <td className="num mono">{i + 1}</td>
                <td className="mono">{c.offsets.map((o, j) => `#${o} ${c.keys[j] ?? ''}`).join(', ')}</td>
                <td className="mono">{c.txIds.length ? c.txIds.join(', ') : 'snapshot'}</td>
                {concealed ? null : <td>{c.partial.length > 0 ? <Pill glyph="⚠" text={`parcial: ${c.partial.map((x) => `${x.txId} ${x.applied}/${x.size}`).join(', ')}`} tone="bad" /> : <Pill glyph="✓" text="transacciones completas" tone="ok" />}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="cdc-col-foot">
        <div><dt>Commits del destino</dt><dd data-testid={`boundary-${t.id}-commits`}>{fmtInt(b.eventCommits)}</dd></div>
        <div><dt>Filas · suma (COP)</dt><dd className="mono">{fmtInt(t.count)} · {fmtInt(t.sum)}</dd></div>
      </dl>
    </article>
  );
}

/** Transaction Boundary Viewer: operaciones de una misma transacción, commits del destino y estados intermedios marcados como temporalmente inconsistentes. */
export function BoundaryView({ view, hidden, locked }: StageViewProps) {
  const bounds = useMemo(() => view.targets.map((t) => boundaryAt(t.run, t.position)), [view]);
  return (
    <>
      <p className="cdc-compare-head" data-testid="boundary-head">
        <b>Un commit del destino es la unidad que ven los lectores.</b> {atText(view.clock, view.facts.cutAt)}. {locked ? variantTag(view.chapter, view.variant.id) : view.variant.label}.
        Si las operaciones de una transacción de origen llegan al destino en commits distintos, entre ambos el destino muestra un estado que el origen nunca tuvo. Esa condición es temporal: se
        corrige al aplicar el resto, pero mientras dura, una consulta puede leerla.
      </p>
      <div className="cdc-compare" data-testid="boundary">
        {view.targets.map((t, i) => <Column key={t.id} t={t} b={bounds[i]} hidden={hidden} />)}
      </div>
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </>
  );
}

export const boundaryView: StageViewDef = { id: 'boundary', label: 'Transaction Boundary Viewer', hint: 'Operaciones de una misma transacción de origen y commits del destino', Component: BoundaryView };
