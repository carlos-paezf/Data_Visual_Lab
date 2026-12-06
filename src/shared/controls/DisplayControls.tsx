import { Icon } from '../ui/Icons';
import { toggleFullscreen } from './fullscreen';
import { Toggle } from './Toggle';

export const FONT_SCALE_MIN = 0.85;
export const FONT_SCALE_MAX = 1.4;

export interface DisplayPrefs { fontScale: number; reducedMotion: boolean }

/** Preferencias de presentación comunes a todos los simuladores: movimiento, tipografía y pantalla completa. */
export function DisplayControls({ prefs, onChange }: { prefs: DisplayPrefs; onChange: (patch: Partial<DisplayPrefs>) => void }) {
  return (
    <>
      <Toggle on={prefs.reducedMotion} onToggle={() => onChange({ reducedMotion: !prefs.reducedMotion })} icon="motion" label="Sin animación" keyHint="movimiento reducido" />
      <div className="font-scale segmented" role="group" aria-label="Tamaño de la tipografía">
        <button onClick={() => onChange({ fontScale: Math.max(FONT_SCALE_MIN, +(prefs.fontScale - 0.05).toFixed(2)) })} title="Reducir tipografía (−)" aria-label="Reducir tipografía">A−</button>
        <button onClick={() => onChange({ fontScale: Math.min(FONT_SCALE_MAX, +(prefs.fontScale + 0.05).toFixed(2)) })} title="Aumentar tipografía (+)" aria-label="Aumentar tipografía">A+</button>
      </div>
      <button className="icon-btn" onClick={toggleFullscreen} title="Pantalla completa (F)" aria-label="Pantalla completa" data-testid="fullscreen"><Icon name="full" /></button>
    </>
  );
}
