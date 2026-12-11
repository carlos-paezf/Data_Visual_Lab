/**
 * Elementos comunes a los capítulos 2 a 6 (agente D1). Los componentes del capítulo 1 (`EngineView`) declaran las claves de la
 * tarjeta de solicitud y de las fases; aquí solo se agrupan para que cada pregunta nombre lo que oculta el candado.
 */
import { NARRATIVE_KEYS } from './common';

/** Evidencia que siempre debe verse: la solicitud y las políticas que apuntan a ella (con su estado). */
export const REQUEST_EVIDENCE: readonly string[] = ['request:card', 'request:policies'];

/** Resultado, razones y obligaciones del motor: lo que el candado oculta en la vista `engine` y en la narrativa. */
export const ENGINE_REVEALS: readonly string[] = ['card:decision', 'card:reasons', 'card:obligations', 'engine:combine', 'engine:obligations', 'engine:delivery', 'audit:record', ...NARRATIVE_KEYS];
