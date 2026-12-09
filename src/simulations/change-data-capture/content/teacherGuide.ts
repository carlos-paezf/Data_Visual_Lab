/** Material docente común a todos los capítulos (la guía por capítulo se genera desde `content/chapters/*.ts`). */
export const GENERAL_NOTES: readonly string[] = [
  'Cada paso de la reproducción es una operación del motor: avanzar y retroceder da siempre el mismo estado en la misma posición, a cualquier velocidad.',
  'La reconciliación compara el destino con un estado esperado que calcula un oráculo independiente del motor (no usa el log ni el conector).',
  'Evaluación: el candado oculta veredictos, conclusiones, notas y rótulos de variante que delaten la respuesta; las tablas, el log y las métricas que la pregunta necesita se mantienen visibles.',
  'Los capítulos 3 a 16 están declarados y aparecen como «en preparación»; no se pueden abrir todavía.',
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
