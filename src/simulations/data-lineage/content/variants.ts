/**
 * Etiquetas de las variantes de un capítulo y referencias a ellas desde los textos de las preguntas (hallazgo C1).
 *
 * El selector de variantes muestra la etiqueta propia de cada una (`label`) y, bajo el candado de evaluación, un rótulo neutro («Variante B»)
 * que no delata el escenario. Una pregunta nunca escribe a mano el nombre de una variante («E6», «Incidente 5»…): escribe la marca
 * `{{v:ID}}` y `resolveVariantRefs` la sustituye por la etiqueta que el estudiante ve EN ESE MODO, de modo que pregunta y selector dicen lo mismo.
 */
import type { Chapter } from './chapters/common';

/** Rótulo neutro de una variante bajo el candado: la letra sigue el orden de las variantes del capítulo. */
export function variantTag(chapter: Pick<Chapter, 'variants' | 'variantNoun'>, variantId: string): string {
  const i = Math.max(0, chapter.variants.findIndex((v) => v.id === variantId));
  return `${chapter.variantNoun ?? 'Variante'} ${String.fromCharCode(65 + i)}`;
}

/** Texto de cada opción del selector de variantes en el modo dado (el que usa la cabecera). */
export function variantOptionLabel(chapter: Pick<Chapter, 'variants' | 'variantNoun'>, variantId: string, locked: boolean): string {
  const v = chapter.variants.find((x) => x.id === variantId);
  return locked || !v ? variantTag(chapter, variantId) : v.label;
}

/** Marca de referencia a una variante dentro de un texto de pregunta. */
export const VARIANT_REF = /\{\{v:([^}]+)\}\}/g;

/** Sustituye cada `{{v:ID}}` por «etiqueta del selector» en el modo dado. Una variante inexistente queda marcada con `?` (lo detecta una prueba). */
export function resolveVariantRefs(text: string, chapter: Pick<Chapter, 'variants' | 'variantNoun'>, locked: boolean): string {
  return text.replace(VARIANT_REF, (_m, id: string) => (chapter.variants.some((v) => v.id === id) ? `«${variantOptionLabel(chapter, id, locked)}»` : '«?»'));
}
