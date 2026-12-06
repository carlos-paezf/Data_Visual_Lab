import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { searchGlossary } from '../glossary/glossary';

/** Botón que abre el glosario centralizado. `moduleId` limita los términos a los de una simulación. */
export function GlossaryButton({ moduleId, className = 'btn small', definitionsOnly = false }: { moduleId?: string; className?: string; definitionsOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} aria-haspopup="dialog" data-testid="glossary-open"
        title="Glosario: términos en español con su nombre técnico en inglés">
        <span aria-hidden="true">Aa</span> Glosario
      </button>
      {open && <GlossaryDialog moduleId={moduleId} definitionsOnly={definitionsOnly} onClose={() => setOpen(false)} />}
    </>
  );
}

/** `definitionsOnly` omite las notas (precisiones y confusiones frecuentes): se usa mientras una evaluación está bloqueada. */
function GlossaryDialog({ moduleId, definitionsOnly, onClose }: { moduleId?: string; definitionsOnly: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const terms = searchGlossary(query, moduleId);

  useEffect(() => {
    opener.current = document.activeElement;
    box.current?.querySelector<HTMLElement>('input')?.focus();
    // Si el foco cae fuera del diálogo (en WebKit un clic no enfoca los botones), Esc lo cierra y Tab devuelve el foco.
    const outside = (e: globalThis.KeyboardEvent) => {
      if (box.current?.contains(document.activeElement)) return;
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      else if (e.key === 'Tab') { e.preventDefault(); box.current?.querySelector<HTMLElement>('input, button')?.focus(); }
    };
    document.addEventListener('keydown', outside, true);
    return () => { document.removeEventListener('keydown', outside, true); if (opener.current instanceof HTMLElement) opener.current.focus(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // Las teclas no llegan a los atajos de la simulación mientras el glosario está abierto.
    e.stopPropagation();
    if (e.key === 'Escape') { onClose(); return; }
    if (e.key !== 'Tab') return;
    const items = [...(box.current?.querySelectorAll<HTMLElement>('input, button, [tabindex="0"]') ?? [])];
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} className="dialog glossary" role="dialog" aria-modal="true" aria-labelledby="glossary-title" onKeyDown={onKeyDown} data-testid="glossary">
        <header>
          <h2 id="glossary-title">Glosario</h2>
          <button type="button" className="btn small" onClick={onClose}>Cerrar</button>
        </header>
        <label className="field" htmlFor="glossary-search">
          <span>Buscar en español o en inglés</span>
          <input id="glossary-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" data-testid="glossary-search" />
        </label>
        <p className="glossary-count" role="status">{terms.length} término{terms.length === 1 ? '' : 's'}{definitionsOnly ? ' · solo definiciones (evaluación en curso)' : ''}</p>
        <dl className="glossary-list" tabIndex={0} aria-label="Términos">
          {terms.map((t) => (
            <div key={t.id}>
              <dt>{t.es} <span lang="en">({t.en})</span></dt>
              <dd>{t.definition}{t.note && !definitionsOnly && <small>{t.note}</small>}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
