import type { PlaybackCapabilities, PlaybackController, PlaybackSnapshot } from './contracts';

export interface StepPlaybackOptions {
  /** Número de pasos. La posición va de 0 (antes del primer paso) a `steps` (tras el último). */
  steps: number;
  /** Tiempo real entre pasos a velocidad 1 durante la reproducción automática (ms). */
  intervalMs?: number;
  /** Capacidades que el módulo quiere desactivar o ajustar. Por defecto: todas, sin selector de velocidad. */
  capabilities?: Partial<PlaybackCapabilities>;
  /** Nombre de la unidad para los rótulos («paso», «etapa», «fila»…). */
  unit?: { singular: string; plural: string };
}

/**
 * Reproducción por pasos discretos, sin reloj simulado. Sirve a los módulos cuyo progreso se mide
 * en operaciones, etapas o estados. La posición lógica es el número de pasos aplicados.
 *
 * No depende de React ni de ningún almacén: es un objeto observable con `subscribe`/`getSnapshot`.
 * Cada llamada crea una instancia independiente (dos módulos nunca comparten reproducción).
 */
export function createStepPlayback(options: StepPlaybackOptions): PlaybackController & { setSteps(steps: number): void } {
  const capabilities: PlaybackCapabilities = {
    autoplay: true, step: true, stepBack: true, seek: true, restart: true, speeds: [],
    ...options.capabilities,
  };
  const interval = options.intervalMs ?? 1200;
  const unit = options.unit ?? { singular: 'paso', plural: 'pasos' };
  const listeners = new Set<() => void>();
  let steps = Math.max(0, Math.floor(options.steps));
  let position = 0;
  let playing = false;
  let speed = 1;
  let elapsed = 0;
  /** Tiempo real acumulado desde el último paso (ms × velocidad). */
  let sinceStep = 0;
  let snapshot: PlaybackSnapshot | null = null;

  const emit = () => { snapshot = null; listeners.forEach((l) => l()); };
  const build = (): PlaybackSnapshot => ({
    status: playing ? 'playing' : position >= steps && steps > 0 ? 'ended' : position === 0 ? 'idle' : 'paused',
    position, min: 0, max: steps, seekStep: 1,
    progress: steps ? position / steps : 0,
    positionLabel: `${unit.singular[0].toUpperCase()}${unit.singular.slice(1)} ${position} de ${steps}`,
    rangeLabel: `${steps} ${steps === 1 ? unit.singular : unit.plural}`,
    speed, elapsedMs: elapsed,
    canPlay: capabilities.autoplay && steps > 0,
    canStepForward: capabilities.step && position < steps,
    canStepBack: capabilities.stepBack && position > 0,
    canSeek: capabilities.seek && steps > 0,
    canRestart: capabilities.restart && position > 0,
  });
  /** Mover la posición a mano detiene la reproducción automática. */
  const move = (to: number) => {
    const next = Math.max(0, Math.min(steps, Math.round(to)));
    if (next === position && !playing) return;
    position = next;
    playing = false;
    emit();
  };

  const play = () => {
    if (!capabilities.autoplay || !steps || playing) return;
    if (position >= steps) position = 0;
    playing = true; elapsed = 0; sinceStep = 0;
    emit();
  };
  const pause = () => { if (playing) { playing = false; emit(); } };

  return {
    capabilities,
    getSnapshot: () => (snapshot ??= build()),
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    play, pause,
    // Sin `this`: el controlador se puede desestructurar o envolver sin perder el comportamiento.
    toggle: () => (playing ? pause() : play()),
    step: (direction) => {
      if (direction !== 1 && direction !== -1) return;
      if (direction === 1 ? !capabilities.step : !capabilities.stepBack) return;
      move(position + direction);
    },
    seek: (to) => { if (capabilities.seek && Number.isFinite(to)) move(to); },
    restart: () => { if (capabilities.restart) move(0); },
    setSpeed: (value) => {
      if (!capabilities.speeds.includes(value) || value === speed) return;
      speed = value;
      emit();
    },
    tick: (dtMs) => {
      if (!playing) return;
      elapsed += dtMs;
      sinceStep += dtMs * speed;
      if (sinceStep < interval) return;
      sinceStep = 0;
      position = Math.min(steps, position + 1);
      if (position >= steps) playing = false;
      emit();
    },
    setSteps: (value) => {
      steps = Math.max(0, Math.floor(value));
      position = Math.min(position, steps);
      playing = false;
      emit();
    },
  };
}
