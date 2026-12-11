import type { GlossaryTerm } from '../glossary';

const DL = ['data-lineage'];

/** Términos del capítulo 2 del simulador Linaje de datos. `data-classification` y `data-masking` ya existen y solo añaden este módulo. */
export const DL_C2_TERMS: GlossaryTerm[] = [
  { id: 'metadata', es: 'Metadatos', en: 'Metadata', modules: [...DL, 'data-governance'],
    definition: 'Datos que describen a otro dato sin ser ese dato. Los técnicos salen de su estructura (columnas, tipos, clasificación, filas), los operativos de lo ocurrido (versión, instante, ejecución) y los de negocio los escribe una persona (significado, responsable).',
    note: 'Los de negocio se declaran y pueden quedar desactualizados sin que nada lo detecte; los técnicos y operativos se derivan y cambian con la ejecución.' },
  { id: 'provenance', es: 'Procedencia', en: 'Provenance', modules: DL,
    definition: 'Registro de qué ejecución, con qué entradas y qué operaciones produjo una versión concreta de un dato. Es la pieza que convierte un metadato operativo en evidencia de linaje.',
    note: 'Procedencia y linaje no son lo mismo: la procedencia es el registro de origen de un dato; el linaje es la red de relaciones que forman esos registros.' },
  { id: 'metadata-catalog', es: 'Catálogo de metadatos', en: 'Metadata Catalog', modules: [...DL, 'data-governance'],
    definition: 'Inventario donde se registran los activos de datos y sus metadatos, incluidos los de negocio que declaran las personas responsables.',
    note: 'Lo que el catálogo afirma no es evidencia de una ejecución: puede contradecirla o haber quedado atrás.' },
];
