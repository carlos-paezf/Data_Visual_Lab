import { useEffect, useRef, useState, type ComponentType, type KeyboardEvent } from 'react';

type PanelProps = { moduleId?: string; definitionsOnly: boolean; onClose: () => void };

/**
 * El diálogo y los datos del glosario (~29 kB gzip) viven en su propio chunk: este módulo solo trae el botón.
 * La promesa se guarda para no repetir la petición; si falla se descarta para que «Reintentar» vuelva a pedirla.
 */
let loading: Promise<ComponentType<PanelProps>> | null = null;
export function loadGlossaryPanel(): Promise<ComponentType<PanelProps>> {
  loading ??= import('./GlossaryPanel').then((m) => m.GlossaryDialog).catch((e: unknown) => { loading = null; throw e; });
  return loading;
}

let preloadScheduled = false;
/** Precarga en reposo, una sola vez: así el glosario sigue disponible sin conexión una vez cargada la aplicación. */
export function preloadGlossaryPanel(): void {
  if (preloadScheduled || typeof window === 'undefined') return;
  preloadScheduled = true;
  // `data-glossary-ready` en <html> hace observable el fin de la precarga (pruebas sin conexión, sin esperas fijas).
  const run = () => { loadGlossaryPanel().then(() => { document.documentElement.dataset['glossaryReady'] = 'true'; }, () => { /* sin red: se mostrará el aviso al abrir el glosario */ }); };
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(run, { timeout: 4000 });
  else window.setTimeout(run, 1500);
}

/** Botón que abre el glosario centralizado. `moduleId` limita los términos a los de una simulación. */
export function GlossaryButton({ moduleId, className = 'btn small', definitionsOnly = false }: { moduleId?: string; className?: string; definitionsOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { preloadGlossaryPanel(); }, []);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} aria-haspopup="dialog" data-testid="glossary-open"
        title="Glosario: términos en español con su nombre técnico en inglés">
        <span aria-hidden="true">Aa</span> Glosario
      </button>
      {open && <GlossaryLoader moduleId={moduleId} definitionsOnly={definitionsOnly} onClose={() => setOpen(false)} />}
    </>
  );
}

type LoadState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; Panel: ComponentType<PanelProps> };

/** Carga el diálogo al abrirlo. Mientras llega no mueve el foco (el diálogo real recuerda quién lo abrió). */
function GlossaryLoader({ moduleId, definitionsOnly, onClose }: PanelProps) {
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setState({ status: 'loading' });
    loadGlossaryPanel().then(
      (Panel) => { if (alive) setState({ status: 'ready', Panel }); },
      () => { if (alive) setState({ status: 'error' }); },
    );
    return () => { alive = false; };
  }, [attempt]);

  useEffect(() => {
    if (state.status !== 'loading') return;
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', esc, true);
    return () => document.removeEventListener('keydown', esc, true);
  }, [state.status, onClose]);

  if (state.status === 'ready') return <state.Panel moduleId={moduleId} definitionsOnly={definitionsOnly} onClose={onClose} />;
  if (state.status === 'error') return <GlossaryLoadError onRetry={() => setAttempt((n) => n + 1)} onClose={onClose} />;
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog glossary"><p role="status">Cargando el glosario…</p></div>
    </div>
  );
}

function GlossaryLoadError({ onRetry, onClose }: { onRetry: () => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    opener.current = document.activeElement;
    box.current?.querySelector<HTMLElement>('[data-testid="glossary-retry"]')?.focus();
    return () => { if (opener.current instanceof HTMLElement) opener.current.focus(); };
  }, []);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.key === 'Escape') { onClose(); return; }
    if (e.key !== 'Tab') return;
    const items = [...(box.current?.querySelectorAll<HTMLElement>('button') ?? [])];
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} className="dialog glossary" role="dialog" aria-modal="true" aria-labelledby="glossary-error-title" onKeyDown={onKeyDown} data-testid="glossary-error">
        <header>
          <h2 id="glossary-error-title">Glosario</h2>
          <button type="button" className="btn small" onClick={onClose}>Cerrar</button>
        </header>
        <p role="alert">No se pudo cargar el glosario. Comprueba la conexión y vuelve a intentarlo.</p>
        <p><button type="button" className="btn" onClick={onRetry} data-testid="glossary-retry">Reintentar</button></p>
      </div>
    </div>
  );
}
