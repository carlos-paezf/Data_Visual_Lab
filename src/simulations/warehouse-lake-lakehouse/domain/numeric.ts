/**
 * Agregados exactos del motor (política numérica de la Fase 8, Apéndice A9): `sum` con suma comprobada, `avg` racional
 * `{ num, den }` reducido, min/max; «no disponible» = `null` con motivo, nunca 0.
 */
import { checkedSum } from '../../../shared/numeric';
import type { Scalar } from './contract';
import type { AggregateFn, Ratio } from './types';
import { compareScalars } from './util';

/** Máximo común divisor de enteros seguros; con cualquier otra entrada devuelve NaN sin iterar (R4-04: antes podía no terminar). */
export function gcd(a: number, b: number): number {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) return Number.NaN;
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) [x, y] = [y, x % y];
  return x;
}

/** Racional reducido con denominador > 0; `den = 0` → `null` (sin valor). */
export function reduceRatio(num: number, den: number): Ratio | null {
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || den === 0) return null;
  if (num === 0) return { num: 0, den: 1 };
  const g = gcd(num, den);
  const s = den < 0 ? -1 : 1;
  return { num: (s * num) / g, den: (s * den) / g };
}

export function isRatio(v: unknown): v is Ratio {
  return typeof v === 'object' && v !== null && 'num' in v && 'den' in v;
}

/** Presentación con redondeo declarado: mitad hacia lejos de cero, `decimals` decimales (aritmética BigInt solo de presentación). */
export function formatRatio(r: Ratio, decimals = 2): string {
  const d = Math.max(0, Math.min(6, Math.trunc(decimals)));
  const scale = 10n ** BigInt(d);
  const neg = r.num < 0;
  const n = BigInt(Math.abs(r.num)) * scale;
  const den = BigInt(r.den);
  let q = n / den;
  if ((n % den) * 2n >= den) q += 1n;
  const whole = q / scale;
  const frac = (q % scale).toString().padStart(d, '0');
  return `${neg && q !== 0n ? '-' : ''}${whole}${d > 0 ? `.${frac}` : ''}`;
}

export interface AggOutcome {
  readonly value: Scalar | Ratio;
  /** Motivo cuando `value` es `null`. */
  readonly reason: string | null;
}

const nullWith = (reason: string): AggOutcome => ({ value: null, reason });

/**
 * Agrega una lista de valores. `star` = `count(*)` (cuenta filas, incluidas las nulas).
 * Nunca lanza; los desbordes y los valores no numéricos devuelven `null` con motivo.
 */
export function aggregateValues(fn: AggregateFn, values: readonly Scalar[], star = false): AggOutcome {
  if (fn === 'count') return { value: star ? values.length : values.filter((v) => v !== null).length, reason: null };
  const present = values.filter((v): v is Exclude<Scalar, null> => v !== null);
  if (present.length === 0) return nullWith(`${fn}: sin valores no nulos`);
  if (fn === 'min' || fn === 'max') {
    const t = typeof present[0];
    if (!present.every((v) => typeof v === t)) return nullWith(`${fn}: tipos mezclados`);
    let best = present[0];
    for (const v of present) if (fn === 'min' ? compareScalars(v, best) < 0 : compareScalars(v, best) > 0) best = v;
    return { value: best, reason: null };
  }
  const nums: number[] = [];
  for (const v of present) {
    if (typeof v !== 'number') return nullWith(`${fn}: valor no numérico`);
    nums.push(v);
  }
  const total = checkedSum(nums);
  if (!total.ok) return nullWith(`${fn}: ${total.reason}`);
  if (fn === 'sum') return { value: total.value, reason: null };
  const ratio = reduceRatio(total.value, nums.length);
  return ratio ? { value: ratio, reason: null } : nullWith('avg: denominador cero');
}
