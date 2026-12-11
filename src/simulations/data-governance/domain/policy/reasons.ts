/**
 * Razones de una decisión (S-03, §5.2): un conjunto ORDENADO por nivel; la primera es la principal.
 *
 * Niveles (normativos): estructural > denegación > autorización o excepción > permiso > defecto. Dos extremos propios:
 *  - nivel 0 (`forced`): solicitud inválida y excepción rechazada, que anulan todo lo demás;
 *  - nivel 6 (`note`): razones SECUNDARIAS (`out-of-scope`, `exception-expired`, `legal-hold` de una supresión parcial) que
 *    explican pero nunca desplazan a la principal.
 * Dentro de un nivel se conserva el orden de inserción (el de las reglas). Las razones idénticas se eliminan.
 */
import type { ReasonCode } from '../contract';
import type { Reason } from '../types';

export const LEVEL = { forced: 0, structural: 1, denial: 2, authorization: 3, permit: 4, default: 5, note: 6 } as const;
export type Level = (typeof LEVEL)[keyof typeof LEVEL];

/** Nivel natural de cada código. */
export const DEFAULT_LEVEL: Readonly<Record<ReasonCode, Level>> = {
  'invalid-request': LEVEL.forced,
  'exception-rejected': LEVEL.forced,
  'structural-deny': LEVEL.structural,
  'indirect-use': LEVEL.structural,
  'sod-violation': LEVEL.structural,
  'obligation-incompatible': LEVEL.structural,
  'obligation-unfulfillable': LEVEL.structural,
  'differencing-blocked': LEVEL.structural,
  'rule-deny': LEVEL.denial,
  'exception-permit': LEVEL.authorization,
  'missing-grant': LEVEL.authorization,
  'grant-expired': LEVEL.authorization,
  'grant-revoked': LEVEL.authorization,
  'grant-not-yet-valid': LEVEL.authorization,
  'unauthorized-approver': LEVEL.authorization,
  'rule-permit': LEVEL.permit,
  'condition-false': LEVEL.permit,
  indeterminate: LEVEL.permit,
  'default-deny': LEVEL.default,
  'out-of-scope': LEVEL.note,
  'exception-expired': LEVEL.note,
  'legal-hold': LEVEL.note,
};

export interface LeveledReason {
  readonly level: Level;
  readonly reason: Reason;
}

export const leveled = (reason: Reason, level: Level = DEFAULT_LEVEL[reason.code]): LeveledReason => ({ level, reason });

const keyOf = (r: Reason): string => [r.code, r.ruleId, r.column, r.usage, r.attribute, r.grantId, r.exceptionId, r.holdId].map((v) => v ?? '').join('\u0001');

/**
 * A.18 (R1-8): dentro del nivel de los permisos, `condition-false` cede ante todo lo demás (en particular ante `indeterminate`):
 * un atributo ausente es una razón más informativa que uno con otro valor.
 */
const tie = (r: Reason): number => (r.code === 'condition-false' ? 1 : 0);

/** Ordena por nivel (estable) y elimina las idénticas. */
export function orderReasons(items: readonly LeveledReason[]): Reason[] {
  const indexed = items.map((it, i) => ({ it, i }));
  indexed.sort((a, b) => a.it.level - b.it.level || tie(a.it.reason) - tie(b.it.reason) || a.i - b.i);
  const seen = new Set<string>();
  const out: Reason[] = [];
  for (const { it } of indexed) {
    const k = keyOf(it.reason);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(it.reason);
  }
  return out;
}
