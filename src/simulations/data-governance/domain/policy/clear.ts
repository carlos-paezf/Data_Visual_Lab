/**
 * Columnas que un sujeto recibe EN CLARO de un activo (§5.3, `redact-metadata`). Las usa el PEP para ocultar las
 * estadísticas de las columnas que el sujeto no ve en claro por ningún permiso.
 *
 * Cuenta cualquier permiso de `read` (con cualquier finalidad) cuya condición se cumple, o cualquier excepción vigente en `t`,
 * sobre el activo. No cuentan las columnas con `mask`, con seudónimo ni con `generalize`, ni las proyectadas fuera.
 * `t` es opcional: sin él no se puede saber qué excepción o autorización está vigente, así que no cuentan (se oculta más, nunca menos).
 */
import type { Purpose } from '../contract';
import type { ColumnId, DecisionContext, Obligation, ResourceSelector, SubjectId } from '../types';
import { evalCondition } from './condition';
import { grantStateAt, windowState } from './grantStatus';
import { projectionOf, purposeViolations } from './exposure';
import { inScope, scopeOf } from './target';

function clearUnder(selectors: readonly ResourceSelector[], assetId: string, columns: readonly ColumnId[], obligations: readonly Obligation[]): ColumnId[] {
  const scope = scopeOf(selectors, assetId);
  if (scope === null) return [];
  const projection = projectionOf(obligations);
  const transformed = new Set<ColumnId>();
  for (const o of obligations) if (o.kind === 'mask' || o.kind === 'pseudonymize' || o.kind === 'generalize') transformed.add(o.column);
  return columns.filter((c) => inScope(scope, c) && (projection === null || projection.has(c)) && !transformed.has(c));
}

export function clearColumnsFor(subjectId: SubjectId, assetId: string, ctx: DecisionContext, t?: number, purpose?: Purpose | null): ColumnId[] {
  const subject = ctx.subjects.find((s) => s.id === subjectId);
  const asset = ctx.assets.find((a) => a.id === assetId);
  if (!subject || !asset) return [];
  const columns = asset.columns.map((c) => c.id);
  const clear = new Set<ColumnId>();
  const disabled = new Set(ctx.disabledRules);

  const activeGrant = () =>
    t === undefined
      ? undefined
      : ctx.grants.find((g) => g.approvedAt <= t && g.scope.subjects.includes(subjectId) && g.scope.operations.includes('read') && scopeOf(g.scope.resources, assetId) !== null && grantStateAt(g, t) === 'active');

  for (const rule of ctx.policy.rules) {
    if (rule.effect !== 'permit' || disabled.has(rule.id)) continue;
    const tg = rule.target;
    if (!tg.operations.includes('read')) continue;
    if (tg.roles !== '*' && !subject.roles.some((r) => tg.roles.includes(r))) continue;
    const cond = evalCondition(rule.condition, {
      subject,
      grants: () => {
        const g = activeGrant();
        return g ? { active: g } : { failure: { code: 'missing-grant' } };
      },
      sourceQuality: undefined,
      ownsAll: false,
    });
    if (cond.value !== 'true') continue;
    // A.18 (R1-3, I2): con una autorización G, lo que se ve en claro es el objetivo de la regla ∩ `G.scope.resources`.
    const grant = cond.grantId !== undefined ? ctx.grants.find((g) => g.id === cond.grantId) : undefined;
    const bound = grant !== undefined ? scopeOf(grant.scope.resources, assetId) : 'all';
    for (const c of clearUnder(tg.resources, assetId, columns, rule.obligations)) if (inScope(bound, c)) clear.add(c);
  }
  if (t !== undefined) {
    for (const ex of ctx.exceptions) {
      if (ex.approvedAt > t || windowState(ex.validity, t) !== 'active') continue;
      if (!ex.scope.subjects.includes(subjectId) || !ex.scope.operations.includes('read')) continue;
      for (const c of clearUnder(ex.scope.resources, assetId, columns, ex.obligations)) clear.add(c);
    }
  }
  // A.18 (R1-7): con finalidad (la de la solicitud, `null` si no tiene), D-FINALIDAD vigente veta las columnas que esa finalidad no admite:
  // sus estadísticas tampoco se muestran. Sin `purpose` (undefined) no se aplica el veto.
  if (purpose !== undefined && ctx.policy.rules.some((r) => r.effect === 'deny' && r.builtin === 'purpose-mismatch' && !disabled.has(r.id))) {
    const vetoed = new Set(purposeViolations(columns.map((column) => ({ asset: assetId, column })), ctx.assets, purpose).map((r) => r.column));
    for (const c of vetoed) clear.delete(c);
  }
  return columns.filter((c) => clear.has(c));
}
