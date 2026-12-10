import type { GlossaryTerm } from '../glossary';

const DL = ['data-lineage'];

/** Términos del capítulo 5 del simulador Linaje de datos. `record-lineage` ya existe y solo añade este módulo. */
export const DL_C5_TERMS: GlossaryTerm[] = [
  { id: 'informative-evidence', es: 'Evidencia informativa', en: 'Informative Evidence', modules: DL,
    definition: 'Relación documental entre una fila y lo que le ocurrió en una ejecución: rechazada por una regla, duplicada de otra fila o huérfana por falta de su dimensión. Explica por qué una fila no forma parte de una celda, pero no aporta valor.',
    note: 'No es un contribuyente: una celda se reconstruye con las filas que aportan, y las filas con evidencia informativa se muestran aparte.' },
];
