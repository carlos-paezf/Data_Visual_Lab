/** Material docente común a todos los capítulos (la guía de cada capítulo sale de `content/chapters/*.ts`). */
export const GENERAL_NOTES: readonly string[] = [
  'Cada paso de la reproducción es un paso del motor del dominio: avanzar y retroceder da siempre el mismo estado en la misma posición, a cualquier velocidad y resolución (I18, I19).',
  'El veredicto lo calcula un oráculo independiente del motor: reconstruye las filas lógicas desde los registros brutos y los cambios confirmados, sin usar archivos, estadísticas ni el planificador (I21).',
  'Los bytes y los tiempos son SIMULADOS con tamaños declarados; los contadores de cada operador son los de la ejecución y no estimaciones (I22).',
  'Warehouse, Lake y Lakehouse son perfiles definidos por capacidades «en este perfil simulado». No describen productos ni son categorías excluyentes; Iceberg, Delta Lake y Hudi se presentan solo de forma conceptual.',
  'Evaluación: el candado oculta resultados, veredictos, contadores, estados de los registros, notas, rótulos de variante y código que delaten la respuesta; las tablas de datos que la pregunta necesita se mantienen visibles. Es un control pedagógico de aula, no una medida de seguridad.',
  'Esta versión incluye los capítulos 1 (Fundamentos) y 9 (Consultas y optimización); el resto se incorpora en los siguientes incrementos.',
];

export const SHORTCUTS: readonly (readonly [string, string])[] = [
  ['Espacio', 'Reproducir o pausar'],
  ['← / →', 'Paso anterior / siguiente'],
  ['R', 'Volver al inicio'],
  ['F', 'Pantalla completa'],
  ['C / M', 'Panel lateral / métricas'],
  ['D / P', 'Docente / presentación'],
  ['Esc', 'Cerrar pregunta y paneles'],
];
