import { toLinkMode, type LinkManifest } from '../../shared/links/links';
import type { Mode } from '../../shared/modes/modes';
import { CHAPTERS, variantsOf } from './content/chapters';

/** Modos que ofrece Data Lineage: el laboratorio es el capítulo 16, no un modo. Fuente única para el almacén y el manifiesto. */
export const DL_MODES: readonly Mode[] = ['presentation', 'exploration', 'evaluation'];

/**
 * Manifiesto de enlaces del módulo, derivado del contenido canónico (capítulos y variantes). TypeScript puro: sin
 * React, CSS ni almacén. Las variantes siguen el orden del selector de la cabecera; la primera es la que el almacén
 * elige al entrar al capítulo. Sin preguntas, respuestas ni explicaciones.
 */
export const linkManifest: LinkManifest = {
  chapters: CHAPTERS.map((c) => ({
    id: String(c.id),
    title: c.title,
    objectives: [c.objective],
    // El selector de variantes solo se dibuja con más de una.
    variants: variantsOf(c).length > 1 ? variantsOf(c).map((v) => ({ id: v.id, title: v.label })) : [],
  })),
  modes: DL_MODES.map(toLinkMode),
};
