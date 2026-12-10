import { ch01 } from './chapters/ch01';
import { ch02 } from './chapters/ch02';
import { ch03 } from './chapters/ch03';
import type { Chapter, ChapterModule, Variant } from './chapters/common';

export type { Chapter, ChapterFacts, DlQuestion, StageId, TeacherGuide, Variant } from './chapters/common';

/**
 * CÓMO AÑADIR UN CAPÍTULO (capítulos 4 a 16)
 *  1. Escenario: los escenarios S0 y E1–E8 y los incidentes ya son configuraciones del dominio (`domain/data/scenario.ts`, `domain/incidents.ts`).
 *     Una variante elige uno (`scenario`) y la selección con la que se abre cada vista; nunca cifras escritas a mano.
 *  2. Contenido: `content/chapters/chNN.ts` exporta un `ChapterModule` (capítulo, variantes justificadas, ≤ 2 conceptos núcleo, guía docente,
 *     preguntas con `evidence`/`reveals`, `elementKeys`). Los textos salen de `state/facts.ts`.
 *  3. Registro: añadirlo a `CHAPTER_MODULES` (orden por número).
 *  4. Glosario: términos nuevos en `src/shared/glossary/dl/` (importados una sola vez desde `glossary.ts`).
 *
 * CÓMO AÑADIR UNA VISTA
 *  1. Entrada en `STAGE_REGISTRY` (`content/stages.ts`): de ahí se deriva `StageId`.
 *  2. Modelo puro en `state/model.ts` (sin React) y componente `components/views/<Nombre>.tsx` con `StageViewProps`; su línea en
 *     `STAGE_COMPONENTS` de `components/Stage.tsx` (el compilador la exige). Bajo el candado oculta lo que declare `reveals` con `<Masked />`.
 *  3. Estilos bajo `.dl` en `styles/` (el módulo importa cada archivo desde `app/App.tsx`).
 *  4. Listar el id en `Chapter.stages` del capítulo que la ofrece (varias vistas → pestañas).
 */
export const CHAPTER_MODULES: readonly ChapterModule[] = [ch01, ch02, ch03];
export const CHAPTERS: readonly Chapter[] = CHAPTER_MODULES.map((m) => m.chapter);

/** Capítulos de la especificación (§1) todavía sin implementar. */
export const PENDING_CHAPTERS: readonly { readonly id: number; readonly title: string }[] = [
  { id: 4, title: 'Linaje de columnas' }, { id: 5, title: 'Linaje de registros y celdas' }, { id: 6, title: 'Transformaciones y dependencias' },
  { id: 7, title: 'Joins y cardinalidad' }, { id: 8, title: 'Agregaciones e indicadores' }, { id: 9, title: 'Linaje de procesos y ejecuciones' },
  { id: 10, title: 'Versionado y linaje temporal' }, { id: 11, title: 'Análisis de impacto' }, { id: 12, title: 'Causa raíz y propagación de errores' },
  { id: 13, title: 'Linaje incompleto e incertidumbre' }, { id: 14, title: 'Gobernanza, privacidad y auditoría' },
  { id: 15, title: 'Linaje automatizado y estándares' }, { id: 16, title: 'Laboratorio experimental' },
];

export const chapterOptionLabel = (c: Chapter): string => `${c.id}. ${c.title}`;
export const isAvailableChapter = (id: number): boolean => CHAPTERS.some((c) => c.id === id);
export const chapterById = (id: number): Chapter => CHAPTERS.find((c) => c.id === id) ?? CHAPTERS[0];
export const variantsOf = (c: Chapter): readonly Variant[] => c.variants;
export const variantOf = (c: Chapter, id: string | null): Variant => c.variants.find((v) => v.id === id) ?? c.variants[0];
