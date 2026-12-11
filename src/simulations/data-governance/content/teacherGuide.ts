import { CHAPTER_MODULES } from './chapters';
import type { TeacherGuide } from './chapters/common';

export const GENERAL_NOTES: readonly string[] = [
  'Todo lo que se ve sale de una ejecución del motor de políticas: la interfaz lee la ejecución congelada y no recalcula nada.',
  'Las políticas, los usuarios y los datos son sintéticos y ficticios. El simulador no certifica, no afirma cumplimiento legal y no ofrece seguridad real.',
  'La gobernanza define, aprueba, versiona y responde por la política; el motor (PDP) y el punto de aplicación (PEP) son gestión. Las fases de objetivo, condición y combinación son la decisión; las de obligaciones y entrega, la aplicación.',
  'Los estados de tres valores se muestran siempre con un símbolo y un texto, nunca solo con color.',
  'Evaluación: el candado oculta la decisión, las razones, las obligaciones y lo entregado de las solicitudes preguntadas; la solicitud, la política y los datos siguen visibles. Es un control de aula, no de seguridad.',
  'Los 16 capítulos siguen el orden de la especificación; el 16 es el laboratorio, donde la predicción del estudiante se contrasta con el motor y con un oráculo independiente.',
];

export const SHORTCUTS: readonly (readonly [string, string])[] = [
  ['Espacio', 'Reproducir o pausar'],
  ['← / →', 'Fase anterior / siguiente'],
  ['R', 'Volver al inicio'],
  ['F', 'Pantalla completa'],
  ['C', 'Panel lateral'],
  ['D / P', 'Docente / presentación'],
  ['Esc', 'Cerrar pregunta y paneles'],
];

/** Guía docente por capítulo, generada desde el contenido. */
export const TEACHER_GUIDE: Readonly<Record<number, TeacherGuide>> = Object.fromEntries(CHAPTER_MODULES.map((m) => [m.chapter.id, m.guide]));
