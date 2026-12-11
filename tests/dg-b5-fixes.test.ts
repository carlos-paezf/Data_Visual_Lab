/**
 * B5 · Correcciones mínimas en B1-B4 (cada una con su prueba): primero la prueba que falla, después el arreglo.
 */
import { describe, expect, it } from 'vitest';
import { G1 } from '../src/simulations/data-governance/domain';
import { revoke, isRevokeFailure } from '../src/simulations/data-governance/domain/grants';
import type { Grant } from '../src/simulations/data-governance/domain';

describe('B4 · revoke guarda quién revoca (Grant.revokedBy)', () => {
  const grant: Grant = { ...G1, approvedBy: 'U-OWN', approvedAt: 2 };
  it('la revocación registra revokedAt y revokedBy', () => {
    const r = revoke([grant], 'G1', 5, 'U-OWN');
    expect(isRevokeFailure(r)).toBe(false);
    if (isRevokeFailure(r)) return;
    expect(r[0].revokedAt).toBe(5);
    expect(r[0].revokedBy).toBe('U-OWN');
  });
  it('revocar dos veces conserva la primera revocación y su autor', () => {
    const once = revoke([grant], 'G1', 5, 'U-OWN');
    if (isRevokeFailure(once)) throw new Error('no debía fallar');
    const twice = revoke(once, 'G1', 6, 'U-STW');
    if (isRevokeFailure(twice)) throw new Error('no debía fallar');
    expect([twice[0].revokedAt, twice[0].revokedBy]).toEqual([5, 'U-OWN']);
  });
});
