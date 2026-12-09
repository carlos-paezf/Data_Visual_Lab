import { CHAPTER_MODULES } from './chapters';
import type { WllQuestion } from './chapters/common';

export type { WllQuestion } from './chapters/common';

/** Elementos de la interfaz que una pregunta puede declarar: evidencia (datos del motor) o conclusión (texto o marca que ya los interpreta). */
export const COMMON_ELEMENT_KEYS: Readonly<Record<string, string>> = {
  'narrative:result': 'Conclusión · resultado del paso activo (contadores, filas, veredicto, estado de un registro)',
  'narrative:metrics': 'Evidencia · métrica del paso activo',
  'narrative:explanation': 'Conclusión · explicación del paso activo',
  'code:active': 'Conclusión · código del paso activo (SQL, plan o JSON generado)',
  'history:results': 'Conclusión · resultado de cada paso del historial',
  'inspector:step': 'Conclusión · inspector del paso activo (entrada, salida y metadatos)',
  'metrics:storage': 'Evidencia · métricas de almacenamiento (registros, archivos, bytes simulados, versiones)',
  'metrics:query': 'Conclusión · métricas de consulta (archivos, grupos, columnas, filas, bytes simulados y tiempo simulado)',
  'metrics:tx': 'Conclusión · commits y abortos',
  'chapter:conclusion': 'Conclusión · conclusión del capítulo, que se muestra al final',
  'chapter:limitations': 'Conclusión · limitaciones y decisiones del escenario del capítulo',
};

/** Claves de elementos: las comunes más las de cada capítulo. */
export const ELEMENT_KEYS: Readonly<Record<string, string>> = Object.freeze(Object.assign({}, ...CHAPTER_MODULES.map((m) => m.elementKeys ?? {}), COMMON_ELEMENT_KEYS));

export const QUESTIONS: readonly WllQuestion[] = CHAPTER_MODULES.flatMap((m) => m.questions);
export const questionsOf = (chapter: number): readonly WllQuestion[] => QUESTIONS.filter((x) => x.chapter === chapter);
export const questionById = (id: string): WllQuestion | undefined => QUESTIONS.find((x) => x.id === id);

/**
 * Claves de elementos que el candado oculta en un capítulo: las `reveals` de sus preguntas, salvo las que otra pregunta del
 * mismo capítulo necesita como `evidence` (la evidencia gana). Fuera de la evaluación bloqueada no se oculta nada.
 */
export function concealedKeys(chapterId: number, locked: boolean, questions: readonly WllQuestion[] = QUESTIONS): ReadonlySet<string> {
  if (!locked) return new Set();
  const own = questions.filter((x) => x.chapter === chapterId);
  const evidence = new Set(own.flatMap((x) => x.evidence));
  return new Set(own.flatMap((x) => x.reveals).filter((k) => !evidence.has(k)));
}
