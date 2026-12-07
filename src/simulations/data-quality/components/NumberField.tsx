import { useEffect, useReducer, useState } from 'react';

interface Props { id?: string; label: string; value: number; min: number; max: number; step: number; onCommit: (value: number) => void; testId?: string }

/**
 * Campo numérico de confirmación diferida: se escribe sobre un borrador y el valor se confirma al salir del campo o
 * con Intro, acotado a [min, max]. Un texto vacío o no numérico se descarta y vuelve el valor vigente; Esc cancela.
 */
export function NumberField({ id, label, value, min, max, step, onCommit, testId }: Props) {
  const [draft, setDraft] = useState(String(value));
  const [rev, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { setDraft(String(value)); }, [value, rev]);
  const commit = () => {
    const raw = Number(draft);
    if (draft.trim() === '' || !Number.isFinite(raw)) { setDraft(String(value)); return; }
    const n = Math.min(max, Math.max(min, raw));
    if (n !== value) onCommit(n);
    bump();
  };
  return (
    <input id={id} type="number" inputMode="decimal" min={min} max={max} step={step} value={draft} aria-label={label} data-testid={testId}
      onChange={(e) => setDraft(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } else if (e.key === 'Escape' && draft !== String(value)) { e.stopPropagation(); setDraft(String(value)); } }} />
  );
}
