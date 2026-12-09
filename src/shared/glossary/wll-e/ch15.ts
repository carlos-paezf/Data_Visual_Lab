import type { GlossaryTerm } from '../glossary';

const WLL = ['warehouse-lake-lakehouse'];

/** Términos núcleo del capítulo 15 del simulador Warehouse/Lake/Lakehouse (Incremento E). La clasificación de datos ya existe en el glosario (se amplía su alcance). */
export const WLL_E15_TERMS: GlossaryTerm[] = [
  { id: 'access-audit', es: 'Auditoría de acceso', en: 'Access Audit', modules: WLL,
    definition: 'Registro de solo anexado de cada decisión de acceso (permitida o rechazada) con su rol, el objeto consultado y el motivo, que permite verificar después quién intentó qué.',
    note: 'Auditar no impide el acceso: deja evidencia. Los rechazos también se registran; una bitácora que solo guarda los éxitos oculta los intentos indebidos.' },
  { id: 'architecture-decision', es: 'Decisión arquitectónica por criterios', en: 'Criteria-Based Architecture Decision', modules: WLL,
    definition: 'Elección razonada de Warehouse, Lake, Lakehouse o una combinación según lo que exige la carga de trabajo (datos, actualizaciones, historial, motores, latencia, presupuesto) frente a lo que ofrece cada opción.',
    note: 'No existe un ganador universal: una opción que incumple un criterio obligatorio se descarta aunque sea la más barata, y puede que ninguna cumpla.' },
];
