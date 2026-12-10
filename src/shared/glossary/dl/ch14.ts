import type { GlossaryTerm } from '../glossary';

const DL = ['data-lineage'];

/** Términos del capítulo 14 del simulador Linaje de datos. */
export const DL_C14_TERMS: GlossaryTerm[] = [
  { id: 'role-based-redaction', es: 'Redacción por rol', en: 'Role-based Redaction', modules: DL,
    definition: 'Sustitución de un valor protegido por su máscara o por un texto neutro según el rol del lector, en un único punto de salida por el que pasa todo resultado de una consulta de linaje. El rol con permiso recibe el valor; el rol con acceso parcial, una máscara; el resto, nada.',
    note: 'En el simulador es una demostración pedagógica, no una medida de seguridad: los datos sintéticos viajan en el paquete de la aplicación.' },
  { id: 'restricted-propagation', es: 'Propagación de una clasificación restringida', en: 'Restricted Classification Propagation', modules: DL,
    definition: 'Efecto por el que una columna que recibe el valor de otra restringida hereda su clasificación: si el valor llega a una tabla de consumo, esa columna también debe protegerse aunque su nombre no lo sugiera.',
    note: 'El linaje de columna permite saber hasta dónde llega un atributo restringido antes de publicarlo.' },
];
