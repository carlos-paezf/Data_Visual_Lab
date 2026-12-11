import type { GlossaryTerm } from '../glossary';

const DG = ['data-governance'];

/** Términos del capítulo 8 del simulador Gobernanza de datos (agente D2). Las políticas del simulador son ficticias: ninguna definición afirma cumplimiento legal. */
export const DG_C8_TERMS: GlossaryTerm[] = [
  { id: 'small-group-suppression', es: 'Supresión de grupos pequeños', en: 'Small-Group Suppression', modules: DG,
    definition: 'Obligación que retira de un resultado agregado los grupos con menos titulares que un umbral, para que el agregado no exponga a pocas personas.',
    note: 'Cuenta titulares, no filas. Reduce la exposición de un resultado, pero no anonimiza el dato ni protege la diferencia entre dos resultados.' },
];

