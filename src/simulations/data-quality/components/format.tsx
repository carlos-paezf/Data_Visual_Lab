import type { ValidationState } from '../domain/types';
import { STATE_GLYPH } from '../content/explain';

/** Clase de estilo de cada estado. El estado nunca se comunica solo con color: glifo, texto accesible y patrón. */
export const STATE_CLASS: Record<ValidationState, string> = {
  PASS: 'st-pass', FAIL: 'st-fail', UNKNOWN: 'st-unknown', NOT_APPLICABLE: 'st-na', ERROR: 'st-error', NOT_EVALUATED: 'st-none',
};

/** Glifo decorativo de un estado (el nombre accesible lo da el elemento que lo contiene). */
export function Glyph({ state }: { state: ValidationState }) {
  return <i className={`glyph ${STATE_CLASS[state]}`} aria-hidden="true">{STATE_GLYPH[state]}</i>;
}
