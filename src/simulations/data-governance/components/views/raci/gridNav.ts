import { useCallback, useRef, useState, type KeyboardEvent } from 'react';

/**
 * Navegación por flechas de una matriz (patrón de cuadrícula con foco itinerante): una sola celda está en el orden de tabulación;
 * ← → ↑ ↓ mueven el foco, Inicio y Fin van al borde de la fila y Ctrl+Inicio / Ctrl+Fin a las esquinas. Las celdas son botones con
 * `data-r` y `data-c`. Las flechas son de la matriz: no deben mover también la reproducción del armazón (`stopPropagation`).
 */
export function useGridNav(rows: number, cols: number) {
  const [cursor, setCursor] = useState({ r: 0, c: 0 });
  const root = useRef<HTMLElement | null>(null);
  /** Referencia (de función) del contenedor de las celdas: sirve a cualquier elemento HTML. */
  const ref = useCallback((el: HTMLElement | null) => { root.current = el; }, []);
  const r0 = Math.min(cursor.r, Math.max(0, rows - 1));
  const c0 = Math.min(cursor.c, Math.max(0, cols - 1));

  const onKeyDown = useCallback((e: KeyboardEvent<HTMLElement>) => {
    const t = e.target as HTMLElement;
    if (!t.matches('[data-r][data-c]')) return;
    const r = Number(t.dataset.r);
    const c = Number(t.dataset.c);
    let nr = r;
    let nc = c;
    switch (e.key) {
      case 'ArrowRight': nc = Math.min(cols - 1, c + 1); break;
      case 'ArrowLeft': nc = Math.max(0, c - 1); break;
      case 'ArrowDown': nr = Math.min(rows - 1, r + 1); break;
      case 'ArrowUp': nr = Math.max(0, r - 1); break;
      case 'Home': if (e.ctrlKey) nr = 0; nc = 0; break;
      case 'End': if (e.ctrlKey) nr = rows - 1; nc = cols - 1; break;
      default: return;
    }
    e.preventDefault();
    e.stopPropagation();
    setCursor({ r: nr, c: nc });
    root.current?.querySelector<HTMLElement>(`[data-r="${nr}"][data-c="${nc}"]`)?.focus();
  }, [rows, cols]);

  /** Propiedades de la celda `(r, c)`: coordenadas, orden de tabulación y sincronía del cursor cuando recibe el foco. */
  const cell = (r: number, c: number) => ({
    'data-r': r, 'data-c': c, tabIndex: r === r0 && c === c0 ? 0 : -1,
    onFocus: () => { if (cursor.r !== r || cursor.c !== c) setCursor({ r, c }); },
  });
  return { ref, onKeyDown, cell };
}

