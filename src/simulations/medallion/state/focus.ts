import { useMed } from './store';

/**
 * Foco del inspector de registro (R3-07). Al abrirlo se recuerda el elemento que lo abrió (la ficha del diagrama); al cerrarlo,
 * con el botón o con Esc, el foco vuelve allí y no se pierde en el cuerpo del documento.
 */
let origin: HTMLElement | null = null;

export function rememberOrigin(el: Element | null | undefined): void {
  origin = el instanceof HTMLElement ? el : null;
}

export function closeRecord(): void {
  const id = useMed.getState().record;
  if (id === null) return;
  const target = origin?.isConnected ? origin
    : document.querySelector<HTMLElement>(`[data-testid="ficha-${id}"]`) ?? document.querySelector<HTMLElement>('[data-testid="side-record"]');
  origin = null;
  useMed.getState().set({ record: null });
  target?.focus();
}
