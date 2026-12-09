import type { GlossaryTerm } from '../glossary';

const WLL = ['warehouse-lake-lakehouse'];

/** Términos del capítulo 13 (Escrituras y compactación): núcleo `merge-on-read` y `compaction`; `copy-on-write` es de apoyo. */
export const WLL_E13_TERMS: GlossaryTerm[] = [
  { id: 'copy-on-write', es: 'Copia al escribir', en: 'Copy-on-Write', modules: WLL,
    definition: 'Estrategia de escritura que, al actualizar o borrar filas, reescribe completos los archivos de datos afectados y publica una versión que los reemplaza.',
    note: 'La escritura cuesta más (se reescribe lo que no cambió) pero la lectura es simple: ningún archivo de borrado que combinar.' },
  { id: 'merge-on-read', es: 'Fusión al leer', en: 'Merge-on-Read', modules: WLL,
    definition: 'Estrategia de escritura que, al actualizar o borrar filas, deja intactos los archivos de datos y añade archivos de borrado (por posición o por clave) que la consulta combina al leer.',
    note: 'La escritura es barata, pero cada consulta debe leer también los archivos de borrado; la compactación los incorpora para recuperar la lectura simple. No cambia el resultado: solo dónde se paga el trabajo.' },
  { id: 'compaction', es: 'Compactación', en: 'Compaction', modules: WLL,
    definition: 'Operación de mantenimiento que reescribe muchos archivos pequeños en pocos archivos del tamaño objetivo y se publica como una versión nueva con el mismo conjunto lógico de filas.',
    note: 'Los archivos antiguos siguen referenciados por las versiones retenidas hasta que expiran. Es una escritura más: puede fallar, dejar huérfanos o perder un conflicto con otro escritor.' },
];
