/**
 * B2 · Mutantes del PEP (especificación §19): `skipObligation` (por cada tipo de obligación), `sortOriginal` y
 * `leakTrace`. La batería `violations` debe quedar vacía sin ganchos y detectar CADA mutante. Cada caso, además, señala
 * la prueba concreta que lo mata.
 */
import { describe, expect, it } from 'vitest';
import { OBLIGATION_KINDS, LEAK_PATTERNS, type ObligationKind } from '../src/simulations/data-governance/domain';
import type { EnforceHooks } from '../src/simulations/data-governance/domain/enforce';
import { leaksIn, obligationsOf, reqOf, run, violations } from './dg-b2-support';

describe('B2 · mutantes', () => {
  it('sin ganchos la batería no tiene violaciones (línea base)', () => {
    expect(violations()).toEqual([]);
  });

  const expected: Record<ObligationKind, string> = {
    'project-only': 'M24',
    mask: 'M05',
    pseudonymize: 'M24',
    generalize: 'generalize',
    'suppress-small-groups': 'M01',
    'row-filter': 'P-MKT',
    'no-export': 'M06',
    watermark: 'M20',
    'redact-metadata': 'M22',
  };

  it('hay un mutante por cada tipo de obligación del vocabulario', () => {
    expect(Object.keys(expected).sort()).toEqual([...OBLIGATION_KINDS].sort());
  });

  for (const kind of OBLIGATION_KINDS) {
    it(`skipObligation(${kind}) es detectado (${expected[kind]})`, () => {
      const found = violations({ skipObligation: kind });
      expect(found.length).toBeGreaterThan(0);
      expect(found.some((f) => f.startsWith(expected[kind]))).toBe(true);
    });
  }

  it('sortOriginal es detectado por la prueba metamórfica I19', () => {
    const found = violations({ sortOriginal: true });
    expect(found.some((f) => f.startsWith('I19'))).toBe(true);
  });

  it('leakTrace es detectado: el literal del filtro sale en la traza (I8)', () => {
    const found = violations({ leakTrace: true });
    expect(found.some((f) => f.startsWith('M16'))).toBe(true);
    const denied = run('M16', [], { hooks: { leakTrace: true }, outcome: 'DENY', reasons: [{ code: 'indirect-use', usage: 'filter', column: 'documento' }] });
    expect(denied.trace.join('\n')).toContain('900100006');
    expect(LEAK_PATTERNS.some((p) => p.test(denied.trace.join('\n')))).toBe(true);
  });

  it('con leakTrace sale también el literal en una consulta entregada (M19c: «Bogotá»)', () => {
    const out = run('M19c-A-v1', obligationsOf('P-ANA-AGG-SILVER'), { hooks: { leakTrace: true } });
    expect(out.trace.some((l) => l.includes('Bogotá'))).toBe(true);
    expect(run('M19c-A-v1', obligationsOf('P-ANA-AGG-SILVER')).trace.some((l) => l.includes('Bogotá'))).toBe(false);
  });

  it('un mutante nunca altera el resultado de una solicitud que no usa su obligación', () => {
    const hooks: EnforceHooks = { skipObligation: 'watermark' };
    expect(run('M05', obligationsOf('P-AUD'), { hooks }).result).toEqual(run('M05', obligationsOf('P-AUD')).result);
  });

  it('los mutantes que dejan pasar datos hacen fallar el barrido de fugas', () => {
    expect(leaksIn(run('M05', obligationsOf('P-AUD'), { hooks: { skipObligation: 'mask' } })).length).toBeGreaterThan(0);
    expect(leaksIn(run('M22', obligationsOf('P-CAT-REST'), { hooks: { skipObligation: 'redact-metadata' } })).length).toBeGreaterThan(0);
    expect(leaksIn(run('M24', obligationsOf('P-SCI'), { hooks: { skipObligation: 'project-only' } })).length).toBeGreaterThan(0);
    expect(reqOf('M05').id).toBe('M05');
  });
});
