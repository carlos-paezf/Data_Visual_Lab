import { useSyncExternalStore } from 'react';

/** Rutas del shell. Se usa el fragmento (#) para funcionar sin servidor ni reescritura de URL. */
export type Route = { name: 'library' } | { name: 'simulation'; id: string };

export const LIBRARY_HREF = '#/';
export const simulationHref = (id: string) => `#/sim/${id}`;

export function parseRoute(hash: string): Route {
  const match = /^#\/sim\/([a-z0-9-]+)\/?$/.exec(hash);
  return match ? { name: 'simulation', id: match[1] } : { name: 'library' };
}

const subscribe = (notify: () => void) => {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
};

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return parseRoute(hash);
}
