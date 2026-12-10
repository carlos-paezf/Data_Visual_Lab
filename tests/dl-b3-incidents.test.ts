/**
 * Incidentes (§4.4 y A8): 12 incidentes con activación, evidencia, detector y recuperación. El motor es el real (B1,
 * inyectado) y las consultas son el `queryLineage` REAL de B2 (integración B-int; solo los casos de robustez inyectan
 * consultas que fallan a propósito). Las firmas se comprueban
 * en solitario y combinadas de dos en dos o más.
 */
import { describe, expect, it } from 'vitest';
import { runPipeline as rawRunPipeline } from '../src/simulations/data-lineage/domain/engine';
import { SCENARIOS } from '../src/simulations/data-lineage/domain/data/scenario';
import { comboProblem, INCIDENT_IDS, INCIDENT_KEYS, INCIDENTS, INCOMPATIBLE_PAIRS, incidentById, IncidentInapplicable, runIncident, runIncidentCombo } from '../src/simulations/data-lineage/domain/incidents';
import type { IncidentDeps, Resolution } from '../src/simulations/data-lineage/domain/incidents';
import { canonicalStringify } from '../src/simulations/data-lineage/domain/util/canonical';
import type { PipelineConfig } from '../src/simulations/data-lineage/domain/contract';
import type { EngineHooks, PipelineResult, PipelineRun } from '../src/simulations/data-lineage/domain/types';
import { realQueryLineage as queryLineage, runReal } from './dl-bint-deps';

/**
 * runPipeline memoizado por configuración canónica: las 66 parejas, las combinaciones y las recuperaciones repiten las mismas
 * configuraciones y el motor es puro (misma entrada ⇒ misma ejecución congelada). Las llamadas con ganchos no se memorizan.
 */
const memo = new Map<string, PipelineResult>();
const runPipeline = (config: PipelineConfig, hooks?: EngineHooks): PipelineResult => {
  if (hooks) return rawRunPipeline(config, hooks);
  const key = canonicalStringify(config);
  let r = memo.get(key);
  if (!r) {
    r = rawRunPipeline(config);
    memo.set(key, r);
  }
  return r;
};
const DEPS: IncidentDeps = { runPipeline, queryLineage };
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
    expect(ok).toBe(58); // 66 parejas − 8 que se enmascaran con las consultas reales (INCOMPATIBLE_PAIRS)
  });

  it('tres y cuatro a la vez, y todos los compatibles', () => {
    for (const ids of [[1, 4, 8], [2, 3, 9, 10], [4, 6, 8], [3, 5, 8, 9, 10, 11], [1, 2, 3, 4, 6, 8, 9, 10], [1, 3, 4, 5, 8, 9, 10, 11]]) {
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
    expect(comboProblem([12, 7])).toMatch(/Ventas/); // el motivo del par viaja en el mensaje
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
    const rejecting: IncidentDeps = { runPipeline: () => ({ status: 'rejected', reasons: ['x'] }), queryLineage };
    expect(runIncident(d4, rejecting, BASE).status).toBe('error');
    const throwing: IncidentDeps = { runPipeline: () => { throw new Error('boom'); }, queryLineage };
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

describe('parejas no combinables (INCOMPATIBLE_PAIRS)', () => {
  /** Combina SIN consultar `comboProblem`: activa en orden, recupera en orden inverso y mide la firma de cada incidente. */
  function forced(ids: readonly number[]): { visible: boolean; error: string | null } {
    try {
      const defs = ids.map((i) => incidentById(i)!);
      let config = BASE;
      let probe = runReal(config);
      for (const d of defs) {
        config = d.activation.apply(config, probe);
        probe = runReal(config);
      }
      const act = probe;
      const holds = (d: NonNullable<ReturnType<typeof incidentById>>, claims: typeof d.evidence, run: PipelineRun, res: Resolution): boolean => {
        const ev = d.detect({ run, deps: DEPS, role: 'custodio', resolution: res });
        return claims.filter((c) => !c.standalone).every((c) => c.holds(ev[c.key], ev));
      };
      const seen = defs.every((d) => holds(d, d.evidence, act, d.activation.resolution ?? 'run-recorded'));
      for (const d of [...defs].reverse()) {
        config = d.recovery.apply(config, probe);
        probe = runReal(config);
      }
      const gone = defs.every((d) => holds(d, d.recoveryEvidence, probe, d.recovery.resolution ?? 'run-recorded'));
      return { visible: seen && gone, error: null };
    } catch (e) {
      return { visible: false, error: e instanceof Error ? e.message : 'fallo' };
    }
  }

  it('son 8, cada una con motivo, y la relación de conflicto es simétrica', () => {
    expect(INCOMPATIBLE_PAIRS).toHaveLength(8);
    for (const p of INCOMPATIBLE_PAIRS) {
      expect(p.ids[0]).toBeLessThan(p.ids[1]);
      expect(p.reason.length, p.ids.join('+')).toBeGreaterThan(40);
      expect(incidentById(p.ids[0])!.conflictsWith).toContain(p.ids[1]);
      expect(incidentById(p.ids[1])!.conflictsWith).toContain(p.ids[0]);
      expect(comboProblem([p.ids[0], p.ids[1]])).toContain(p.reason);
    }
    expect(new Set(INCOMPATIBLE_PAIRS.map((p) => p.ids.join('+'))).size).toBe(8);
  });

  it('cada pareja documentada se enmascara de verdad con el motor y las consultas reales (la lista no es una opinión)', () => {
    for (const p of INCOMPATIBLE_PAIRS) {
      const r = forced(p.ids);
      expect(r.visible, `${p.ids.join('+')} ${r.error ?? ''}`).toBe(false);
    }
  });

  it('ninguna otra pareja se enmascara: las 58 restantes conservan su firma (2+6 y 3+6 ya no son conflicto)', () => {
    const documented = new Set(INCOMPATIBLE_PAIRS.map((p) => p.ids.join('+')));
    const masked: string[] = [];
    for (let a = 1; a <= 12; a++) for (let b = a + 1; b <= 12; b++) if (!documented.has(`${a}+${b}`) && !forced([a, b]).visible) masked.push(`${a}+${b}`);
    expect(masked).toEqual([]);
  });
});