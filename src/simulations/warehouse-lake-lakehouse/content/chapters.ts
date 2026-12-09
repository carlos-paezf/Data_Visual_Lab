import { ch01 } from './chapters/ch01';
import { ch02 } from './chapters/ch02';
import { ch03 } from './chapters/ch03';
import { ch04 } from './chapters/ch04';
import { ch05 } from './chapters/ch05';
import { ch06 } from './chapters/ch06';
import { ch08 } from './chapters/ch08';
import { ch07 } from './chapters/ch07';
import { ch09 } from './chapters/ch09';
import type { Chapter, ChapterModule, Variant } from './chapters/common';

export type { Chapter, ChapterFacts, StageId, Variant, WllQuestion } from './chapters/common';

/**
 * CÓMO AÑADIR UN CAPÍTULO (Incrementos D y E)
 *  1. Escenario: si el capítulo necesita una ejecución nueva, un constructor en `integration/scenarios-<x>.ts` que use el motor real
 *     (B1/B2; nunca cifras escritas a mano), registrado en `EXTENSION_BUILDERS` de `integration/index.ts` con un id `D<n>-…`/`E<n>-…`.
 *  2. Contenido: `content/chapters/chNN.ts` exporta un `ChapterModule` (capítulo, variantes justificadas, ≤ 2 conceptos núcleo, preguntas con
 *     candado y `elementKeys`). Cada variante apunta a su escenario (`scenario` + `options.variantId`) y declara el perfil de la ejecución (`focus`).
 *     `experience` elige cómo se construyen las ejecuciones (`state/experiences.ts`): `run` sirve a cualquier capítulo de ejecución única.
 *  3. Registro: añadir el módulo a `CHAPTER_MODULES` (orden por número) y quitarlo de `PENDING_CHAPTERS`.
 *  4. Glosario: términos núcleo nuevos en `src/shared/glossary/glossary.ts` (módulo `warehouse-lake-lakehouse`) y regenerar `docs/glosario.md`.
 *
 * CÓMO AÑADIR UNA VISTA
 *  1. Entrada en `STAGE_REGISTRY` (`content/stages.ts`): de ahí se deriva `StageId`.
 *  2. Componente `components/views/<Nombre>.tsx` con props `StageViewProps` (recibe el modelo de vista ya calculado, K2; bajo el candado oculta
 *     lo que declare cada pregunta en `reveals` con `<Masked />`) y su línea en `STAGE_COMPONENTS` de `components/Stage.tsx` (el compilador la exige).
 *  3. Estilos bajo `.wll` en `styles/` (el módulo importa cada archivo desde `app/App.tsx`).
 *  4. Listar el id en `Chapter.stages` del capítulo que la ofrece (varias vistas → pestañas).
 */
export const CHAPTER_MODULES: readonly ChapterModule[] = [ch01, ch02, ch03, ch04, ch05, ch06, ch07, ch08, ch09];
export const CHAPTERS: readonly Chapter[] = CHAPTER_MODULES.map((m) => m.chapter);

/** Capítulos de la especificación (X) pendientes. Solo declaración: sin contenido ni interfaz, y NO se muestran en el selector. */
export const PENDING_CHAPTERS: readonly { readonly id: number; readonly title: string }[] = [
  { id: 10, title: 'Transacciones' },
  { id: 11, title: 'Concurrencia' }, { id: 12, title: 'Versionado y time travel' }, { id: 13, title: 'Escrituras y compactación' },
  { id: 14, title: 'Rendimiento y costos' }, { id: 15, title: 'Gobernanza y decisión arquitectónica' }, { id: 16, title: 'Laboratorio' },
];

export const chapterOptionLabel = (c: Chapter): string => `${c.id}. ${c.title}`;
export const isAvailableChapter = (id: number): boolean => CHAPTERS.some((c) => c.id === id);
export const chapterById = (id: number): Chapter => CHAPTERS.find((c) => c.id === id) ?? CHAPTERS[0];
export const variantsOf = (c: Chapter): readonly Variant[] => c.variants;
export const variantOf = (c: Chapter, id: string | null): Variant => c.variants.find((v) => v.id === id) ?? c.variants[0];
