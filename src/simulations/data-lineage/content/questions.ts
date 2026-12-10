import { CHAPTER_MODULES } from './chapters';
import type { DlQuestion } from './chapters/common';

export type { DlQuestion } from './chapters/common';

/** Elementos de la interfaz que una pregunta puede declarar: evidencia (datos del motor) o conclusión (texto o marca que ya los interpreta). */
export const COMMON_ELEMENT_KEYS: Readonly<Record<string, string>> = {
  'narrative:result': 'Conclusión · detalle y resultado del paso activo (filas, versión, ejecución)',
  'narrative:explanation': 'Conclusión · explicación del paso activo',
  'history:results': 'Conclusión · resultado de cada paso del historial',
  'rec:disposition': 'Conclusión · disposición de la fila y evidencia de la ejecución',
  'contrib:list': 'Evidencia · filas de origen que forman la celda, con multiplicidad',
  'contrib:reconstruction': 'Conclusión · estado de la reconstrucción de la celda',
  'chapter:conclusion': 'Conclusión · conclusión del capítulo, que se muestra al final',
  'chapter:limitations': 'Conclusión · limitaciones y decisiones del escenario del capítulo',
};

/** Claves de elementos: las comunes más las de cada capítulo. */
export const ELEMENT_KEYS: Readonly<Record<string, string>> = Object.freeze(Object.assign({}, ...CHAPTER_MODULES.map((m) => m.elementKeys ?? {}), COMMON_ELEMENT_KEYS));

export const QUESTIONS: readonly DlQuestion[] = CHAPTER_MODULES.flatMap((m) => m.questions);
export const questionsOf = (chapter: number): readonly DlQuestion[] => QUESTIONS.filter((x) => x.chapter === chapter);
export const questionById = (id: string): DlQuestion | undefined => QUESTIONS.find((x) => x.id === id);

/**
 * Claves de elementos que el candado oculta en un capítulo: las `reveals` de sus preguntas, salvo las que otra pregunta del
 * mismo capítulo necesita como `evidence` (la evidencia gana). Fuera de la evaluación bloqueada no se oculta nada.
 */
export function concealedKeys(chapterId: number, locked: boolean, questions: readonly DlQuestion[] = QUESTIONS): ReadonlySet<string> {
  if (!locked) return new Set();
  const own = questions.filter((x) => x.chapter === chapterId);
  const evidence = new Set(own.flatMap((x) => x.evidence));
  return new Set(own.flatMap((x) => x.reveals).filter((k) => !evidence.has(k)));
}
