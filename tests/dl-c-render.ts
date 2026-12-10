/**
 * Ayudante de pruebas (hallazgo R4-A1): renderiza un componente con el estado REAL del almacén.
 *
 * `renderToStaticMarkup` no ejecuta efectos y, en el servidor, un hook de zustand lee `api.getInitialState()` en lugar de `getState()`. Por eso
 * un componente conectado (`LabWorkspace`, `Controls`, `SidePanel`…) se pintaba siempre con el estado inicial y una prueba podía pasar aunque el
 * almacén estuviera roto. `getInitialState()` devuelve SIEMPRE el mismo objeto; este ayudante copia sobre él el estado vigente durante el
 * renderizado y lo restaura al terminar (también si el renderizado lanza), de modo que no contamina otras pruebas.
 */
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useDl } from '../src/simulations/data-lineage/state/store';

export function renderLive(element: ReactElement): string {
  const initial = useDl.getInitialState() as unknown as Record<string, unknown>;
  const saved = { ...initial };
  Object.assign(initial, useDl.getState());
  try {
    return renderToStaticMarkup(element);
  } finally {
    for (const k of Object.keys(initial)) delete initial[k];
    Object.assign(initial, saved);
  }
}
