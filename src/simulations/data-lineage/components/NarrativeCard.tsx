import { createContext, useContext, useEffect, useLayoutEffect, useRef, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { MASKED_TEXT, presentStep } from '../content/present';
import type { DlView } from '../state/view';
import { Field } from './bits';

/** Hueco fuera del área desplazable del escenario donde se dibuja la narrativa. Sin hueco (marcado estático) se dibuja en línea. */
export const NarrativeSlotContext = createContext<HTMLElement | null>(null);

const MASKED = <span className="muted">{MASKED_TEXT}</span>;

/** Narrativa del paso activo: qué ejecutó el motor, qué aristas añadió y por qué. */
export function NarrativeCard(props: { view: DlView; hidden: ReadonlySet<string>; locked: boolean }) {
  const slot = useContext(NarrativeSlotContext);
  const ref = useRef<HTMLElement>(null);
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

function NarrativeBody({ view, hidden, locked, innerRef }: { view: DlView; hidden: ReadonlySet<string>; locked: boolean; innerRef: Ref<HTMLElement> }) {
  if (!view.step) {
    return (
      <section ref={innerRef} className="dl-narr idle" aria-label="Narrativa del paso" data-testid="narrative-idle">
        <p><b>Capítulo {view.chapter.id} · {view.chapter.title}.</b> {locked ? 'Pulse Siguiente o Espacio para aplicar el primer paso.' : view.chapter.guide}</p>
        <p className="muted">Sin pasos aplicados: pulse «Siguiente paso» o Espacio para avanzar uno.</p>
      </section>
    );
  }
  const p = presentStep(view, hidden);
  return (
    <section ref={innerRef} className="dl-narr" aria-label="Narrativa del paso" data-testid="narrative" data-kind={view.step.kind}>
      <header>
        <span className="dl-op-tag">{view.position}/{view.total}</span>
        <h2>{p.label}</h2>
        <span className="dl-op-actor">{p.component ?? MASKED}</span>
      </header>
      <dl className="n-grid">
        <Field k="result" label="Detalle" wide>{p.what ?? MASKED}</Field>
        <Field k="changed" label="Linaje" wide>{p.changed ?? MASKED}</Field>
        <Field k="explanation" label="Por qué" wide>{p.why ?? MASKED}</Field>
        <Field k="next" label="Siguiente">{p.next}</Field>
      </dl>
    </section>
  );
}
