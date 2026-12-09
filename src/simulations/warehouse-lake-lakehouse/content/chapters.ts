import { ch01 } from './chapters/ch01';
import { ch09 } from './chapters/ch09';
import type { Chapter, ChapterModule, Variant } from './chapters/common';

export type { Chapter, ChapterFacts, StageId, Variant, WllQuestion } from './chapters/common';

/**
 * Capítulos implementados (Incremento C: la primera experiencia vertical). Los demás se declaran en `PENDING_CHAPTERS` y NO se muestran:
 * no hay capítulos vacíos en el selector. Añadir un capítulo = añadir su módulo a `CHAPTER_MODULES` y quitarlo de `PENDING_CHAPTERS`.
 */
export const CHAPTER_MODULES: readonly ChapterModule[] = [ch01, ch09];
export const CHAPTERS: readonly Chapter[] = CHAPTER_MODULES.map((m) => m.chapter);

/** Capítulos de la especificación (X) pendientes de los Incrementos D y E. Solo declaración: sin contenido ni interfaz. */
export const PENDING_CHAPTERS: readonly { readonly id: number; readonly title: string }[] = [
  { id: 2, title: 'Tipos de datos y almacenamiento' }, { id: 3, title: 'Data Warehouse' }, { id: 4, title: 'Data Lake' }, { id: 5, title: 'Lakehouse' },
  { id: 6, title: 'Formatos' }, { id: 7, title: 'Particionamiento' }, { id: 8, title: 'Catálogos y metadatos' }, { id: 10, title: 'Transacciones' },
  { id: 11, title: 'Concurrencia' }, { id: 12, title: 'Versionado y time travel' }, { id: 13, title: 'Escrituras y compactación' },
  { id: 14, title: 'Rendimiento y costos' }, { id: 15, title: 'Gobernanza y decisión arquitectónica' }, { id: 16, title: 'Laboratorio' },
];

export const chapterOptionLabel = (c: Chapter): string => `${c.id}. ${c.title}`;
export const isAvailableChapter = (id: number): boolean => CHAPTERS.some((c) => c.id === id);
export const chapterById = (id: number): Chapter => CHAPTERS.find((c) => c.id === id) ?? CHAPTERS[0];
export const variantsOf = (c: Chapter): readonly Variant[] => c.variants;
export const variantOf = (c: Chapter, id: string | null): Variant => c.variants.find((v) => v.id === id) ?? c.variants[0];
