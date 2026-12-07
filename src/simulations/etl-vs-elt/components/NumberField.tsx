import { useEffect, useReducer, useState } from 'react';

interface Props { id?: string; value: number; min: number; max: number; step: number; onCommit: (value: number) => void; testId?: string }

/**
 * Campo numérico que no reprocesa en cada pulsación: se escribe sobre un borrador y el valor se confirma al salir
 * del campo o con Intro. Así se puede borrar «24» para escribir «500» sin que el mínimo sustituya lo tecleado, y cada
 * cambio vuelve a ejecutar las tuberías una sola vez.
 */
export function NumberField({ id, value, min, max, step, onCommit, testId }: Props) {
  const [draft, setDraft] = useState(String(value));
  // «rev» fuerza la resincronización tras confirmar: si el almacén sanea a un valor igual al vigente, `value` no cambia.
  const [rev, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { setDraft(String(value)); }, [value, rev]);
  const commit = () => {
    const raw = Number(draft);
    if (draft.trim() === '' || !Number.isFinite(raw)) { setDraft(String(value)); return; }
    // Se acota aquí para no confirmar (ni auditar) un valor que el almacén dejaría igual.
    const n = Math.min(max, Math.max(min, raw));
    if (n !== value) onCommit(n);
    bump();
  };
  return (
    <input id={id} type="number" inputMode="decimal" min={min} max={max} step={step} value={draft} data-testid={testId}
      onChange={(e) => setDraft(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } else if (e.key === 'Escape' && draft !== String(value)) { e.stopPropagation(); setDraft(String(value)); } }} />
  );
}
