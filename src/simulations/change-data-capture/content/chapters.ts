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
import { DIAGRAM_STAGE, type Chapter, type ChapterModule, type ChapterVariant, type StageViewId } from './chapters/common';

export { DIAGRAM_STAGE } from './chapters/common';
export type { Chapter, ChapterModule, ChapterVariant, StageViewId, Facts, StrategySpec } from './chapters/common';

/**
 * ─── Contrato de un capítulo (léase antes de añadir o completar uno) ───────────────────────────────────────────────
 *
 * Un capítulo vive en `content/chapters/chNN.ts` y exporta `chNN: ChapterModule` = `{ chapter, questions, elementKeys? }`.
 *
 *  1. Identidad: `id` = NN; `status: 'available'` solo cuando el capítulo es recorrible de principio a fin; mientras tanto
 *     `pending` (se rotula «en preparación» y no se abre). Objetivo con verbo observable.
 *  2. Variantes: cada una declara un guion del origen (`scriptId`) y una o varias estrategias ejecutadas sobre él; una
 *     variante que no cambie la enseñanza se elimina y su `note` justifica por qué existe. La primera abre el capítulo.
 *  3. Vistas: `stage` (la que abre) y `stages` (pestañas) nombran vistas registradas en `components/views/index.ts`.
 *  4. Candado de evaluación: cada pregunta declara `evidence` (lo que necesita ver) y `reveals` (lo que contiene su
 *     conclusión y se oculta). Los rótulos de variante que delatan la respuesta se sustituyen por «Variante A/B».
 *  5. Preguntas: al menos dos por capítulo disponible, con `leaks` (textos que no pueden aparecer bajo el candado).
 *  6. Cifras: la `conclusion` es una función de las cifras que deriva el motor (`state/scenario.ts`, oráculo incluido);
 *     nunca se escriben a mano. Un indicador no calculable se muestra «no disponible» con su motivo, jamás como 0.
 *  7. Prohibido importar entre módulos `chNN`: lo común va en `content/chapters/common.ts`.
 *  8. Cierre: `conclusion` y `limitations` (no vacía) son obligatorias; `prerequisite` es opcional.
 *
 * ─── Contrato de una vista del escenario ──────────────────────────────────────────────────────────────────────────
 *
 *  - Es un `StageViewDef` ({ id, label, hint, Component }) en `components/views/lN/<Nombre>View.tsx` y se registra en
 *    `components/views/lN/index.ts` (el registro global ya lo combina). El `id` es único en todo el módulo.
 *  - Recibe `{ view, hidden, locked, reducedMotion }`: `view` es el instante calculado por `viewAt` (nunca calcule dominio en
 *    render) y `hidden` las claves que el candado oculta; la vista debe respetarlas (nada con la respuesta bajo el candado).
 *  - Estilos solo en `styles/lN.css`, todo bajo `.cdc` y animaciones `@keyframes cdc-…`. Con movimiento reducido no hay
 *    desplazamientos; el estado lógico no depende del movimiento. Etiquetas principales ≥ 14 px; secundarias ≥ 12 px.
 *
 * ─── Líneas de trabajo (archivos disjuntos) ────────────────────────────────────────────────────────────────────────
 *
 *  L1 caps. 3, 4, 5, 9 · L2 caps. 6, 7, 8 · L3 caps. 10, 11, 12 · L4 caps. 13, 14 · L5 caps. 15, 16. Cada línea edita solo:
 *  sus `content/chapters/chNN.ts` (incluida su guía: `guide`, `notes`, preguntas), `components/views/lN/`, `styles/lN.css`,
 *  `domain/code/lN.ts` y su `e2e/cdc-lN.spec.ts`. No edita agregadores, tests genéricos ni el glosario: informa en su reporte
 *  los términos nuevos que necesita. `tests/cdc-module.test.ts`, `tests/cdc-docs.test.ts` y `e2e/cdc.spec.ts` recorren solos
 *  todo capítulo `available`, sus variantes y vistas. Ver `docs/change-data-capture/arquitectura.md`.
 */
const MODULES: readonly ChapterModule[] = [ch01, ch02, ch03, ch04, ch05, ch06, ch07, ch08, ch09, ch10, ch11, ch12, ch13, ch14, ch15, ch16];

export const CHAPTER_MODULES: readonly ChapterModule[] = MODULES;
/** Los 16 capítulos del simulador (Apéndice B.3). Los 16 están disponibles. */
export const CHAPTERS: readonly Chapter[] = MODULES.map((m) => m.chapter);
export const AVAILABLE_CHAPTERS: readonly Chapter[] = CHAPTERS.filter((c) => c.status === 'available');

export const chapterById = (id: number): Chapter => CHAPTERS.find((c) => c.id === id) ?? CHAPTERS[0];
export const isAvailableChapter = (id: number): boolean => CHAPTERS.some((c) => c.id === id && c.status === 'available');

const FALLBACK_VARIANT = (c: Chapter): never => { throw new Error(`El capítulo ${c.id} no declara variantes`); };
export const variantsOf = (c: Chapter): readonly ChapterVariant[] => c.variants ?? FALLBACK_VARIANT(c);
export const variantOf = (c: Chapter, id: string | null): ChapterVariant => variantsOf(c).find((v) => v.id === id) ?? variantsOf(c)[0];

export const stageOf = (c: Chapter): StageViewId => c.stage ?? c.stages?.[0] ?? DIAGRAM_STAGE;
export const stagesOf = (c: Chapter): readonly StageViewId[] => c.stages ?? [stageOf(c)];

export function availableText(): string {
  const ids = AVAILABLE_CHAPTERS.map((c) => c.id);
  if (ids.length > 1 && ids.every((id, i) => id === ids[0] + i)) return `${ids[0]} a ${ids[ids.length - 1]}`;
  return ids.length > 1 ? `${ids.slice(0, -1).join(', ')} y ${ids[ids.length - 1]}` : ids.join('');
}

export const chapterOptionLabel = (c: Chapter): string => `Cap. ${c.id} · ${c.title}${c.status === 'pending' ? ' (en preparación)' : ''}`;

/** Listados preferidos para mostrar el código de una variante: los de la variante y, después, los del capítulo. */
export const preferredListings = (c: Chapter, v: ChapterVariant): readonly string[] => [...(v.listings ?? []), ...(c.listings ?? [])];
