import type { GlossaryTerm } from '../glossary';

const DL = ['data-lineage'];

/** Términos del capítulo 6 del simulador Linaje de datos. */
export const DL_C6_TERMS: GlossaryTerm[] = [
  { id: 'control-dependency', es: 'Dependencia de control', en: 'Control Dependency', modules: DL,
    definition: 'Arista que une una regla con la tabla que controla: decide qué filas pasan, pero no aporta ningún valor a las que pasan.',
    note: 'Cambiar la regla cambia qué filas hay, no qué valor tiene cada una. Cada versión de la regla es un nodo propio.' },
  { id: 'filter-dependency', es: 'Dependencia de filtro', en: 'Filter Dependency', modules: DL,
    definition: 'Arista que une la columna que una regla evalúa con la columna de salida: determina si una fila pertenece al resultado, sin transportar su valor.',
    note: 'La misma columna puede llegar por dos aristas: la de valor (su copia) y la de filtro (su uso como predicado).' },
];
