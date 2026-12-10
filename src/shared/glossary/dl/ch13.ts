import type { GlossaryTerm } from '../glossary';

const DL = ['data-lineage'];

/** Términos del capítulo 13 del simulador Linaje de datos. */
export const DL_C13_TERMS: GlossaryTerm[] = [
  { id: 'incomplete-lineage', es: 'Linaje incompleto', en: 'Incomplete Lineage', modules: DL,
    definition: 'Linaje al que le faltan aristas que existen en la realidad: una dependencia que ninguna ejecución emitió ni el catálogo declaró, o una ejecución que perdió su evidencia. Se detecta, por ejemplo, porque el impacto efectivo contiene celdas que el potencial no alcanzó.',
    note: 'El linaje incompleto no avisa: lo que falta no aparece en ningún grafo. Hay que contrastarlo con otra fuente.' },
  { id: 'catalog-discrepancy', es: 'Discrepancia del catálogo', en: 'Catalog Discrepancy', modules: DL,
    definition: 'Diferencia entre lo que el catálogo declara y lo que las ejecuciones observaron: una arista emitida que el catálogo no declara, una arista declarada que la ejecución contradice o una arista declarada que no puede verificarse por falta de evidencia.',
    note: 'Una arista declarada no es una arista confirmada; solo la evidencia de una ejecución confirma.' },
];
