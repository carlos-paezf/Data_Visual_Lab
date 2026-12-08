import type { MedView } from '../state/view';

/**
 * Prerrequisito, conclusión y limitaciones del capítulo (R3-11), visibles para el estudiante y no solo para el docente.
 * - El prerrequisito se muestra al inicio de la reproducción (posición 0).
 * - La conclusión y las limitaciones, al llegar al final. La conclusión es una conclusión: bajo el candado se oculta.
 *   Las limitaciones también se ocultan bajo el candado (claves chapter:conclusion y chapter:limitations).
 */
export function ChapterClosing({ view, hidden, locked }: { view: MedView; hidden: ReadonlySet<string>; locked: boolean }) {
  const c = view.chapter;
  const atStart = view.position === 0;
  const atEnd = view.total > 0 && view.position >= view.total;
  const conclusion = c.conclusion ?? '';
  const limitations = c.limitations ?? [];
  const showConclusion = atEnd && !locked && !hidden.has('chapter:conclusion') && conclusion.length > 0;
  const showLimits = atEnd && !locked && !hidden.has('chapter:limitations') && limitations.length > 0;
  if (!(atStart && c.prerequisite) && !showConclusion && !showLimits) return null;
  return (
    <section className="med-closing" tabIndex={0} role="region" aria-label="Prerrequisito, conclusión y limitaciones del capítulo" data-testid="chapter-closing">
      {atStart && c.prerequisite && <p data-testid="chapter-prerequisite"><b>Prerrequisito.</b> {c.prerequisite}</p>}
      {showConclusion && <p data-testid="chapter-conclusion"><b>Conclusión.</b> {conclusion}</p>}
      {showLimits && (
        <div data-testid="chapter-limitations">
          <b>Limitaciones.</b>
          <ul>{limitations.map((l, i) => <li key={`${i}-${l.slice(0, 24)}`}>{l}</li>)}</ul>
        </div>
      )}
    </section>
  );
}
