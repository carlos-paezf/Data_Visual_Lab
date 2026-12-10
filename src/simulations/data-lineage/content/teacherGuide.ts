import { CHAPTER_MODULES } from './chapters';
import type { TeacherGuide } from './chapters/common';

/** Material docente común a todos los capítulos (la guía de cada capítulo sale de `content/chapters/*.ts`). */
export const GENERAL_NOTES: readonly string[] = [
  'El linaje no se dibuja: cada operación del motor declara qué leyó y qué produjo, y el grafo y las consultas son lecturas de esa evidencia (I15: lo que la interfaz muestra como confirmado es exactamente lo que el motor emitió).',
  'Avanzar, retroceder, saltar o cambiar la velocidad no altera ningún resultado: el estado en el paso k es el prefijo de los eventos del motor hasta k (I9).',
  'Nunca se oculta sin contar: lo que la profundidad deja fuera, la cota de consulta recorta o aún no se ha emitido aparece como un recuento.',
  'El estado de confirmación (confirmado, declarado, inferido, desconocido) se codifica con trazo y símbolo, nunca solo con color.',
  'La redacción por rol (analista, auditor, custodio) es una demostración pedagógica, no una medida de seguridad: los datos sintéticos viajan en el paquete de la aplicación.',
  'Evaluación: el candado oculta los resultados, las conclusiones y los detalles que delatarían la respuesta; los nodos, las aristas y las filas que la pregunta necesita se mantienen visibles. Es un control de aula, no de seguridad.',
  'Esta versión incluye los 16 capítulos de la especificación. Las aristas del grafo se pueden seleccionar con el ratón o con el teclado (Tab hasta la arista e Intro o Espacio).',
];

export const SHORTCUTS: readonly (readonly [string, string])[] = [
  ['Espacio', 'Reproducir o pausar'],
  ['← / →', 'Paso anterior / siguiente'],
  ['R', 'Volver al inicio'],
  ['F', 'Pantalla completa'],
  ['C', 'Panel lateral'],
  ['D / P', 'Docente / presentación'],
  ['Esc', 'Cerrar pregunta y paneles'],
  ['Tab y flechas (en el grafo)', 'Entrar al grafo y moverse entre nodos; Intro selecciona'],
  ['Tab en una arista', 'Intro o Espacio selecciona la arista y muestra su evidencia'],
];

/** Guía docente por capítulo, generada desde el contenido. */
export const TEACHER_GUIDE: Readonly<Record<number, TeacherGuide>> = Object.fromEntries(CHAPTER_MODULES.map((m) => [m.chapter.id, m.guide]));
