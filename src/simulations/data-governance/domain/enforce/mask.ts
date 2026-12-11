/**
 * Enmascaramiento (especificación §5.3, M05).
 *
 *  - `ultimos-4`: `'*****' + últimos 4` (p. ej. `*****0001`). Si el valor tiene 4 caracteres o menos, enseñar los
 *    «últimos 4» lo revelaría entero: se usa la máscara total.
 *  - `dominio`: `'***@' + dominio`. Si el valor no tiene `@`, no hay dominio que conservar: máscara total.
 *  - `total`: cadena fija `MASK_TOTAL` (`████`, cuatro bloques U+2588). No depende del valor ni de su longitud.
 */
import type { MaskMethod } from '../contract';
import type { ColumnSpec, Scalar } from '../types';

/** Máscara total: cadena fija, independiente del valor. */
export const MASK_TOTAL = '████';

/** ¿Es el método aplicable al tipo de la columna? */
export function maskCompatible(method: MaskMethod, type: ColumnSpec['type']): boolean {
  if (method === 'total') return true;
  if (method === 'ultimos-4') return type === 'string' || type === 'integer';
  return type === 'string';
}

/** Enmascara una celda no nula. */
export function maskValue(method: MaskMethod, value: Scalar): string {
  if (method === 'total') return MASK_TOTAL;
  const text = String(value);
  if (method === 'ultimos-4') return text.length > 4 ? `*****${text.slice(-4)}` : MASK_TOTAL;
  const at = text.lastIndexOf('@');
  return at >= 0 && at < text.length - 1 ? `***@${text.slice(at + 1)}` : MASK_TOTAL;
}
