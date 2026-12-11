import type { GlossaryTerm } from '../glossary';

const DG = ['data-governance'];

/** Términos del capítulo 2 del simulador Gobernanza de datos (agente D1). Las políticas son ficticias: ninguna definición afirma cumplimiento legal ni seguridad real. */
export const DG_C2_TERMS: GlossaryTerm[] = [
  { id: 'raci-matrix', es: 'Matriz RACI', en: 'RACI Matrix', modules: DG,
    definition: 'Tabla que asigna a cada rol, para cada actividad, un papel: Responsable (la hace), Aprobador (responde del resultado), Consultado o Informado.',
    note: 'Una actividad válida tiene un solo Aprobador y al menos un Responsable. La matriz del simulador es un ejemplo ficticio; asigna responsabilidades, no ejecuta controles.' },
  { id: 'segregation-of-duties', es: 'Separación de funciones', en: 'Segregation of Duties', modules: DG,
    definition: 'Principio según el cual funciones que se controlan entre sí, como pedir, aprobar y usar un acceso, no recaen en el mismo sujeto.',
    note: 'En el simulador se comprueba con los sujetos de la solicitud. Separar funciones es necesario pero no suficiente: quien aprueba también debe tener el papel de Aprobador.' },
];

