import type { GlossaryTerm } from '../glossary';

const DL = ['data-lineage'];

/** Términos del capítulo 9 del simulador Linaje de datos. */
export const DL_C9_TERMS: GlossaryTerm[] = [
  { id: 'process-execution', es: 'Ejecución de un proceso', en: 'Process Execution', modules: DL,
    definition: 'Una corrida de un proceso en un momento dado: consume versiones de entrada, produce versiones de salida y guarda su estado final y si dejó evidencia. Es el eslabón entre las versiones que lee y las que produce.',
    note: 'El mismo proceso tiene una ejecución por ciclo. Una ejecución omitida significa que su entrada no cambió; una sin evidencia deja un hueco en el linaje confirmado.' },
  { id: 'dataset-version', es: 'Versión de un dataset', en: 'Dataset Version', modules: DL,
    definition: 'Estado de un dataset producido por una ejecución concreta. Una versión nueva solo existe si el contenido cambió; cada versión es un nodo propio del linaje.',
    note: 'Un dataset no se sobrescribe: las versiones anteriores siguen explicando lo que se produjo con ellas.' },
];
