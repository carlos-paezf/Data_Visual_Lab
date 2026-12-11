/**
 * Ganchos de mutación del PDP (§6). SOLO los usan las pruebas: cada uno rompe a propósito una pieza del motor para
 * comprobar que alguna prueba (y la matriz entre ellas) lo detecta. Por defecto todos están apagados.
 */
import type { EngineHooks } from '../types';

export type { EngineHooks };

export interface ResolvedHooks {
  readonly permitOverrides: boolean;
  readonly disableDefaultDeny: boolean;
  readonly ignoreRevocation: boolean;
  readonly indeterminateAsPermit: boolean;
}

export const NO_HOOKS: ResolvedHooks = Object.freeze({ permitOverrides: false, disableDefaultDeny: false, ignoreRevocation: false, indeterminateAsPermit: false });

export function resolveHooks(h?: EngineHooks): ResolvedHooks {
  if (!h) return NO_HOOKS;
  return {
    permitOverrides: h.combine === 'permit-overrides',
    disableDefaultDeny: h.disableDefaultDeny === true,
    ignoreRevocation: h.ignoreRevocation === true,
    indeterminateAsPermit: h.indeterminateAsPermit === true,
  };
}
