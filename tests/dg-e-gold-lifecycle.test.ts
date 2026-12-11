/**
 * A.17 · Gold tras una supresión: cuando el ciclo de vida ejecuta unidades sobre las tablas base, el agregado Gold se recalcula por
 * linaje desde las tablas vigentes y el motor coincide con el oráculo (que siempre lo recalcula). Antes de A.17 el motor entregaba
 * el valor almacenado.
 */
import { describe, expect, it } from 'vitest';
import { ASSETS, PEPS, SUBJECTS } from '../src/simulations/data-governance/domain';
import type { ScenarioEvent } from '../src/simulations/data-governance/domain';
import { compareRuns, ORACLE_BASE, runEngine } from './dg-bint-support';
import { oracleRun } from '../src/simulations/data-governance/domain/reference';
import { LAB_DEFAULTS, contrastRuns, labEvents, labWorld, runLab, validateLab } from '../src/simulations/data-governance/state/lab';

const goldRead = (id: string, t: number): ScenarioEvent => ({
  kind: 'request', t, seq: 0,
  request: { id, t, seq: 0, subject: SUBJECTS.analyst, purpose: 'analisis-comercial', pep: PEPS.app, operation: 'read-aggregate', shape: { source: [ASSETS.goldVentasCiudad], projection: 'all', predicates: [] } },
});
const erase = (id: string, t: number, dataSubject: string): ScenarioEvent => ({
  kind: 'request', t, seq: 0,
  request: { id, t, seq: 0, subject: SUBJECTS.steward, purpose: 'atencion-titular', pep: PEPS.lifecycle, operation: 'delete', dataSubject, assets: ['crm.*', 'ventas.*', 'bronze.*', 'silver.*'] },
});

describe('A.17 · Gold se recalcula tras una supresión ejecutada', () => {
  // C01 no está bajo conservación (solo C05 lo está): la supresión se ejecuta entera.
  const events: ScenarioEvent[] = [goldRead('G-antes', 1), erase('ERASE-C01', 2, 'C01'), goldRead('G-despues', 3)];

  it('el motor y el oráculo coinciden en la consulta posterior a la supresión', () => {
    const engine = runEngine({ events });
    const oracle = oracleRun({ id: 'a17', policy: 'v1', events }, ORACLE_BASE);
    expect(engine.requests['ERASE-C01'].decision.units?.every((u) => u.status === 'executed')).toBe(true);
    compareRuns(engine, oracle);
  });

  it('el valor entregado cambia respecto del anterior a la supresión (no es el almacenado)', () => {
    const engine = runEngine({ events });
    const before = JSON.stringify(engine.requests['G-antes'].delivered?.rows);
    const after = JSON.stringify(engine.requests['G-despues'].delivered?.rows);
    expect(after).not.toBe(before);
  });
});

describe('A.17 · el laboratorio ya no excluye las supresiones sin conservación', () => {
  const params = (over: Record<string, unknown>) => {
    const v = validateLab({ ...LAB_DEFAULTS, ...over });
    if (!v.ok) throw new Error(v.error);
    return v.params;
  };
  it('el lote sintético suprime titulares sin conservación y el contraste con el oráculo coincide', () => {
    for (const over of [{ seed: 11, dataSubjects: 30, requests: 200, cities: 12 }, { seed: 12, dataSubjects: 20, requests: 200, cities: 6, legalHold: false }, { seed: 13, dataSubjects: 60, requests: 250 }]) {
      const p = params(over);
      const deleted = labEvents(p).flatMap((e) => (e.kind === 'request' && e.request.operation === 'delete' ? [e.request.dataSubject] : []));
      expect(new Set(deleted).size, 'varios titulares distintos').toBeGreaterThan(1);
      expect(deleted.some((s) => s !== 'S00001'), 'algún titular sin conservación').toBe(true);
      expect(labWorld(p).ruleCount).toBe(p.rules);
      const r = runLab(p);
      const c = contrastRuns(r.engine, r.oracle);
      expect(c.discrepancyCount, JSON.stringify(c.discrepancies.slice(0, 3))).toBe(0);
    }
  });
});
