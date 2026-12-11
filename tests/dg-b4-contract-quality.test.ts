/**
 * B4 · Contratos de datos (capítulo 11) y puerta de calidad (capítulo 12, M28, M12).
 */
import { describe, expect, it } from 'vitest';
import { ASSET_LIST, ASSETS, CONSUMERS, PURPOSES } from '../src/simulations/data-governance/domain';
import { CONTRACT_EXAMPLES, checkContract, type DataContract, type Delivery } from '../src/simulations/data-governance/domain/dataContract';
import { fitness, gateDecisionInput, setQuality } from '../src/simulations/data-governance/domain/qualityGate';
import { isDeepFrozen } from '../src/simulations/data-governance/domain/util/freeze';

const example = (v: string) => CONTRACT_EXAMPLES.find((e) => e.variant === v)!;

describe('contratos de datos', () => {
  it('hay 4 ejemplos, uno por variante, sobre activos y consumidores del escenario', () => {
    expect(CONTRACT_EXAMPLES.map((e) => e.variant)).toEqual(['cumplido', 'finalidad-violada', 'esquema-roto', 'sla-incumplido']);
    const consumers = new Set(CONSUMERS.map((c) => c.id));
    for (const e of CONTRACT_EXAMPLES) {
      expect(ASSET_LIST.some((a) => a.id === e.contract.producer), e.variant).toBe(true);
      expect(consumers.has(e.contract.consumer), e.variant).toBe(true);
      expect(e.delivery.producer).toBe(e.contract.producer);
      expect(e.delivery.consumer).toBe(e.contract.consumer);
    }
    expect(isDeepFrozen(CONTRACT_EXAMPLES)).toBe(true);
  });

  it('cada ejemplo produce exactamente las violaciones que declara', () => {
    for (const e of CONTRACT_EXAMPLES) expect([...new Set(checkContract(e.contract, e.delivery).map((v) => v.kind))], e.variant).toEqual(e.expected);
    expect(checkContract(example('cumplido').contract, example('cumplido').delivery)).toEqual([]);
  });

  it('esquema roto: falta `segmento` y `puntaje` cambia de tipo', () => {
    const { contract, delivery } = example('esquema-roto');
    expect(checkContract(contract, delivery)).toEqual([
      { kind: 'schema-broken', column: 'segmento', problem: 'missing', expected: 'string' },
      { kind: 'schema-broken', column: 'puntaje', problem: 'type-changed', expected: 'integer', actual: 'string' },
    ]);
  });

  it('finalidad violada: marketing-directo frente a analisis-comercial', () => {
    const { contract, delivery } = example('finalidad-violada');
    expect(checkContract(contract, delivery)).toEqual([{ kind: 'purpose-violated', purpose: 'marketing-directo', allowed: ['analisis-comercial'] }]);
  });

  it('SLA incumplido: 9 ticks de edad frente a 1', () => {
    const { contract, delivery } = example('sla-incumplido');
    expect(checkContract(contract, delivery)).toEqual([{ kind: 'sla-missed', ageTicks: 9, maxTicks: 1 }]);
  });

  it('el SLA se cumple en el límite y una edad negativa no incumple', () => {
    const { contract, delivery } = example('cumplido');
    const age = (n: number): Delivery => ({ ...delivery, deliveredAt: 20, sourceUpdatedAt: 20 - n });
    expect(checkContract(contract, age(contract.freshnessTicks))).toEqual([]);
    expect(checkContract(contract, age(contract.freshnessTicks + 1)).map((v) => v.kind)).toEqual(['sla-missed']);
    expect(checkContract(contract, age(-3))).toEqual([]);
  });

  it('clasificación excedida y columna no declarada', () => {
    const { contract, delivery } = example('cumplido');
    const leaky: Delivery = { ...delivery, columns: [...delivery.columns, { id: 'documento', type: 'string', classification: 'restringido' }, { id: 'nombre', type: 'string', classification: 'confidencial' }] };
    const out = checkContract(contract, leaky);
    expect(out.map((v) => v.kind)).toEqual(['schema-broken', 'schema-broken', 'classification-exceeded', 'classification-exceeded']);
    expect(out[2]).toEqual({ kind: 'classification-exceeded', column: 'documento', classification: 'restringido', max: 'interno' });
    const strict: DataContract = { ...contract, maxClassification: 'restringido' };
    expect(checkContract(strict, leaky).map((v) => v.kind)).toEqual(['schema-broken', 'schema-broken']);
  });

  it('varias violaciones a la vez salen en el orden esquema, clasificación, finalidad, SLA', () => {
    const { contract, delivery } = example('cumplido');
    const bad: Delivery = { ...delivery, columns: [{ id: 'ciudad', type: 'integer', classification: 'confidencial' }], purpose: 'marketing-directo', sourceUpdatedAt: 0 };
    const kinds = checkContract(contract, bad).map((v) => v.kind);
    expect(kinds).toEqual(['schema-broken', 'schema-broken', 'schema-broken', 'schema-broken', 'classification-exceeded', 'purpose-violated', 'sla-missed']);
  });

  it('es determinista y no muta sus entradas', () => {
    const { contract, delivery } = example('esquema-roto');
    expect(checkContract(contract, delivery)).toEqual(checkContract(contract, delivery));
    expect(isDeepFrozen(checkContract(contract, delivery))).toBe(true);
  });
});

describe('puerta de calidad', () => {
  const silverVentas = () => ASSET_LIST.find((a) => a.id === ASSETS.silverVentas)!;

  it('setQuality cambia solo el activo indicado y no muta la entrada', () => {
    const out = setQuality(ASSET_LIST, ASSETS.silverVentas, 'rechazada');
    expect(out.find((a) => a.id === ASSETS.silverVentas)!.quality).toBe('rechazada');
    expect(out.filter((a) => a.quality === 'rechazada')).toHaveLength(1);
    expect(silverVentas().quality).toBe('aprobada');
    expect(isDeepFrozen(out)).toBe(true);
    expect(setQuality(out, ASSETS.silverVentas, 'aprobada').every((a) => a.quality === 'aprobada')).toBe(true);
    expect(setQuality(ASSET_LIST, 'no.existe', 'rechazada')).toEqual(ASSET_LIST);
  });

  it('M28: la condición source-quality falla con `rechazada` y pasa con `aprobada`', () => {
    const rejected = setQuality(ASSET_LIST, ASSETS.silverVentas, 'rechazada').find((a) => a.id === ASSETS.silverVentas)!;
    const bad = gateDecisionInput(rejected);
    expect(bad).toMatchObject({ assetId: 'silver.ventas', ruleId: 'P-PUBLISH-GOLD', required: 'aprobada', quality: 'rechazada', conditionHolds: false, reasonIfFails: 'condition-false' });
    expect(bad.explanation).toContain('condición es falsa');
    const good = gateDecisionInput(silverVentas());
    expect(good.conditionHolds).toBe(true);
    expect(good.explanation).toContain('se cumple');
    expect(isDeepFrozen(good)).toBe(true);
  });

  it('calidad técnica frente a adecuación: el mismo activo sirve al tablero y no para decidir sobre un titular', () => {
    const gold = ASSET_LIST.find((a) => a.id === ASSETS.goldVentasCiudad)!;
    expect(gold.quality).toBe('aprobada');
    expect(fitness(gold, 'analisis-comercial').fit).toBe(true);
    const marketing = fitness(gold, 'marketing-directo');
    expect(marketing.technicalQuality).toBe('aprobada');
    expect(marketing.fit).toBe(false);
    expect(marketing.criteria.filter((c) => !c.ok).map((c) => c.id)).toEqual(['granularidad-titular', 'consentimiento-disponible']);
    expect(fitness(gold, 'atencion-titular').fit).toBe(false);
  });

  it('un activo con la clave del titular y el consentimiento es apto para marketing; sin calidad no es apto para nada', () => {
    const clientes = ASSET_LIST.find((a) => a.id === ASSETS.silverClientes)!;
    expect(fitness(clientes, 'marketing-directo').fit).toBe(true);
    const rejected = setQuality(ASSET_LIST, ASSETS.silverClientes, 'rechazada').find((a) => a.id === ASSETS.silverClientes)!;
    for (const p of PURPOSES) expect(fitness(rejected, p).fit, p).toBe(false);
    expect(fitness(silverVentas(), 'marketing-directo').criteria.find((c) => c.id === 'consentimiento-disponible')!.ok).toBe(false);
  });
});
