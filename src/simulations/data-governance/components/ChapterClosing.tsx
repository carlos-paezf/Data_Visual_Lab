import { useEffect, useRef } from 'react';
import type { DgView } from '../state/view';

/** Prerrequisito al inicio; conclusión (derivada del motor) y limitaciones al final. Bajo el candado se ocultan. */
export function ChapterClosing({ view, hidden, locked, presentation = false, instant = false }: { view: DgView; hidden: ReadonlySet<string>; locked: boolean; presentation?: boolean; instant?: boolean }) {
  const c = view.chapter;
  const ref = useRef<HTMLElement>(null);
  const atStart = view.position === 0;
  const atEnd = view.total > 0 && view.position >= view.total;
  const showConclusion = atEnd && !locked && !hidden.has('chapter:conclusion');
  const showLimits = atEnd && !locked && !hidden.has('chapter:limitations') && c.limitations.length > 0;
  useEffect(() => {
    // Solo al AVANZAR hasta el final: abrir el capítulo ya en el final (la cadena completa) no debe mover el desplazamiento.
    if (atEnd && ref.current && typeof ref.current.scrollIntoView === 'function' && view.position > 0 && document.readyState === 'complete' && ref.current.dataset.seen === 'true') {
      ref.current.scrollIntoView({ block: 'nearest', behavior: instant ? 'auto' : 'smooth' });
    }
    if (ref.current) ref.current.dataset.seen = 'true';
  }, [atEnd, instant, view.chapter.id, view.variant.id, view.position]);
  if (!(atStart && c.prerequisite) && !showConclusion && !showLimits) return null;
  const list = <ul>{c.limitations.map((l, i) => <li key={`${i}-${l.slice(0, 24)}`}>{l}</li>)}</ul>;
  return (
    <section ref={ref} className="dg-closing" tabIndex={0} role="region" aria-label="Prerrequisito, conclusión y limitaciones del capítulo" data-testid="chapter-closing">
      {atStart && c.prerequisite && <p data-testid="chapter-prerequisite"><b>Prerrequisito.</b> {c.prerequisite}</p>}
      {showConclusion && <p data-testid="chapter-conclusion"><b>Conclusión.</b> {c.conclusion(view.facts)}</p>}
      {showLimits && (presentation
        ? <details data-testid="chapter-limitations"><summary><b>Limitaciones</b> ({c.limitations.length}; desplegar)</summary>{list}</details>
        : <div data-testid="chapter-limitations"><b>Limitaciones.</b>{list}</div>)}
    </section>
  );
}
