import type { GlossaryTerm } from '../glossary';

/** Términos núcleo del capítulo 11 del simulador Warehouse/Lake/Lakehouse (Incremento E). */
export const WLL_E11_TERMS: GlossaryTerm[] = [
  { id: 'optimistic-concurrency', es: 'Concurrencia optimista', en: 'Optimistic Concurrency', modules: ['warehouse-lake-lakehouse'],
    definition: 'Estrategia en la que cada escritor trabaja sin bloquear a los demás y, al publicar, comprueba si otra escritura cambió la tabla; solo entonces se detecta el conflicto.',
    note: 'Su coste aparece al perder: la escritura abortada deja archivos huérfanos o debe reintentarse.' },
  { id: 'conflict-policy', es: 'Política de conflicto', en: 'Conflict Policy', modules: ['warehouse-lake-lakehouse'],
    definition: 'Regla declarada por el escritor que decide qué hacer cuando la versión base cambió: abortar, reintentar tras revalidar o fallar ante cualquier cambio.',
    note: 'Reintentar solo es seguro si lo que cambió no toca las mismas claves ni los mismos archivos que la escritura.' },
];
