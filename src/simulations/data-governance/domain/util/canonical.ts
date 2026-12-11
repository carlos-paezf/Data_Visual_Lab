/**
 * Serialización canónica (I11, I14): misma estructura ⇒ misma cadena, byte a byte.
 *
 * Reglas (todas con rechazo explícito y ruta del defecto; nunca se «arregla» en silencio):
 *  - JSON compacto, sin espacios. Las claves de cada objeto se ordenan por unidad de código UTF-16 (`Array.prototype.sort`
 *    por defecto), independiente de la configuración regional.
 *  - Números: SOLO enteros seguros. Se rechazan NaN, ±Infinity, no enteros, enteros fuera de ±(2^53 − 1) y −0.
 *  - Se rechazan `undefined` (en objetos y arreglos), funciones, símbolos, bigint, huecos de arreglos ralos, objetos que no
 *    sean planos (Date, Map, Set, clases), referencias circulares y profundidades > `MAX_CANONICAL_DEPTH`.
 *  - Un campo opcional se representa OMITIENDO la clave, nunca con `undefined`.
 */

/** Profundidad máxima de anidamiento admitida (protege la pila ante entradas hostiles). */
export const MAX_CANONICAL_DEPTH = 64;

export type CanonicalResult =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly reason: string; readonly path: string };

/** Error lanzado por `canonicalStringify`; `canonicalize` lo devuelve como resultado en lugar de lanzarlo. */
export class CanonicalError extends Error {
  readonly reason: string;
  readonly path: string;
  constructor(reason: string, path: string) {
    super(`${reason} en ${path}`);
    this.name = 'CanonicalError';
    this.reason = reason;
    this.path = path;
  }
}

type Seg = string | number;

function pathText(segs: readonly Seg[]): string {
  let out = '$';
  for (const s of segs) out += typeof s === 'number' ? `[${s}]` : `.${s}`;
  return out;
}

function reasonForNumber(v: number): string {
  if (Number.isNaN(v)) return 'número NaN no permitido';
  if (!Number.isFinite(v)) return 'número no finito (±Infinity) no permitido';
  if (Object.is(v, -0)) return 'número −0 no permitido';
  if (!Number.isInteger(v)) return 'número no entero no permitido';
  return 'entero fuera del rango seguro (±(2^53 − 1)) no permitido';
}

function isPlainObject(v: object): boolean {
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function write(value: unknown, out: string[], segs: Seg[], ancestors: object[]): void {
  switch (typeof value) {
    case 'string':
      out.push(JSON.stringify(value));
      return;
    case 'boolean':
      out.push(value ? 'true' : 'false');
      return;
    case 'number':
      if (!Number.isSafeInteger(value) || Object.is(value, -0)) throw new CanonicalError(reasonForNumber(value), pathText(segs));
      out.push(String(value));
      return;
    case 'undefined':
      throw new CanonicalError('undefined no permitido (omita la clave)', pathText(segs));
    case 'bigint':
    case 'symbol':
    case 'function':
      throw new CanonicalError(`tipo ${typeof value} no permitido`, pathText(segs));
    default:
      break;
  }
  if (value === null) {
    out.push('null');
    return;
  }
  const obj = value as object;
  if (segs.length >= MAX_CANONICAL_DEPTH) throw new CanonicalError(`profundidad máxima (${MAX_CANONICAL_DEPTH}) superada`, pathText(segs));
  if (ancestors.includes(obj)) throw new CanonicalError('referencia circular', pathText(segs));
  ancestors.push(obj);
  if (Array.isArray(obj)) {
    out.push('[');
    for (let i = 0; i < obj.length; i++) {
      if (!(i in obj)) throw new CanonicalError('hueco en arreglo ralo no permitido', pathText([...segs, i]));
      if (i > 0) out.push(',');
      segs.push(i);
      write(obj[i], out, segs, ancestors);
      segs.pop();
    }
    out.push(']');
  } else {
    if (!isPlainObject(obj)) throw new CanonicalError('solo se admiten objetos planos (no fechas, mapas, conjuntos ni instancias de clase)', pathText(segs));
    const keys = Object.keys(obj).sort();
    out.push('{');
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (i > 0) out.push(',');
      out.push(JSON.stringify(k), ':');
      segs.push(k);
      write((obj as Record<string, unknown>)[k], out, segs, ancestors);
      segs.pop();
    }
    out.push('}');
  }
  ancestors.pop();
}

// ── Camino rápido (§18) ───────────────────────────────────────────────────────────────────────────────────────────────────
//
// Mismas reglas y mismo texto que `write`, sin llevar la ruta ni acumular fragmentos. Ante CUALQUIER defecto no informa nada: lanza
// `BAIL` y quien llama repite la serialización con `write`, que produce el motivo y la ruta exactos. Así el resultado, bueno o
// defectuoso, es siempre el de `write`.

const BAIL: unique symbol = Symbol('canonical-bail');
const keyText = new Map<string, string>();

function quotedKey(k: string): string {
  let t = keyText.get(k);
  if (t === undefined) {
    if (keyText.size >= 4096) keyText.clear();
    t = `${JSON.stringify(k)}:`;
    keyText.set(k, t);
  }
  return t;
}

/** Object.keys(obj).sort(): mismo orden (unidad de código UTF-16); los objetos con pocas claves se ordenan por inserción, sin llamar a sort. */
function sortedKeys(obj: object): string[] {
  const keys = Object.keys(obj);
  const n = keys.length;
  if (n > 8) return keys.sort();
  for (let i = 1; i < n; i++) {
    const k = keys[i];
    let j = i - 1;
    while (j >= 0 && keys[j] > k) {
      keys[j + 1] = keys[j];
      j--;
    }
    keys[j + 1] = k;
  }
  return keys;
}

function fast(value: unknown, ancestors: object[]): string {
  switch (typeof value) {
    case 'string':
      return JSON.stringify(value);
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isSafeInteger(value) || Object.is(value, -0)) throw BAIL;
      return String(value);
    case 'object':
      break;
    default:
      throw BAIL;
  }
  if (value === null) return 'null';
  const obj = value as object;
  if (ancestors.length >= MAX_CANONICAL_DEPTH || ancestors.includes(obj)) throw BAIL;
  ancestors.push(obj);
  let text: string;
  if (Array.isArray(obj)) {
    text = '[';
    for (let i = 0; i < obj.length; i++) {
      if (!(i in obj)) throw BAIL;
      text += (i > 0 ? ',' : '') + fast(obj[i], ancestors);
    }
    text += ']';
  } else {
    if (!isPlainObject(obj)) throw BAIL;
    const keys = sortedKeys(obj);
    text = '{';
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      text += (i > 0 ? ',' : '') + quotedKey(k) + fast((obj as Record<string, unknown>)[k], ancestors);
    }
    text += '}';
  }
  ancestors.pop();
  return text;
}

/** `undefined` si el camino rápido encontró un defecto (hay que repetir con `write`). */
function tryFast(value: unknown): string | undefined {
  try {
    return fast(value, []);
  } catch (e) {
    if (e === BAIL) return undefined;
    throw e;
  }
}

/** Serializa sin lanzar: devuelve el motivo y la ruta del primer defecto. */
export function canonicalize(value: unknown): CanonicalResult {
  const quick = tryFast(value);
  if (quick !== undefined) return { ok: true, text: quick };
  const out: string[] = [];
  try {
    write(value, out, [], []);
  } catch (e) {
    if (e instanceof CanonicalError) return { ok: false, reason: e.reason, path: e.path };
    throw e;
  }
  return { ok: true, text: out.join('') };
}

/** Serializa o lanza `CanonicalError` (para uso interno donde un defecto es un error de programación). */
export function canonicalStringify(value: unknown): string {
  const quick = tryFast(value);
  if (quick !== undefined) return quick;
  const out: string[] = [];
  write(value, out, [], []);
  return out.join('');
}
