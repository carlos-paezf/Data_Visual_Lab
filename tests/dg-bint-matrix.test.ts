/**
 * B-int · Prueba tripartita (§19, I10): matriz ↔ motor ↔ oráculo.
 *
 * 1. El MOTOR (`runScenario`) cumple TODAS las expectativas de la matriz (decisión, reconstrucción, impacto, ciclo de vida,
 *    ausencia de fugas y estabilidad del hash de política).
 * 2. Motor y ORÁCULO coinciden entre sí en cada solicitud: resultado, razón principal, conjunto de razones, filas entregadas,
 *    columnas, grupos suprimidos, población, columnas eliminadas y unidades.
 */
import { describe, expect, it } from 'vitest';
import { MATRIX, type Expectation } from '../src/simulations/data-governance/domain';
import { checkEngine, compareRuns, genScenario, runEngine, runOracle } from './dg-bint-support';

const label = (x: Expectation): string => {
  switch (x.kind) {
    case 'decision':
      return `decisión ${x.request}: ${x.outcome}${x.principal ? ` · principal ${x.principal}` : ''}`;
    case 'reconstruction':
      return `reconstrucción ${x.minuend} − ${x.subtrahend} = ${x.difference} (aísla ${x.isolates})`;
    case 'impact':
      return `impacto en t=${x.at}`;
    case 'no-leak':
      return `sin fugas en ${x.request} (${x.surfaces.join(', ')})`;
    case 'policy-hash-stable':
      return `hash de política estable en ${x.ticks.join(', ')}`;
    case 'lifecycle':
      return `ciclo de vida en t=${x.at}`;
  }
};

describe('matriz ↔ motor (cada fila en su propia configuración)', () => {
  for (const m of MATRIX) {
    describe(`${m.id} · ${m.title}`, () => {
      const run = runEngine(m);
      for (const x of m.expect) it(label(x), () => checkEngine(x, m, run));
      it('toda solicitud decidida deja exactamente un registro `decision` (I6) y la cadena es válida', () => {
        const requests = m.events.flatMap((e) => (e.kind === 'request' ? [e.request.id] : []));
        for (const id of new Set(requests)) expect(run.audit.records.filter((r) => r.kind === 'decision' && r.requestId === id), `registros de ${id}`).toHaveLength(1);
        expect(run.audit.verification.ok).toBe(true);
        expect(run.audit.gaps).toEqual([]);
        expect(run.reconciliation).toEqual([]);
      });
    });
  }
});

describe('motor ↔ oráculo (cada fila en su propia configuración)', () => {
  for (const m of MATRIX) {
    it(`${m.id} · ${m.title}`, () => compareRuns(runEngine(m), runOracle(m)));
  }
});


/**
 * Fuzz (200 semillas, `createRng`): solicitudes aleatorias válidas sobre el escenario (sujetos, finalidades, activos, columnas,
 * predicados y agregaciones, con aprobaciones y revocaciones ocasionales) y cambio de versión a v2 en t = 25. Motor y oráculo deben
 * coincidir en el resultado y en la razón principal de CADA solicitud, salvo las clases de discrepancia abiertas (`FUZZ_CLASSES`).
 */
describe('fuzz · 200 semillas: motor ↔ oráculo', () => {
  it('200 semillas: mismo resultado y misma razón principal en cada solicitud', () => {
    const failures: string[] = [];
    let compared = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const events = genScenario(seed);
      const engine = runEngine({ events });
      const oracle = runOracle({ id: 'x', policy: 'v1→v2', events });
      for (const rec of oracle.records) {
        const got = engine.requests[rec.request.id].decision;
        compared++;
        if (got.outcome !== rec.outcome || got.reasons[0]?.code !== rec.principal) failures.push(`semilla ${seed} · ${rec.request.id}: motor ${got.outcome}/${got.reasons[0]?.code}, oráculo ${rec.outcome}/${rec.principal}`);
      }
    }
    expect(compared).toBeGreaterThan(900);
    expect(failures).toEqual([]);
  });
  it('el escenario es determinista: la misma semilla da los mismos eventos', () => {
    expect(JSON.stringify(genScenario(7))).toBe(JSON.stringify(genScenario(7)));
    expect(JSON.stringify(genScenario(7))).not.toBe(JSON.stringify(genScenario(8)));
  });
});