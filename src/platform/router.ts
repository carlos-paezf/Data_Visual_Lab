import { useSyncExternalStore } from 'react';
import { isLinkMode, LINK_VALUE, SIMULATION_ID, simulationHref, type LinkMode, type LinkParams } from '../shared/links/links';

export { simulationHref };
export type { LinkMode, LinkParams };

/**
 * Rutas del shell (contrato en docs/github-pages.md). Se usa el fragmento (#) para funcionar sin servidor ni
 * reescritura de URL, también desde un subdirectorio de GitHub Pages:
 *
 *   #/                                          biblioteca
 *   #/sim/<id>                                  simulador
 *   #/sim/<id>?chapter=<c>                      capítulo
 *   #/sim/<id>?chapter=<c>&variant=<v>          capítulo y variante
 *   #/sim/<id>?chapter=<c>&mode=<m>             capítulo y modo docente
 *
 * Los parámetros viven dentro del fragmento: nunca llegan al servidor. El parser es estricto: identificadores
 * acotados, sin claves repetidas, y cualquier parámetro desconocido o mal formado se informa como rechazado (la ruta
 * sigue siendo utilizable sin él). Las URL no transportan respuestas ni códigos del candado.
 */

/** Parámetro rechazado por el parser, con el motivo en lenguaje llano. */
export interface RejectedParam { key: string; reason: string }

export type Route =
  | { name: 'library' }
  | { name: 'simulation'; id: string; params: LinkParams; rejected: RejectedParam[] }
  /** Fragmento que no corresponde a ninguna ruta (p. ej. `#/otra-cosa` o un identificador mal formado). */
  | { name: 'invalid'; hash: string };

export const LIBRARY_HREF = '#/';

const MODE_ALIASES: Record<string, LinkMode> = { lab: 'laboratory' };
const MAX_HASH = 512;
const DUPLICATE = 'aparece más de una vez';

export function parseRoute(hash: string): Route {
  if (hash === '' || hash === '#' || hash === '#/') return { name: 'library' };
  if (hash.length > MAX_HASH) return { name: 'invalid', hash: `${hash.slice(0, 60)}…` };
  const match = /^#\/sim\/([^/?#]*)\/?(?:\?([^#]*))?$/.exec(hash);
  if (!match || !SIMULATION_ID.test(match[1])) return { name: 'invalid', hash };
  const params: LinkParams = {};
  const rejected: RejectedParam[] = [];
  const seen = new Set<string>();
  for (const [key, raw] of new URLSearchParams(match[2] ?? '')) {
    if (seen.has(key)) {
      // Un parámetro repetido invalida también su primer valor: no se adivina cuál quería el autor del enlace.
      if (!rejected.some((r) => r.key === key && r.reason === DUPLICATE)) rejected.push({ key, reason: DUPLICATE });
      delete params[key as keyof LinkParams];
      continue;
    }
    seen.add(key);
    if (key !== 'chapter' && key !== 'variant' && key !== 'mode') { rejected.push({ key: key.slice(0, 32), reason: 'no es un parámetro reconocido' }); continue; }
    if (!LINK_VALUE.test(raw)) { rejected.push({ key, reason: 'tiene un valor mal formado' }); continue; }
    if (key === 'mode') {
      const mode = MODE_ALIASES[raw] ?? raw;
      if (isLinkMode(mode)) params.mode = mode; else rejected.push({ key, reason: `«${raw}» no es un modo docente` });
    } else {
      params[key] = raw;
    }
  }
  return { name: 'simulation', id: match[1], params, rejected };
}

/**
 * Contador de navegaciones. `replaceHash` cambia la URL sin avisar a React; si la instantánea fuese el fragmento,
 * volver a un fragmento igual al último que React vio (p. ej. pulsar un enlace al capítulo 1 después de que la URL
 * se sustituyera por el capítulo 3) no produciría un render nuevo. El contador cambia en cada navegación real.
 */
let navigations = 0;
const subscribe = (notify: () => void) => {
  const onNavigate = () => { navigations++; notify(); };
  window.addEventListener('hashchange', onNavigate);
  window.addEventListener('popstate', onNavigate);
  return () => { window.removeEventListener('hashchange', onNavigate); window.removeEventListener('popstate', onNavigate); };
};

/** Navegación actual: la ruta y un número que cambia en cada navegación real (enlaces, atrás, adelante). */
export interface Navigation { seq: number; route: Route }

export function useNavigation(): Navigation {
  const seq = useSyncExternalStore(subscribe, () => navigations, () => 0);
  return { seq, route: parseRoute(typeof window === 'undefined' ? '' : window.location.hash) };
}

export function useRoute(): Route {
  return useNavigation().route;
}

/**
 * URL absoluta del destino, construida con el origen y la ruta reales del documento (sin dominio fijo):
 * sirve igual en localhost, en una vista previa o en GitHub Pages bajo /Data_Visual_Lab/.
 */
export function absoluteHref(fragment: string, location: Pick<Location, 'origin' | 'pathname' | 'search'> = window.location): string {
  return `${location.origin}${location.pathname}${location.search}${fragment}`;
}

/**
 * Sustituye el fragmento sin crear una entrada de historial ni disparar `hashchange`: refleja en la URL el
 * capítulo o la variante que el usuario eligió dentro del simulador. Así recargar conserva el lugar y no hay
 * bucle: el router solo reacciona a navegación real (enlaces, atrás, adelante, escritura en la barra).
 */
export function replaceHash(fragment: string): void {
  if (window.location.hash === fragment) return;
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}${fragment}`);
}
