import { STATE_LABEL } from './explain';
import type { Capability } from '../domain/governance';
import type { ColumnKind } from '../domain/table';
import type { TreatmentState, ValidationState } from '../domain/types';

/** Vocabulario en español de las enumeraciones del dominio: nada se muestra con su identificador en inglés. */
export const TREATMENT_LABEL: Record<TreatmentState, string> = {
  OPEN: 'Abierta', UNDER_REVIEW: 'En revisión', QUARANTINED: 'En cuarentena', REMEDIATED: 'Remediada', ACCEPTED_EXCEPTION: 'Excepción aceptada', CLOSED: 'Cerrada',
};

export const CAPABILITY_LABEL: Record<Capability, string> = {
  'define-rule': 'Definir reglas', 'approve-threshold': 'Aprobar umbrales', 'operate-pipeline': 'Operar el flujo', 'correct-data': 'Corregir datos',
  'approve-exception': 'Aprobar excepciones', 'analyze-root-cause': 'Analizar la causa', consume: 'Consumir', audit: 'Auditar',
};

export const KIND_LABEL: Record<ColumnKind, string> = { string: 'texto', integer: 'entero', decimal: 'decimal', date: 'fecha', boolean: 'lógico' };

/** Resultado técnico de la bitácora: un estado de validación (con el vocabulario de la leyenda) o un texto ya en español. */
export const stateText = (s: string): string => (s in STATE_LABEL ? STATE_LABEL[s as ValidationState] : s);
export const treatmentText = (t: TreatmentState): string => TREATMENT_LABEL[t];

/**
 * Textos redactados por el dominio que traen identificadores en crudo (estados de tratamiento, de validación o
 * estrategias): se traducen al vocabulario de la interfaz. No altera el significado, solo el rótulo.
 */
export function esText(text: string, strategies: Readonly<Record<string, string>> = {}): string {
  let out = text;
  for (const [id, label] of Object.entries(TREATMENT_LABEL)) out = out.replace(new RegExp(`\\b${id}\\b`, 'g'), label.toLowerCase());
  for (const [id, label] of Object.entries(STATE_LABEL)) out = out.replace(new RegExp(`\\b${id}\\b`, 'g'), `«${label}»`);
  for (const [id, label] of Object.entries(strategies)) out = out.replace(new RegExp(`^${id}(?=,|$)`), label);
  return out;
}
