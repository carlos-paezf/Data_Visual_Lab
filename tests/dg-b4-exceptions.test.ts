/**
 * B4 · Excepciones (§5.5, M13, M15, I5): ciclo de vida, «por revisar» y que ninguna operación toque la política.
 */
import { describe, expect, it } from 'vitest';
import { EX01, EX_GOLD, PEPS, POLICIES, POLICY_V1, POLICY_V2, SUBJECTS, type ApproveRequest, type Decision, type PolicyException, type PolicySet } from '../src/simulations/data-governance/domain';
import { changedRuleIds, exceptionStateAt, exceptionTimeline, exceptionsToReview, exceptionsToReviewDetail, policyVersionAt } from '../src/simulations/data-governance/domain/exceptions';
import { registerApproval } from '../src/simulations/data-governance/domain/grants';
import { canonicalStringify } from '../src/simulations/data-governance/domain/util/canonical';
import { isDeepFrozen } from '../src/simulations/data-governance/domain/util/freeze';

const decision: Decision = { requestId: 'M13-ap', t: 9, policyVersion: 'v1', policyHash: 'h', outcome: 'PERMIT', phase: 'decide', reasons: [], considered: [], obligations: [], contextDigest: 'd' };
const approve: ApproveRequest = { id: 'M13-ap', t: 9, seq: 0, subject: SUBJECTS.owner, purpose: null, pep: PEPS.app, operation: 'grant-approve', target: { kind: 'exception', draft: EX01 } };
const ex01 = (): PolicyException => registerApproval(decision, approve, 'v1')!.exception!;

describe('exceptionTimeline (M13)', () => {
  it('EX-01 en [10, 15): pendiente, activa en t=12 y vencida en t=15', () => {
    const tl = exceptionTimeline(ex01(), [9, 10, 12, 14, 15, 16]);
    expect(tl.map((s) => s.state)).toEqual(['not-yet-valid', 'active', 'active', 'active', 'expired', 'expired']);
    expect(exceptionStateAt(ex01(), 12)).toBe('active');
    expect(isDeepFrozen(tl)).toBe(true);
  });

  it('con las políticas, marca «por revisar» desde que rige una versión distinta de la de creación', () => {
    const tl = exceptionTimeline(ex01(), [12, 24, 25, 26], POLICIES);
    expect(tl.map((s) => s.policyVersion)).toEqual(['v1', 'v1', 'v2', 'v2']);
    expect(tl.map((s) => s.toReview)).toEqual([false, false, true, true]);
  });

  it('sin políticas no hay versión ni revisión', () => {
    const tl = exceptionTimeline(ex01(), [12]);
    expect(tl[0].policyVersion).toBeNull();
    expect(tl[0].toReview).toBe(false);
  });

  it('policyVersionAt: la última con validFrom ≤ t', () => {
    expect(policyVersionAt(POLICIES, -1)).toBeNull();
    expect(policyVersionAt(POLICIES, 0)).toBe('v1');
    expect(policyVersionAt(POLICIES, 24)).toBe('v1');
    expect(policyVersionAt(POLICIES, 25)).toBe('v2');
  });
});

describe('I5 · una excepción no modifica la política', () => {
  it('registrar y vencer una excepción deja idéntica la política (canonicalStringify)', () => {
    const before = [canonicalStringify(POLICY_V1), canonicalStringify(POLICY_V2)];
    const ex = ex01(); // «registrar»
    exceptionTimeline(ex, [9, 10, 12, 15, 30], POLICIES); // «durante» y «después» (vencida)
    exceptionsToReview([ex], POLICY_V1, POLICY_V2);
    registerApproval(decision, { ...approve, target: { kind: 'exception', draft: EX_GOLD } }, 'v1');
    expect([canonicalStringify(POLICY_V1), canonicalStringify(POLICY_V2)]).toEqual(before);
    expect(POLICY_V1.rules.some((r) => r.id === 'EX-01')).toBe(false);
  });
});

describe('exceptionsToReview (M15, §5.5)', () => {
  it('v1 → v2 cambia P-ANA-AGG, P-ANA-AGG-SILVER y P-MKT, y nada más', () => {
    expect(changedRuleIds(POLICY_V1, POLICY_V2)).toEqual(['P-ANA-AGG', 'P-ANA-AGG-SILVER', 'P-MKT']);
  });

  it('EX-01 (sin `overrides`) no se señala: solo suple la ausencia de permiso', () => {
    expect(exceptionsToReview([ex01()], POLICY_V1, POLICY_V2)).toEqual([]);
  });

  const withOverrides = (id: string, overrides: string[], createdUnder: 'v1' | 'v2' = 'v1'): PolicyException => ({ ...ex01(), id, overrides, createdUnder });

  it('señala la excepción creada con `from` que cancela una regla que cambió', () => {
    const changed: PolicySet = { ...POLICY_V2, rules: POLICY_V2.rules.map((r) => (r.id === 'D-FINALIDAD' ? { ...r, description: 'Texto distinto.' } : r)) };
    const a = withOverrides('EX-A', ['D-FINALIDAD']);
    const b = withOverrides('EX-B', ['D-FINALIDAD'], 'v2'); // creada con otra versión
    const c = withOverrides('EX-C', ['P-OWNER-APPROVE']); // cancela una regla que no cambia
    const d = withOverrides('EX-D', ['D-FINALIDAD', 'P-MKT']);
    expect(exceptionsToReview([a, b, c, d], POLICY_V1, changed)).toEqual(['EX-A', 'EX-D']);
    expect(exceptionsToReviewDetail([a, d], POLICY_V1, changed)).toEqual([
      { exceptionId: 'EX-A', changedRules: ['D-FINALIDAD'] },
      { exceptionId: 'EX-D', changedRules: ['D-FINALIDAD', 'P-MKT'] },
    ]);
  });

  it('una regla que v2 cambia entre v1 y v2 señala a quien la cancela', () => {
    expect(exceptionsToReview([withOverrides('EX-M', ['P-MKT'])], POLICY_V1, POLICY_V2)).toEqual(['EX-M']);
  });

  it('una regla eliminada o añadida cuenta como cambio', () => {
    const removed: PolicySet = { ...POLICY_V2, rules: POLICY_V2.rules.filter((r) => r.id !== 'D-FINALIDAD') };
    expect(exceptionsToReview([withOverrides('EX-R', ['D-FINALIDAD'])], POLICY_V1, removed)).toEqual(['EX-R']);
  });

  it('políticas idénticas no señalan nada y el resultado está congelado', () => {
    const out = exceptionsToReview([withOverrides('EX-Z', ['D-FINALIDAD'])], POLICY_V1, POLICY_V1);
    expect(out).toEqual([]);
    expect(isDeepFrozen(out)).toBe(true);
  });
});
