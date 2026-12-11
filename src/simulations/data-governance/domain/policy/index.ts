/**
 * PDP de Data Governance (B1): decisión pura `decide`, validación, estado de autorizaciones y alcance de excepciones.
 * No importa el PEP (`enforce/`) ni las consultas (`query/`): las dependencias se inyectan (A.11).
 */
export { decide } from './decide';
export { validatePolicy, validateRequest, validateObligation } from './validate';
export type { Verdict } from './validate';
export { clearColumnsFor } from './clear';
export { unitKey, unitKind, planDeletion, activeHolds } from './deletion';
export type { UnitKind, UnitPlan } from './deletion';
export type { EngineHooks } from './hooks';
export { resolveHooks, NO_HOOKS } from './hooks';
export { grantStateAt, grantStatusAt, windowState, checkGrants } from './grantStatus';
export type { GrantCheck, WindowState } from './grantStatus';
export { fitException, fitExceptions, cancels } from './exceptionScope';
export { combine } from './combine';
export { evalCondition } from './condition';
export { canonicalObligations } from './obligations';
export { orderReasons, LEVEL } from './reasons';
export { policyHashOf, contextDigestOf, withPolicyHashScope } from './digest';
export { projectionOf, neutralizedColumns, effectiveView, purposeViolations } from './exposure';
export { buildProfile, fitTarget, fitScope, fitResources, scopeOf, inScope } from './target';
