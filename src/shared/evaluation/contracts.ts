/**
 * Contenido de una pregunta de aula. La infraestructura de evaluación solo conoce esta forma:
 * enunciado, respuesta de referencia, justificación y errores frecuentes. Todo lo demás (en qué
 * instante se pregunta, qué escenario la demuestra, qué evidencia la respalda) pertenece al módulo.
 */
export interface QuestionContent {
  id: string;
  prompt: string;
  answer: string;
  why: string;
  misconceptions: readonly string[];
}

/** Pregunta proyectada y si su respuesta está a la vista. */
export interface ShownQuestion { id: string; revealed: boolean }
