import type { GlossaryTerm } from '../glossary';

const DG = ['data-governance'];

/**
 * Términos del capítulo 1 del simulador Gobernanza de datos. Las políticas del simulador son ficticias: ninguna definición
 * afirma cumplimiento legal ni seguridad real.
 */
export const DG_C1_TERMS: GlossaryTerm[] = [
  { id: 'data-governance', es: 'Gobernanza de datos', en: 'Data Governance', modules: DG,
    definition: 'Conjunto de responsabilidades, políticas y decisiones que fijan quién puede hacer qué con los datos, para qué finalidad y bajo qué condiciones. Decide; no ejecuta.',
    note: 'En el simulador es una cadena verificable: responsabilidad, política, decisión, obligación aplicada y evidencia. No es una lista de reglas ni certifica cumplimiento.' },
  { id: 'data-management', es: 'Gestión de datos', en: 'Data Management', modules: DG,
    definition: 'Conjunto de prácticas y plataformas que ejecutan en la práctica lo que la gobernanza decidió: almacenar, mover, proteger, transformar y entregar los datos.',
    note: 'La gobernanza fija la regla; la gestión la ejecuta. Una política que nadie aplica no protege nada.' },
  { id: 'policy-decision-point', es: 'Punto de decisión de la política', en: 'Policy Decision Point (PDP)', modules: DG,
    definition: 'Componente que evalúa una solicitud contra las políticas vigentes y devuelve una decisión: permitir, denegar o permitir con obligaciones.',
    note: 'En el simulador es un motor determinista y didáctico inspirado en este patrón; no es XACML ni ningún producto.' },
  { id: 'policy-enforcement-point', es: 'Punto de aplicación de la política', en: 'Policy Enforcement Point (PEP)', modules: DG,
    definition: 'Componente que está en el camino del dato: consulta al punto de decisión, aplica las obligaciones y entrega, o no entrega, el resultado.',
    note: 'Si el punto de aplicación no consulta al de decisión, la política queda declarada pero sin efecto.' },
  { id: 'default-deny', es: 'Denegación por defecto', en: 'Default Deny', modules: DG,
    definition: 'Regla de diseño según la cual, si ninguna política concede la solicitud, el resultado es denegar.',
    note: 'Lo que no está permitido de forma expresa no se entrega. Una condición indeterminada tampoco concede.' },
  { id: 'deny-overrides', es: 'La denegación prevalece', en: 'Deny-Overrides', modules: DG,
    definition: 'Algoritmo de combinación de decisiones: si alguna regla de denegación aplica a la solicitud, el resultado es denegar aunque otra regla la permita.',
    note: 'Es una de varias formas de combinar reglas. El simulador usa esta y la denegación por defecto.' },
  { id: 'policy-obligation', es: 'Obligación de la política', en: 'Policy Obligation', modules: DG,
    definition: 'Acción que una decisión de permitir exige cumplir antes de entregar el dato, por ejemplo suprimir grupos pequeños o enmascarar una columna.',
    note: 'Si una obligación no se puede cumplir, el resultado es denegar: no se entrega el dato sin ella.' },
];
