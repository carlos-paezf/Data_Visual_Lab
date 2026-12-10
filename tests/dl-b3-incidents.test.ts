/**
 * Incidentes (§4.4 y A8): 12 incidentes con activación, evidencia, detector y recuperación. El motor es el real (B1,
 * inyectado); las consultas son el doble de pruebas `fakeQueryLineage` (B2 aún no integrada). Las firmas se comprueban
 * en solitario y combinadas de dos en dos o más.
 */
import { describe, expect, it } from 'vitest';
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { SCENARIOS } from '../src/simulations/data-lineage/domain/data/scenario';
import { comboProblem, INCIDENT_IDS, INCIDENT_KEYS, INCIDENTS, incidentById, IncidentInapplicable, runIncident, runIncidentCombo } from '../src/simulations/data-lineage/domain/incidents';
import type { IncidentDeps } from '../src/simulations/data-lineage/domain/incidents';
import { canonicalStringify } from '../src/simulations/data-lineage/domain/util/canonical';
import type { PipelineConfig } from '../src/simulations/data-lineage/domain/contract';
import { fakeQueryLineage } from './dl-b3-doubles';

const DEPS: IncidentDeps = { runPipeline, queryLineage: fakeQueryLineage };
const BASE = SCENARIOS.S0;

const SPEC_KEYS = ['missing-dependency', 'stale-lineage', 'wrong-version', 'join-duplication', 'propagated-error', 'evidence-loss', 'source-removed', 'cyclic-dependency', 'conflicting-duplicate', 'restricted-propagation', 'hidden-dependency', 'schema-drift'];

describe('catálogo de incidentes', () => {
  it('hay 12 incidentes con los ids y claves de §4.4 y A8', () => {
    expect(INCIDENT_IDS).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(INCIDENT_KEYS).toEqual(SPEC_KEYS);
    expect(new Set(INCIDENT_KEYS).size).toBe(12);
  });

  it('cada uno declara activación, evidencia esperada, detector y recuperación', () => {
    for (const d of INCIDENTS) {
      expect(d.activation.summary.length, d.key).toBeGreaterThan(10);
      expect(d.recovery.summary.length, d.key).toBeGreaterThan(10);
      expect(d.evidence.some((c) => c.key === 'present' && !c.standalone), d.key).toBe(true);
      expect(d.recoveryEvidence.some((c) => c.key === 'present'), d.key).toBe(true);
      expect(typeof d.detect).toBe('function');
      expect(d.cause.length + d.impact.length + d.limits.length).toBeGreaterThan(30);
    }
  });

  it('las activaciones son puras: no mutan la base y producen configuraciones que el motor acepta', () => {
    const before = canonicalStringify(BASE);
    const probe = runPipeline(BASE);
    expect(probe.status).toBe('ok');
    for (const d of INCIDENTS) {
      const cfg = d.activation.apply(BASE, probe.status === 'ok' ? probe.run : null);
      expect(canonicalStringify(BASE), d.key).toBe(before);
      expect(runPipeline(cfg).status, d.key).toBe('ok');
    }
  });
});

describe('cada incidente en solitario: base sin firma → activación con firma → recuperación sin firma', () => {
  for (const d of INCIDENTS) {
    it(`#${d.id} ${d.key}`, () => {
      const r = runIncident(d, DEPS, BASE);
      if (r.status !== 'ok') throw new Error(`${d.key}: ${r.status} ${r.reason}`);
      const failing = [...r.activationChecks, ...r.recoveryChecks].filter((c) => !c.holds).map((c) => `${c.key}=${String(c.value)} (${c.expectation})`);
      expect(failing, d.key).toEqual([]);
      expect(r.baseline['present']).toBe(false);
      expect(r.activation['present']).toBe(true);
      expect(r.recovery['present']).toBe(false);
      expect(r.consistent).toBe(true);
    });
  }

  it('cifras del incidente 4: Bogotá/Total 380 000, T001 aporta dos veces, 4 contribuyentes distintos', () => {
    const r = runIncident(incidentById(4)!, DEPS, BASE);
    expect(r.status === 'ok' && r.activation).toMatchObject({ total: 380000, fanOutExtra: 1, t001Aportes: 2, distinctSources: 4 });
    expect(r.status === 'ok' && r.recovery).toMatchObject({ total: 280000, fanOutExtra: 0 });
  });

  it('cifras del incidente 5: causa raíz T007, 775 000 frente a 280 000', () => {
    const r = runIncident(incidentById(5)!, DEPS, BASE);
    expect(r.status === 'ok' && r.activation).toMatchObject({ rootCauseKey: 'T007', observedTotal: 775000, expectedTotal: 280000, explainsDelta: true });
  });
});

describe('combinaciones', () => {
  it('las parejas sin conflicto conservan la firma de cada incidente y la pierden al recuperar', () => {
    let ok = 0;
    const bad: string[] = [];
    for (const a of INCIDENT_IDS) {
      for (const b of INCIDENT_IDS) {
        if (a >= b || comboProblem([a, b]) !== null) continue;
        const r = runIncidentCombo([a, b], DEPS, BASE);
        if (r.status === 'ok' && r.consistent) ok++;
        else bad.push(`${a}+${b}: ${r.status === 'ok' ? r.perIncident.flatMap((p) => [...p.activationChecks, ...p.recoveryChecks]).filter((c) => !c.holds).map((c) => c.key).join(',') : r.reason}`);
      }
    }
    expect(bad).toEqual([]);
    expect(ok).toBe(59); // 66 parejas − 7 que se enmascaran (2+6, 3+6, 4+12, 7+11, 7+12, 9+12, 11+12)
  });

  it('tres y cuatro a la vez, y todos los compatibles', () => {
    for (const ids of [[1, 4, 8], [2, 3, 9, 10], [4, 6, 11], [3, 5, 8, 9, 10, 11], [1, 4, 5, 6, 8, 9, 10]]) {
      const r = runIncidentCombo(ids, DEPS, BASE);
      expect(r.status === 'ok' && r.consistent, `${ids.join('+')} ${r.status === 'ok' ? '' : r.reason}`).toBe(true);
    }
  });

  it('rechaza con motivo ids repetidos, desconocidos, vacíos y pares que se enmascaran', () => {
    expect(runIncidentCombo([4, 4], DEPS, BASE).status).toBe('invalid');
    expect(runIncidentCombo([99], DEPS, BASE).status).toBe('invalid');
    expect(runIncidentCombo([], DEPS, BASE).status).toBe('invalid');
    const r = runIncidentCombo([7, 12], DEPS, BASE);
    expect(r.status).toBe('invalid');
    expect(comboProblem([7, 12])).toMatch(/enmascaran/);
  });

  it('el orden de los ids no importa', () => {
    const a = runIncidentCombo([9, 4], DEPS, BASE);
    const b = runIncidentCombo([4, 9], DEPS, BASE);
    expect(a.status === 'ok' && a.ids).toEqual([4, 9]);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('robustez con dobles que fallan', () => {
  it('nunca lanza: un motor que rechaza, que lanza o consultas que lanzan son resultados con motivo', () => {
    const d4 = incidentById(4)!;
    const rejecting: IncidentDeps = { runPipeline: () => ({ status: 'rejected', reasons: ['x'] }), queryLineage: fakeQueryLineage };
    expect(runIncident(d4, rejecting, BASE).status).toBe('error');
    const throwing: IncidentDeps = { runPipeline: () => { throw new Error('boom'); }, queryLineage: fakeQueryLineage };
    expect(runIncident(d4, throwing, BASE).status).toBe('error');
    expect(runIncidentCombo([4], throwing, BASE).status).toBe('error');
    const blindQueries: IncidentDeps = { runPipeline, queryLineage: (() => { throw new Error('boom'); }) as never };
    const r = runIncident(incidentById(1)!, blindQueries, BASE);
    expect(r.status === 'ok' && r.consistent).toBe(false);
  });

  it('un detector sin consultas disponibles no inventa evidencia: la firma es falsa y el incidente no es consistente', () => {
    const none: IncidentDeps = { runPipeline, queryLineage: (() => ({ status: 'not-evaluable', reason: 'no' })) as never };
    for (const id of [1, 2, 3, 5, 8, 10, 11]) {
      const r = runIncident(incidentById(id)!, none, BASE);
      expect(r.status === 'ok' && r.activation['present'], `#${id}`).toBe(false);
      expect(r.status === 'ok' && r.consistent, `#${id}`).toBe(false);
    }
  });

  it('un incidente inaplicable se informa como tal (falta la fila que alterar)', () => {
    const noC01: PipelineConfig = { ...BASE, sources: { ...BASE.sources, clientes: { ...BASE.sources.clientes, rows: BASE.sources.clientes.rows.filter((r) => r['cliente'] !== 'C01') } } };
    const r = runIncident(incidentById(4)!, DEPS, noC01);
    expect(r.status).toBe('inapplicable');
    expect(new IncidentInapplicable('x').name).toBe('IncidentInapplicable');
  });

  it('los mensajes de evidencia no contienen valores restringidos (I13)', () => {
    const text = JSON.stringify(INCIDENTS.map((d) => runIncident(d, DEPS, BASE)));
    expect(text).not.toMatch(/9001000\d\d/);
  });
});
