import { Icon } from '../ui/Icons';
import { toggleFullscreen } from './fullscreen';
import { Toggle } from './Toggle';
import { motionLabel, nextMotion, useSystemReducedMotion, type MotionPref } from '../ui/motion';

export const FONT_SCALE_MIN = 0.85;
export const FONT_SCALE_MAX = 1.4;

/**
 * `reducedMotion` es el valor EFECTIVO (ya resuelto con la preferencia del sistema); `motion` es la preferencia
 * del docente. Si un consumidor no declara `motion`, el control funciona como conmutador binario heredado.
 */
export interface DisplayPrefs { fontScale: number; reducedMotion: boolean; motion?: MotionPref }
export type DisplayPatch = Partial<{ fontScale: number; reducedMotion: boolean; motion: MotionPref }>;

const SHORT: Record<MotionPref, string> = { auto: 'Animación: auto', reduced: 'Sin animación', full: 'Con animación' };

/** Preferencias de presentación comunes a todos los simuladores: movimiento, tipografía y pantalla completa. */
export function DisplayControls({ prefs, onChange }: { prefs: DisplayPrefs; onChange: (patch: DisplayPatch) => void }) {
  const system = useSystemReducedMotion();
  const motion = prefs.motion;
  return (
    <>
      {motion ? (
        <button className={`btn toggle motion-pref ${prefs.reducedMotion ? 'on' : ''}`} data-testid="motion-pref" data-motion={motion}
          // El nombre accesible empieza por el texto visible (WCAG 2.5.3, regla axe label-content-name-mismatch).
          aria-label={`${SHORT[motion]}: ${motionLabel(motion, system)}. Cambiar preferencia de movimiento`}
          title={`${motionLabel(motion, system)} · clic: automático → sin animación → con animación`}
          onClick={() => onChange({ motion: nextMotion(motion) })}>
          <Icon name="motion" size={16} /><span>{SHORT[motion]}</span>
        </button>
      ) : (
        <Toggle on={prefs.reducedMotion} onToggle={() => onChange({ reducedMotion: !prefs.reducedMotion })} icon="motion" label="Sin animación" keyHint="movimiento reducido" />
      )}
      <div className="font-scale segmented" role="group" aria-label="Tamaño de la tipografía">
        <button onClick={() => onChange({ fontScale: Math.max(FONT_SCALE_MIN, +(prefs.fontScale - 0.05).toFixed(2)) })} title="Reducir tipografía (−)" aria-label="Reducir tipografía">A−</button>
        <button onClick={() => onChange({ fontScale: Math.min(FONT_SCALE_MAX, +(prefs.fontScale + 0.05).toFixed(2)) })} title="Aumentar tipografía (+)" aria-label="Aumentar tipografía">A+</button>
      </div>
      <button className="icon-btn" onClick={toggleFullscreen} title="Pantalla completa (F)" aria-label="Pantalla completa" data-testid="fullscreen"><Icon name="full" /></button>
    </>
  );
}
