/**
 * Registro de TIPOS DE EXPERIENCIA. Cada capítulo declara el suyo (`Chapter.experience`) y el tipo dice cómo se obtiene la ejecución del
 * capítulo a partir de la variante, qué cifras del motor alimentan sus textos y dónde abre la reproducción. Ni el almacén (`store.ts`) ni el
 * modelo de vista (`view.ts`) conocen capítulos concretos: preguntan a la experiencia.
 *
 *  - `trace` (capítulos 1 a 16: los de análisis 10 a 13 leen sus datos de Variant.analysis): UNA ejecución del motor por variante; la reproducción recorre sus eventos (A10).
 *
 * El laboratorio (16) y los capítulos que lo necesiten añadirán su entrada aquí.
 * Añadir un tipo = añadir una entrada a `EXPERIENCES`; `ExperienceId` se deriva de sus claves.
 */
import type { Chapter, ChapterFacts, Variant } from '../content/chapters/common';
import { traceFacts } from './facts';
import { traceRunFor, type TraceRun } from './runs';

export interface ExperienceCtx { readonly chapter: Chapter; readonly variant: Variant }

export interface Experience {
  /** Ejecución que conduce la reproducción. */
  build(ctx: ExperienceCtx): TraceRun;
  /** Posición con la que se abre el capítulo o la variante. */
  opensAt(ctx: ExperienceCtx, total: number): number;
  /** Cifras del motor para las conclusiones y las respuestas. */
  facts(ctx: ExperienceCtx): ChapterFacts;
}

const trace: Experience = {
  build: ({ variant }) => traceRunFor(variant.scenario),
  opensAt: ({ chapter }, total) => (chapter.opens === 'end' ? total : 0),
  facts: ({ variant }) => ({ variant, facts: traceFacts(variant.scenario) }),
};

export const EXPERIENCES = { trace } as const satisfies Record<string, Experience>;
export type ExperienceId = keyof typeof EXPERIENCES;
export const experienceOf = (chapter: Chapter): Experience => EXPERIENCES[chapter.experience];
