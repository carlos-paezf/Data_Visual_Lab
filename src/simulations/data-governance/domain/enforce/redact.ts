/**
 * ÚNICO punto de salida de texto del PEP (especificación §5.4, I8, A.7): toda línea de traza, `explain` o mensaje pasa
 * por aquí. Ningún literal de predicado ni valor original de una columna protegida debe aparecer en ellos.
 *
 * Dos defensas:
 *  1. Los literales de predicado se escriben como su CLASE (`literal:str`), nunca con su valor ni su hash.
 *  2. Cada línea se barre contra los valores originales protegidos que el PEP registra (`protect`) y contra patrones
 *     genéricos (correos y secuencias de 9 o más dígitos), que se sustituyen por `[redactado]`.
 *
 * El mutante `leakTrace` desactiva ambas defensas.
 */
import type { Scalar } from '../types';

export const REDACTED = '[redactado]';

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const LONG_DIGITS = /\d{9,}/g;
/** Los valores cortos coincidirían con texto inocente (`k`, recuentos): solo se barren los suficientemente largos. */
const MIN_SECRET = 3;

/** Clase de un literal: lo único que la traza y la auditoría pueden decir de él. */
export function literalClass(value: Scalar | readonly Scalar[]): string {
  if (Array.isArray(value)) return 'literal:list';
  if (value === null) return 'literal:null';
  switch (typeof value) {
    case 'string':
      return 'literal:str';
    case 'number':
      return 'literal:num';
    case 'boolean':
      return 'literal:bool';
    default:
      return 'literal:unknown';
  }
}

export interface Redactor {
  /** Texto de salida de una línea: barrida contra los secretos registrados. */
  line(text: string): string;
  /** Texto de un literal de predicado: su clase (o su valor, solo con el mutante `leakTrace`). */
  literal(value: Scalar | readonly Scalar[]): string;
  /** Registra valores originales que no deben salir en ningún texto. Booleanos, nulos y valores cortos se ignoran. */
  protect(values: Iterable<Scalar>): void;
}

export function createRedactor(options: { readonly leak?: boolean } = {}): Redactor {
  const leak = options.leak === true;
  const secrets = new Set<string>();
  let ordered: string[] = [];
  let dirty = false;
  return {
    protect(values) {
      for (const v of values) {
        if (v === null || typeof v === 'boolean') continue;
        const text = String(v);
        if (text.length >= MIN_SECRET) secrets.add(text);
      }
      dirty = true;
    },
    line(text) {
      if (leak) return text;
      if (dirty) {
        ordered = [...secrets].sort((a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0));
        dirty = false;
      }
      let out = text;
      for (const s of ordered) if (out.includes(s)) out = out.split(s).join(REDACTED);
      return out.replace(EMAIL, REDACTED).replace(LONG_DIGITS, REDACTED);
    },
    literal(value) {
      return leak ? (Array.isArray(value) ? JSON.stringify(value) : String(value)) : literalClass(value);
    },
  };
}
