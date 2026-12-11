/**
 * Hash determinista de cadenas (NO criptográfico).
 *
 * Algoritmo: FNV-1a de 32 bits sobre los bytes UTF-8 de la cadena (los sustitutos aislados se codifican como U+FFFD),
 * de modo que coincide con los vectores de prueba publicados de FNV-1a para texto ASCII.
 *
 *  - `hash32`: FNV-1a estándar (base 0x811c9dc5, primo 0x01000193).
 *  - `hash53`: 53 bits = dos carriles FNV-1a de 32 bits con bases distintas (0x811c9dc5 y 0x84222325); se toman los
 *    32 bits del primero y los 21 bajos del segundo. El resultado es un entero seguro (≤ 2^53 − 1) sin BigInt.
 *  - `fingerprintOf`: `hash53` en 14 dígitos hexadecimales (huella legible de una serialización canónica, I11).
 *
 * Uso previsto: huella de ejecución, hash de política (I5) y cadena de auditoría (§5.4). Límite declarado:
 * 53 bits no resisten un adversario ni garantizan ausencia de colisiones; para ≤ 10^4 filas sintéticas la probabilidad
 * de colisión accidental es del orden de 10^-8. Una colisión solo haría que dos políticas o registros distintos compartan huella; la cadena de auditoría es didáctica, no resistente a manipulación.
 * No se usa Date, Math.random ni nada dependiente del entorno.
 */

const BASIS_A = 0x811c9dc5;
const BASIS_B = 0x84222325;
const PRIME = 0x01000193;

function step(h: number, byte: number): number {
  return Math.imul(h ^ byte, PRIME) >>> 0;
}

function fold(text: string, basis: number): number {
  let h = basis >>> 0;
  for (let i = 0; i < text.length; i++) {
    let c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i++;
      }
    }
    if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd; // sustituto aislado
    if (c < 0x80) {
      h = step(h, c);
    } else if (c < 0x800) {
      h = step(h, 0xc0 | (c >> 6));
      h = step(h, 0x80 | (c & 0x3f));
    } else if (c < 0x10000) {
      h = step(h, 0xe0 | (c >> 12));
      h = step(h, 0x80 | ((c >> 6) & 0x3f));
      h = step(h, 0x80 | (c & 0x3f));
    } else {
      h = step(h, 0xf0 | (c >> 18));
      h = step(h, 0x80 | ((c >> 12) & 0x3f));
      h = step(h, 0x80 | ((c >> 6) & 0x3f));
      h = step(h, 0x80 | (c & 0x3f));
    }
  }
  return h >>> 0;
}

/** FNV-1a de 32 bits (entero sin signo). */
export function hash32(text: string): number {
  return fold(text, BASIS_A);
}

/**
 * Hash de 53 bits (entero seguro, ≥ 0). Véase el encabezado del módulo.
 *
 * Los dos carriles se calculan en UNA sola pasada (decodificando cada carácter una vez): el resultado es idéntico a
 * `fold(text, BASIS_A)` y `fold(text, BASIS_B)` por separado, pero la cadena se recorre la mitad de veces (§18).
 */
export function hash53(text: string): number {
  let a = BASIS_A | 0;
  let b = BASIS_B | 0;
  const n = text.length;
  for (let i = 0; i < n; i++) {
    let c = text.charCodeAt(i);
    if (c < 0x80) {
      a = Math.imul(a ^ c, PRIME);
      b = Math.imul(b ^ c, PRIME);
      continue;
    }
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < n) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i++;
      }
    }
    if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd; // sustituto aislado
    if (c < 0x800) {
      const b1 = 0xc0 | (c >> 6);
      const b2 = 0x80 | (c & 0x3f);
      a = Math.imul(Math.imul(a ^ b1, PRIME) ^ b2, PRIME);
      b = Math.imul(Math.imul(b ^ b1, PRIME) ^ b2, PRIME);
    } else if (c < 0x10000) {
      const b1 = 0xe0 | (c >> 12);
      const b2 = 0x80 | ((c >> 6) & 0x3f);
      const b3 = 0x80 | (c & 0x3f);
      a = Math.imul(Math.imul(Math.imul(a ^ b1, PRIME) ^ b2, PRIME) ^ b3, PRIME);
      b = Math.imul(Math.imul(Math.imul(b ^ b1, PRIME) ^ b2, PRIME) ^ b3, PRIME);
    } else {
      const b1 = 0xf0 | (c >> 18);
      const b2 = 0x80 | ((c >> 12) & 0x3f);
      const b3 = 0x80 | ((c >> 6) & 0x3f);
      const b4 = 0x80 | (c & 0x3f);
      a = Math.imul(Math.imul(Math.imul(Math.imul(a ^ b1, PRIME) ^ b2, PRIME) ^ b3, PRIME) ^ b4, PRIME);
      b = Math.imul(Math.imul(Math.imul(Math.imul(b ^ b1, PRIME) ^ b2, PRIME) ^ b3, PRIME) ^ b4, PRIME);
    }
  }
  return (b & 0x1fffff) * 4294967296 + (a >>> 0);
}

/** Huella legible: `hash53` en 14 dígitos hexadecimales en minúscula. */
export function fingerprintOf(text: string): string {
  return hash53(text).toString(16).padStart(14, '0');
}
