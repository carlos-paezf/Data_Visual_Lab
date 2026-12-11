import type { GlossaryTerm } from '../glossary';

const DG = ['data-governance'];

/** Términos del capítulo 10 del simulador Gobernanza de datos (agente D2). Las políticas del simulador son ficticias: ninguna definición afirma cumplimiento legal. */
export const DG_C10_TERMS: GlossaryTerm[] = [
  { id: 'legal-hold', es: 'Conservación justificada', en: 'Legal Hold', modules: DG,
    definition: 'Orden que obliga a conservar ciertos datos pese a una solicitud de supresión o a un plazo de retención vencido, mientras dure su motivo.',
    note: 'En el simulador el motivo es ficticio. Mientras la conservación rige, la supresión de esas unidades se difiere; al levantarse, se ejecuta.' },
  { id: 'deferred-deletion', es: 'Supresión diferida', en: 'Deferred Deletion', modules: DG,
    definition: 'Supresión que se aplaza porque una conservación justificada la frena, y que queda programada para ejecutarse cuando esa conservación se levante.',
    note: 'Mientras tanto el titular queda en cuarentena. Ejecutar una unidad ignorando la conservación es una contradicción que el detector señala.' },
];

