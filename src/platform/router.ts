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
 * Navegación real (enlace, barra de direcciones, atrás, adelante): número de secuencia y fragmento de DESTINO.
 *
 * - `seq`: `replaceHash` cambia la URL sin avisar a React; si la instantánea fuese solo el fragmento, volver a uno
 *   igual al último que React vio (p. ej. un enlace al capítulo 1 después de que la URL se sustituyera por el 3) no
 *   produciría un render nuevo.
 * - `hash` se toma del evento (`HashChangeEvent.newURL`), no de `location` al renderizar: en WebKit `hashchange` se
 *   despacha en una tarea posterior y, entretanto, un `replaceHash` pendiente podía sobrescribir el destino.
 */
interface NavSnapshot { seq: number; hash: string }
let nav: NavSnapshot | null = null;
/** Último fragmento que la aplicación conoce (navegado o sustituido por ella). */
let known: string | null = null;
const current = (): NavSnapshot => {
  if (!nav) { nav = { seq: 0, hash: window.location.hash }; known = nav.hash; }
  // Una URL distinta de la última conocida que no cambió la propia aplicación es una navegación cuyo evento no se
  // ha visto (p. ej. llegó antes de que React se suscribiera): se trata como tal. Si el evento llega después, se
  // aplica de nuevo el mismo destino, lo que es idempotente.
  else if (window.location.hash !== known) navigated(window.location.hash);
  return nav;
};
// Sin pasar por `current()`: su reconciliación volvería a llamar aquí antes de actualizar `known`.
const navigated = (hash: string) => { nav = { seq: (nav?.seq ?? 0) + 1, hash }; known = hash; };

const subscribe = (notify: () => void) => {
  const onHash = (e: HashChangeEvent) => {
    let hash = window.location.hash;
    try { hash = new URL(e.newURL).hash; } catch { /* newURL ausente: se usa location */ }
    navigated(hash);
    notify();
  };
  const onPop = () => { navigated(window.location.hash); notify(); };
  window.addEventListener('hashchange', onHash);
  window.addEventListener('popstate', onPop);
  return () => { window.removeEventListener('hashchange', onHash); window.removeEventListener('popstate', onPop); };
};

/** Navegación actual: la ruta de destino y un número que cambia en cada navegación real. */
export interface Navigation { seq: number; route: Route }

const SERVER_NAV: NavSnapshot = { seq: 0, hash: '' };

export function useNavigation(): Navigation {
  const snap = useSyncExternalStore(subscribe, current, () => SERVER_NAV);
  return { seq: snap.seq, route: parseRoute(snap.hash) };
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
 * capítulo, la variante o el modo que el usuario eligió dentro del simulador. Así recargar conserva el lugar y no
 * hay bucle: el router solo reacciona a navegación real (enlaces, atrás, adelante, escritura en la barra).
 */
/** Fragmento cuya sustitución quedó aplazada porque el navegador la rechazó (ver `replaceHash`). */
let deferred: string | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
const RETRY_MS = 1000;

export function replaceHash(fragment: string): void {
  deferred = null;
  if (window.location.hash === fragment) return;
  // Hay una navegación cuyo evento aún no se ha procesado (la URL ya no es la que la aplicación conoce): no se
  // sobrescribe; al procesarse, el módulo aplicará ese destino y volverá a reflejar su estado.
  if (known !== null && window.location.hash !== known) return;
  try {
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}${fragment}`);
  } catch {
    // Los navegadores limitan la frecuencia de `replaceState` (WebKit: 100 llamadas cada 10 s) y lanzan
    // `SecurityError` al superarla. Reflejar el estado en la URL es secundario: la URL actual sigue siendo válida,
    // así que se aplaza el intento (solo el último fragmento) en lugar de romper el simulador.
    deferred = fragment;
    retryTimer ??= setTimeout(() => {
      retryTimer = null;
      if (deferred !== null) replaceHash(deferred);
    }, RETRY_MS);
    return;
  }
  known = window.location.hash; // normalizado por el navegador
}
