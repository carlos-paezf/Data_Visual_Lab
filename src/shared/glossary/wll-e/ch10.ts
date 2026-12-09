import type { GlossaryTerm } from '../glossary';

/** Términos núcleo del capítulo 10 del simulador Warehouse/Lake/Lakehouse (Incremento E). */
export const WLL_E10_TERMS: GlossaryTerm[] = [
  { id: 'snapshot-isolation', es: 'Aislamiento por snapshot', en: 'Snapshot Isolation', modules: ['warehouse-lake-lakehouse'],
    definition: 'Garantía por la que un lector fija una versión de la tabla al empezar y solo ve esa versión, aunque otras escrituras publiquen mientras lee.',
    note: 'En esta simulación no hay bloqueos: los lectores no esperan a los escritores. No se declara serializabilidad.' },
];
