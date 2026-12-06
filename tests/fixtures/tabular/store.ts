import { createModeSession } from '../../../src/shared/modes/modes';
import type { PlaybackController } from '../../../src/shared/playback/contracts';
import { createStepPlayback } from '../../../src/shared/playback/stepPlayback';
import { buildSteps, ROWS } from './model';

export const MODULE_ID = 'fixture-tabular';
export const STEPS = buildSteps(ROWS);

/** Interfaz del módulo: paneles, selección y preferencias. Nada de esto altera la posición lógica. */
export interface UiState {
  side: boolean; metrics: boolean; drawer: boolean;
  selected: string | null;
  question: { id: string; revealed: boolean } | null;
  fontScale: number; reducedMotion: boolean;
}

function createUi() {
  let state: UiState = { side: true, metrics: false, drawer: false, selected: null, question: null, fontScale: 1, reducedMotion: false };
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    set: (patch: Partial<UiState>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); },
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
  };
}

/** Reproducción por pasos (sin reloj simulado ni selector de velocidad), con recuento de suscripciones para las pruebas. */
const base = createStepPlayback({ steps: STEPS.length, intervalMs: 500, unit: { singular: 'paso', plural: 'pasos' } });
let subscriptions = 0;
export const playback: PlaybackController = {
  ...base,
  subscribe: (l) => { subscriptions++; const off = base.subscribe(l); return () => { subscriptions--; off(); }; },
};
export const modes = createModeSession(MODULE_ID, { modes: ['presentation', 'exploration', 'evaluation'] });
export const ui = createUi();

/** Acceso para las pruebas E2E. El fixture nunca forma parte del build de producción. */
if (typeof window !== 'undefined') {
  (window as unknown as { __fixture: unknown }).__fixture = { playback, modes, ui, subscriptions: () => subscriptions };
}
