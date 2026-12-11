import type { GlossaryTerm } from '../glossary';

const DG = ['data-governance'];

/** Términos del capítulo 3 del simulador Gobernanza de datos (agente D1). Las políticas son ficticias: ninguna definición afirma cumplimiento legal ni seguridad real. */
export const DG_C3_TERMS: GlossaryTerm[] = [
  { id: 'quasi-identifier', es: 'Cuasi-identificador', en: 'Quasi-identifier', modules: DG,
    definition: 'Columna que no identifica a una persona por sí sola, pero que combinada con otras puede singularizarla, como una ciudad junto con un rango de edad.',
    note: 'El catálogo lo etiqueta para que se trate con cautela, también en estadísticas. No sustituye un análisis formal de riesgo de reidentificación.' },
];

