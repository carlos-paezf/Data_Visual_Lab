/**
 * Excepciones a la política (B4, §5.5, I5, M13, M15). Una excepción tiene alcance, vigencia y aprobador, y NO modifica la
 * política (I5): este módulo no recibe un `PolicySet` para escribirlo, solo para leerlo, y todo lo que entrega está congelado.
 */
import { deepFreeze } from './util/freeze';
import { canonicalStringify } from './util/canonical';
import type { ExceptionId, PolicyException, PolicySet, PolicyVersionId, Rule, RuleId } from './types';

/** Una excepción no se revoca en este modelo (§5.5 solo define revocación de autorizaciones): vence o no ha empezado. */
export type ExceptionState = 'not-yet-valid' | 'active' | 'expired';

export interface ExceptionStatusAt {
  readonly exceptionId: ExceptionId;
  readonly t: number;
  readonly state: ExceptionState;
  /** Versión de política vigente en `t` (la última con `validFrom ≤ t`), o `null` si no se pasaron políticas. */
  readonly policyVersion: PolicyVersionId | null;
  /** Creada con otra versión que la vigente en `t`: sigue viva pero «por revisar» (§5.5). */
  readonly toReview: boolean;
}

/** Estado en `t`: vencida si `t ≥ hasta`; todavía no vigente si `t < desde`; activa en otro caso (misma convención que las autorizaciones). */
export function exceptionStateAt(ex: PolicyException, t: number): ExceptionState {
  if (t >= ex.validity.to) return 'expired';
  if (t < ex.validity.from) return 'not-yet-valid';
  return 'active';
}

/** Versión vigente en `t`: la última con `validFrom ≤ t` (§5.5). `null` si ninguna rige todavía. */
export function policyVersionAt(policies: readonly PolicySet[], t: number): PolicyVersionId | null {
  let best: PolicySet | null = null;
  for (const p of policies) if (p.validFrom <= t && (best === null || p.validFrom >= best.validFrom)) best = p;
  return best ? best.version : null;
}

/** Ciclo de vida de una excepción en los ticks pedidos, para la vista. `policies` (opcional) permite marcar «por revisar». */
export function exceptionTimeline(ex: PolicyException, ticks: readonly number[], policies: readonly PolicySet[] = []): readonly ExceptionStatusAt[] {
  return deepFreeze(
    ticks.map((t) => {
      const policyVersion = policyVersionAt(policies, t);
      return { exceptionId: ex.id, t, state: exceptionStateAt(ex, t), policyVersion, toReview: policyVersion !== null && policyVersion !== ex.createdUnder };
    }),
  );
}

export interface ReviewEntry {
  readonly exceptionId: ExceptionId;
  /** Reglas que la excepción cancela y que cambian entre las dos versiones. */
  readonly changedRules: readonly RuleId[];
}

/** Reglas cuyo contenido canónico difiere entre `from` y `to`, o que existen solo en una de las dos. */
export function changedRuleIds(from: PolicySet, to: PolicySet): readonly RuleId[] {
  const canon = (rs: readonly Rule[]): Map<RuleId, string> => new Map(rs.map((r) => [r.id, canonicalStringify(r)] as const));
  const a = canon(from.rules);
  const b = canon(to.rules);
  const out: RuleId[] = [];
  for (const [id, text] of a) if (b.get(id) !== text) out.push(id);
  for (const id of b.keys()) if (!a.has(id)) out.push(id);
  return deepFreeze(out);
}

/**
 * Excepciones creadas con `from` que cancelan (`overrides`) alguna regla que cambia entre `from` y `to` (comparación canónica
 * de la regla). Una excepción sin `overrides` solo suple la ausencia de permiso y no se señala. Mantiene el orden de entrada.
 */
export function exceptionsToReviewDetail(exceptions: readonly PolicyException[], from: PolicySet, to: PolicySet): readonly ReviewEntry[] {
  const changed = new Set(changedRuleIds(from, to));
  const out: ReviewEntry[] = [];
  for (const ex of exceptions) {
    if (ex.createdUnder !== from.version) continue;
    const hit = ex.overrides.filter((id) => changed.has(id));
    if (hit.length > 0) out.push({ exceptionId: ex.id, changedRules: hit });
  }
  return deepFreeze(out);
}

/** Identificadores para `ImpactReport.exceptionsToReview` (M15). */
export function exceptionsToReview(exceptions: readonly PolicyException[], from: PolicySet, to: PolicySet): readonly ExceptionId[] {
  return deepFreeze(exceptionsToReviewDetail(exceptions, from, to).map((e) => e.exceptionId));
}
