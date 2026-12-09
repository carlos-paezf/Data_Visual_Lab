import { useMemo } from 'react';
import { fmtInt } from '../../../content/format';
import { maskedEffect } from '../../../content/narrative';
import { PHASE_TEXT, recoveryAt, type Phase } from '../../../domain/l3-checkpoint';
import { variantTag } from '../../../state/view';
import { NarrativeCard } from '../../NarrativeCard';
import type { StageViewDef, StageViewProps } from '../types';
import { atText, Pill } from './common';

const TONE: Readonly<Record<Phase, 'ok' | 'warn' | 'bad' | 'info'>> = {
  failure: 'bad', retry: 'warn', redelivery: 'warn', restart: 'warn', recapture: 'warn', duplicate: 'warn', reorder: 'warn', arrival: 'info', recovery: 'ok', discard: 'ok', confirmation: 'ok',
};
/** Pasos que describen cómo terminó la recuperación (efecto, descarte y confirmación): conclusión bajo el candado. */
const OUTCOME_PHASES: ReadonlySet<Phase> = new Set(['recovery', 'discard', 'confirmation']);

/** Recovery Timeline: fallo, reintento, reentrega, recuperación y confirmación, por estrategia, solo con lo ocurrido hasta la operación actual. */
export function RecoveryView({ view, hidden, locked }: StageViewProps) {
  const timelines = useMemo(() => view.targets.map((t) => recoveryAt(t.run, t.position)), [view]);
  // El desenlace de la recuperación (aplicado, descartado, confirmado) es conclusión si el capítulo lo oculta o si oculta las decisiones del consumidor.
  const outcomeHidden = hidden.has('recovery:outcome') || hidden.has('order:decisions');
  return (
    <>
      <p className="cdc-compare-head" data-testid="recovery-head">
        <b>Qué ocurre entre el fallo y la confirmación.</b> {atText(view.clock, view.facts.cutAt)}. {locked ? variantTag(view.chapter, view.variant.id) : view.variant.label}.
        La entrega es al menos una vez: tras un fallo o un reinicio la cola puede reentregar eventos ya aplicados. Que el efecto sea único depende de cómo se aplica y de cuándo se confirma, no de que haya reentrega.
      </p>
      <div className="cdc-compare" data-testid="recovery">
        {view.targets.map((t, i) => {
          const items = timelines[i];
          const shown = outcomeHidden ? items.filter((x) => !OUTCOME_PHASES.has(x.phase)) : items;
          return (
            <article className="cdc-col" key={t.id} data-testid={`recovery-${t.id}`} aria-label={`Línea de tiempo: ${t.label}`}>
              <h3>{t.label}</h3>
              <p className="muted cdc-col-sub">{`operación ${t.position} de ${t.run.operations.length} de esta estrategia`}</p>
              {shown.length === 0 ? <p className="muted" data-testid={`recovery-${t.id}-empty`}>Sin fallos, reinicios ni entregas fuera de lo normal hasta esta operación.</p> : (
                <ol className="cdc-timeline" data-testid={`recovery-${t.id}-steps`}>
                  {shown.map((x) => {
                    const p = PHASE_TEXT[x.phase];
                    return (
                      <li key={x.opIndex} data-phase={x.phase} data-op={x.opIndex}>
                        <span className="cdc-tl-time mono">{fmtInt(x.at)} ms</span>
                        <Pill glyph={p.glyph} text={p.text} tone={TONE[x.phase]} />
                        <span className="cdc-tl-text">{maskedEffect(t.run.operations[x.opIndex - 1], hidden)}</span>
                      </li>
                    );
                  })}
                </ol>
              )}
              {outcomeHidden && items.some((x) => OUTCOME_PHASES.has(x.phase)) && <p className="muted">Recuperación y confirmación ocultas en evaluación.</p>}
            </article>
          );
        })}
      </div>
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </>
  );
}

export const recoveryView: StageViewDef = { id: 'recovery', label: 'Recovery Timeline', hint: 'Fallo, reintento, reentrega, recuperación y confirmación, con lo ocurrido hasta la operación actual', Component: RecoveryView };
