/** Material docente común a todos los capítulos (la guía por capítulo se genera desde `content/chapters/*.ts`). */
export const GENERAL_NOTES: readonly string[] = [
  'Cada paso de la reproducción es una operación del motor: avanzar y retroceder da siempre el mismo estado en la misma posición, a cualquier velocidad.',
  'La reconciliación compara el destino con un estado esperado que calcula un oráculo independiente del motor (no usa el log ni el conector).',
  'Evaluación: el candado oculta veredictos, conclusiones, notas y rótulos de variante que delaten la respuesta; las tablas, el log y las métricas que la pregunta necesita se mantienen visibles.',
  'Los 16 capítulos están disponibles. Cada uno declara variantes, vistas, preguntas con candado y una conclusión que se deriva del motor; la guía de cada capítulo está en esta pestaña.',
  'Ruta sugerida para cinco sesiones de dos horas (cobertura INFERIDA: el repositorio no contiene el syllabus del curso; confírmela con el programa). El simulador complementa, no sustituye, las sesiones de adquisición, integración, calidad y gobernanza de datos: se propone un bloque de 25 a 30 minutos por sesión.',
  'Sesión 1 · Adquisición: capítulos 1 a 3 (qué es el origen y una transacción, la carga completa y su publicación atómica).',
  'Sesión 2 · Adquisición e integración: capítulos 4, 5 y 9 (carga incremental y sus límites, mecanismos de captura y eliminaciones).',
  'Sesión 3 · Integración: capítulos 6 a 8 (registro de transacciones, snapshot inicial y evento de cambio).',
  'Sesión 4 · Calidad: capítulos 10 a 12 (orden y duplicados, checkpoints e idempotencia, atomicidad de la aplicación).',
  'Sesión 5 · Gobernanza: capítulos 13 a 16 (evolución de esquemas, retención y recuperación, reconciliación con responsables y laboratorio experimental).',
];

export const SHORTCUTS: readonly (readonly [string, string])[] = [
  ['Espacio', 'Reproducir o pausar'],
  ['← / →', 'Operación anterior / siguiente'],
  ['R', 'Volver al inicio'],
  ['F', 'Pantalla completa'],
  ['C / M', 'Panel lateral / métricas'],
  ['D / P', 'Docente / presentación'],
  ['Esc', 'Cerrar pregunta y paneles'],
];
