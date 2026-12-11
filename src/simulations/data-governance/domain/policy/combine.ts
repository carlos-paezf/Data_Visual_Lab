/**
 * Combinación (§5.2): una fórmula única, `permit ⇔ ¬S ∧ ¬D ∧ (P ∨ E)`.
 *  - S: alguna regla estructural aplica o está indeterminada.
 *  - D: alguna denegación no estructural aplica o está indeterminada, y no la cancela una excepción que cubre.
 *  - P: algún permiso aplica (un permiso indeterminado NO aplica; una denegación indeterminada SÍ).
 *  - E: alguna excepción cubre la solicitud.
 * Pura y sin conocer reglas concretas: opera sobre resultados abstractos.
 */
import type { RuleStatus } from '../contract';
import type { ResolvedHooks } from './hooks';

export interface RuleOutcome {
  readonly ruleId: string;
  /** `defer` (D-HOLD) pospone en lugar de denegar: no entra en la fórmula. */
  readonly effect: 'permit' | 'deny' | 'defer';
  readonly structural: boolean;
  readonly status: RuleStatus;
  /** Una excepción que cubre la solicitud cancela esta denegación (solo no estructurales y exceptuables). */
  readonly cancelled?: boolean;
}

export interface CombineResult {
  readonly permit: boolean;
  readonly S: boolean;
  readonly D: boolean;
  readonly P: boolean;
  readonly E: boolean;
  /** Ninguna regla de permiso aplica ni excepción cubre (aunque un mutante lo ignore). */
  readonly noGrant: boolean;
  /** Reglas de permiso indeterminadas. */
  readonly indeterminatePermits: readonly string[];
}

export function combine(outcomes: readonly RuleOutcome[], E: boolean, hooks: ResolvedHooks): CombineResult {
  const asMutant = hooks.indeterminateAsPermit;
  // Con el mutante `indeterminateAsPermit`, lo indeterminado se lee como un permiso (y una denegación indeterminada se ignora).
  const denies = (o: RuleOutcome): boolean => o.status === 'aplica' || (o.status === 'indeterminada' && !asMutant);
  const permits = (o: RuleOutcome): boolean => o.status === 'aplica' || (o.status === 'indeterminada' && asMutant);
  let S = false;
  let D = false;
  let P = false;
  const indeterminatePermits: string[] = [];
  for (const o of outcomes) {
    if (o.effect === 'permit') {
      if (permits(o)) P = true;
      if (o.status === 'indeterminada') indeterminatePermits.push(o.ruleId);
    } else if (o.effect === 'deny' && denies(o)) {
      if (o.structural) S = true;
      else if (!o.cancelled) D = true;
    }
  }
  const noGrant = !P && !E;
  const granted = P || E || hooks.disableDefaultDeny;
  const permit = hooks.permitOverrides ? granted : !S && !D && granted;
  return { permit, S, D, P, E, noGrant, indeterminatePermits };
}
