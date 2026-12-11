import type { GlossaryTerm } from '../glossary';

const DG = ['data-governance'];

/** Términos del capítulo 7 del simulador Gobernanza de datos (agente D2). Las políticas del simulador son ficticias: ninguna definición afirma cumplimiento legal. */
export const DG_C7_TERMS: GlossaryTerm[] = [
  { id: 'purpose-limitation', es: 'Limitación de la finalidad', en: 'Purpose Limitation', modules: DG,
    definition: 'Principio según el cual un dato se usa solo para la finalidad declarada al obtenerlo o para otra compatible con ella. Un permiso sin finalidad compatible no basta.',
    note: 'En el simulador la finalidad es parte de la solicitud: la misma persona y el mismo recurso reciben decisiones distintas según el propósito. La noción de finalidad compatible viene de otros marcos de protección de datos; la Ley 1581 de 2012 (art. 4, lit. b) habla de una finalidad legítima informada al Titular. Analogía pedagógica: no implementa la ley ni afirma cumplimiento de ninguna norma.' },
  { id: 'data-subject', es: 'Titular de los datos', en: 'Data Subject', modules: DG,
    definition: 'Persona a la que se refieren los datos personales de un registro.',
    note: 'En el simulador los titulares son clientes sintéticos; ninguno corresponde a una persona real.' },
  { id: 'data-subject-consent', es: 'Consentimiento del titular', en: 'Data Subject Consent', modules: DG,
    definition: 'Manifestación del titular que consiente un uso de sus datos para una finalidad. Es una base posible para el tratamiento, no la única.',
    note: 'El consentimiento de marketing del simulador es una columna sintética; no modela un régimen legal concreto. La Ley 1581 de 2012 lo llama «autorización» (art. 3, lit. a, y art. 9); en el simulador se dice «permiso» o «concesión de acceso» para el acceso a los datos, que es otra cosa.' },
];

