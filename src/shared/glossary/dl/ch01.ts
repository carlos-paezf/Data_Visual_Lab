import type { GlossaryTerm } from '../glossary';

const DL = ['data-lineage'];

/** Términos núcleo y de apoyo del capítulo 1 del simulador Linaje de datos. `data-lineage` y `data-product` ya existen y solo añaden este módulo. */
export const DL_C1_TERMS: GlossaryTerm[] = [
  { id: 'upstream-lineage', es: 'Linaje ascendente', en: 'Upstream Lineage', modules: DL,
    definition: 'Recorrido del linaje desde un dato hacia atrás: las tablas, las reglas y las fuentes de las que depende. Responde «¿de dónde sale esto?».',
    note: 'Es la lectura propia de una auditoría. Que un recorrido termine no significa que el linaje termine: si se limita la profundidad, lo que queda fuera debe contarse.' },
  { id: 'downstream-lineage', es: 'Linaje descendente', en: 'Downstream Lineage', modules: DL,
    definition: 'Recorrido del linaje desde un dato hacia adelante: las tablas, los indicadores y los consumidores que dependen de él. Responde «¿qué se afecta si esto cambia?».',
    note: 'Es la base de la planificación de cambios. Alcanzar un consumidor afirma una dependencia, no que su cifra cambie.' },
];
