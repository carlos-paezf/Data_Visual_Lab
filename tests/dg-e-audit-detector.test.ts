/**
 * Laboratorio · actividad 5 («auditor que concilia»): `detected` sale del detector real (`detectAll`) sobre la ejecución del expediente,
 * no del rótulo del expediente. Así la actividad prueba el detector: un falso positivo o un falso negativo aparecería aquí.
 */
import { describe, expect, it } from 'vitest';
import { AUDIT_FILES, runAuditFile } from '../src/simulations/data-governance/state/labActivities';

describe('actividad 5 · el detector real decide qué se detecta', () => {
  for (const f of AUDIT_FILES) {
    it(`${f.id}: el detector informa ${f.hidden ?? 'nada'}`, () => {
      const r = runAuditFile(f.id);
      expect(r.hidden).toBe(f.hidden);
      expect(r.detected).toEqual(f.hidden === null ? [] : [f.hidden]);
    });
  }
});
