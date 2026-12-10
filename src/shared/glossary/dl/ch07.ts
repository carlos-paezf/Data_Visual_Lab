import type { GlossaryTerm } from '../glossary';

const DL = ['data-lineage'];

/** Términos del capítulo 7 del simulador Linaje de datos. `cardinality` ya existe y solo añade este módulo. */
export const DL_C7_TERMS: GlossaryTerm[] = [
  { id: 'integration-dependency', es: 'Dependencia de integración', en: 'Integration Dependency', modules: DL,
    definition: 'Arista que registra la clave con la que se asocian filas: la clave de un join o la clave de un grupo. Asocia, pero no aporta el valor de la columna.',
    note: 'Cuando la clave se repite en una de las dos tablas, la asociación multiplica filas: el linaje lo registra como multiplicidad de la contribución.' },
];
