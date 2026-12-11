import type { GlossaryTerm } from '../glossary';

const DG = ['data-governance'];

/**
 * Términos del capítulo 14 del simulador Gobernanza de datos (agente D3). Las políticas del simulador son ficticias: ninguna
 * definición afirma cumplimiento legal ni seguridad real.
 */
export const DG_C14_TERMS: GlossaryTerm[] = [
  { id: 'policy-exception', es: 'Excepción a la política', en: 'Policy Exception', modules: DG,
    definition: 'Permiso excepcional con alcance, vigencia y aprobador que suple la ausencia de un permiso sin modificar la política. Vence por sí sola al terminar su vigencia. Las excepciones canónicas no cancelan reglas; el motor permite cancelar denegaciones exceptuables nombradas en `overrides`, nunca las estructurales.',
    note: 'No es un incumplimiento (actuación contraria a la política que ninguna excepción ampara) ni un incidente (la falla de un control). Una prohibición estructural no se exceptúa.' },
  { id: 'data-incident', es: 'Incidente de datos', en: 'Data Incident', modules: DG,
    definition: 'Falla de un control o de una práctica de gobierno que produce, o puede producir, un acceso, un uso o una pérdida de evidencia no previstos. Se detecta, se contiene y se recupera.',
    note: 'En el simulador cada incidente tiene activación, efecto observable, detección y recuperación. Un incidente puede causar un incumplimiento, pero no todo incumplimiento nace de un incidente: el incumplimiento es la actuación (acceso, uso, conservación o supresión) contraria a la política sin una excepción que la ampare.' },
];
