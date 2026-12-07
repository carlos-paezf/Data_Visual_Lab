import { useEffect, useState, type RefObject } from 'react';

/**
 * Maquetación compacta: ventanas por debajo de 1600 × 860 px (1280 × 720, 1366 × 768 y similares).
 * En ella los paneles secundarios se superponen bajo demanda en lugar de quitarle espacio a la visualización.
 */
export const COMPACT_QUERY = '(max-width: 1899px), (max-height: 999px)';
/** Por debajo de este ancho el panel del docente se superpone al escenario en lugar de estrecharlo. */
export const DRAWER_OVER_QUERY = '(max-width: 2299px)';

/** Resultado vivo de una media query. */
export function useMedia(query: string): boolean {
  // Sin `window` (render en servidor o pruebas en Node) la consulta se considera no satisfecha.
  const [on, setOn] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const update = () => setOn(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [query]);
  return on;
}

/** Tamaño en píxeles de un elemento (caja de borde), actualizado al redimensionar. */
export function useBox(ref: RefObject<HTMLElement | null>): { w: number; h: number } {
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      setBox((b) => (b.w === w && b.h === h ? b : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return box;
}

/** Factor de escala de la interfaz en pantallas mayores que 1920 × 1080 (1 en esa resolución o por debajo). */
export function useViewportScale(): number {
  const of = () => Math.round(Math.min(2.4, Math.max(1, Math.min(window.innerWidth / 1920, window.innerHeight / 1080))) * 20) / 20;
  const [vp, setVp] = useState(of);
  useEffect(() => {
    const update = () => setVp(of());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return vp;
}
