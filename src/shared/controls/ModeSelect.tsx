import type { Mode, ModeInfo } from '../modes/modes';

/** Selector de modo de uso (grupo de opciones con foco itinerante). */
export function ModeSelect({ modes, value, onChoose }: { modes: readonly ModeInfo[]; value: Mode; onChoose: (mode: Mode) => void }) {
  if (modes.length < 2) return null;
  return (
    <div className="mode-select segmented" role="radiogroup" aria-label="Modo de uso"
      onKeyDown={(e) => {
        // Las flechas mueven el foco entre modos; Espacio o Enter eligen (cambiar a evaluación pide confirmación).
        const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!dir) return;
        e.preventDefault();
        const radios = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
        const i = radios.indexOf(document.activeElement as HTMLButtonElement);
        radios[(i + dir + radios.length) % radios.length]?.focus();
      }}>
      {modes.map((m) => (
        <button key={m.id} role="radio" aria-checked={value === m.id} tabIndex={value === m.id ? 0 : -1} className={value === m.id ? 'on' : ''} title={m.tip}
          onClick={() => onChoose(m.id)} data-testid={`mode-${m.id}`}>{m.label}</button>
      ))}
    </div>
  );
}
