import type { ConfigError, Validated } from './types';

/**
 * Utilidades de robustez para datos externos: lectura de miembros propios (nunca heredados), clonado estructural
 * de datos JSON-compatibles, recorte de textos copiados a mensajes y huellas deterministas.
 */

/** Longitud máxima de un texto externo copiado a un mensaje. */
export const MAX_TEXT = 200;

/** Recorta un texto externo para copiarlo a un mensaje. */
export function clip(value: unknown, max: number = MAX_TEXT): string {
  let s: string;
  try { s = typeof value === 'string' ? value : String(value); } catch { s = '[no representable]'; }
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

/** ¿Tiene el objeto la propiedad como propia (no heredada)? */
export const hasOwn = (o: unknown, k: string): boolean => o !== null && o !== undefined && Object.prototype.hasOwnProperty.call(o, k);

/** Lee un miembro solo si es propio; si no, `undefined`. */
export function own<T = unknown>(o: unknown, k: string): T | undefined {
  return hasOwn(o, k) ? ((o as Record<string, unknown>)[k] as T) : undefined;
}

/** Asigna un miembro propio también con la clave `__proto__` (sin tocar el prototipo). */
export function setOwn(o: object, k: string, v: unknown): void {
  Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
}

export class DataError extends Error {}

const MAX_DEPTH = 40;
const MAX_NODES = 500_000;

/**
 * Clona estructuralmente un valor JSON-compatible (null, booleanos, textos, números finitos, listas y objetos simples).
 * Solo copia propiedades propias enumerables; lo no compatible (funciones, símbolos, bigint, `undefined` en listas, números no
 * finitos, instancias de clases, typed arrays, Map/Set/Date, ciclos o profundidad excesiva) lanza `DataError`. Un getter o un
 * Proxy que lanza se propaga como excepción: el llamador debe protegerse con `try`.
 */
export function cloneData<T>(value: T): T {
  let nodes = 0;
  const walk = (v: unknown, depth: number, path: string): unknown => {
    if (++nodes > MAX_NODES) throw new DataError(`Datos demasiado grandes en ${path}`);
    if (depth > MAX_DEPTH) throw new DataError(`Anidación excesiva en ${path}`);
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
    if (typeof v === 'number') { if (!Number.isFinite(v)) throw new DataError(`Número no finito en ${path}`); return v; }
    if (Array.isArray(v)) {
      const out: unknown[] = [];
      const n = v.length;
      for (let i = 0; i < n; i++) out.push(walk(v[i], depth + 1, `${path}[${i}]`));
      return out;
    }
    if (typeof v === 'object') {
      const proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) throw new DataError(`Objeto no simple (no es dato JSON) en ${path}`);
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v as object)) {
        const x = (v as Record<string, unknown>)[k];
        if (x === undefined) continue;
        setOwn(out, k, walk(x, depth + 1, `${path}.${clip(k, 40)}`));
      }
      return out;
    }
    throw new DataError(`Valor no compatible (${typeof v}) en ${path}`);
  };
  return walk(value, 0, '$') as T;
}

/** Ejecuta una validación convirtiendo cualquier excepción (getter, Proxy, objeto hostil) en un error de configuración. */
export function guard<T>(what: string, fn: () => Validated<T>): Validated<T> {
  try { return fn(); } catch (e) {
    const detail = e instanceof DataError ? e.message : 'acceso que lanza una excepción (getter o Proxy)';
    return { ok: false, errors: [{ code: 'invalid-value', path: '$', message: `${what} no se pudo leer de forma segura: ${clip(detail)}` } satisfies ConfigError] };
  }
}

/** JSON canónico: claves ordenadas, determinista. */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(',')}}`;
}

/** Hash de 53 bits (cyrb53) en hexadecimal: determinista, sin dependencias; no criptográfico. */
export function hashText(text: string): string {
  let h1 = 0xdeadbeef; let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}
