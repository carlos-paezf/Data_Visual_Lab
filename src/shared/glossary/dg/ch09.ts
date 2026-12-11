import type { GlossaryTerm } from '../glossary';

const DG = ['data-governance'];

/** Términos del capítulo 9 del simulador Gobernanza de datos (agente D2). Las políticas del simulador son ficticias: ninguna definición afirma cumplimiento legal. */
export const DG_C9_TERMS: GlossaryTerm[] = [
  { id: 'anonymization', es: 'Anonimización', en: 'Anonymization', modules: DG,
    definition: 'Transformación tras la cual ya no es razonablemente posible identificar a un titular, ni directamente ni combinando el dato con otra información.',
    note: 'Es un objetivo difícil de demostrar. Enmascarar o seudonimizar no es anonimizar, y el simulador no afirma lograrla.' },
  { id: 'k-anonymity', es: 'k-anonimato', en: 'k-Anonymity', modules: DG,
    definition: 'Propiedad de un conjunto de datos en el que cada combinación de cuasi-identificadores describe al menos a k titulares.',
    note: 'El umbral k del simulador cuenta titulares por grupo en cada respuesta. No basta por sí solo: no impide inferir por diferencia entre dos respuestas ni por otros datos.' },
  { id: 'differencing-attack', es: 'Ataque por diferencia', en: 'Differencing Attack', modules: DG,
    definition: 'Reconstrucción de un valor individual restando dos resultados agregados que difieren en un solo titular.',
    note: 'Cada resultado puede cumplir el umbral k y aun así su resta aísla a una persona. El simulador la bloquea negando la segunda consulta.' },
];

