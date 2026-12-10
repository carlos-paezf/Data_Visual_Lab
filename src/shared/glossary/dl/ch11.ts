import type { GlossaryTerm } from '../glossary';

const DL = ['data-lineage'];

/** Términos del capítulo 11 del simulador Linaje de datos. */
export const DL_C11_TERMS: GlossaryTerm[] = [
  { id: 'potential-effective-impact', es: 'Impacto potencial y efectivo', en: 'Potential vs Effective Impact', modules: DL,
    definition: 'El impacto potencial es todo lo que el linaje alcanza aguas abajo de un cambio; el efectivo es lo que realmente cambia al volver a ejecutar el pipeline completo. El potencial puede incluir falsos positivos; si el efectivo contiene algo que el potencial no alcanzó (falso negativo), el linaje está incompleto.',
    note: 'Un impacto potencial amplio es una advertencia prudente, no una medida del daño real.' },
];
