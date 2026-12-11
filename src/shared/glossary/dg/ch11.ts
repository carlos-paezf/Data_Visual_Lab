import type { GlossaryTerm } from '../glossary';

const DG = ['data-governance'];

/** Términos del capítulo 11 del simulador Gobernanza de datos (agente D2). Las políticas del simulador son ficticias: ninguna definición afirma cumplimiento legal. */
export const DG_C11_TERMS: GlossaryTerm[] = [
  { id: 'contract-violation', es: 'Violación de un contrato de datos', en: 'Data Contract Violation', modules: DG,
    definition: 'Incumplimiento de lo prometido en un contrato de datos: esquema roto, clasificación superada, finalidad distinta de la pactada o nivel de servicio incumplido.',
    note: 'Un contrato no es una política: el motor decide si alguien puede leer, el contrato dice qué se prometió entregar. Los contratos del simulador son ejemplos ficticios.' },
];

