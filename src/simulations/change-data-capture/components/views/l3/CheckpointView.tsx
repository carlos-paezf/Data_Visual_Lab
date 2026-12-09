import { useMemo } from 'react';
import { fmtInt } from '../../../content/format';
import { checkpointAt, OFFSET_STATE_TEXT, type CheckpointFacts } from '../../../domain/l3-checkpoint';
import { variantTag, type TargetView } from '../../../state/view';
import { NarrativeCard } from '../../NarrativeCard';
import type { StageViewDef, StageViewProps } from '../types';
import { atText, Pill } from './common';

const num = (n: number | null): string => (n === null ? '—' : fmtInt(n));

function Column({ t, f, hidden }: { t: TargetView; f: CheckpointFacts; hidden: ReadonlySet<string> }) {
  const concealed = hidden.has('ckpt:effect');
  return (
    <article className="cdc-col cdc-ckpt" data-testid={`ckpt-${t.id}`} aria-label={`Checkpoints: ${t.label}`}>
      <h3>{t.label}</h3>
      <p className="muted cdc-col-sub">{`operación ${t.position} de ${t.run.operations.length} de esta estrategia`}{f.policy ? ` · ${f.policy}` : ''}</p>
      <dl className="cdc-ckpt-facts" data-testid={`ckpt-${t.id}-facts`}>
        <div><dt>Posición leída (log)</dt><dd className="mono" data-testid={`ckpt-${t.id}-read`}>{num(f.readLsn)}</dd></div>
        <div><dt>Aplicada en el destino (commitLsn)</dt><dd className="mono" data-testid={`ckpt-${t.id}-applied`}>{num(f.appliedCommitLsn)}</dd></div>
        <div><dt>Confirmada (confirmedCommitLsn)</dt><dd className="mono" data-testid={`ckpt-${t.id}-confirmed`}>{num(f.confirmedCommitLsn)}</dd></div>
        <div><dt>restartLsn (desde dónde releería el conector)</dt><dd className="mono" data-testid={`ckpt-${t.id}-restart`}>{num(f.restartLsn)}</dd></div>
        <div><dt>Offset del consumidor (checkpoint)</dt><dd className="mono" data-testid={`ckpt-${t.id}-offset`}>{num(f.consumerOffset)}</dd></div>
        <div><dt>Mayor offset con efecto en el destino</dt><dd className="mono" data-testid={`ckpt-${t.id}-applied-offset`}>{concealed ? 'oculto en evaluación' : num(f.appliedOffset)}</dd></div>
      </dl>
      <div className="cdc-recon-scroll" tabIndex={0} role="region" aria-label={`Offsets de ${t.label} (desplazable)`}>
        <table className="cdc-table">
          <caption className="sr-only">{`Offsets emitidos y su efecto en el destino: ${t.label}`}</caption>
          <thead><tr><th scope="col" className="num">Offset</th><th scope="col">Clave</th><th scope="col">Checkpoint</th><th scope="col">Efecto en el destino</th></tr></thead>
          <tbody>
            {f.cells.length === 0 && <tr><td colSpan={4} className="muted">Todavía no hay offsets emitidos.</td></tr>}
            {f.cells.map((c) => {
              const s = OFFSET_STATE_TEXT[c.state];
              const edge = f.consumerOffset === c.offset;
              return (
                <tr key={c.offset} data-offset={c.offset} data-state={concealed ? undefined : c.state} data-edge={edge || undefined}>
                  <td className="num mono">{c.offset}</td>
                  <th scope="row" className="mono">{c.key}{c.txId ? ` · ${c.txId}` : ''}</th>
                  <td>{c.credited ? <Pill glyph={edge ? '◆' : '✓'} text={edge ? 'checkpoint aquí' : 'acreditado'} tone="info" /> : <span className="muted">sin acreditar</span>}</td>
                  <td>{concealed ? <span className="muted">oculto en evaluación</span> : <><Pill glyph={s.glyph} text={s.text} tone={c.state === 'effect' ? 'ok' : c.state === 'no-effect' ? 'bad' : 'info'} />{c.applications > 1 ? <span className="mono"> ×{c.applications}</span> : null}</>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="cdc-col-verdict" data-testid={`ckpt-${t.id}-evidence`} data-kind={concealed ? 'hidden' : f.creditedWithoutEffect.length > 0 ? 'diff' : 'ok'}>
        {concealed ? 'Evidencia oculta en evaluación'
          : f.creditedWithoutEffect.length > 0
            ? <><span aria-hidden="true">⚠</span> Checkpoint prematuro: el offset {f.creditedWithoutEffect.map((c) => c.offset).join(', ')} está acreditado y no tiene efecto en el destino.</>
            : <><span aria-hidden="true">✓</span> Todo offset acreditado tiene efecto o fue descartado a propósito.</>}
      </p>
      <dl className="cdc-col-foot">
        <div><dt>Aplicaciones del mismo cambio</dt><dd data-testid={`ckpt-${t.id}-applications`}>{concealed ? 'oculto' : fmtInt(f.applications)}</dd></div>
        <div><dt>De ellas, repetidas</dt><dd data-testid={`ckpt-${t.id}-repeated`}>{concealed ? 'oculto' : fmtInt(f.repeatedEffects)}</dd></div>
        <div><dt>Fallos del consumidor</dt><dd data-testid={`ckpt-${t.id}-crashes`}>{fmtInt(f.crashes)}</dd></div>
      </dl>
    </article>
  );
}

/** Checkpoint Explorer: posición leída, aplicada y confirmada; restartLsn, confirmedCommitLsn y offset del consumidor; evidencia del checkpoint prematuro. */
export function CheckpointView({ view, hidden, locked }: StageViewProps) {
  const facts = useMemo(() => view.targets.map((t) => checkpointAt(t.run, t.position)), [view]);
  return (
    <>
      <p className="cdc-compare-head" data-testid="ckpt-head">
        <b>Un offset confirmado no basta para garantizar un efecto único.</b> {atText(view.clock, view.facts.cutAt)}. {locked ? variantTag(view.chapter, view.variant.id) : view.variant.label}.
        El checkpoint del conector (restartLsn, confirmedCommitLsn) y el del consumidor (offset) dicen hasta dónde no hay que repetir nada; si se persisten antes que el efecto, o si el efecto se
        aplica dos veces, el número no corrige el destino. Son dos mecanismos distintos de repetición: la reentrega de la cola y el reinicio del conector.
      </p>
      <div className="cdc-compare" data-testid="ckpt">
        {view.targets.map((t, i) => <Column key={t.id} t={t} f={facts[i]} hidden={hidden} />)}
      </div>
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </>
  );
}

export const checkpointView: StageViewDef = { id: 'checkpoint', label: 'Checkpoint Explorer', hint: 'Posición leída, aplicada y confirmada; restartLsn, confirmedCommitLsn y offset del consumidor', Component: CheckpointView };
