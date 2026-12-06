import { useEffect, useSyncExternalStore } from 'react';
import type { PlaybackController, PlaybackSnapshot } from './contracts';

/** Estado vivo de la reproducción de un módulo. */
export function usePlaybackSnapshot(controller: PlaybackController): PlaybackSnapshot {
  return useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
}

/**
 * Bucle de reproducción del armazón: mientras el módulo está reproduciendo, llama a `tick` una vez por
 * fotograma. Nunca calcula lógica del dominio. Hay un único bucle por controlador montado y se cancela
 * al pausar y al desmontar; al desmontar además se pausa, para que nada siga «reproduciendo» sin pantalla.
 */
export function usePlaybackLoop(controller: PlaybackController | null): void {
  const playing = useSyncExternalStore(
    controller ? controller.subscribe : noSubscribe,
    () => (controller ? controller.getSnapshot().status === 'playing' : false),
    () => false,
  );
  useEffect(() => {
    if (!controller || !playing) return undefined;
    let raf = 0;
    let prev = performance.now();
    const frame = (t: number) => {
      const dt = Math.min(100, t - prev);
      prev = t;
      controller.tick(dt, t);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [controller, playing]);
  useEffect(() => () => controller?.pause(), [controller]);
}

const noSubscribe = () => () => undefined;
