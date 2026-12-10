import type { GlossaryTerm } from '../glossary';

const DL = ['data-lineage'];

/** Términos del capítulo 12 del simulador Linaje de datos. */
export const DL_C12_TERMS: GlossaryTerm[] = [
  { id: 'root-cause-analysis', es: 'Análisis de causa raíz', en: 'Root Cause Analysis', modules: DL,
    definition: 'Recorrido ascendente desde una celda anómala hasta las filas de origen y las reglas que explican su diferencia con una referencia (el valor esperado o una versión anterior), y propagación de esa causa hacia los consumidores.',
    note: 'Una fila candidata explica la diferencia solo si su aportación la reconstruye; sin referencia, el motor no adivina cuál es el valor correcto.' },
];
