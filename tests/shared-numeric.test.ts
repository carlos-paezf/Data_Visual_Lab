import { describe, expect, it } from 'vitest';
import { checkBoundedInt, checkedAdd, checkedSum, isBoundedInt, isNegativeZero, isSafeInt } from '../src/shared/numeric';

const MAX = Number.MAX_SAFE_INTEGER;

describe('shared/numeric: predicados', () => {
  it('isSafeInt rechaza NaN, ±Infinity, fracciones, cadenas y enteros no seguros', () => {
    for (const v of [NaN, Infinity, -Infinity, 1.5, 2 ** 53, MAX + 2, '1', null, undefined, 1n, {}]) expect(isSafeInt(v)).toBe(false);
    for (const v of [0, -0, 1, -1, MAX, -MAX]) expect(isSafeInt(v)).toBe(true);
  });
  it('isBoundedInt respeta los extremos y rechaza -0', () => {
    expect(isBoundedInt(1e11, 0, 1e11)).toBe(true);
    expect(isBoundedInt(1e11 + 1, 0, 1e11)).toBe(false);
    expect(isBoundedInt(-1, 0, 1e11)).toBe(false);
    expect(isBoundedInt(-0, 0, 1e11)).toBe(false);
    expect(isNegativeZero(-0)).toBe(true);
    expect(isNegativeZero(0)).toBe(false);
  });
  it('checkBoundedInt da un motivo para cada rechazo', () => {
    const reason = (v: unknown) => {
      const r = checkBoundedInt(v, 0, 10);
      return r.ok ? null : r.reason;
    };
    expect(reason(NaN)).toMatch(/NaN/);
    expect(reason(Infinity)).toMatch(/Infinity/);
    expect(reason(1.5)).toMatch(/entero/);
    expect(reason(2 ** 53)).toMatch(/seguro/);
    expect(reason('5')).toMatch(/cadena/);
    expect(reason(-0)).toMatch(/-0/);
    expect(reason(11)).toMatch(/fuera de/);
    expect(checkBoundedInt(10, 0, 10)).toEqual({ ok: true, value: 10 });
  });
});

describe('shared/numeric: suma comprobada', () => {
  it('suma exacta dentro del rango', () => {
    expect(checkedAdd(1, 2)).toEqual({ ok: true, value: 3 });
    expect(checkedSum([])).toEqual({ ok: true, value: 0 });
    expect(checkedSum([MAX, -MAX])).toEqual({ ok: true, value: 0 });
  });
  it('desbordamiento: devuelve motivo, nunca 0 ni un valor aproximado', () => {
    const r = checkedSum([MAX, 1]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/supera/);
    expect(checkedSum(Array(1000).fill(1e13)).ok).toBe(false);
    expect(checkedAdd(MAX, 1).ok).toBe(false);
    expect(checkedAdd(-MAX, -1).ok).toBe(false);
  });
  it('un sumando no seguro invalida la suma', () => {
    for (const bad of [NaN, Infinity, 1.5, 2 ** 53]) expect(checkedSum([1, bad, 2]).ok).toBe(false);
  });
  it('no normaliza a -0', () => {
    const r = checkedAdd(-0, -0);
    expect(r.ok && Object.is(r.value, 0)).toBe(true);
  });
});

import { checkedMul } from '../src/shared/numeric';

describe('checkedMul', () => {
  it('multiplica enteros seguros y rechaza desbordamientos y no enteros', () => {
    expect(checkedMul(1000, 1e11)).toEqual({ ok: true, value: 1e14 });
    expect(checkedMul(-0, 5)).toEqual({ ok: true, value: 0 });
    expect(checkedMul(2 ** 30, 2 ** 30).ok).toBe(false);
    expect(checkedMul(1.5, 2).ok).toBe(false);
    expect(checkedMul(Number.NaN, 2).ok).toBe(false);
  });
});
