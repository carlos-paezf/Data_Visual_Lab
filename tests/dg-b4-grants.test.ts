/**
 * B4 · Autorizaciones (§5.5, I4, I12): registro, revocación, historial de estados, M09–M11 y la propiedad temporal I4.
 */
import { describe, expect, it } from 'vitest';
import { EX01, G1, PEPS, SUBJECTS, type ApproveRequest, type Decision, type Grant, type Outcome } from '../src/simulations/data-governance/domain';
import { grantStateAt, grantTimeline, isRevokeFailure, registerApproval, revoke } from '../src/simulations/data-governance/domain/grants';
import { isDeepFrozen } from '../src/simulations/data-governance/domain/util/freeze';
import { createRng } from '../src/shared/random/rng';

const decision = (requestId: string, outcome: Outcome): Decision => ({
  requestId,
  t: 2,
  policyVersion: 'v1',
  policyHash: 'h',
  outcome,
  phase: 'decide',
  reasons: [],
  considered: [],
  obligations: [],
  contextDigest: 'd',
});

const approveG1: ApproveRequest = { id: 'M09', t: 2, seq: 0, subject: SUBJECTS.owner, purpose: null, pep: PEPS.app, operation: 'grant-approve', target: { kind: 'grant', draft: G1 } };
const approveEx: ApproveRequest = { id: 'M13-ap', t: 9, seq: 0, subject: SUBJECTS.owner, purpose: null, pep: PEPS.app, operation: 'grant-approve', target: { kind: 'exception', draft: EX01 } };

const g1 = (): Grant => registerApproval(decision('M09', 'PERMIT'), approveG1, 'v1')!.grants!;

describe('registerApproval', () => {
  it('no registra una solicitud denegada (I12: la decisión ya verificó al aprobador)', () => {
    expect(registerApproval(decision('M08', 'DENY'), approveG1, 'v1')).toBeNull();
  });

  it('registra una autorización con aprobador, tick y borrador intactos', () => {
    const r = registerApproval(decision('M09', 'PERMIT'), approveG1, 'v1');
    expect(r?.exception).toBeUndefined();
    expect(r?.grants).toEqual({ ...G1, approvedBy: SUBJECTS.owner, approvedAt: 2 });
    expect(r?.grants?.revokedAt).toBeUndefined();
    expect('revokedAt' in (r?.grants ?? {})).toBe(false);
    expect(isDeepFrozen(r)).toBe(true);
  });

  it('registra una excepción con la versión bajo la que se creó', () => {
    const r = registerApproval(decision('M13-ap', 'PERMIT+O'), approveEx, 'v1');
    expect(r?.grants).toBeUndefined();
    expect(r?.exception).toEqual({ ...EX01, approvedBy: SUBJECTS.owner, approvedAt: 9, createdUnder: 'v1' });
    expect(registerApproval(decision('M13-ap', 'PERMIT'), approveEx, 'v2')?.exception?.createdUnder).toBe('v2');
  });
});

describe('revoke', () => {
  it('revoca una autorización y no muta la entrada', () => {
    const grants = [g1()];
    const out = revoke(grants, 'G1', 5, SUBJECTS.owner);
    expect(isRevokeFailure(out)).toBe(false);
    expect((out as readonly Grant[])[0].revokedAt).toBe(5);
    expect(grants[0].revokedAt).toBeUndefined();
    expect(isDeepFrozen(out)).toBe(true);
  });

  it('revocar dos veces conserva la primera', () => {
    const once = revoke([g1()], 'G1', 5, SUBJECTS.owner) as readonly Grant[];
    const twice = revoke(once, 'G1', 7, SUBJECTS.owner) as readonly Grant[];
    expect(twice[0].revokedAt).toBe(5);
    const earlier = revoke(once, 'G1', 3, SUBJECTS.owner) as readonly Grant[];
    expect(earlier[0].revokedAt).toBe(5);
  });

  it('una revocación en o después de `hasta` no cambia nada (r < hasta)', () => {
    for (const t of [9, 10, 100]) {
      const out = revoke([g1()], 'G1', t, SUBJECTS.owner) as readonly Grant[];
      expect(out).toEqual([g1()]);
      expect(out[0].revokedAt).toBeUndefined();
    }
  });

  it('un id desconocido es un fallo con motivo y no lanza', () => {
    const out = revoke([g1()], 'G9', 5, SUBJECTS.owner);
    expect(isRevokeFailure(out)).toBe(true);
    if (isRevokeFailure(out)) {
      expect(out.ok).toBe(false);
      expect(out.reason).toContain('G9');
    }
  });

  it('una revocación anterior a la aprobación es un fallo con motivo', () => {
    const out = revoke([g1()], 'G1', 1, SUBJECTS.owner);
    expect(isRevokeFailure(out)).toBe(true);
    expect(isRevokeFailure(revoke([g1()], 'G1', Number.NaN, SUBJECTS.owner))).toBe(true);
  });

  it('solo cambia la autorización indicada', () => {
    const other: Grant = { ...g1(), id: 'G2' };
    const out = revoke([g1(), other], 'G2', 4, SUBJECTS.owner) as readonly Grant[];
    expect(out.map((g) => g.revokedAt)).toEqual([undefined, 4]);
  });
});

describe('grantTimeline (§5.5)', () => {
  const states = (g: Grant, ticks: number[]) => grantTimeline(g, ticks).map((s) => s.state);

  it('orden de evaluación: revocada, vencida, todavía no vigente, activa', () => {
    expect(states(g1(), [0, 1, 2, 3, 8, 9, 10])).toEqual(['not-yet-valid', 'not-yet-valid', 'active', 'active', 'active', 'expired', 'expired']);
  });

  it('M09: lectura en t=3 con G1 activa', () => {
    expect(grantStateAt(g1(), 3)).toBe('active');
  });

  it('M10: en t=9 la autorización está vencida (intervalo semiabierto)', () => {
    expect(grantStateAt(g1(), 8)).toBe('active');
    expect(grantStateAt(g1(), 9)).toBe('expired');
  });

  it('M11: revocada en t=5, activa en t=4 y revocada desde t=5 (también después de `hasta`)', () => {
    const rev = (revoke([g1()], 'G1', 5, SUBJECTS.owner) as readonly Grant[])[0];
    expect(states(rev, [4, 5, 6, 8, 9, 20])).toEqual(['active', 'revoked', 'revoked', 'revoked', 'revoked', 'revoked']);
  });

  it('una revocación en t ≥ hasta no entra en el historial: sigue vencida', () => {
    const noop = (revoke([g1()], 'G1', 12, SUBJECTS.owner) as readonly Grant[])[0];
    expect(states(noop, [9, 12, 13])).toEqual(['expired', 'expired', 'expired']);
    // Aun si el dato trajera r ≥ hasta, la regla `r < hasta` la ignora.
    const raw: Grant = { ...g1(), revokedAt: 9 };
    expect(grantStateAt(raw, 9)).toBe('expired');
  });

  it('una revocación anterior a `desde` gana a «todavía no vigente»', () => {
    const future: Grant = { ...g1(), validity: { from: 6, to: 9 }, approvedAt: 2, revokedAt: 4 };
    expect(states(future, [3, 4, 5, 6])).toEqual(['not-yet-valid', 'revoked', 'revoked', 'revoked']);
  });

  it('conserva el orden y los ticks pedidos y entrega una estructura congelada', () => {
    const tl = grantTimeline(g1(), [9, 3, 3]);
    expect(tl.map((s) => s.t)).toEqual([9, 3, 3]);
    expect(tl.every((s) => s.grantId === 'G1')).toBe(true);
    expect(isDeepFrozen(tl)).toBe(true);
  });
});

describe('I4 · propiedad temporal sobre grantTimeline', () => {
  it('para todo t ≥ r (revocada) o t ≥ hasta (vencida), la autorización no está activa ni pendiente', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rng = createRng(seed);
      const approvedAt = rng.int(0, 10);
      const from = approvedAt + rng.int(0, 5);
      const to = from + rng.int(1, 15);
      let grants: readonly Grant[] = [{ ...G1, id: 'GX', validity: { from, to }, approvedBy: SUBJECTS.owner, approvedAt }];
      const r = rng.random() < 0.6 ? rng.int(approvedAt, to + 8) : undefined;
      if (r !== undefined) grants = revoke(grants, 'GX', r, SUBJECTS.owner) as readonly Grant[];
      const g = grants[0];
      const ticks = Array.from({ length: 50 }, (_, i) => i - 5);
      for (const s of grantTimeline(g, ticks)) {
        const revoked = g.revokedAt !== undefined && g.revokedAt <= s.t && g.revokedAt < to;
        if (revoked) expect(s.state, `seed ${seed} t=${s.t}`).toBe('revoked');
        else if (s.t >= to) expect(s.state, `seed ${seed} t=${s.t}`).toBe('expired');
        if (revoked || s.t >= to) expect(['active', 'not-yet-valid']).not.toContain(s.state);
        if (!revoked && s.t < to && s.t >= from) expect(s.state).toBe('active');
      }
    }
  });
});
