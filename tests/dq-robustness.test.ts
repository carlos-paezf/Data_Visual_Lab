import { describe, expect, it } from 'vitest';
import { baseDataset } from '../src/simulations/data-quality/domain/dataset';
import { evaluate } from '../src/simulations/data-quality/domain/evaluate';
import { indicators } from '../src/simulations/data-quality/domain/metrics';
import { qualityIndex } from '../src/simulations/data-quality/domain/qindex';
import { BASE_RULE_IDS, rulesById, validateRule } from '../src/simulations/data-quality/domain/rules';
import type { RuleDef } from '../src/simulations/data-quality/domain/types';

// D-6 (verificación independiente del gate F5): la API de dominio no lanza con reglas mal formadas.
describe('D-6 · reglas mal formadas no lanzan en la API de dominio', () => {
  const ds = baseDataset();
  const base = rulesById(BASE_RULE_IDS)[0];

  it('validateRule informa defectos en lugar de lanzar', () => {
    for (const bad of [null, undefined, 5, 'x']) {
      expect(() => validateRule(bad as unknown as RuleDef, ds)).not.toThrow();
      expect(validateRule(bad as unknown as RuleDef, ds).length).toBeGreaterThan(0);
    }
    const hostile = [
      { ...base, table: 'toString' },
      { ...base, table: '__proto__' },
      { ...base, check: { op: 'exists', column: 'customer_id', ref: { table: 'toString', column: 'x' } } },
      { ...base, check: { op: 'consistentWith', column: 'city', key: 'customer_id', ref: { table: 'constructor', key: 'k', column: 'c' } } },
      { ...base, check: { op: 'exists', column: 'customer_id', ref: 5 } },
      { ...base, check: { op: 'matchesReference', column: 'amount', key: 'record_id', ref: {}, tolerance: 0 } },
    ] as unknown as RuleDef[];
    for (const r of hostile) {
      expect(() => validateRule(r, ds), JSON.stringify(r)).not.toThrow();
      expect(validateRule(r, ds).length, JSON.stringify(r)).toBeGreaterThan(0);
    }
  });

  it('indicators y qualityIndex toleran una regla sin check dentro de la evaluación', () => {
    const ev = evaluate(ds, [base, { ...base, id: 'XXX-01', check: undefined } as unknown as RuleDef]);
    expect(() => indicators(ev)).not.toThrow();
    expect(() => qualityIndex(ev)).not.toThrow();
  });
});
