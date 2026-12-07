import { useEffect, useRef } from 'react';
import { toggleFullscreen } from '../controls/fullscreen';
import type { PlaybackController } from '../playback/contracts';

export interface ShellShortcuts {
  /** Atajos propios del módulo, por tecla en minúsculas («c», «m», «1»…). Se evalúan al pulsar. */
  keys?: Record<string, () => void>;
  /** Esc: el módulo decide qué cierra (selección, panel superpuesto…). */
  onEscape?: () => void;
  /** Selector de regiones desplazables propias del módulo que conservan las teclas de desplazamiento. */
  scrollRegions?: string;
}

const SCROLL_REGIONS = '.fit-svg.scroll, .code-body, .glossary-list, .drawer-body';

/**
 * Atajos de teclado del armazón. Comunes a todo simulador: Espacio (reproducir o pausar), flechas
 * (paso atrás o adelante), R (reiniciar), F (pantalla completa) y Esc. Solo actúan los que el módulo
 * soporta según las capacidades de su reproducción. No interfieren con la escritura, con diálogos
 * modales, con regiones desplazables enfocadas ni con controles que usan las mismas teclas.
 */
export function useShortcuts(playback: PlaybackController | null, shortcuts: ShellShortcuts = {}): void {
  const latest = useRef({ playback, shortcuts });
  latest.current = { playback, shortcuts };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { playback: pb, shortcuts: sc } = latest.current;
      const el = e.target as HTMLElement | null;
      // No interferir con la escritura ni con controles que usan las mismas teclas.
      const kind = el?.tagName === 'INPUT' ? (el as HTMLInputElement).type : '';
      const slider = kind === 'range';
      const typing = el && ((el.tagName === 'INPUT' && !slider && kind !== 'checkbox') || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
      if (typing) return;
      // Con un diálogo modal abierto los atajos de la simulación no actúan, aunque el foco haya caído fuera de él.
      if (document.querySelector('[aria-modal="true"]')) return;
      // Una región desplazable enfocada conserva las teclas con las que se desplaza.
      const scrollKeys = e.key.startsWith('Arrow') || e.key === ' ' || e.key === 'Home' || e.key === 'End' || e.key === 'PageUp' || e.key === 'PageDown';
      if (scrollKeys && el?.matches(sc.scrollRegions ? `${SCROLL_REGIONS}, ${sc.scrollRegions}` : SCROLL_REGIONS)
        && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)) return;
      // Pestañas, grupos de opciones y divisores usan las flechas para su propia navegación.
      const role = el?.getAttribute('role');
      if ((role === 'tab' || role === 'radio' || role === 'separator') && (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End')) return;
      if (el?.closest('[role="dialog"]') && e.key !== 'Escape') return;
      // En un deslizador las flechas conservan su función nativa; el resto de atajos sigue activo.
      if (slider && e.key.startsWith('Arrow')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Espacio activa el control enfocado (botón, enlace o elemento con rol de botón); sin control enfocado, reproduce o pausa.
      const svgButton = role === 'button' && el?.tagName !== 'BUTTON';
      // Una casilla o un botón de opción también se activa con Espacio: no se reproduce ni se pausa (gate F5).
      const onButton = el?.tagName === 'BUTTON' || el?.tagName === 'A' || role === 'button' || role === 'tab' || role === 'radio'
        || role === 'checkbox' || role === 'switch' || kind === 'checkbox' || kind === 'radio';
      // Mantener pulsada una tecla no repite los atajos de alternancia; solo las flechas se repiten.
      if (e.repeat && !e.key.startsWith('Arrow')) { if (e.key === ' ') e.preventDefault(); return; }
      const caps = pb?.capabilities;
      switch (e.key) {
        case ' ':
          if (svgButton) { e.preventDefault(); el?.dispatchEvent(new MouseEvent('click', { bubbles: true })); return; }
          if (onButton) return;
          if (pb && caps?.autoplay) { e.preventDefault(); pb.toggle(); }
          break;
        case 'ArrowRight': if (pb && caps?.step) { e.preventDefault(); pb.step(1); } break;
        case 'ArrowLeft': if (pb && caps?.stepBack) { e.preventDefault(); pb.step(-1); } break;
        case 'r': case 'R': if (pb && caps?.restart) pb.restart(); break;
        case 'f': case 'F': toggleFullscreen(); break;
        case 'Escape': sc.onEscape?.(); break;
        default: sc.keys?.[e.key.toLowerCase()]?.(); break;
      }
    };
    // Tras elegir en un selector con el ratón se libera el foco para que los atajos vuelvan a responder.
    // Con teclado el foco se conserva: las flechas siguen recorriendo las opciones.
    let pointer = false;
    const onPointer = () => { pointer = true; };
    const onAnyKey = () => { pointer = false; };
    const onChange = (e: Event) => { if (pointer && (e.target as HTMLElement | null)?.tagName === 'SELECT') (e.target as HTMLElement).blur(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keydown', onAnyKey, true);
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('change', onChange);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keydown', onAnyKey, true);
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('change', onChange);
    };
  }, []);
}
