/**
 * Utilidades numéricas genéricas y sin dependencias para dominios con enteros acotados.
 *
 * Política (bitácora F8-G03): no se usa BigInt; cada dominio acota sus valores para que ninguna operación admitida
 * supere `Number.MAX_SAFE_INTEGER` (2^53−1). Estas utilidades rechazan lo que no es representable con exactitud y
 * devuelven un motivo en lugar de aceptar en silencio. Las cotas propias de cada dominio viven en su módulo.
 */

/** `true` si `v` es un número entero seguro (no NaN, no ±Infinity, |v| ≤ 2^53−1). Acepta -0 (véase `isNegativeZero`). */
export function isSafeInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v);
}

/** `true` solo para -0 (que `Number.isInteger` acepta y que se muestra como «0» o «-0» según el formateo). */
export function isNegativeZero(v: unknown): boolean {
  return typeof v === 'number' && Object.is(v, -0);
}

/** Entero seguro, distinto de -0, dentro de [min, max] (ambos inclusive). */
export function isBoundedInt(v: unknown, min: number, max: number): v is number {
  return isSafeInt(v) && !isNegativeZero(v) && v >= min && v <= max;
}

export type NumCheck = { ok: true; value: number } | { ok: false; reason: string };

/** Como `isBoundedInt`, pero devuelve el motivo del rechazo en español (para mensajes de validación). */
export function checkBoundedInt(v: unknown, min: number, max: number): NumCheck {
  if (typeof v !== 'number') return { ok: false, reason: typeof v === 'string' ? 'es una cadena, no un número' : `no es un número (${v === null ? 'null' : typeof v})` };
  if (Number.isNaN(v)) return { ok: false, reason: 'es NaN' };
  if (!Number.isFinite(v)) return { ok: false, reason: 'no es finito (±Infinity)' };
  if (!Number.isInteger(v)) return { ok: false, reason: 'no es un entero (tiene parte fraccionaria)' };
  if (!Number.isSafeInteger(v)) return { ok: false, reason: 'supera el entero seguro (2^53−1) y no se representa con exactitud' };
  if (Object.is(v, -0)) return { ok: false, reason: 'es -0' };
  if (v < min || v > max) return { ok: false, reason: `está fuera de [${min}, ${max}]` };
  return { ok: true, value: v };
}

/** Suma comprobada: ambos sumandos deben ser enteros seguros y el resultado también. Nunca devuelve un valor inexacto. */
export function checkedAdd(a: number, b: number): NumCheck {
  if (!isSafeInt(a) || !isSafeInt(b)) return { ok: false, reason: 'un sumando no es un entero seguro' };
  const r = a + b;
  if (!Number.isSafeInteger(r)) return { ok: false, reason: 'la suma supera el entero seguro (2^53−1)' };
  return { ok: true, value: r === 0 ? 0 : r };
}

/** Suma comprobada de una lista: se detiene en el primer sumando no seguro o desbordamiento parcial (no 0, no aproximado). */
export function checkedSum(values: Iterable<number>): NumCheck {
  let total = 0;
  for (const v of values) {
    const r = checkedAdd(total, v);
    if (!r.ok) return r;
    total = r.value;
  }
  return { ok: true, value: total };
}

/** Producto comprobado: ambos factores enteros seguros y el resultado también (costos en milésimas de unidad). */
export function checkedMul(a: number, b: number): NumCheck {
  if (!isSafeInt(a) || !isSafeInt(b)) return { ok: false, reason: 'un factor no es un entero seguro' };
  const r = a * b;
  if (!Number.isSafeInteger(r)) return { ok: false, reason: 'el producto supera el entero seguro (2^53−1)' };
  return { ok: true, value: r === 0 ? 0 : r };
}
