import type { ReactNode } from 'react';
import { listingOf, LISTINGS } from '../domain/code';
import { ACTOR_LABEL, fmtInt } from '../content/format';
import { maskedChangeValue } from '../content/mask';
import { isMasked, maskedEffect, maskedLabel, maskedNote, maskedWhy } from '../content/narrative';
import { preferredListings, type Chapter } from '../content/chapters';
import type { CdcView } from '../state/view';

function Field({ k, label, children, wide }: { k: string; label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`n-f ${wide ? 'wide' : ''}`} data-k={k}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

const MASKED = <span className="muted">oculto en evaluación</span>;

/**
 * Narrativa de la operación activa (qué ocurrió, por qué, antes → después, qué sigue), derivada de `Run.operations[k]`. Los campos que
 * son conclusión se ocultan bajo el candado según `hidden` (véase `content/questions.ts`).
 */
export function NarrativeCard({ view, chapter, hidden, locked }: { view: CdcView; chapter: Chapter; hidden: ReadonlySet<string>; locked: boolean }) {
  const op = view.op;
  if (!op) {
    return (
      <section className="cdc-narr idle" aria-label="Narrativa de la operación" data-testid="narrative-idle">
        <p><b>Capítulo {chapter.id} · {chapter.title}.</b> {locked ? 'Pulse Siguiente o Espacio para aplicar la primera operación.' : chapter.guide}</p>
        <p className="muted">Sin operaciones aplicadas: pulse «Siguiente operación» o Espacio para avanzar un paso.</p>
      </section>
    );
  }
  const why = maskedWhy(op, hidden);
  const note = maskedNote(op, hidden);
  const codeHidden = hidden.has('code:active') || isMasked(op, hidden);
  const kind = listingOf(op.codeRef, preferredListings(chapter, view.variant));
  const codeText = codeHidden ? null : kind ? `${LISTINGS[kind].label} · ${op.codeRef}` : null;
  const change = view.changes.slice(0, 3);
  return (
    <section className="cdc-narr" aria-label="Narrativa de la operación" data-testid="narrative" data-actor={op.actor} data-op={isMasked(op, hidden) ? undefined : `${op.actor}.${op.kind}`}>
      <header>
        <span className="cdc-op-tag">{view.position}/{view.total}</span>
        <h2>{maskedLabel(op, hidden)}</h2>
        <span className="cdc-op-actor">{ACTOR_LABEL[op.actor] ?? op.actor}</span>
        <span className="cdc-op-time">{fmtInt(op.at)} ms</span>
      </header>
      <dl className="n-grid">
        <Field k="what" label="Qué ocurrió">{hidden.has('narrative:what') ? MASKED : maskedEffect(op, hidden)}</Field>
        <Field k="why" label="Por qué">{why ? <>{why}{note ? <span className="muted"> {note}</span> : null}</> : MASKED}</Field>
        <Field k="change" label="Antes → después">
          {hidden.has('narrative:change') ? MASKED
            : change.length ? (
              <ul className="n-changes" data-testid="narrative-changes">
                {change.map((c, i) => <li key={`${i}-${c.label}`}><b>{c.label}</b> {c.before} → {maskedChangeValue(c.after, hidden)}</li>)}
                {view.changes.length > change.length && <li className="muted">{`+${view.changes.length - change.length} más (véase la pestaña Explicación)`}</li>}
              </ul>
            ) : <span className="muted">no cambia valores</span>}
        </Field>
        <Field k="next" label="Qué sigue">{hidden.has('narrative:next') ? MASKED : view.next ? maskedEffect(view.next, hidden) : 'Fin de la ejecución.'}</Field>
        <Field k="code" label="Código asociado" wide>{codeText ?? <span className="muted">{codeHidden ? 'oculto en evaluación' : 'sin línea propia'}</span>}</Field>
      </dl>
    </section>
  );
}
