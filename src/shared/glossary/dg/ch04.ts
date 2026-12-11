import type { GlossaryTerm } from '../glossary';

const DG = ['data-governance'];

/** Términos del capítulo 4 del simulador Gobernanza de datos (agente D1). Las políticas son ficticias: ninguna definición afirma cumplimiento legal ni seguridad real. */
export const DG_C4_TERMS: GlossaryTerm[] = [
  { id: 'classification-drift', es: 'Deriva de clasificación', en: 'Classification Drift', modules: DG,
    definition: 'Diferencia entre la clasificación vigente de una columna y la clasificación de base con la que se aprobó, que se detecta comparando ambas.',
    note: 'En el simulador la deriva se calcula contra la base de la ejecución. Una reclasificación puede no cambiar el resultado de una solicitud y aun así dejar de activar una regla.' },
];

