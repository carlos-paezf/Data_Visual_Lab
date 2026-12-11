/**
 * Escala de fuerza de las obligaciones por columna y orden fijo de etapas (especificación §5.3).
 *
 * Viven aquí, y no en `contract.ts`, para que el oráculo no comparta con el motor un error de especificación (§6, A.6).
 *
 * Fuerza por columna (de más a menos): eliminada > `mask(total)` > seudónimo con clave > seudónimo sin clave >
 * máscara parcial > `generalize` > en claro. La más débil queda registrada como `subsumed`.
 */
import type { Obligation } from '../types';

export const STRENGTH = {
  clear: 0,
  generalize: 1,
  'mask-partial': 2,
  'pseudonym-open': 3,
  'pseudonym-keyed': 4,
  'mask-total': 5,
  dropped: 6,
} as const;
export type StrengthName = keyof typeof STRENGTH;

/** Orden fijo de aplicación (§5.3). */
export const STAGES = ['row-filter', 'project-only', 'generalize', 'mask-pseudonymize', 'aggregate', 'suppress-small-groups', 'watermark'] as const;
export type Stage = (typeof STAGES)[number];

/**
 * Posición de cada tipo de obligación en el orden de aplicación. `no-export` se comprueba antes de todo (-1) y
 * `redact-metadata` solo actúa sobre el catálogo, después de la entrega (STAGES.length).
 */
export function stageIndex(kind: Obligation['kind']): number {
  switch (kind) {
    case 'no-export':
      return -1;
    case 'row-filter':
      return STAGES.indexOf('row-filter');
    case 'project-only':
      return STAGES.indexOf('project-only');
    case 'generalize':
      return STAGES.indexOf('generalize');
    case 'mask':
    case 'pseudonymize':
      return STAGES.indexOf('mask-pseudonymize');
    case 'suppress-small-groups':
      return STAGES.indexOf('suppress-small-groups');
    case 'watermark':
      return STAGES.indexOf('watermark');
    case 'redact-metadata':
      return STAGES.length;
  }
}

/** Fuerza de una obligación que transforma una columna, o `null` si no es de ese tipo. */
export function strengthOf(o: Obligation): StrengthName | null {
  switch (o.kind) {
    case 'generalize':
      return 'generalize';
    case 'mask':
      return o.method === 'total' ? 'mask-total' : 'mask-partial';
    case 'pseudonymize':
      return o.mode === 'con-clave' ? 'pseudonym-keyed' : 'pseudonym-open';
    default:
      return null;
  }
}
