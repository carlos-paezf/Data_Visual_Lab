/**
 * Contrato de reproducción, independiente del motor de cada simulador.
 *
 * El armazón solo conoce este contrato: no sabe si el módulo avanza sobre un reloj simulado,
 * sobre una lista de pasos, sobre estados de una máquina o sobre filas de una tabla. Cada módulo
 * entrega un `PlaybackController` (propio o construido con `createStepPlayback`).
 *
 * Cuatro magnitudes que no deben confundirse:
 *  - `position`: posición LÓGICA, en la unidad del dominio (ms simulados, índice de paso, estado…).
 *  - `progress`: progreso VISUAL, de 0 a 1, para barras y líneas de tiempo.
 *  - `elapsedMs`: tiempo REAL de reproducción transcurrido desde el último «Reproducir».
 *  - `simulatedMs`: tiempo SIMULADO, solo si el dominio tiene un reloj virtual (si no, `undefined`).
 */

/**
 * `idle`: no hay reproducción en curso que retomar (aún no se ha empezado o el módulo no tiene nada que reproducir en
 * esta vista); cada módulo lo rotula. `ended`: se alcanzó el final del tramo reproducible.
 */
export type PlaybackStatus = 'idle' | 'playing' | 'paused' | 'ended';

/** Qué operaciones ofrece el módulo. El armazón solo dibuja los controles de las que estén en `true`. */
export interface PlaybackCapabilities {
  /** Reproducción automática (botón Reproducir/Pausar y bucle de animación). */
  autoplay: boolean;
  /** Avance paso a paso. */
  step: boolean;
  /** Retroceso paso a paso. */
  stepBack: boolean;
  /** Salto a una posición arbitraria (línea de tiempo). */
  seek: boolean;
  /** Reinicio. */
  restart: boolean;
  /** Velocidades disponibles; vacío = sin selector de velocidad. */
  speeds: readonly number[];
}

/** Estado observable de la reproducción. Inmutable: cada cambio produce un objeto nuevo. */
export interface PlaybackSnapshot {
  status: PlaybackStatus;
  /** Posición lógica actual, en la unidad del dominio. Entera: la línea de progreso la redondea. */
  position: number;
  /** Rango de posiciones navegables (extremos incluidos). */
  min: number;
  max: number;
  /** Granularidad de la línea de tiempo, en la unidad del dominio. */
  seekStep: number;
  /** Progreso visual, 0 a 1. */
  progress: number;
  /** Texto de la posición para personas y ayudas técnicas («4,60 s», «Paso 2 de 4»). */
  positionLabel: string;
  /** Texto del final del rango («12 s», «4 pasos»). */
  rangeLabel: string;
  /** Velocidad seleccionada (1 si el módulo no ofrece velocidades). */
  speed: number;
  /** Tiempo real de reproducción desde el último «Reproducir» (ms). Informativo: el armazón no lo usa. */
  elapsedMs: number;
  /** Tiempo simulado (ms), solo si el dominio tiene reloj virtual. */
  simulatedMs?: number;
  /** Disponibilidad de cada operación en este instante. */
  canPlay: boolean;
  canStepForward: boolean;
  canStepBack: boolean;
  canSeek: boolean;
  canRestart: boolean;
}

export interface PlaybackController {
  readonly capabilities: PlaybackCapabilities;
  /** Devuelve el mismo objeto mientras nada cambie (apto para `useSyncExternalStore`). */
  getSnapshot(): PlaybackSnapshot;
  /** Avisa de cada cambio; devuelve la función que cancela la suscripción. */
  subscribe(listener: () => void): () => void;
  play(): void;
  pause(): void;
  toggle(): void;
  step(direction: 1 | -1): void;
  /** Salta a una posición lógica (se acota al rango). */
  seek(position: number): void;
  restart(): void;
  setSpeed(speed: number): void;
  /**
   * Avance de la reproducción automática: lo llama el bucle del armazón en cada fotograma mientras
   * `status === 'playing'`. `dtMs` es el tiempo real transcurrido; `wallMs`, la marca de tiempo del fotograma.
   */
  tick(dtMs: number, wallMs: number): void;
}
