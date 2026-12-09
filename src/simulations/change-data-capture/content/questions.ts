import { CHAPTER_MODULES } from './chapters';
import type { CdcQuestion } from './chapters/common';

export type { CdcQuestion } from './chapters/common';

/** Elementos de la interfaz que una pregunta puede declarar: evidencia (datos del motor) o conclusión (texto o marca que ya los interpreta). */
export const COMMON_ELEMENT_KEYS: Readonly<Record<string, string>> = {
  'compare:tables': 'Evidencia · tablas de destino de las estrategias al mismo corte, con filas y suma',
  'compare:divergence': 'Conclusión · divergencia y categorías por estrategia en el comparador',
  'recon:verdict': 'Conclusión · veredicto de la matriz de reconciliación (categoría por clave y diferencia)',
  'diagram:tables': 'Evidencia · tablas de origen y destino del diagrama',
  'diagram:log': 'Evidencia · registros del log (posición, clave y valores)',
  'diagram:divergence': 'Conclusión · indicador de divergencia del diagrama',
  'op:outcome': 'Conclusión · desenlace de la transacción (COMMIT o ROLLBACK) en etiquetas, narrativa e historial',
  'log:outcome': 'Conclusión · tipo COMMIT o ROLLBACK de los registros del log',
  'narrative:what': 'Evidencia · qué ocurrió en la operación activa',
  'narrative:change': 'Evidencia · valores antes y después de la operación activa',
  'narrative:why': 'Conclusión · por qué ocurre la operación activa',
  'narrative:next': 'Conclusión · qué sigue tras la operación activa',
  'metrics:volume': 'Evidencia · filas leídas, filas del destino y efectos (insertadas, actualizadas, eliminadas)',
  'metrics:events': 'Evidencia · eventos capturados, entregados, aplicados y pendientes',
  'metrics:reconcile': 'Conclusión · claves divergentes y diferencia en COP',
  'source:table': 'Evidencia · tabla de origen y su estado confirmado',
  'source:statements': 'Evidencia · sentencias de cada transacción',
  'transactions:outcome': 'Conclusión · desenlace de cada transacción en la vista Transacciones',
  'transactions:effect': 'Conclusión · efecto neto de cada transacción en el total confirmado',
  'history:results': 'Conclusión · efecto de cada operación del historial',
  'code:active': 'Conclusión · línea de código activa y su anotación',
  'event:json': 'Evidencia · evento de cambio de la operación activa',
  'chapter:conclusion': 'Conclusión · conclusión del capítulo, que se muestra al final',
  'chapter:limitations': 'Conclusión · limitaciones y decisiones del escenario del capítulo',
};

/** Claves de elementos: las comunes más las de cada capítulo. */
export const ELEMENT_KEYS: Readonly<Record<string, string>> = Object.freeze(Object.assign({}, ...CHAPTER_MODULES.map((m) => m.elementKeys ?? {}), COMMON_ELEMENT_KEYS));

export const QUESTIONS: readonly CdcQuestion[] = CHAPTER_MODULES.flatMap((m) => m.questions);
export const questionsOf = (chapter: number): readonly CdcQuestion[] => QUESTIONS.filter((x) => x.chapter === chapter);
export const questionById = (id: string): CdcQuestion | undefined => QUESTIONS.find((x) => x.id === id);

/**
 * Claves de elementos que el candado oculta en un capítulo: las `reveals` de sus preguntas, salvo las que otra pregunta del
 * mismo capítulo necesita como `evidence` (la evidencia gana). Fuera de la evaluación bloqueada no se oculta nada.
 */
export function concealedKeys(chapterId: number, locked: boolean, questions: readonly CdcQuestion[] = QUESTIONS): ReadonlySet<string> {
  if (!locked) return new Set();
  const own = questions.filter((x) => x.chapter === chapterId);
  const evidence = new Set(own.flatMap((x) => x.evidence));
  return new Set(own.flatMap((x) => x.reveals).filter((k) => !evidence.has(k)));
}
