import type { Mode } from '../modes/modes';

/**
 * Contrato de enlaces profundos (docs/github-pages.md). TypeScript puro, sin React ni DOM: lo usan el router de la
 * plataforma, el hook de los simuladores, los manifiestos de cada módulo y el generador de `catalog.json` en Node.
 */

/** Modos docentes tal como se escriben en la URL. `laboratory` corresponde al modo interno `lab`. */
export const LINK_MODES = ['presentation', 'exploration', 'laboratory', 'evaluation'] as const;
export type LinkMode = (typeof LINK_MODES)[number];

export const isLinkMode = (v: string): v is LinkMode => (LINK_MODES as readonly string[]).includes(v);
export const toMode = (m: LinkMode): Mode => (m === 'laboratory' ? 'lab' : m);
export const toLinkMode = (m: Mode): LinkMode => (m === 'lab' ? 'laboratory' : m);

/** Destino dentro de un simulador. Todo es opcional: sin parámetros se abre el simulador tal como esté. */
export interface LinkParams {
  chapter?: string;
  variant?: string;
  mode?: LinkMode;
}

/**
 * Valores admitidos para `chapter` y `variant`: identificadores cortos. Incluye `|` y `:` porque algunos
 * identificadores reales de variante los usan (p. ej. `R05|INT-01` en Data Quality).
 */
export const LINK_VALUE = /^[A-Za-z0-9._|:-]{1,64}$/;
/** Identificador de simulador: el mismo formato que las carpetas de `src/simulations/`. */
export const SIMULATION_ID = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

/** Enlace canónico (fragmento, relativo al documento) a un simulador y, opcionalmente, capítulo, variante y modo. */
export function simulationHref(id: string, params: LinkParams = {}): string {
  const q = new URLSearchParams();
  if (params.chapter) q.set('chapter', params.chapter);
  if (params.variant) q.set('variant', params.variant);
  if (params.mode) q.set('mode', params.mode);
  const query = q.toString();
  return `#/sim/${id}${query ? `?${query}` : ''}`;
}

/** Variante de un capítulo, tal como la ve el usuario fuera del candado de evaluación. */
export interface ManifestVariant { id: string; title: string }

/** Capítulo publicado: identificador estable (no la posición), título y objetivos de aprendizaje. */
export interface ManifestChapter {
  id: string;
  title: string;
  objectives: readonly string[];
  /** Variantes seleccionables en este capítulo; la primera es la predeterminada. Vacío si no tiene. */
  variants: readonly ManifestVariant[];
}

/**
 * Manifiesto de enlaces de un simulador, derivado de su contenido canónico (sus archivos de capítulos), nunca
 * mantenido a mano. No contiene preguntas, respuestas, explicaciones ni códigos.
 */
export interface LinkManifest {
  chapters: readonly ManifestChapter[];
  modes: readonly LinkMode[];
}

/** Variantes válidas de un capítulo del manifiesto (vacío si el capítulo no existe). */
export const variantsOf = (manifest: LinkManifest, chapterId: string): readonly ManifestVariant[] =>
  manifest.chapters.find((c) => c.id === chapterId)?.variants ?? [];
