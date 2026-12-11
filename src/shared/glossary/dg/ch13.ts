import type { GlossaryTerm } from '../glossary';

const DG = ['data-governance'];

/**
 * Términos del capítulo 13 del simulador Gobernanza de datos (agente D3). Las políticas del simulador son ficticias: ninguna
 * definición afirma cumplimiento legal ni seguridad real.
 */
export const DG_C13_TERMS: GlossaryTerm[] = [
  { id: 'tamper-evident-log', es: 'Registro a prueba de alteración', en: 'Tamper-Evident Log', modules: DG,
    definition: 'Registro cuyas entradas están encadenadas: cada una guarda el hash de la anterior, de modo que alterar o quitar una entrada intermedia rompe la cadena y se nota al verificarla (quitar solo las últimas no la rompe).',
    note: 'Hace visible la alteración, no la impide. El hash del simulador es didáctico y no criptográfico, y la cadena no prueba que el registro esté completo: un registro que nunca se escribió no rompe nada.' },
  { id: 'audit-reconciliation', es: 'Conciliación de auditoría', en: 'Audit Reconciliation', modules: DG,
    definition: 'Comparación de lo que los puntos de aplicación entregaron realmente con los registros de decisión de la auditoría, para encontrar accesos sin decisión o entregas que la decisión no respalda.',
    note: 'Detecta lo que el registro no cuenta: un registro perdido deja un acceso sin decisión. Verifica el control; no lo sustituye.' },
];
