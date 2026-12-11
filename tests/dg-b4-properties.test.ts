/**
 * B4 · Propiedad I9: con el motor sano, ningún dato está `suprimido` y `conservado` a la vez y toda supresión no ejecutada
 * queda `diferida` con su razón, sea cual sea la secuencia de bajas, supresiones, conservaciones, levantamientos y ciclos.
 * La secuencia la genera `createRng` (semilla fija); las `Decision` las planifica el plan de referencia de A.13.
 */
import { describe, expect, it } from 'vitest';
import { ASSET_LIST, TABLES, type Decision, type LegalHold } from '../src/simulations/data-governance/domain';
import { applyDeletion, detectContradictions, initialLifecycle, liftHold, referenceDeletionPlan, runLifecycle, subjectExit, type LifecycleState } from '../src/simulations/data-governance/domain/lifecycle';
import { createRng, type Rng } from '../src/shared/random/rng';

const SUBJECTS_ALL = ['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08'];
const PATTERNS = [['crm.*', 'ventas.*', 'bronze.*', 'silver.*'], ['ventas.*'], ['silver.*'], ['crm.*', 'bronze.*']];
const HOLD_ASSETS = [['ventas.transacciones', 'bronze.ventas', 'silver.ventas'], ['silver.ventas'], ['crm.clientes', 'silver.clientes']];

const decisionOf = (id: string, units: Decision['units']): Decision => ({ requestId: id, t: 0, policyVersion: 'v1', policyHash: 'h', outcome: 'PERMIT+O', phase: 'decide', reasons: [], considered: [], obligations: [], contextDigest: 'd', units });

function randomHolds(rng: Rng): LegalHold[] {
  const n = rng.int(0, 3);
  return Array.from({ length: n }, (_, i) => ({
    id: `H-${i}`,
    assets: rng.pick(HOLD_ASSETS),
    dataSubjects: SUBJECTS_ALL.filter(() => rng.random() < 0.4),
    from: rng.int(0, 40),
    reason: 'sintética',
  }));
}

/** Estado de I9 en un instante: invariantes que valen tras cada operación del motor sano. */
function assertHealthy(s: LifecycleState, where: string): void {
  expect(detectContradictions(s), where).toEqual([]);
  for (const u of s.units) {
    expect(u.status === 'programada', `${where}: ${u.key} quedó programada`).toBe(false);
    if (u.status === 'diferida') expect(u.holdId && s.holds.some((h) => h.id === u.holdId), `${where}: ${u.key} sin razón`).toBeTruthy();
  }
  const pending = new Set(s.units.filter((u) => u.status !== 'ejecutada').map((u) => u.dataSubject));
  expect(new Set(s.quarantined), `${where}: cuarentena = titulares con pendientes`).toEqual(pending);
  for (const r of s.records) expect(r.quarantined, where).toBe(pending.has(r.dataSubject));
}

describe('I9 · secuencias aleatorias con el motor sano', () => {
  it('detectContradictions siempre devuelve vacío (200 secuencias)', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const rng = createRng(seed);
      let s = initialLifecycle(TABLES, ASSET_LIST, { holds: randomHolds(rng) });
      let t = rng.int(0, 5);
      const steps = rng.int(5, 25);
      for (let i = 0; i < steps; i++) {
        t += rng.int(0, 6);
        const where = `seed ${seed} paso ${i} t=${t}`;
        const op = rng.int(0, 4);
        if (op === 0) s = subjectExit(s, rng.pick(SUBJECTS_ALL), rng.random() < 0.3 ? t - 1825 : t).state;
        else if (op === 1) {
          const who = rng.pick(SUBJECTS_ALL);
          const units = referenceDeletionPlan(s, who, rng.pick(PATTERNS), t);
          s = applyDeletion(s, decisionOf(`d${i}`, units), t).state;
        } else if (op === 2 && s.holds.length > 0) s = liftHold(s, rng.pick(s.holds).id, t).state;
        else s = runLifecycle(s, t).state;
        assertHealthy(s, where);
      }
      // Cierre: se levantan todas las conservaciones y se ejecuta el ciclo: no queda nada pendiente.
      for (const h of s.holds) s = liftHold(s, h.id, Math.max(t, h.from)).state;
      s = runLifecycle(s, t + 100).state;
      assertHealthy(s, `seed ${seed} cierre`);
      expect(s.units.every((u) => u.status === 'ejecutada'), `seed ${seed}: todo ejecutado`).toBe(true);
      expect(s.quarantined, `seed ${seed}`).toEqual([]);
    }
  });

  it('el detector no es vacuo: ignorar una conservación en vigor siempre se detecta (100 secuencias)', () => {
    let detected = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const rng = createRng(1000 + seed);
      const s0 = initialLifecycle(TABLES, ASSET_LIST, { holds: randomHolds(rng) });
      const t = rng.int(0, 60);
      const who = rng.pick(SUBJECTS_ALL);
      const units = referenceDeletionPlan(s0, who, ['crm.*', 'ventas.*', 'bronze.*', 'silver.*'], t);
      const deferred = units.filter((u) => u.status === 'deferred');
      const bad = applyDeletion(s0, decisionOf('bad', units), t, { ignoreHolds: true }).state;
      const found = detectContradictions(bad);
      expect(found.length, `seed ${seed}`).toBe(deferred.length);
      if (deferred.length > 0) detected++;
    }
    expect(detected).toBeGreaterThan(10);
  });
});
