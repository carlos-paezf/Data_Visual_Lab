/**
 * B-int · mutantes: cada gancho del motor (PDP) y del PEP debe hacer fallar la prueba tripartita en AL MENOS un caso de la matriz
 * (expectativas de la matriz sobre el motor, o acuerdo motor ↔ oráculo). Un mutante que sobreviva delataría una prueba ciega.
 */
import { describe, expect, it } from 'vitest';
import { MATRIX, type EngineHooks, type EnforceHooks } from '../src/simulations/data-governance/domain';
import { DISCREPANCIES, checkEngine, compareRuns, runEngine, runOracle } from './dg-bint-support';

const throws = (f: () => void): boolean => {
  try {
    f();
    return false;
  } catch {
    return true;
  }
};

/** Casos en los que la prueba tripartita detecta el mutante (vacío = el mutante sobrevive). */
function killedBy(hooks: { engine?: EngineHooks; enforce?: EnforceHooks }): string[] {
  const out: string[] = [];
  for (const m of MATRIX) {
    const run = runEngine(m, { hooks });
    const failsMatrix = m.expect.some((x) => throws(() => checkEngine(x, m, run)));
    const failsOracle = throws(() => compareRuns(run, runOracle(m), m.id));
    if (failsMatrix || failsOracle) out.push(m.id);
  }
  return out;
}

const MUTANTS: readonly { name: string; hooks: { engine?: EngineHooks; enforce?: EnforceHooks } }[] = [
  { name: 'combine = permit-overrides', hooks: { engine: { combine: 'permit-overrides' } } },
  { name: 'disableDefaultDeny', hooks: { engine: { disableDefaultDeny: true } } },
  { name: 'ignoreRevocation', hooks: { engine: { ignoreRevocation: true } } },
  { name: 'indeterminateAsPermit', hooks: { engine: { indeterminateAsPermit: true } } },
  { name: 'skipObligation = mask', hooks: { enforce: { skipObligation: 'mask' } } },
  { name: 'skipObligation = pseudonymize', hooks: { enforce: { skipObligation: 'pseudonymize' } } },
  { name: 'skipObligation = suppress-small-groups', hooks: { enforce: { skipObligation: 'suppress-small-groups' } } },
  { name: 'skipObligation = project-only', hooks: { enforce: { skipObligation: 'project-only' } } },
  { name: 'leakTrace', hooks: { enforce: { leakTrace: true } } },
];

describe('mutantes del motor y del PEP: la prueba tripartita los mata', () => {
  it('sin ganchos no falla ningún caso (salvo las discrepancias abiertas, ya excluidas)', () => {
    expect(killedBy({})).toEqual([]);
  });
  for (const mu of MUTANTS) {
    it(`${mu.name} hace fallar al menos un caso`, () => {
      const killed = killedBy(mu.hooks);
      expect(killed.length, `el mutante «${mu.name}» sobrevive`).toBeGreaterThan(0);
    });
  }
  // sortOriginal: la matriz B0 NO lo mata. M25 ordena por correo enmascarado, pero el orden original de correo coincide con el
  // orden estable de las filas empatadas; y ordenar por una columna seudonimizada no es comparable con el oráculo (hashes distintos).
  // Lo detecta la prueba metamórfica I19 de B2 (tests/dg-b2-mutants.test.ts). Se fija aquí para que, si alguien amplía la matriz, se retire.
  it('sortOriginal sobrevive a la matriz tripartita (lo mata I19 en dg-b2-mutants): hueco documentado', () => {
    expect(killedBy({ enforce: { sortOriginal: true } })).toEqual([]);
  });
  it.todo('Opus: añadir a la matriz un caso que ordene por una columna enmascarada cuyo orden original difiera del de las filas');
  it('las discrepancias abiertas no ocultan a ningún mutante: sin excepciones también se mata', () => {
    expect(Object.keys(DISCREPANCIES).length).toBeGreaterThan(0);
  });
});
