/**
 * Ganchos de mutación del PDP (§6). SOLO los usan las pruebas: cada uno rompe a propósito una pieza del motor para
 * comprobar que alguna prueba (y la matriz entre ellas) lo detecta. Por defecto todos están apagados.
 */
export type EngineHooks = {
  /** Mutante: gana cualquier permiso (`P ∨ E`), sin respetar denegaciones ni prohibiciones estructurales. */
  combine?: 'permit-overrides';
  /** Mutante: sin permiso ni excepción tampoco se deniega (se apaga la denegación por defecto). */
  disableDefaultDeny?: boolean;
  /** Mutante: la revocación de una autorización no cuenta (§5.5). */
  ignoreRevocation?: boolean;
  /** Mutante: un permiso indeterminado se trata como aplicable y una denegación indeterminada como no aplicable. */
  indeterminateAsPermit?: boolean;
};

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
