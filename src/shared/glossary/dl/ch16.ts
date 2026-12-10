import type { GlossaryTerm } from '../glossary';

const DL = ['data-lineage'];

/** Términos del capítulo 16 del simulador Linaje de datos. */
export const DL_C16_TERMS: GlossaryTerm[] = [
  { id: 'incident-diagnosis', es: 'Diagnóstico de incidentes', en: 'Incident Diagnosis', modules: DL,
    definition: 'Razonamiento que, desde los síntomas observables de una ejecución (un total que no cuadra, una arista ausente, una versión que cambia), identifica qué fallo de datos o de metadatos los produce. Se contrasta con la evidencia del linaje, no con una intuición.',
    note: 'Dos incidentes no siempre se pueden combinar: algunos anulan o enmascaran los efectos del otro, y el laboratorio los excluye.' },
];
