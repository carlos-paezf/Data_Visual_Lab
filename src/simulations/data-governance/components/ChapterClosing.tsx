import { useEffect, useRef } from 'react';
import { useLab } from '../state/labStore';
import type { DgView } from '../state/view';

/** El capítulo de laboratorio es el que ofrece la vista `lab`: su conclusión nombra el resultado del caso (A.18, R4-M2). */
export const isLabChapter = (view: Pick<DgView, 'chapter'>): boolean => view.chapter.stages.includes('lab');

/**
 * Prerrequisito al inicio; conclusión (derivada del motor) y limitaciones al final. Bajo el candado se ocultan.
 * En el capítulo de laboratorio la conclusión espera a que el caso activo se haya contrastado: antes revelaría el resultado de un caso «Pendiente».
 */
export function ChapterClosing({ view, hidden, locked, presentation = false, instant = false }: { view: DgView; hidden: ReadonlySet<string>; locked: boolean; presentation?: boolean; instant?: boolean }) {
  const c = view.chapter;
  const ref = useRef<HTMLElement>(null);
  const contrasted = useLab((s) => s.contrasted[view.model.requestId] === true);
  const atStart = view.position === 0;
  const atEnd = view.total > 0 && view.position >= view.total;
  const labPending = isLabChapter(view) && !contrasted;
  const showConclusion = atEnd && !locked && !hidden.has('chapter:conclusion') && !labPending;
  const showPending = atEnd && !locked && !hidden.has('chapter:conclusion') && labPending;
  const showLimits = atEnd && !locked && !hidden.has('chapter:limitations') && c.limitations.length > 0;

  // Última combinación (capítulo y variante) y posición vistas. Se desplaza hasta el cierre solo cuando la posición AVANZA dentro de la misma
  // combinación; al cambiar de capítulo o de variante la vista vuelve al inicio (antes `dataset.seen` persistía entre capítulos y cada cambio
  // dejaba `.dg-scroll` al final).
  const last = useRef<{ key: string; position: number } | null>(null);
  useEffect(() => {
    const key = `${c.id}:${view.variant.id}`;
    const previous = last.current;
    last.current = { key, position: view.position };
    if (previous === null) return;
    if (previous.key !== key) {
      const scroller = ref.current?.closest<HTMLElement>('.dg-scroll') ?? document.querySelector<HTMLElement>('.dg-scroll');
      if (scroller) scroller.scrollTop = 0;
      return;
    }
    if (atEnd && view.position > previous.position && ref.current && typeof ref.current.scrollIntoView === 'function' && document.readyState === 'complete') {
      ref.current.scrollIntoView({ block: 'nearest', behavior: instant ? 'auto' : 'smooth' });
    }
  }, [atEnd, instant, c.id, view.variant.id, view.position]);

  if (!(atStart && c.prerequisite) && !showConclusion && !showPending && !showLimits) return null;
  const list = <ul>{c.limitations.map((l, i) => <li key={`${i}-${l.slice(0, 24)}`}>{l}</li>)}</ul>;
  return (
    <section ref={ref} className="dg-closing" tabIndex={0} role="region" aria-label="Prerrequisito, conclusión y limitaciones del capítulo" data-testid="chapter-closing">
      {atStart && c.prerequisite && <p data-testid="chapter-prerequisite"><b>Prerrequisito.</b> {c.prerequisite}</p>}
      {showConclusion && <p data-testid="chapter-conclusion"><b>Conclusión.</b> {c.conclusion(view.facts)}</p>}
      {showPending && <p className="muted" data-testid="chapter-conclusion-pending"><b>Conclusión.</b> Se muestra cuando contraste el caso: antes revelaría el resultado que debe predecir.</p>}
      {showLimits && (presentation
        ? <details data-testid="chapter-limitations"><summary><b>Limitaciones</b> ({c.limitations.length}; desplegar)</summary>{list}</details>
        : <div data-testid="chapter-limitations"><b>Limitaciones.</b>{list}</div>)}
    </section>
  );
}
