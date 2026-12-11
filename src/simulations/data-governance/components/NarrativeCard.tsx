import { createContext, useContext, useEffect, useLayoutEffect, useRef, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { MASKED_TEXT, presentPhase } from '../content/present';
import type { DgView } from '../state/view';
import { useDg } from '../state/store';
import { Field } from './bits';
import { resolveStage } from './Stage';
import { isPhaseStage } from '../state/view';

/** Hueco fuera del área desplazable del escenario donde se dibuja la narrativa. Sin hueco (marcado estático) se dibuja en línea. */
export const NarrativeSlotContext = createContext<HTMLElement | null>(null);

const MASKED = <span className="muted">{MASKED_TEXT}</span>;

/** Narrativa de la fase activa: qué hizo el motor, por qué y qué sigue. */
export function NarrativeCard(props: { view: DgView; hidden: ReadonlySet<string>; locked: boolean }) {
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

function NarrativeBody({ view, hidden, locked, innerRef }: { view: DgView; hidden: ReadonlySet<string>; locked: boolean; innerRef: Ref<HTMLElement> }) {
  const p = presentPhase(view.model, view.position, hidden);
  const stage = resolveStage(view.chapter.stages, useDg((s) => s.stage));
  if (!p) {
    return (
      <section ref={innerRef} className="dg-narr idle" aria-label="Narrativa de la fase" data-testid="narrative-idle">
        <p><b>Capítulo {view.chapter.id} · {view.chapter.title}.</b> {locked ? 'Pulse Siguiente o Espacio para aplicar la primera fase.' : view.chapter.guide}</p>
        {isPhaseStage(stage)
          ? <p className="muted">Sin fases aplicadas: pulse «Siguiente fase» o Espacio para avanzar una.</p>
          : <p className="muted">La vista ya muestra el estado en el instante de la variante. Las fases del motor no se han aplicado: pulse «Siguiente fase» o Espacio para avanzar una.</p>}
      </section>
    );
  }
  return (
    <section ref={innerRef} className="dg-narr" aria-label="Narrativa de la fase" data-testid="narrative" data-phase={p.id}>
      <header>
        <span className="dg-op-tag">{p.index}/{view.total}</span>
        <h2>{p.label}</h2>
        <span className="dg-op-actor">{p.actor}</span>
      </header>
      <dl className="n-grid">
        <Field k="result" label="Qué ocurre" wide>{p.what ?? MASKED}</Field>
        <Field k="explanation" label="Por qué" wide>{p.why ?? MASKED}</Field>
        <Field k="next" label="Siguiente">{p.next}</Field>
      </dl>
    </section>
  );
}
