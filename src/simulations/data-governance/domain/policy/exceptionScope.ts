/**
 * Alcance de una excepción (S-01, §5.2). Una excepción es un permiso con alcance: cubre una solicitud si TODAS sus
 * dimensiones (sujeto, operación, recursos, columnas, finalidad) están dentro y `t ∈ [desde, hasta)`. Si la cubre, actúa como
 * permiso y cancela SOLO las denegaciones exceptuables que enumera en `overrides`.
 */
import type { PolicyException, Rule } from '../types';
import { windowState } from './grantStatus';
import { fitScope, type Profile, type TargetFit } from './target';

export interface ExceptionFit {
  readonly exception: PolicyException;
  /** Cubre la solicitud ahora: actúa como permiso. */
  readonly covers: boolean;
  /** Habría cubierto la solicitud pero `t ≥ hasta` (razón secundaria `exception-expired`). */
  readonly expired: boolean;
  /** Coincide en todo y está vigente, salvo en las columnas (razón secundaria `out-of-scope`, caso M13c). */
  readonly outOfScope: boolean;
  readonly fit: TargetFit;
}

export function fitException(ex: PolicyException, p: Profile): ExceptionFit | undefined {
  // Existe solo desde su aprobación (§5.5).
  if (ex.approvedAt > p.t) return undefined;
  const fit = fitScope(ex.scope, p);
  const state = windowState(ex.validity, p.t);
  return {
    exception: ex,
    covers: fit.columns && state === 'active',
    expired: fit.columns && state === 'expired',
    outOfScope: fit.base && !fit.columns && state === 'active',
    fit,
  };
}

export function fitExceptions(exceptions: readonly PolicyException[], p: Profile): ExceptionFit[] {
  const out: ExceptionFit[] = [];
  for (const ex of exceptions) {
    const f = fitException(ex, p);
    if (f) out.push(f);
  }
  return out;
}

/** ¿Puede esta excepción cancelar la regla? Solo una denegación exceptuable, no estructural, nombrada en `overrides`. */
export function cancels(ex: PolicyException, rule: Rule): boolean {
  return rule.effect === 'deny' && rule.exceptionable && !rule.structural && ex.overrides.includes(rule.id);
}
