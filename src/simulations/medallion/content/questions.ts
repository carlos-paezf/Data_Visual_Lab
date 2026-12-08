import { CHAPTER_MODULES } from './chapters';
import type { MedQuestion } from './chapters/common';

export type { MedQuestion } from './chapters/common';

/** Elementos comunes de la interfaz que una pregunta puede declarar: evidencia (datos del motor) o conclusión (texto o marca que ya los interpreta). Cada capítulo añade los suyos en `elementKeys` (véase `ChapterModule`). */
export const COMMON_ELEMENT_KEYS: Readonly<Record<string, string>> = {
  'diagram:fichas': 'Evidencia · posición de cada registro (ficha) en las capas del diagrama',
  'diagram:reasons': 'Conclusión · motivo del bloqueo escrito en fichas, cuarentena y conectores',
  'diagram:gates': 'Conclusión · decisión de cada Quality Gate sobre los conectores y sus rótulos',
  'narrative:input': 'Evidencia · entrada de la operación activa',
  'narrative:values': 'Evidencia · valores afectados (original → transformado)',
  'narrative:result': 'Conclusión · resultado de la operación activa',
  'narrative:rule': 'Conclusión · regla o contrato (id y versión) y su criterio',
  'narrative:evidence': 'Conclusión · evidencia textual de la operación activa',
  'narrative:advance': 'Conclusión · condición de avance',
  'record:original': 'Evidencia · valor original (texto de origen) y procedencia del registro',
  'record:transformed': 'Evidencia · valor transformado del registro',
  'record:rules': 'Conclusión · reglas aplicadas, su resultado y el estado del registro',
  'record:lineage': 'Evidencia · linaje Bronze → Silver → Gold del registro',
  'metrics:counts': 'Evidencia · contadores de registros (recibidos, aceptados, rechazados, duplicados)',
  'metrics:gold': 'Evidencia · filas, transacciones, total y promedio de Gold',
  'metrics:gates': 'Conclusión · decisiones de los gates y resultado de la ejecución',
  'history:results': 'Conclusión · resultado y evidencia de cada entrada del historial',
  'code:active': 'Conclusión · línea de código activa y su anotación',
  'chapter:conclusion': 'Conclusión · conclusión del capítulo, que la narrativa muestra al final',
  'chapter:limitations': 'Conclusión · limitaciones y decisiones del escenario del capítulo, que la narrativa muestra al final',
};

/** Claves de elementos: las comunes más las de cada capítulo. Una clave repetida entre módulos es un defecto (lo comprueba una prueba). */
export const ELEMENT_KEYS: Readonly<Record<string, string>> = Object.freeze(Object.assign({}, ...CHAPTER_MODULES.map((m) => m.elementKeys ?? {}), COMMON_ELEMENT_KEYS));

export const QUESTIONS: readonly MedQuestion[] = CHAPTER_MODULES.flatMap((m) => m.questions);

export const questionsOf = (chapter: number): readonly MedQuestion[] => QUESTIONS.filter((x) => x.chapter === chapter);
export const questionById = (id: string): MedQuestion | undefined => QUESTIONS.find((x) => x.id === id);

/**
 * Claves de elementos que el candado oculta en un capítulo: las `reveals` de sus preguntas, salvo las que otra pregunta del
 * mismo capítulo necesita como `evidence` (la evidencia gana). Fuera de la evaluación bloqueada no se oculta nada.
 */
export function concealedKeys(chapterId: number, locked: boolean, questions: readonly MedQuestion[] = QUESTIONS): ReadonlySet<string> {
  if (!locked) return new Set();
  const own = questions.filter((x) => x.chapter === chapterId);
  const evidence = new Set(own.flatMap((x) => x.evidence));
  return new Set(own.flatMap((x) => x.reveals).filter((k) => !evidence.has(k)));
}
