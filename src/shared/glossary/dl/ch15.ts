import type { GlossaryTerm } from '../glossary';

const DL = ['data-lineage'];

/** Términos del capítulo 15 del simulador Linaje de datos. */
export const DL_C15_TERMS: GlossaryTerm[] = [
  { id: 'lineage-event', es: 'Evento de linaje', en: 'Lineage Event', modules: DL,
    definition: 'Registro que una ejecución emite al comenzar y al terminar: identifica la ejecución (run), el proceso (job) y los datasets que leyó (entradas) y produjo (salidas). Un formato común de eventos permite que herramientas distintas intercambien linaje.',
    note: 'El simulador exporta un formato inspirado en OpenLineage como concepto: no implementa su especificación ni se valida contra su esquema.' },
  { id: 'column-lineage-facet', es: 'Faceta de linaje de columna', en: 'Column Lineage Facet', modules: DL,
    definition: 'Información adicional que acompaña a un dataset de salida en un evento de linaje y dice, para cada columna, de qué columnas de entrada sale y con qué tipo de transformación (directa o indirecta).',
    note: 'Las facetas amplían un evento sin cambiar su estructura básica; el consumidor ignora las que no conoce.' },
];
