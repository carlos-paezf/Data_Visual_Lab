/** A.15 · Correcciones del motor: razones de un DENY con sus permisos, y alcance de D-USO-INDIRECTO solo con condición verdadera. */
import { describe, expect, it } from 'vitest';
import { MATRIX } from '../src/simulations/data-governance/domain';
import { genScenario, runEngine } from './dg-bint-support';

const codes = (r: ReturnType<typeof runEngine>, id: string) => r.requests[id].decision.reasons.map((x) => x.code);
const caseRun = (id: string) => runEngine(MATRIX.find((m) => m.id === id)!);

describe('A.15 · un DENY incluye los permisos que aplicaban, ordenados por nivel', () => {
  it('M12: structural-deny primero y rule-permit después', () => {
    const c = codes(caseRun('M12'), 'M12');
    expect(c[0]).toBe('structural-deny');
    expect(c).toContain('rule-permit');
    expect(c.indexOf('structural-deny')).toBeLessThan(c.indexOf('rule-permit'));
  });
  it('M12b: exception-rejected primero y rule-permit después', () => {
    const c = codes(caseRun('M12b'), 'M12b');
    expect(c[0]).toBe('exception-rejected');
    expect(c).toContain('rule-permit');
  });
  it('M16 y M17a: indirect-use principal, con rule-permit', () => {
    for (const id of ['M16', 'M17a']) {
      const c = codes(caseRun(id), id);
      expect(c[0], id).toBe('indirect-use');
      expect(c, id).toContain('rule-permit');
    }
  });
  it('M18: indirect-use principal, con exception-permit', () => {
    const c = codes(caseRun('M18'), 'M18');
    expect(c[0]).toBe('indirect-use');
    expect(c).toContain('exception-permit');
  });
  it('un DENY sin permisos aplicables no los inventa (M04: solo default-deny)', () => {
    expect(codes(caseRun('M04'), 'M04')).toEqual(['default-deny']);
  });
});

describe('A.15 · D-USO-INDIRECTO solo toma el alcance de permisos con condición verdadera', () => {
  it('permiso indeterminado: la principal es indeterminate y no hay indirect-use (semilla 21)', () => {
    const r = runEngine({ events: genScenario(21) });
    const c = codes(r, 'F21-4');
    expect(c[0]).toBe('indeterminate');
    expect(c).not.toContain('indirect-use');
    expect(c).toContain('default-deny');
  });
});

describe('A.16 · el project-only sintético de D-FINALIDAD solo restringe la exposición', () => {
  it('F163-4 (semilla 163): filtrar por columnas que el comodín retira permite, con el valor protegido', () => {
    const r = runEngine({ events: genScenario(163) });
    const d = r.requests['F163-4'].decision;
    expect(d.outcome).toBe('PERMIT+O');
    expect(d.reasons.map((x) => x.code)).not.toContain('obligation-unfulfillable');
    expect(r.requests['F163-4'].delivered?.columnsDropped?.length).toBeGreaterThan(0);
  });
  it('un project-only de una regla sí sigue haciendo incumplible el uso de una columna eliminada (semilla 126)', () => {
    const d = runEngine({ events: genScenario(126) }).requests['F126-0'].decision;
    expect(d.outcome).toBe('DENY');
    expect(d.reasons[0].code).toBe('obligation-unfulfillable');
  });
});