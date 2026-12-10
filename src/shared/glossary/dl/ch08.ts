import type { GlossaryTerm } from '../glossary';

const DL = ['data-lineage'];

/** Términos del capítulo 8 del simulador Linaje de datos. */
export const DL_C8_TERMS: GlossaryTerm[] = [
  { id: 'contribution', es: 'Contribución', en: 'Contribution', modules: DL,
    definition: 'Aporte de una fila de origen a una celda agregada: su valor en una suma o la unidad en una cuenta, multiplicado por su multiplicidad. La suma de las contribuciones reconstruye la celda.',
    note: 'Un indicador de suma depende del valor de cada fila; uno de cuenta depende solo de que la fila pertenezca al grupo.' },
];
