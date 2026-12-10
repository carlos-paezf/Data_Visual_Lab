import { useEffect, useId, useRef, useState } from 'react';
import { linkParams, useDeepLinkHost, usePublishedLink, type LinkScope } from './deepLink';
import { simulationHref } from './links';
import './copy-link.css';

/**
 * «Copiar enlace» del armazón compartido. Ofrece tres alcances: simulador, capítulo actual y capítulo con variante
 * y modo. La URL se construye con el origen y la ruta reales del documento (nunca un dominio fijo). Con el candado de
 * evaluación puesto la variante se omite. Si el portapapeles no está disponible, muestra la URL seleccionada para
 * copiarla a mano. Sin plataforma (módulo montado solo, en pruebas) no se dibuja.
 */
export function CopyLinkButton({ className = 'btn small' }: { className?: string }) {
  const host = useDeepLinkHost();
  const published = usePublishedLink();
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<{ scope: LinkScope; url: string; copied: boolean } | null>(null);
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const manual = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey, true); };
  }, [open]);

  useEffect(() => { if (result && !result.copied) manual.current?.select(); }, [result]);

  if (!host || !published) return null;
  const { manifest, state } = published;
  const id = host.request.simulationId;
  const urlOf = (scope: LinkScope) => host.absoluteHref(simulationHref(id, linkParams(manifest, state, scope)));

  const copy = async (scope: LinkScope) => {
    const url = urlOf(scope);
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(url); copied = true; }
    } catch { copied = false; }
    setResult({ scope, url, copied });
  };

  const full = state.locked ? 'Capítulo y modo (la variante se omite en evaluación)' : 'Capítulo, variante y modo';
  const options: { scope: LinkScope; label: string }[] = [
    { scope: 'simulation', label: 'Simulación' },
    { scope: 'chapter', label: `Capítulo ${state.chapter}` },
    { scope: 'full', label: full },
  ];

  return (
    <div className="copy-link" ref={root}>
      <button ref={trigger} type="button" className={className} aria-expanded={open} aria-controls={open ? panelId : undefined}
        onClick={() => { setOpen((o) => !o); setResult(null); }} data-testid="copy-link" title="Copiar un enlace directo a esta simulación">
        Copiar enlace
      </button>
      {open && (
        <div id={panelId} className="copy-link-panel" role="group" aria-label="Qué enlace copiar">
          {options.map((o) => (
            <button key={o.scope} type="button" className="btn small" onClick={() => void copy(o.scope)} data-testid={`copy-link-${o.scope}`}>
              {o.label}
            </button>
          ))}
          <p className="copy-link-status" role="status" aria-live="polite" data-testid="copy-link-status">
            {result?.copied && 'Enlace copiado al portapapeles.'}
          </p>
          {result && !result.copied && (
            <label className="copy-link-manual">
              <span>No se pudo usar el portapapeles. Copie el enlace:</span>
              <input ref={manual} type="text" readOnly value={result.url} data-testid="copy-link-url" onFocus={(e) => e.currentTarget.select()} />
            </label>
          )}
          {result?.copied && <output className="copy-link-url" data-testid="copy-link-url">{result.url}</output>}
        </div>
      )}
    </div>
  );
}
