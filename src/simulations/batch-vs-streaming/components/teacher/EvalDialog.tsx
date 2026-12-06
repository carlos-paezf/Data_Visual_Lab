import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { usePlayer, type Mode } from '../../stores/player';

export type EvalRequest = { kind: 'start' } | { kind: 'unlock' } | { kind: 'leave'; to: Mode };

const TEXT = {
  start: {
    title: 'Iniciar modo evaluación',
    body: 'Las respuestas, las explicaciones y la lectura del resultado quedarán ocultas. La ejecución actual se conserva.',
    action: 'Iniciar evaluación',
  },
  unlock: {
    title: 'Autorizar respuestas',
    body: 'Acción reservada al docente: a partir de ahora se podrán revelar respuestas y explicaciones.',
    action: 'Autorizar',
  },
  leave: {
    title: 'Salir del modo evaluación',
    body: 'Para salir se pide el código que el docente definió al iniciar la evaluación.',
    action: 'Salir de la evaluación',
  },
} as const;

/**
 * Diálogo del candado de evaluación. El código es opcional, vive solo en memoria y no se guarda.
 * Es un control de aula (evita revelar respuestas por accidente o sin permiso), no un mecanismo de
 * seguridad: toda la aplicación se ejecuta en el navegador del usuario.
 */
export function EvalDialog({ request, onClose }: { request: EvalRequest; onClose: () => void }) {
  const hasCode = usePlayer((s) => Boolean(s.evalCode));
  const setMode = usePlayer((s) => s.setMode);
  const unlockAnswers = usePlayer((s) => s.unlockAnswers);
  const [code, setCode] = useState('');
  const [error, setError] = useState(false);
  const box = useRef<HTMLFormElement>(null);
  const opener = useRef<Element | null>(null);
  const base = TEXT[request.kind];
  const text = request.kind === 'leave' && !hasCode
    ? { ...base, body: 'Al salir vuelven a estar disponibles las respuestas, las explicaciones y la lectura del resultado. Confirme que la evaluación terminó.' }
    : base;
  const needsCode = request.kind === 'start' || hasCode;

  useEffect(() => {
    opener.current = document.activeElement;
    box.current?.querySelector<HTMLElement>('input, button')?.focus();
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

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const ok = request.kind === 'start' ? setMode('evaluation', code)
      : request.kind === 'unlock' ? unlockAnswers(code)
        : setMode(request.to, code);
    if (ok) onClose();
    else setError(true);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab') return;
    // El foco no sale del diálogo mientras está abierto.
    const items = [...(box.current?.querySelectorAll<HTMLElement>('input, button') ?? [])];
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  return (
    <div className="dialog-backdrop">
      <form ref={box} className="dialog" role="dialog" aria-modal="true" aria-labelledby="eval-title" aria-describedby="eval-body"
        onSubmit={submit} onKeyDown={onKeyDown} data-testid="eval-dialog">
        <h2 id="eval-title">{text.title}</h2>
        <p id="eval-body">{text.body}</p>
        {needsCode && (
          <label className="field" htmlFor="eval-code">
            <span>{request.kind === 'start' ? 'Código del docente (opcional)' : 'Código del docente'}</span>
            <input id="eval-code" type="password" autoComplete="off" value={code} aria-invalid={error}
              aria-describedby={error ? 'eval-error' : request.kind === 'start' ? 'eval-hint' : undefined}
              onChange={(e) => { setCode(e.target.value); setError(false); }} data-testid="eval-code" />
            {request.kind === 'start' && (
              <small id="eval-hint">Si lo define, se pedirá para autorizar respuestas y para salir del modo. No se guarda; se borra al terminar.</small>
            )}
          </label>
        )}
        {error && <p id="eval-error" className="dialog-error" role="alert">✕ El código no coincide.</p>}
        <footer>
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn primary" data-testid="eval-confirm">{text.action}</button>
        </footer>
      </form>
    </div>
  );
}
