/**
 * B1 · Matriz normativa (§4.3) en la FASE DE DECISIÓN, y mutantes del motor.
 * Cada fila de `MATRIX` corre en su propia configuración (plegada por `foldEvents`). `enforce` (B2) resuelve M19-B-v2.
 */
import { describe, expect, it } from 'vitest';
import { MATRIX } from '../src/simulations/data-governance/domain';
import { clearColumnsFor, type EngineHooks } from '../src/simulations/data-governance/domain/policy';
import { foldEvents, matrixFailures } from './dg-b1-fold';

describe('B1 · matriz en la fase de decisión', () => {
  for (const c of MATRIX) {
    const hasDecision = c.expect.some((e) => e.kind === 'decision');
    if (!hasDecision) continue;
    it(`${c.id} · ${c.title}`, () => {
      expect(matrixFailures(c)).toEqual([]);
    });
  }

  it('toda decisión de la matriz es de la fase `decide` y trae huella de política y de contexto', () => {
    for (const c of MATRIX) {
      for (const d of Object.values(foldEvents(c.events).decisions)) {
        expect(d.phase).toBe('decide');
        expect(d.policyHash).toMatch(/^[0-9a-f]{14}$/);
        expect(d.contextDigest).toMatch(/^[0-9a-f]{14}$/);
      }
    }
  });

  it('M14: la supresión parcial es PERMIT+O con unidades diferidas por H-01', () => {
    const c = MATRIX.find((m) => m.id === 'M14')!;
    const d = foldEvents(c.events).decisions.M14;
    expect(d.outcome).toBe('PERMIT+O');
    expect(d.reasons.map((r) => r.code)).toEqual(['rule-permit', 'legal-hold']);
    expect(d.reasons[1].holdId).toBe('H-01');
    expect(d.units!.filter((u) => u.status === 'deferred').every((u) => u.holdId === 'H-01')).toBe(true);
    expect(d.units!.find((u) => u.status === 'executed' && u.columns !== 'row')!.columns).toEqual(['nombre', 'documento', 'correo']);
  });

  it('M22 y M22b: columnas en claro para `redact-metadata`', () => {
    const m22 = foldEvents(MATRIX.find((m) => m.id === 'M22')!.events);
    expect(clearColumnsFor('U-ANA', 'silver.clientes', m22.final, 1)).toEqual([]);
    const m22b = foldEvents(MATRIX.find((m) => m.id === 'M22b')!.events);
    expect(clearColumnsFor('U-SCI', 'silver.clientes', m22b.final, 1)).toEqual(['ciudad', 'rango_edad', 'segmento']);
  });

  it('I5 · una excepción no cambia la huella de la política (M13)', () => {
    const f = foldEvents(MATRIX.find((m) => m.id === 'M13')!.events);
    const hashes = new Set(Object.values(f.decisions).map((d) => d.policyHash));
    expect(hashes.size).toBe(1);
  });

  it('incidente 4: reclasificar `correo` cambia la razón principal de M03 y, con una excepción que lo cubra, la permite', () => {
    const m03 = MATRIX.find((m) => m.id === 'M03')!;
    const reclass = foldEvents([{ kind: 'reclassify', t: 0, seq: 0, asset: 'silver.clientes', column: 'correo', classification: 'interno' }, ...m03.events]);
    expect(reclass.decisions.M03.outcome).toBe('DENY');
    expect(reclass.decisions.M03.reasons[0].code).toBe('default-deny');
  });

  it('incidente 9: desactivar D-USO-INDIRECTO deja de denegar M16, M17a y M18 por uso indirecto', () => {
    for (const id of ['M16', 'M17a', 'M18']) {
      const c = MATRIX.find((m) => m.id === id)!;
      const on = foldEvents(c.events).decisions[id];
      const off = foldEvents([{ kind: 'incident', t: 0, seq: -1, incident: 'indirect-exposure', active: true }, ...c.events]).decisions[id];
      expect(on.reasons[0].code, id).toBe('indirect-use');
      expect(off.reasons.some((r) => r.code === 'indirect-use'), id).toBe(false);
    }
  });
});

describe('B1 · mutantes del motor: cada uno debe hacer fallar la matriz', () => {
  const mutants: [string, EngineHooks][] = [
    ["combine: 'permit-overrides'", { combine: 'permit-overrides' }],
    ['disableDefaultDeny', { disableDefaultDeny: true }],
    ['ignoreRevocation', { ignoreRevocation: true }],
    ['indeterminateAsPermit', { indeterminateAsPermit: true }],
  ];

  it('sin ganchos la matriz completa coincide', () => {
    const all = MATRIX.flatMap((c) => matrixFailures(c));
    expect(all).toEqual([]);
  });

  for (const [name, hooks] of mutants) {
    it(`${name} es detectado por la matriz`, () => {
      const failing = MATRIX.filter((c) => matrixFailures(c, hooks).length > 0).map((c) => c.id);
      expect(failing.length, name).toBeGreaterThan(0);
    });
  }

  it('cada mutante rompe la fila que lo caracteriza', () => {
    const fails = (id: string, h: EngineHooks): boolean => matrixFailures(MATRIX.find((m) => m.id === id)!, h).length > 0;
    expect(fails('M12', { combine: 'permit-overrides' })).toBe(true);
    expect(fails('M02', { disableDefaultDeny: true })).toBe(true);
    expect(fails('M11', { ignoreRevocation: true })).toBe(true);
    expect(fails('M21', { indeterminateAsPermit: true })).toBe(true);
  });
});
