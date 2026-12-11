/**
 * Ayudante de pruebas: renderiza un componente con el estado REAL del almacén de Gobernanza de datos (véase `dl-c-render.ts`).
 * `renderToStaticMarkup` no ejecuta efectos y un hook de zustand lee `getInitialState()` en el servidor: se copia el estado vigente
 * sobre él durante el renderizado y se restaura al terminar.
 */
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useDg } from '../src/simulations/data-governance/state/store';

export function renderLive(element: ReactElement): string {
  const initial = useDg.getInitialState() as unknown as Record<string, unknown>;
  const saved = { ...initial };
  Object.assign(initial, useDg.getState());
  try {
    return renderToStaticMarkup(element);
  } finally {
    for (const k of Object.keys(initial)) delete initial[k];
    Object.assign(initial, saved);
  }
}

/** Texto visible de un fragmento de marcado (sin etiquetas ni atributos), con las entidades básicas resueltas. */
export const textOf = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
