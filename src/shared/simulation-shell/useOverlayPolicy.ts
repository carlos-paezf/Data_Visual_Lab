import { useEffect, useRef } from 'react';

/** Paneles secundarios del armazón que el usuario puede abrir. */
export type ShellPanel = 'side' | 'metrics' | 'drawer';
export interface ShellPanelState { side: boolean; metrics: boolean; drawer: boolean; /** Detalle contextual sobre el escenario. */ detail?: boolean }

const PANEL_EL: Record<ShellPanel, string> = { side: '.side-col', metrics: '.metrics', drawer: '.drawer' };
const PANELS: readonly ShellPanel[] = ['side', 'metrics', 'drawer'];

/**
 * Política de paneles en la maquetación compacta: son superposiciones bajo demanda.
 *  - Al entrar en compacto (carga o cambio de tamaño) se cierran; al salir se restablecen los que estaban abiertos.
 *  - Se abre uno a la vez: abrir un panel cierra los demás; un detalle contextual cierra métricas y panel docente.
 *  - El foco pasa al panel abierto y vuelve a su conmutador (`data-panel-toggle`) al cerrarlo.
 * Solo cambian indicadores de presentación: la reproducción y el estado lógico del módulo no intervienen.
 */
export function useOverlayPolicy(compact: boolean, open: ShellPanelState, set: (patch: Partial<Record<ShellPanel, boolean>>) => void): void {
  const { side, metrics, drawer } = open;
  const detail = Boolean(open.detail);
  const apply = useRef(set);
  apply.current = set;
  const saved = useRef<{ side: boolean; metrics: boolean } | null>(null);
  const prev = useRef({ side: false, metrics: false, drawer: false, detail: false, compact: false });
  useEffect(() => {
    const p = prev.current;
    const now = { side, metrics, drawer, detail };
    if (compact && !p.compact) {
      saved.current = { side, metrics };
      if (side || metrics || drawer) apply.current({ side: false, metrics: false, drawer: false });
    } else if (!compact && p.compact) {
      if (saved.current) apply.current({ side: saved.current.side || side, metrics: saved.current.metrics || metrics });
      saved.current = null;
    } else if (compact) {
      const opened = (['side', 'metrics', 'drawer', 'detail'] as const).filter((k) => now[k] && !p[k]);
      const closed = PANELS.filter((k) => !now[k] && p[k]);
      if (opened.length === 1) {
        const k = opened[0];
        const close: Partial<Record<ShellPanel, boolean>> = {};
        if (k !== 'side' && k !== 'detail' && side) close.side = false;
        if (k !== 'metrics' && metrics) close.metrics = false;
        if (k !== 'drawer' && drawer) close.drawer = false;
        if (Object.keys(close).length) apply.current(close);
        if (k !== 'detail') requestAnimationFrame(() => document.querySelector<HTMLElement>(PANEL_EL[k])?.focus({ preventScroll: true }));
      } else if (closed.length === 1 && !opened.length && (!document.activeElement || document.activeElement === document.body)) {
        // El panel que contenía el foco se cerró (Esc): el foco vuelve a su conmutador en lugar de perderse.
        document.querySelector<HTMLElement>(`[data-panel-toggle="${closed[0]}"]`)?.focus({ preventScroll: true });
      }
    }
    prev.current = { ...now, compact };
  }, [compact, side, metrics, drawer, detail]);
}
