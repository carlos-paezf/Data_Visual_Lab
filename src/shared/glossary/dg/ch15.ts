import type { GlossaryTerm } from '../glossary';

const DG = ['data-governance'];

/**
 * Términos del capítulo 15 del simulador Gobernanza de datos (agente D3). DAMA-DMBOK, ISO/IEC 38505 y los modelos de madurez se
 * citan solo como conceptos: ninguna definición afirma alineación formal, cumplimiento legal ni seguridad real.
 */
export const DG_C15_TERMS: GlossaryTerm[] = [
  { id: 'governance-metric', es: 'Indicador de gobernanza de datos', en: 'Governance Metric', modules: DG,
    definition: 'Medida derivada de la operación de la gobernanza de datos (activos con Owner, decisiones por resultado, cobertura de auditoría) que se interpreta junto con su definición y sus límites.',
    note: 'Es una señal para revisar, no un veredicto. Sin datos para calcularla, vale nulo y debe explicar por qué; un nulo no es un cero.' },
  { id: 'least-privilege', es: 'Mínimo privilegio', en: 'Least Privilege', modules: DG,
    definition: 'Principio según el cual cada persona o sistema debe poder hacer solo lo que necesita para su tarea, durante el tiempo que la necesita.',
    note: 'El simulador lo aproxima con cuádruplas (sujeto, activo, operación, finalidad) ejercidas frente a las alcanzables. Es un indicador que depende de la longitud de la ejecución, no una prueba de seguridad.' },
  { id: 'maturity-model', es: 'Modelo de madurez', en: 'Maturity Model', modules: DG,
    definition: 'Marco que describe niveles progresivos de capacidad de una práctica, por ejemplo de informal a gestionada y optimizada, para ubicar a una organización y planear su mejora.',
    note: 'Se cita solo como concepto: el simulador no puntúa un nivel ni afirma alineación formal con DAMA-DMBOK, ISO/IEC 38505 ni ningún modelo concreto.' },
];
