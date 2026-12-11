import { ch01 } from './chapters/ch01';
import { ch02 } from './chapters/ch02';
import { ch03 } from './chapters/ch03';
import { ch04 } from './chapters/ch04';
import { ch05 } from './chapters/ch05';
import { ch06 } from './chapters/ch06';
import { ch07 } from './chapters/ch07';
import { ch08 } from './chapters/ch08';
import { ch09 } from './chapters/ch09';
import { ch10 } from './chapters/ch10';
import { ch11 } from './chapters/ch11';
import { ch12 } from './chapters/ch12';
import { ch13 } from './chapters/ch13';
import { ch14 } from './chapters/ch14';
import { ch15 } from './chapters/ch15';
import { ch16 } from './chapters/ch16';
import type { Chapter, ChapterModule, Variant } from './chapters/common';

export type { Chapter, ChapterFacts, DgQuestion, StageId, TeacherGuide, Variant } from './chapters/common';

/**
 * CÓMO AÑADIR UN CAPÍTULO (Incremento D). Los capítulos 2 a 16 ya están registrados como pendientes (chNN = null): quien
 * escribe el capítulo NN solo edita sus propios archivos y NO toca este archivo ni state/run.ts.
 *  1. Contenido: en content/chapters/chNN.ts sustituir 
ull por un ChapterModule (capítulo, variantes justificadas,
 *     ≤ 2 conceptos núcleo, guía docente, preguntas con vidence/eveals/leaks cortos, lementKeys).
 *  2. Guion: la propiedad script del módulo (defineScript de state/script.ts) lista los casos de la matriz del capítulo y,
 *     si hace falta, incidents, xtraEvents, ase o hooks. Las variantes usan scenario: 'chN' y equest (nunca cifras
 *     escritas a mano: los textos salen de ngineModel).
 *  3. Registro: automático. CHAPTER_MODULES filtra los 
ull; PENDING_CHAPTERS es el resto (títulos de CHAPTER_TITLES).
 *  4. Glosario: términos nuevos en src/shared/glossary/dg/chNN.ts.
 *
 * CÓMO AÑADIR UNA VISTA. Las 12 vistas de la especificación ya están registradas (content/stages.ts, components/Stage.tsx):
 *  1. Rellenar el componente components/views/<Nombre>View.tsx (hoy «Vista en preparación») con StageViewProps.
 *  2. Modelo puro en state/models/<vista>.ts (sin React). Bajo el candado oculta lo que declare eveals.
 *  3. Estilos bajo .dg en styles/views/<vista>.css (el componente los importa).
 *  4. Listar el id en Chapter.stages del capítulo que la ofrece.
 */
const ALL_MODULES: readonly (ChapterModule | null)[] = [ch01, ch02, ch03, ch04, ch05, ch06, ch07, ch08, ch09, ch10, ch11, ch12, ch13, ch14, ch15, ch16];

/** Títulos de la especificación (§1), por número de capítulo. */
export const CHAPTER_TITLES: Readonly<Record<number, string>> = {
  1: 'Fundamentos de gobernanza',
  2: 'Roles y matriz RACI',
  3: 'Catálogo y metadatos',
  4: 'Clasificación de información',
  5: 'Políticas y estándares',
  6: 'RBAC y ABAC',
  7: 'Privacidad y finalidad',
  8: 'Minimización',
  9: 'Enmascaramiento, anonimización y seudonimización',
  10: 'Ciclo de vida y retención',
  11: 'Contratos y responsabilidades',
  12: 'Calidad como control',
  13: 'Linaje y auditoría',
  14: 'Incidentes y excepciones',
  15: 'Indicadores y madurez',
  16: 'Laboratorio experimental',
};

/** Capítulos con contenido, en orden. */
export const CHAPTER_MODULES: readonly ChapterModule[] = ALL_MODULES.filter((m): m is ChapterModule => m !== null);
export const CHAPTERS: readonly Chapter[] = CHAPTER_MODULES.map((m) => m.chapter);

/** Capítulos de la especificación (§1) todavía sin contenido (su módulo es 
ull): no se ofrecen en el selector. */
export const PENDING_CHAPTERS: readonly { readonly id: number; readonly title: string }[] = ALL_MODULES
  .map((m, i) => ({ m, id: i + 1 }))
  .filter((x) => x.m === null)
  .map((x) => ({ id: x.id, title: CHAPTER_TITLES[x.id] }));
export const chapterOptionLabel = (c: Chapter): string => `${c.id}. ${c.title}`;
export const isAvailableChapter = (id: number): boolean => CHAPTERS.some((c) => c.id === id);
export const chapterById = (id: number): Chapter => CHAPTERS.find((c) => c.id === id) ?? CHAPTERS[0];
export const variantsOf = (c: Chapter): readonly Variant[] => c.variants;
export const variantOf = (c: Chapter, id: string | null): Variant => c.variants.find((v) => v.id === id) ?? c.variants[0];
