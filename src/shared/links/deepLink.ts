import { createContext, useContext, useEffect, useRef, useSyncExternalStore } from 'react';
import type { Mode } from '../modes/modes';
import { simulationHref, toLinkMode, toMode, variantsOf, type LinkManifest, type LinkParams } from './links';

/**
 * Enlaces profundos dentro de un simulador (docs/github-pages.md).
 *
 * La plataforma entrega la petición de la URL por contexto; el módulo la aplica a su propio almacén con
 * `useDeepLink`, que valida contra el manifiesto del módulo y usa SOLO las acciones públicas del almacén
 * (las mismas que la interfaz). Reglas:
 *
 *  - Orden: capítulo, luego variante (depende del capítulo) y luego modo.
 *  - Nunca se desbloquean respuestas. Con una evaluación en curso el enlace no cambia el modo (salir de ella
 *    sigue exigiendo el código del docente en la interfaz).
 *  - Sin bucles: la petición se aplica una vez por navegación (`seq`); el estado del almacén se refleja en la URL
 *    con `replaceState`, que no crea historial ni dispara `hashchange`.
 *  - Con el candado de evaluación puesto la URL y el enlace copiado omiten la variante: su identificador puede
 *    nombrar la respuesta (el selector del armazón también la oculta).
 */

/** Estado de navegación del módulo: lo que el enlace puede expresar. */
export interface LinkState {
  chapter: string;
  variant: string | null;
  mode: Mode;
  locked: boolean;
}

/** Lo que un módulo expone para enlazarse. Debe ser estable (constante del módulo). */
export interface DeepLinkBinding {
  manifest: LinkManifest;
  read(): LinkState;
  subscribe(listener: () => void): () => void;
  /** Acciones públicas del almacén; `false` = rechazada. `void` se trata como aceptada. */
  setChapter(id: string): boolean | void;
  setVariant(id: string): boolean | void;
  /** Cambio de modo SIN código: con una evaluación protegida el almacén lo rechaza. */
  setMode(mode: Mode): boolean | void;
  /**
   * Opcional (por omisión `false`: los módulos que no lo declaran no cambian). Con `true`, `applyLink` rechaza el parámetro `variant` cuando el
   * candado está puesto o el mismo enlace entra en evaluación (`mode=evaluation`): el identificador de una variante puede nombrar la respuesta
   * y, como la variante se aplica antes que el modo, el módulo no podría rechazarla por sí solo.
   */
  hideVariantWhenLocked?: boolean;
}

/** Aplica una petición. Devuelve los motivos de rechazo en lenguaje llano (vacío si se aplicó entera). */
export function applyLink(binding: DeepLinkBinding, params: LinkParams): string[] {
  const rejected: string[] = [];
  const { manifest } = binding;
  if (params.chapter !== undefined) {
    if (!manifest.chapters.some((c) => c.id === params.chapter)) rejected.push(`el capítulo «${params.chapter}» no existe en esta simulación`);
    else if (binding.read().chapter !== params.chapter && binding.setChapter(params.chapter) === false) rejected.push(`no se pudo abrir el capítulo «${params.chapter}»`);
  }
  if (params.variant !== undefined) {
    const chapter = binding.read().chapter;
    const entersEvaluation = params.mode !== undefined && manifest.modes.includes(params.mode) && toMode(params.mode) === 'evaluation';
    // El identificador pedido no se repite en el mensaje: con el candado puesto podría nombrar la respuesta. Con el candado (o entrando en él en este
    // mismo enlace) el motivo es neutro e igual exista o no la variante, para que el rechazo no sirva de oráculo.
    if (binding.hideVariantWhenLocked === true && (binding.read().locked || entersEvaluation)) rejected.push('con la evaluación protegida el enlace no fija la variante');
    else if (!variantsOf(manifest, chapter).some((v) => v.id === params.variant)) rejected.push(`la variante indicada no existe en el capítulo ${chapter}`);
    else if (binding.read().variant !== params.variant && binding.setVariant(params.variant) === false) rejected.push('no se pudo seleccionar la variante indicada');
  }
  if (params.mode !== undefined) {
    const target = toMode(params.mode);
    const current = binding.read().mode;
    if (!manifest.modes.includes(params.mode)) rejected.push(`esta simulación no ofrece el modo «${params.mode}»`);
    else if (current === 'evaluation' && target !== 'evaluation') rejected.push('hay una evaluación en curso: el enlace no cambia el modo');
    else if (current !== target && binding.setMode(target) === false) rejected.push(`no se pudo cambiar al modo «${params.mode}»`);
  }
  return rejected;
}

export type LinkScope = 'simulation' | 'chapter' | 'full';

/** Parámetros del enlace para un alcance. La variante nunca se incluye con el candado de evaluación puesto. */
export function linkParams(manifest: LinkManifest, s: LinkState, scope: LinkScope): LinkParams {
  if (scope === 'simulation') return {};
  if (scope === 'chapter') return { chapter: s.chapter };
  const showVariant = !s.locked && s.variant !== null && variantsOf(manifest, s.chapter).some((v) => v.id === s.variant);
  return { chapter: s.chapter, variant: showVariant ? s.variant! : undefined, mode: toLinkMode(s.mode) };
}

/**
 * Fragmento que refleja el estado en la barra de direcciones. Explícito: capítulo, modo y, sin candado, la variante
 * si el capítulo tiene variantes seleccionables. Así cada entrada del historial describe un estado completo y volver
 * a ella con «atrás» lo restaura (una URL que omitiera el modo o la variante «conservaría» el de la pestaña).
 * Variantes únicas que el selector no muestra no se escriben: no serían un parámetro válido del enlace.
 */
export function canonicalHash(simulationId: string, manifest: LinkManifest, s: LinkState): string {
  return simulationHref(simulationId, linkParams(manifest, s, 'full'));
}

/** Petición de la URL para el simulador montado. `seq` cambia en cada navegación real. */
export interface DeepLinkRequest { simulationId: string; params: LinkParams; seq: number }

/** Lo que la plataforma ofrece al módulo montado. */
export interface DeepLinkHost {
  request: DeepLinkRequest;
  /** Resultado de aplicar la petición `seq`. */
  onApplied(seq: number, rejected: string[]): void;
  /** Refleja el estado del módulo en la URL sin crear historial. */
  replaceHash(fragment: string): void;
  /** URL absoluta de un fragmento con el origen y la ruta reales del documento. */
  absoluteHref(fragment: string): string;
  /** Estado publicado por el módulo (lo lee «Copiar enlace»). */
  published: PublishedLink;
}

/** Almacén mínimo del último estado publicado por el módulo montado. */
export class PublishedLink {
  private value: { manifest: LinkManifest; state: LinkState } | null = null;
  private listeners = new Set<() => void>();
  get = () => this.value;
  set(value: { manifest: LinkManifest; state: LinkState } | null) { this.value = value; this.listeners.forEach((l) => l()); }
  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
}

export const DeepLinkContext = createContext<DeepLinkHost | null>(null);
export const useDeepLinkHost = () => useContext(DeepLinkContext);

const stateKey = (s: LinkState) => `${s.chapter}|${s.variant ?? ''}|${s.mode}|${s.locked ? 1 : 0}`;

/**
 * Conecta el módulo con la URL. Sin plataforma (pruebas que montan el módulo solo) no hace nada.
 * `binding` debe ser estable: una constante del módulo.
 */
export function useDeepLink(binding: DeepLinkBinding): void {
  const host = useDeepLinkHost();
  // Instantánea estable del estado relevante (cadena): solo vuelve a renderizar cuando cambia algo enlazable.
  const key = useSyncExternalStore(binding.subscribe, () => stateKey(binding.read()), () => '');
  const applied = useRef<number | null>(null);
  const seq = host?.request.seq ?? null;

  useEffect(() => {
    if (!host || seq === null || applied.current === seq) return;
    applied.current = seq;
    host.onApplied(seq, applyLink(binding, host.request.params));
    // Solo una vez por navegación: `seq` identifica la petición.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host, seq, binding]);

  useEffect(() => {
    if (!host || applied.current === null) return;
    const state = binding.read();
    host.published.set({ manifest: binding.manifest, state });
    host.replaceHash(canonicalHash(host.request.simulationId, binding.manifest, state));
  }, [host, key, seq, binding]);

  const published = host?.published;
  useEffect(() => () => published?.set(null), [published]);
}

/** Estado publicado por el módulo montado (null si no hay módulo enlazado). */
export function usePublishedLink() {
  const host = useDeepLinkHost();
  const fallback = useRef(new PublishedLink()).current;
  const source = host?.published ?? fallback;
  return useSyncExternalStore(source.subscribe, source.get, () => null);
}
