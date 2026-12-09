import { createContext, useContext, useEffect, useLayoutEffect, useRef, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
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
 * Hueco fuera del área desplazable del escenario donde se dibuja la narrativa (R3-03, R3-12 a R3-14): ocupa su propio espacio en el flujo
 * y la vista se encoge o se desplaza en lugar de quedar cubierta. Sin hueco (pruebas de marcado estático) la tarjeta se dibuja en línea.
 */
export const NarrativeSlotContext = createContext<HTMLElement | null>(null);

/**
 * Narrativa de la operación activa (qué ocurrió, por qué, antes → después, qué sigue), derivada de `Run.operations[k]`. Los campos que
 * son conclusión se ocultan bajo el candado según `hidden` (véase `content/questions.ts`).
 */
export function NarrativeCard(props: { view: CdcView; chapter: Chapter; hidden: ReadonlySet<string>; locked: boolean }) {
  const slot = useContext(NarrativeSlotContext);
  const ref = useRef<HTMLElement>(null);
  // La tarjeta tiene altura máxima y desplazamiento propio: solo es enfocable (teclado) cuando de verdad desborda.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.scrollHeight > el.clientHeight + 1) el.tabIndex = 0; else el.removeAttribute('tabindex');
  });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const check = () => { if (el.scrollHeight > el.clientHeight + 1) el.tabIndex = 0; else el.removeAttribute('tabindex'); };
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [slot]);
  const card = <NarrativeBody {...props} innerRef={ref} />;
  return slot ? createPortal(card, slot) : card;
}

function NarrativeBody({ view, chapter, hidden, locked, innerRef }: { view: CdcView; chapter: Chapter; hidden: ReadonlySet<string>; locked: boolean; innerRef: Ref<HTMLElement> }) {
  const op = view.op;
  if (!op) {
    return (
      <section ref={innerRef} className="cdc-narr idle" aria-label="Narrativa de la operación" data-testid="narrative-idle">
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
    <section ref={innerRef} className="cdc-narr" aria-label="Narrativa de la operación" data-testid="narrative" data-actor={op.actor} data-op={isMasked(op, hidden) ? undefined : `${op.actor}.${op.kind}`}>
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
