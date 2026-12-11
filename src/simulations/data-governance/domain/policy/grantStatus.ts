/**
 * Estado de una autorización en un tick (§5.5) y comprobación de `grant-active`.
 *
 * Orden de evaluación (normativo): revocada si `r ≤ t ∧ r < hasta`; si no, vencida si `t ≥ hasta`; si no, aún no vigente
 * si `t < desde`; si no, activa. Una autorización existe solo desde su aprobación (`approvedAt ≤ t`).
 */
import type { GrantState } from '../contract';
import type { Grant, GrantId, GrantStatusAt, Validity } from '../types';
import { fitScope, type Profile } from './target';

export type WindowState = 'active' | 'expired' | 'not-yet-valid';

/** Intervalo semiabierto `[from, to)`. */
export function windowState(v: Validity, t: number): WindowState {
  if (t >= v.to) return 'expired';
  if (t < v.from) return 'not-yet-valid';
  return 'active';
}

export function grantStateAt(g: Grant, t: number, ignoreRevocation = false): GrantState {
  if (!ignoreRevocation && g.revokedAt !== undefined && g.revokedAt <= t && g.revokedAt < g.validity.to) return 'revoked';
  return windowState(g.validity, t);
}

export function grantStatusAt(g: Grant, t: number, ignoreRevocation = false): GrantStatusAt {
  return { grantId: g.id, t, state: grantStateAt(g, t, ignoreRevocation) };
}

export type GrantFailureCode = 'missing-grant' | 'grant-expired' | 'grant-revoked' | 'grant-not-yet-valid';

export interface GrantCheck {
  /** Primera autorización activa que cubre la solicitud. */
  readonly active?: Grant;
  /** Si no hay ninguna activa: la razón concreta. */
  readonly failure?: { readonly code: GrantFailureCode; readonly grantId?: GrantId; readonly outOfScope?: readonly GrantId[] };
}

const FAILURE_PRIORITY: readonly GrantState[] = ['revoked', 'expired', 'not-yet-valid'];
const FAILURE_CODE: Readonly<Record<string, GrantFailureCode>> = { revoked: 'grant-revoked', expired: 'grant-expired', 'not-yet-valid': 'grant-not-yet-valid' };

/**
 * ¿Existe una autorización activa que cubre la solicitud? Cubre si el sujeto, la operación, los recursos, las columnas y
 * la finalidad caen en su alcance. Si ninguna está activa, la razón la da la cubridora más relevante (revocada, vencida,
 * aún no vigente); sin ninguna cubridora, `missing-grant`.
 */
export function checkGrants(grants: readonly Grant[], p: Profile, ignoreRevocation = false): GrantCheck {
  const covering = grants.filter((g) => g.approvedAt <= p.t && fitScope(g.scope, p).columns);
  const states = covering.map((g) => ({ g, state: grantStateAt(g, p.t, ignoreRevocation) }));
  const active = states.find((s) => s.state === 'active');
  if (active) return { active: active.g };
  // A.18: las autorizaciones que coinciden en todo salvo en las columnas explícitas añaden la razón secundaria `out-of-scope`.
  const outside = grants.filter((g) => g.approvedAt <= p.t && fitScope(g.scope, p).base && !fitScope(g.scope, p).columns).map((g) => g.id);
  const extra = outside.length > 0 ? { outOfScope: outside } : {};
  for (const wanted of FAILURE_PRIORITY) {
    const hit = states.find((s) => s.state === wanted);
    if (hit) return { failure: { code: FAILURE_CODE[wanted], grantId: hit.g.id, ...extra } };
  }
  return { failure: { code: 'missing-grant', ...extra } };
}
