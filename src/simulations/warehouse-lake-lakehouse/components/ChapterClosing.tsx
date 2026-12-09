import { useEffect, useRef } from 'react';
import type { WllView } from '../state/view';

/**
 * Prerrequisito, conclusión y limitaciones del capítulo: el prerrequisito al inicio de la reproducción y la conclusión (derivada de
 * ejecuciones del dominio) y las limitaciones al final. Bajo el candado la conclusión y las limitaciones se ocultan.
 */
export function ChapterClosing({ view, hidden, locked, presentation = false, instant = false }: { view: WllView; hidden: ReadonlySet<string>; locked: boolean; presentation?: boolean; instant?: boolean }) {
  const c = view.chapter;
  const ref = useRef<HTMLElement>(null);
  const atStart = view.position === 0;
  const atEnd = view.total > 0 && view.position >= view.total;
  const showConclusion = atEnd && !locked && !hidden.has('chapter:conclusion');
  const showLimits = atEnd && !locked && !hidden.has('chapter:limitations') && c.limitations.length > 0;
  useEffect(() => {
    if (atEnd && ref.current && typeof ref.current.scrollIntoView === 'function') ref.current.scrollIntoView({ block: 'nearest', behavior: instant ? 'auto' : 'smooth' });
  }, [atEnd, instant, view.chapter.id, view.variant.id]);
  if (!(atStart && c.prerequisite) && !showConclusion && !showLimits) return null;
  const list = <ul>{c.limitations.map((l, i) => <li key={`${i}-${l.slice(0, 24)}`}>{l}</li>)}</ul>;
  return (
    <section ref={ref} className="wll-closing" tabIndex={0} role="region" aria-label="Prerrequisito, conclusión y limitaciones del capítulo" data-testid="chapter-closing">
      {atStart && c.prerequisite && <p data-testid="chapter-prerequisite"><b>Prerrequisito.</b> {c.prerequisite}</p>}
      {showConclusion && <p data-testid="chapter-conclusion"><b>Conclusión.</b> {c.conclusion(view.facts)}</p>}
      {showLimits && (presentation
        ? <details data-testid="chapter-limitations"><summary><b>Limitaciones</b> ({c.limitations.length}; desplegar)</summary>{list}</details>
        : <div data-testid="chapter-limitations"><b>Limitaciones.</b>{list}</div>)}
    </section>
  );
}
