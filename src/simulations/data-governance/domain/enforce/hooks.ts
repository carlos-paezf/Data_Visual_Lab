/**
 * Ganchos de mutación del PEP (especificación §6): SOLO para pruebas. Cada uno rompe a propósito una garantía y una
 * prueba debe detectarlo (§19). Nunca se activan en la ejecución normal.
 */
import type { ObligationKind } from '../contract';

export interface EnforceHooks {
  /** Ignora todas las obligaciones de este tipo (como si el PEP no las aplicara). */
  readonly skipObligation?: ObligationKind;
  /** Ordena por el valor ORIGINAL de la columna en lugar del protegido (defecto de WLL, I19). */
  readonly sortOriginal?: boolean;
  /** La traza deja pasar los literales de predicado y los valores protegidos (I8). */
  readonly leakTrace?: boolean;
}
