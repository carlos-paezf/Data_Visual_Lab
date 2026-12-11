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

/**
 * Conjunto inmutable de secretos ya filtrado (≥ `MIN_SECRET` caracteres) e indexado por sus tres primeros caracteres. Se construye una
 * vez por fuente de datos y se reutiliza entre solicitudes (§18): barrer una línea contra miles de secretos pasa a mirar solo los pocos
 * cuyo arranque aparece en la línea.
 */
export interface SecretBook {
  readonly byStart: ReadonlyMap<string, readonly string[]>;
}

/** Orden de barrido: primero los secretos más largos y, a igual longitud, por unidad de código. */
const bySweepOrder = (a: string, b: string): number => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0);

const START = 3;

function indexSecrets(secrets: Iterable<string>): Map<string, string[]> {
  const byStart = new Map<string, string[]>();
  for (const s of secrets) {
    const head = s.slice(0, START);
    const list = byStart.get(head);
    if (list) list.push(s);
    else byStart.set(head, [s]);
  }
  return byStart;
}

/** Libro de secretos de unos valores (los booleanos, los nulos y los valores cortos se ignoran, igual que en `protect`). */
export function secretBookOf(values: Iterable<Scalar>): SecretBook {
  const secrets = new Set<string>();
  for (const v of values) {
    if (v === null || typeof v === 'boolean') continue;
    const text = String(v);
    if (text.length >= MIN_SECRET) secrets.add(text);
  }
  return { byStart: indexSecrets(secrets) };
}

export interface Redactor {
  /** Texto de salida de una línea: barrida contra los secretos registrados. */
  line(text: string): string;
  /** Texto de un literal de predicado: su clase (o su valor, solo con el mutante `leakTrace`). */
  literal(value: Scalar | readonly Scalar[]): string;
  /** Registra valores originales que no deben salir en ningún texto. Booleanos, nulos y valores cortos se ignoran. */
  protect(values: Iterable<Scalar>): void;
  /** Registra un libro ya construido: equivale a `protect` de los mismos valores, sin recorrerlos de nuevo. */
  protectBook(book: SecretBook): void;
}

export function createRedactor(options: { readonly leak?: boolean } = {}): Redactor {
  const leak = options.leak === true;
  const books: SecretBook[] = [];
  const local = new Set<string>();
  let localBook: SecretBook | null = null;
  return {
    protect(values) {
      for (const v of values) {
        if (v === null || typeof v === 'boolean') continue;
        const text = String(v);
        if (text.length >= MIN_SECRET) local.add(text);
      }
      localBook = null;
    },
    protectBook(book) {
      if (!books.includes(book)) books.push(book);
    },
    line(text) {
      if (leak) return text;
      if (localBook === null) localBook = { byStart: indexSecrets(local) };
      let out = text;
      // Barrido en el orden canónico (largos primero) sobre el texto que va quedando. Un secreto solo puede aparecer en el texto si sus tres
      // primeros caracteres aparecen en él, así que basta mirar esos candidatos; si una sustitución cambia el texto se vuelven a buscar,
      // pero solo entre los que van después en el orden (el barrido original no vuelve atrás).
      let last: string | null = null;
      for (let candidates = candidatesIn(out, books, localBook, last); candidates.length > 0; ) {
        let changed = false;
        for (const s of candidates) {
          last = s;
          if (out.includes(s)) {
            out = out.split(s).join(REDACTED);
            changed = true;
            break;
          }
        }
        candidates = changed ? candidatesIn(out, books, localBook, last) : [];
      }
      if (out.includes('@')) out = out.replace(EMAIL, REDACTED);
      return out.replace(LONG_DIGITS, REDACTED);
    },
    literal(value) {
      return leak ? (Array.isArray(value) ? JSON.stringify(value) : String(value)) : literalClass(value);
    },
  };
}

/** Secretos de los libros cuyo arranque aparece en `text`, sin repetir, ordenados y solo los posteriores a `after` en el orden de barrido. */
function candidatesIn(text: string, books: readonly SecretBook[], localBook: SecretBook, after: string | null): string[] {
  const found = new Set<string>();
  const seenHeads = new Set<string>();
  for (let i = 0; i + START <= text.length; i++) {
    const head = text.slice(i, i + START);
    if (seenHeads.has(head)) continue;
    seenHeads.add(head);
    for (const book of books) for (const s of book.byStart.get(head) ?? []) if (after === null || bySweepOrder(s, after) > 0) found.add(s);
    for (const s of localBook.byStart.get(head) ?? []) if (after === null || bySweepOrder(s, after) > 0) found.add(s);
  }
  return [...found].sort(bySweepOrder);
}
