import type { GlossaryTerm } from '../glossary';

const DL = ['data-lineage'];

/** Términos del capítulo 10 del simulador Linaje de datos. */
export const DL_C10_TERMS: GlossaryTerm[] = [
  { id: 'content-versioning', es: 'Versionado por contenido', en: 'Content Versioning', modules: DL,
    definition: 'Regla por la que un dataset recibe una versión nueva solo si su contenido cambió (misma huella, misma versión). Permite comparar dos versiones y reconocer cuáles se reutilizan sin cambio.',
    note: 'Una ejecución cuya entrada no cambió se omite y no crea versión; las versiones anteriores siguen explicando lo que se produjo con ellas.' },
];
