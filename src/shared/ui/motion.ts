import { useMedia } from './hooks';

/**
 * Preferencia de movimiento del docente.
 * - `auto`: respeta `prefers-reduced-motion` del sistema operativo (valor por defecto).
 * - `reduced`: sin animaciones aunque el sistema las permita.
 * - `full`: con animaciones aunque el sistema pida reducirlas (decisión explícita del docente).
 * Es una preferencia visual: nunca altera el estado lógico de la simulación.
 */
export type MotionPref = 'auto' | 'reduced' | 'full';

export const MOTION_PREFS: readonly MotionPref[] = ['auto', 'reduced', 'full'];
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** Valor efectivo: ¿hay que suprimir las animaciones? */
export function resolveMotion(pref: MotionPref, systemReduced: boolean): boolean {
  return pref === 'reduced' || (pref === 'auto' && systemReduced);
}

/** Cualquier valor desconocido vuelve a `auto`. Un booleano heredado se traduce: `true` → `reduced`, `false` → `auto`. */
export function sanitizeMotion(value: unknown): MotionPref {
  if (value === true) return 'reduced';
  return (MOTION_PREFS as readonly unknown[]).includes(value) ? (value as MotionPref) : 'auto';
}

/** Siguiente valor del conmutador cíclico: automático → sin animación → con animación → automático. */
export const nextMotion = (pref: MotionPref): MotionPref => MOTION_PREFS[(MOTION_PREFS.indexOf(pref) + 1) % MOTION_PREFS.length];

/** Preferencia del sistema, en vivo. */
export const useSystemReducedMotion = (): boolean => useMedia(REDUCED_MOTION_QUERY);

/** Valor efectivo de una preferencia, en vivo (sigue los cambios del sistema en modo automático). */
export function useReducedMotion(pref: MotionPref): boolean {
  return resolveMotion(pref, useSystemReducedMotion());
}

export function motionLabel(pref: MotionPref, systemReduced: boolean): string {
  if (pref === 'reduced') return 'Sin animación';
  if (pref === 'full') return 'Con animación';
  return `Movimiento automático (${systemReduced ? 'sistema: reducido' : 'sistema: normal'})`;
}
