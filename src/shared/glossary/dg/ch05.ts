import type { GlossaryTerm } from '../glossary';

const DG = ['data-governance'];

/** Términos del capítulo 5 del simulador Gobernanza de datos (agente D1). Las políticas son ficticias: ninguna definición afirma cumplimiento legal ni seguridad real. */
export const DG_C5_TERMS: GlossaryTerm[] = [
  { id: 'data-policy', es: 'Política de datos', en: 'Data Policy', modules: DG,
    definition: 'Conjunto versionado de reglas, ordenadas por precedencia, que dicen qué solicitudes sobre los datos se permiten, cuáles se deniegan y con qué obligaciones.',
    note: 'Cada decisión registra con qué versión se tomó. Las políticas del simulador son ficticias y no constituyen asesoría legal.' },
];

