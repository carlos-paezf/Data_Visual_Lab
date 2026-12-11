import { useRef, useState, type KeyboardEvent } from 'react';

/**
 * Navegación con flechas para una matriz (agente D2): una sola celda está en el orden del Tab (`tabIndex = 0`) y las flechas, Inicio y Fin
 * mueven el foco por las demás. Cada celda enfocable lleva `data-r` y `data-c`. Las cuatro vistas de D2 comparten este ayudante.
 */
export function useGridNav() {
  const ref = useRef<HTMLTableElement>(null);
  const [pos, setPos] = useState<readonly [number, number]>([0, 0]);

  const focusAt = (r: number, c: number): boolean => {
    const el = ref.current?.querySelector<HTMLElement>(`[data-r="${r}"][data-c="${c}"]`);
    if (!el) return false;
    setPos([r, c]);
    el.focus();
    return true;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-r][data-c]');
    if (!cell) return;
    const r = Number(cell.dataset.r);
    const c = Number(cell.dataset.c);
    let moved = false;
    switch (e.key) {
      case 'ArrowRight': moved = focusAt(r, c + 1); break;
      case 'ArrowLeft': moved = focusAt(r, c - 1); break;
      case 'ArrowDown': moved = focusAt(r + 1, c); break;
      case 'ArrowUp': moved = focusAt(r - 1, c); break;
      case 'Home': moved = e.ctrlKey ? focusAt(0, 0) : focusAt(r, 0); break;
      case 'End': {
        let last = c;
        while (ref.current?.querySelector(`[data-r="${r}"][data-c="${last + 1}"]`)) last += 1;
        moved = focusAt(r, last);
        break;
      }
      default: return;
    }
    if (moved) e.preventDefault();
  };

  const cell = (r: number, c: number) => ({ 'data-r': r, 'data-c': c, tabIndex: pos[0] === r && pos[1] === c ? 0 : -1, onFocus: () => { if (pos[0] !== r || pos[1] !== c) setPos([r, c]); } });

  return { ref, onKeyDown, cell };
}
