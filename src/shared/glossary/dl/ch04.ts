import type { GlossaryTerm } from '../glossary';

const DL = ['data-lineage'];

/** Términos del capítulo 4 del simulador Linaje de datos. `column-lineage` ya existe y solo añade este módulo. */
export const DL_C4_TERMS: GlossaryTerm[] = [
  { id: 'value-dependency', es: 'Dependencia de valor', en: 'Value Dependency', modules: DL,
    definition: 'Arista del linaje que lleva el valor de una entrada a una salida. Tiene cuatro papeles: copia (el mismo valor), renombre (el mismo valor con otro nombre), cálculo (un valor derivado de otro) y agregado (un valor que resume muchas filas).',
    note: 'Es la única dependencia que transporta valor: las de control, filtro e integración deciden o asocian, pero no lo aportan.' },
];
