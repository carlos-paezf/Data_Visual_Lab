import { createContext, useContext, useEffect, useLayoutEffect, useRef, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { MASKED_TEXT, presentStep } from '../content/present';
import type { WllView } from '../state/view';
import { Field } from './bits';

/**
 * Hueco fuera del área desplazable del escenario donde se dibuja la narrativa: ocupa su propio espacio en el flujo y la vista
 * se encoge o se desplaza en lugar de quedar cubierta. Sin hueco (pruebas de marcado estático) la tarjeta se dibuja en línea.
 */
export const NarrativeSlotContext = createContext<HTMLElement | null>(null);

const MASKED = <span className="muted">{MASKED_TEXT}</span>;

/** Narrativa del paso activo: entrada, ubicación, componente, operación, metadatos, resultado, métrica, explicación y limitación (K3). */
export function NarrativeCard(props: { view: WllView; hidden: ReadonlySet<string>; locked: boolean }) {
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

function NarrativeBody({ view, hidden, locked, innerRef }: { view: WllView; hidden: ReadonlySet<string>; locked: boolean; innerRef: Ref<HTMLElement> }) {
  const step = view.focus.step;
  if (!step) {
    return (
      <section ref={innerRef} className="wll-narr idle" aria-label="Narrativa del paso" data-testid="narrative-idle">
        <p><b>Capítulo {view.chapter.id} · {view.chapter.title}.</b> {locked ? 'Pulse Siguiente o Espacio para aplicar el primer paso.' : view.chapter.guide}</p>
        <p className="muted">Sin pasos aplicados: pulse «Siguiente paso» o Espacio para avanzar uno.</p>
      </section>
    );
  }
  const p = presentStep(step, hidden);
  return (
    <section ref={innerRef} className="wll-narr" aria-label="Narrativa del paso" data-testid="narrative" data-kind={step.kind}>
      <header>
        <span className="wll-op-tag">{view.position}/{view.total}</span>
        <h2>{p.label}</h2>
        <span className="wll-op-actor">{p.component}</span>
      </header>
      <dl className="n-grid">
        <Field k="input" label="Entrada">{p.input ?? MASKED}</Field>
        <Field k="where" label="Ubicación y componente">{p.location} · {p.component}</Field>
        <Field k="operation" label="Operación">{p.operation}</Field>
        <Field k="metadata" label="Metadatos usados">{p.metadataUsed}</Field>
        <Field k="result" label="Resultado" wide>{p.result ?? MASKED}</Field>
        <Field k="metric" label="Métrica" wide>{p.metrics ?? MASKED}</Field>
        <Field k="explanation" label="Explicación" wide>{p.explanation ?? MASKED}</Field>
        <Field k="limitation" label="Limitación" wide>{p.limitation ?? MASKED}</Field>
      </dl>
    </section>
  );
}
