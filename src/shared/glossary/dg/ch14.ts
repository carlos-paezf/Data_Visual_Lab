import type { GlossaryTerm } from '../glossary';

const DG = ['data-governance'];

/**
 * Términos del capítulo 14 del simulador Gobernanza de datos (agente D3). Las políticas del simulador son ficticias: ninguna
 * definición afirma cumplimiento legal ni seguridad real.
 */
export const DG_C14_TERMS: GlossaryTerm[] = [
  { id: 'policy-exception', es: 'Excepción a la política', en: 'Policy Exception', modules: DG,
    definition: 'Permiso excepcional con alcance, vigencia y aprobador que suple la ausencia de un permiso sin modificar la política. Vence por sí sola al terminar su vigencia.',
    note: 'No es un incumplimiento (que no tiene alcance, vigencia ni aprobador) ni un incidente (la falla de un control). Una prohibición estructural no se exceptúa.' },
  { id: 'data-incident', es: 'Incidente de datos', en: 'Data Incident', modules: DG,
    definition: 'Falla de un control o de una práctica de gobierno que produce, o puede producir, un acceso, un uso o una pérdida de evidencia no previstos. Se detecta, se contiene y se recupera.',
    note: 'En el simulador cada incidente tiene activación, efecto observable, detección y recuperación. El incidente es la causa; el incumplimiento, su consecuencia.' },
];
