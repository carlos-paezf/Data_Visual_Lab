import { ch01 } from './chapters/ch01';
import type { Chapter, ChapterModule, Variant } from './chapters/common';

export type { Chapter, ChapterFacts, DgQuestion, StageId, TeacherGuide, Variant } from './chapters/common';

/**
 * CÓMO AÑADIR UN CAPÍTULO (Incremento D)
 *  1. Guion: añadir su clave a `ScenarioKey` y su lista de casos de la matriz a `SCRIPT` (`state/run.ts`). Una variante elige la
 *     solicitud (`request`); nunca cifras escritas a mano: los textos salen de `engineModel`.
 *  2. Contenido: `content/chapters/chNN.ts` exporta un `ChapterModule` (capítulo, variantes justificadas, ≤ 2 conceptos núcleo, guía
 *     docente, preguntas con `evidence`/`reveals`/`leaks` cortos, `elementKeys`).
 *  3. Registro: añadirlo a `CHAPTER_MODULES` y quitarlo de `PENDING_CHAPTERS`.
 *  4. Glosario: términos nuevos en `src/shared/glossary/dg/`.
 *
 * CÓMO AÑADIR UNA VISTA
 *  1. Entrada en `STAGE_REGISTRY` (`content/stages.ts`): de ahí se deriva `StageId`.
 *  2. Modelo puro en `state/model.ts` (sin React) y componente `components/views/<Nombre>.tsx` con `StageViewProps`; su línea en
 *     `STAGE_COMPONENTS` de `components/Stage.tsx` (el compilador la exige). Bajo el candado oculta lo que declare `reveals`.
 *  3. Estilos bajo `.dg` en `styles/dg.css`.
 *  4. Listar el id en `Chapter.stages` del capítulo que la ofrece.
 */
export const CHAPTER_MODULES: readonly ChapterModule[] = [ch01];
export const CHAPTERS: readonly Chapter[] = CHAPTER_MODULES.map((m) => m.chapter);

/** Capítulos de la especificación (§1) todavía sin contenido: se registran como pendientes y no se ofrecen en el selector. */
export const PENDING_CHAPTERS: readonly { readonly id: number; readonly title: string }[] = [
  { id: 2, title: 'Roles y matriz RACI' },
  { id: 3, title: 'Catálogo y metadatos' },
  { id: 4, title: 'Clasificación de información' },
  { id: 5, title: 'Políticas y estándares' },
  { id: 6, title: 'RBAC y ABAC' },
  { id: 7, title: 'Privacidad y finalidad' },
  { id: 8, title: 'Minimización' },
  { id: 9, title: 'Enmascaramiento, anonimización y seudonimización' },
  { id: 10, title: 'Ciclo de vida y retención' },
  { id: 11, title: 'Contratos y responsabilidades' },
  { id: 12, title: 'Calidad como control' },
  { id: 13, title: 'Linaje y auditoría' },
  { id: 14, title: 'Incidentes y excepciones' },
  { id: 15, title: 'Indicadores y madurez' },
  { id: 16, title: 'Laboratorio experimental' },
];

export const chapterOptionLabel = (c: Chapter): string => `${c.id}. ${c.title}`;
export const isAvailableChapter = (id: number): boolean => CHAPTERS.some((c) => c.id === id);
export const chapterById = (id: number): Chapter => CHAPTERS.find((c) => c.id === id) ?? CHAPTERS[0];
export const variantsOf = (c: Chapter): readonly Variant[] => c.variants;
export const variantOf = (c: Chapter, id: string | null): Variant => c.variants.find((v) => v.id === id) ?? c.variants[0];
