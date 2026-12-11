import type { GlossaryTerm } from '../glossary';

const DG = ['data-governance'];

/** Términos del capítulo 6 del simulador Gobernanza de datos (agente D1). Las políticas son ficticias: ninguna definición afirma cumplimiento legal ni seguridad real. */
export const DG_C6_TERMS: GlossaryTerm[] = [
  { id: 'rbac', es: 'Control de acceso basado en roles', en: 'RBAC', modules: DG,
    definition: 'Modelo de control de acceso en el que los permisos se asignan a roles y un sujeto accede si alguno de sus roles tiene el permiso.',
    note: 'Es simple de administrar, pero no distingue entre dos sujetos con el mismo rol ni considera la finalidad. En el simulador es la lente que solo mira el rol.' },
  { id: 'abac', es: 'Control de acceso basado en atributos', en: 'ABAC', modules: DG,
    definition: 'Modelo de control de acceso en el que una regla compara atributos del sujeto, del recurso y de la finalidad para decidir la solicitud.',
    note: 'Permite que dos sujetos del mismo rol reciban resultados distintos. Si falta un atributo, la condición queda indeterminada y no concede.' },
];

