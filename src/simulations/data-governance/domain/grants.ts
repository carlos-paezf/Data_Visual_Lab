/**
 * Autorizaciones (B4, §5.5, I4, I12). Funciones puras sobre `Grant`: registrar una aprobación ya decidida por el PDP,
 * revocar y calcular el historial de estados para la vista `grants`.
 *
 * No decide nada: `registerApproval` recibe la `Decision` resuelta por B1. El estado temporal de `grantTimeline` es un
 * cálculo PROPIO de esta línea (el PDP tiene el suyo); el integrador comprueba que ambos coinciden en todos los ticks.
 */
import { deepFreeze } from './util/freeze';
import type { ApproveRequest, Decision, Grant, GrantId, GrantStatusAt, PolicyException, PolicyVersionId, SubjectId } from './types';
import type { GrantState } from './contract';

/** Resultado de registrar una aprobación: una autorización o una excepción, según el objetivo de la solicitud. */
export interface Approval {
  readonly grants?: Grant;
  readonly exception?: PolicyException;
}

/**
 * Registra lo que el PDP aprobó. Solo registra si `decision.outcome !== 'DENY'` (I12: la decisión ya verificó que el
 * aprobador es el Owner y no el solicitante). `approvedAt = req.t`, `approvedBy = req.subject`, `createdUnder = version`.
 *
 * No re-verifica `desde ≥ approvedAt` (§5.5): esa invalidez la rechaza el PDP con `invalid-request`; aquí se registra
 * lo que la decisión permitió, para que un desacuerdo se vea en la auditoría y no se oculte.
 */
export function registerApproval(decision: Decision, req: ApproveRequest, version: PolicyVersionId): Approval | null {
  if (decision.outcome === 'DENY') return null;
  const target = req.target;
  if (target.kind === 'grant') {
    const grant: Grant = { ...target.draft, approvedBy: req.subject, approvedAt: req.t };
    return deepFreeze({ grants: grant });
  }
  const exception: PolicyException = { ...target.draft, approvedBy: req.subject, approvedAt: req.t, createdUnder: version };
  return deepFreeze({ exception });
}

export interface RevokeFailure {
  readonly ok: false;
  readonly reason: string;
}

export function isRevokeFailure(r: readonly Grant[] | RevokeFailure): r is RevokeFailure {
  return !Array.isArray(r) && (r as RevokeFailure).ok === false;
}

/**
 * Revoca `grantId` en `t`. Devuelve la lista nueva (la entrada no se muta) o un fallo con motivo; nunca lanza.
 * - Una revocación `r ≥ hasta` no cambia nada: la autorización ya había vencido (§5.5, `r < hasta`).
 * - Revocar dos veces conserva la primera.
 * - Un id desconocido, o `t` anterior a la aprobación, es un fallo con motivo.
 * `by` no tiene dónde guardarse en `Grant` (ver «Propuestas de contrato»: `revokedBy`); se acepta para que la firma sea estable.
 */
export function revoke(grants: readonly Grant[], grantId: GrantId, t: number, by: SubjectId): readonly Grant[] | RevokeFailure {
  const target = grants.find((g) => g.id === grantId);
  if (!target) return deepFreeze({ ok: false, reason: `autorización desconocida: ${grantId}` } as const);
  if (!Number.isFinite(t)) return deepFreeze({ ok: false, reason: 'tick de revocación no finito' } as const);
  if (target.revokedAt === undefined && t < target.approvedAt) {
    return deepFreeze({ ok: false, reason: `la revocación (t=${t}) es anterior a la aprobación (t=${target.approvedAt})` } as const);
  }
  const unchanged = target.revokedAt !== undefined || t >= target.validity.to;
  const next = unchanged ? grants.slice() : grants.map((g) => (g.id === grantId ? { ...g, revokedAt: t, revokedBy: by } : g));
  return deepFreeze(next);
}

/** Estado de `grant` en `t`, en el orden de §5.5: revocada, vencida, todavía no vigente, activa. */
export function grantStateAt(grant: Grant, t: number): GrantState {
  const r = grant.revokedAt;
  if (r !== undefined && r <= t && r < grant.validity.to) return 'revoked';
  if (t >= grant.validity.to) return 'expired';
  if (t < grant.validity.from) return 'not-yet-valid';
  return 'active';
}

/** Historial de estados para la vista de autorizaciones: un elemento por tick pedido, en el orden dado. */
export function grantTimeline(grant: Grant, ticks: readonly number[]): GrantStatusAt[] {
  return deepFreeze(ticks.map((t) => ({ grantId: grant.id, t, state: grantStateAt(grant, t) })));
}
