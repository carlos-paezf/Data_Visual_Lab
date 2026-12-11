/**
 * B3 · Prueba de deriva (A.6, I10): el vocabulario que el oráculo redeclara como literales coincide con `contract.ts`.
 * Este es el ÚNICO lugar de las pruebas de B3 que importa VALORES de `contract.ts`.
 */
import { describe, expect, it } from 'vitest';
import * as contract from '../src/simulations/data-governance/domain/contract';
import { CONTACT_COLUMNS, PSEUDONYM_KEY } from '../src/simulations/data-governance/domain/data/scenario';
import { DIFF_HISTORY, DIFF_WINDOW } from '../src/simulations/data-governance/domain/limits';
import { ORACLE_VOCAB } from '../src/simulations/data-governance/domain/reference';

describe('deriva del vocabulario del oráculo respecto de contract.ts', () => {
  const pairs: readonly (readonly [keyof typeof ORACLE_VOCAB, readonly string[]])[] = [
    ['CLASSIFICATIONS', contract.CLASSIFICATIONS],
    ['TAGS', contract.TAGS],
    ['ROLES', contract.ROLES],
    ['ATTRIBUTES', contract.ATTRIBUTES],
    ['PURPOSES', contract.PURPOSES],
    ['OPERATIONS', contract.OPERATIONS],
    ['USAGES', contract.USAGES],
    ['LAYERS', contract.LAYERS],
    ['QUALITY_STATES', contract.QUALITY_STATES],
    ['EFFECTS', contract.EFFECTS],
    ['BUILTIN_DENIALS', contract.BUILTIN_DENIALS],
    ['OBLIGATION_KINDS', contract.OBLIGATION_KINDS],
    ['MASK_METHODS', contract.MASK_METHODS],
    ['PSEUDONYM_MODES', contract.PSEUDONYM_MODES],
    ['OUTCOMES', contract.OUTCOMES],
    ['RULE_STATUSES', contract.RULE_STATUSES],
    ['GRANT_STATES', contract.GRANT_STATES],
    ['LIFECYCLE_STATES', contract.LIFECYCLE_STATES],
    ['REASON_CODES', contract.REASON_CODES],
    ['AUDIT_KINDS', contract.AUDIT_KINDS],
    ['INCIDENT_IDS', contract.INCIDENT_IDS],
  ];

  for (const [name, expected] of pairs) {
    it(`${name} coincide (mismos elementos y mismo orden)`, () => {
      expect([...(ORACLE_VOCAB[name] as readonly string[])]).toEqual([...expected]);
    });
  }

  it('cada lista exportada por el contrato tiene su par en el oráculo (no se queda ningún vocabulario sin comparar)', () => {
    const exported = Object.entries(contract)
      .filter(([, v]) => Array.isArray(v))
      .map(([k]) => k)
      .sort();
    expect(exported).toEqual(pairs.map(([k]) => k as string).sort());
  });

  it('el orden de clasificaciones es el de la retícula: el rango del contrato coincide con la posición en el oráculo', () => {
    for (const c of contract.CLASSIFICATIONS) expect(ORACLE_VOCAB.CLASSIFICATIONS.indexOf(c)).toBe(contract.classificationRank(c));
  });

  it('constantes de datos y límites redeclaradas (columnas de contacto, clave del seudónimo, ventana e historial)', () => {
    expect([...ORACLE_VOCAB.CONTACT_COLUMNS]).toEqual([...CONTACT_COLUMNS]);
    expect(ORACLE_VOCAB.PSEUDONYM_KEY).toBe(PSEUDONYM_KEY);
    expect(ORACLE_VOCAB.DIFF_WINDOW).toBe(DIFF_WINDOW);
    expect(ORACLE_VOCAB.DIFF_HISTORY).toBe(DIFF_HISTORY);
  });

  it('la escala de fuerza y el orden de etapas son del oráculo y siguen el texto de §5.3', () => {
    // §5.3: eliminada > mask(total) > seudónimo con clave > seudónimo sin clave > máscara parcial > generalize > en claro
    expect([...ORACLE_VOCAB.STRENGTH_ASC].reverse()).toEqual(['eliminated', 'mask-total', 'pseudo-key', 'pseudo-nokey', 'mask-partial', 'generalize', 'clear']);
    // §5.3: row-filter, project-only, generalize, mask y pseudonymize, agregación, suppress-small-groups, watermark
    expect(ORACLE_VOCAB.STAGE_ORDER.slice(0, 6)).toEqual(['row-filter', 'project-only', 'generalize', 'mask', 'pseudonymize', 'suppress-small-groups']);
    // y el contrato no las exporta (§6): el oráculo no puede estar compartiéndolas
    expect(Object.keys(contract).some((k) => /STRENGTH|STAGE/i.test(k))).toBe(false);
  });
});
