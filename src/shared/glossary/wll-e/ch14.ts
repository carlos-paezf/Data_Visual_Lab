import type { GlossaryTerm } from '../glossary';

/** Términos núcleo del capítulo 14 del simulador Warehouse/Lake/Lakehouse (Incremento E). */
export const WLL_E14_TERMS: GlossaryTerm[] = [
  { id: 'compute-storage-separation', es: 'Separación de almacenamiento y cómputo', en: 'Storage and Compute Separation', modules: ['warehouse-lake-lakehouse'],
    definition: 'Diseño en el que los datos viven en un almacenamiento y las consultas las ejecuta un cómputo que se dimensiona aparte: se puede añadir o quitar cómputo sin mover los datos, y varios motores pueden leer el mismo almacenamiento.',
    note: 'No es exclusiva de una arquitectura ni escala sin límite: en esta simulación escalar de 1 a 2 o 4 unidades añade plazas de ejecución, no acelera una consulta individual, y la cola puede seguir desbordándose.' },
  { id: 'illustrative-cost-unit', es: 'Unidad de costo ilustrativa', en: 'Illustrative Cost Unit', modules: ['warehouse-lake-lakehouse'],
    definition: 'Unidad abstracta (uc, con enteros en milésimas) con la que el simulador compara arquitecturas aplicando una sola fórmula de precio por cantidad a las cantidades que mide el motor.',
    note: 'No es una moneda ni el precio de un proveedor: sus parámetros son supuestos declarados del módulo, y cambiar un supuesto puede cambiar la arquitectura que gana una carga.' },
];
