/**
 * I11 · Huellas fijas de ejecución. El `hash` de `runScenario` de cada guion de capítulo, de `SCENARIO_EVENTS`, de cada caso de la matriz
 * y de varios lotes del laboratorio debe ser EXACTAMENTE el de abajo. Es la red de seguridad de las optimizaciones de rendimiento
 * (§18, A.17): ninguna puede cambiar el comportamiento observable. Si una huella cambia, o hay un defecto o hay una resolución nueva
 * de la especificación (en ese caso se documenta en el Apéndice A y se actualiza aquí a propósito).
 *
 * Para regenerar: `DG_PRINT_FINGERPRINTS=1 npx vitest run tests/dg-e-fingerprints.test.ts` imprime el objeto.
 */
import { describe, expect, it } from 'vitest';
import { MATRIX, SCENARIO_EVENTS, runScenario } from '../src/simulations/data-governance/domain';
import { CHAPTER_MODULES } from '../src/simulations/data-governance/content/chapters';
import { LAB_DEFAULTS, labEvents, labWorld, runLabEngine, validateLab } from '../src/simulations/data-governance/state/lab';
import { runScript } from '../src/simulations/data-governance/state/script';
import { fingerprintOf } from '../src/simulations/data-governance/domain/util/hash';
import type { RunResult } from '../src/simulations/data-governance/domain';
import { runEngine } from './dg-bint-support';

const LAB_CASES: readonly Record<string, unknown>[] = [
  { dataSubjects: 40, requests: 120, rules: 24 },
  { dataSubjects: 40, requests: 120, rules: 24, differencing: true },
  { dataSubjects: 40, requests: 120, rules: 50, legalHold: false },
  { dataSubjects: 150, requests: 300, rules: 24, seed: 4242, cities: 8 },
];

/** Además de hash, una huella de TODA la ejecución (trazas, evidencia, hallazgos, estado final…): hash no cubre todo lo observable. */
const full = (r: RunResult): string => fingerprintOf(JSON.stringify(r));

function compute(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of CHAPTER_MODULES) {
    const run = runScript(m.script);
    out[`capitulo-${m.chapter.id}`] = run.hash;
    out[`completa-capitulo-${m.chapter.id}`] = full(run);
  }
  const all = runScenario({ events: SCENARIO_EVENTS });
  out.SCENARIO_EVENTS = all.hash;
  out['completa-SCENARIO_EVENTS'] = full(all);
  for (const c of MATRIX) {
    const run = runEngine(c);
    out[`matriz-${c.id}`] = run.hash;
    out[`completa-matriz-${c.id}`] = full(run);
  }
  LAB_CASES.forEach((over, i) => {
    const v = validateLab({ ...LAB_DEFAULTS, ...over });
    if (!v.ok) throw new Error(v.error);
    const run = runLabEngine(labWorld(v.params), labEvents(v.params));
    out[`laboratorio-${i}`] = run.hash;
    out[`completa-laboratorio-${i}`] = full(run);
  });
  return out;
}

const EXPECTED: Record<string, string> = {
  'capitulo-1': '18fc38196e6518',
  'capitulo-10': '0319c5c1760ca5',
  'capitulo-11': '12d13849e86c18',
  'capitulo-12': '12aafca730e71c',
  'capitulo-13': '160fd65806b676',
  'capitulo-14': '15e6532f784af3',
  'capitulo-15': '0d4ab5212bb655',
  'capitulo-16': '02e2bdeda83bdd',
  'capitulo-2': '1c87d4c98edcf4',
  'capitulo-3': '022d680a3dc288',
  'capitulo-4': '153d9eedccdfbe',
  'capitulo-5': '0152d1039380b1',
  'capitulo-6': '1e98ae7416838e',
  'capitulo-7': '061636dc715256',
  'capitulo-8': '117fe5cd5fc785',
  'capitulo-9': '10070f74e25d6f',
  'completa-capitulo-1': '0b344f5522706f',
  'completa-capitulo-10': '1852ae9ea1dace',
  'completa-capitulo-11': '1f64e3bc192443',
  'completa-capitulo-12': '078c5d58d4f43d',
  'completa-capitulo-13': '08ac24d6959584',
  'completa-capitulo-14': '0da486b3c8faa6',
  'completa-capitulo-15': '0b833cee66199c',
  'completa-capitulo-16': '0b726a8d9e208a',
  'completa-capitulo-2': '0f209cee204a7c',
  'completa-capitulo-3': '05be373533f757',
  'completa-capitulo-4': '03a82b9515030b',
  'completa-capitulo-5': '10c1070b9eb5a7',
  'completa-capitulo-6': '1fee6f3dfe8c4f',
  'completa-capitulo-7': '15827965d57099',
  'completa-capitulo-8': '063eaf6c80504f',
  'completa-capitulo-9': '0b3856e80aba76',
  'completa-laboratorio-0': '0288356e384f55',
  'completa-laboratorio-1': '042f15031d1b75',
  'completa-laboratorio-2': '0176fa88688b1a',
  'completa-laboratorio-3': '1714d65aa9b3f6',
  'completa-matriz-M01': '09fb375a0d2a97',
  'completa-matriz-M02': '0c90d500ee6c35',
  'completa-matriz-M03': '01cd31bfa6c591',
  'completa-matriz-M04': '186c074edf14a7',
  'completa-matriz-M05': '02cfc6e5e0d966',
  'completa-matriz-M06': '0e0ed81a23dc38',
  'completa-matriz-M07': '10488879025d68',
  'completa-matriz-M08': '0bffebd21e0bcb',
  'completa-matriz-M09': '14c54adcd9cf6a',
  'completa-matriz-M10': '1f0845e7da08e5',
  'completa-matriz-M11': '0dfbff1aece8df',
  'completa-matriz-M12': '1675140910cdf4',
  'completa-matriz-M12b': '1939f869f1c3d8',
  'completa-matriz-M13': '1dfee814c84c88',
  'completa-matriz-M14': '1852ae9ea1dace',
  'completa-matriz-M15': '1c389a85d976ba',
  'completa-matriz-M16': '18e3fecbc91fde',
  'completa-matriz-M17a': '1ec06f7eab61cf',
  'completa-matriz-M17b': '03aba49104ee04',
  'completa-matriz-M18': '15300ae2de32aa',
  'completa-matriz-M19': '0db3be5ed5cb1e',
  'completa-matriz-M19c': '14cea75d30fc47',
  'completa-matriz-M20': '19c7ea898be14a',
  'completa-matriz-M21': '06ba97c60deeb7',
  'completa-matriz-M22': '144e208a8d1f00',
  'completa-matriz-M22b': '14d77d7dbba91d',
  'completa-matriz-M23': '1116f4b25b2554',
  'completa-matriz-M24': '1f5fbf03bd071f',
  'completa-matriz-M25': '0d4eee4fbd014e',
  'completa-matriz-M26': '065bef3ba16b4f',
  'completa-matriz-M27': '1ae9e22e6b6182',
  'completa-matriz-M28': '165a7aedeb085a',
  'completa-SCENARIO_EVENTS': '0f64085bb42468',
  'laboratorio-0': '09cf8e4b60416e',
  'laboratorio-1': '0a83d93c338379',
  'laboratorio-2': '0066e9f2c81249',
  'laboratorio-3': '02b4ce59034f6e',
  'matriz-M01': '0a9b8890e5a168',
  'matriz-M02': '1f1f24f4f7b4c4',
  'matriz-M03': '019a340317b794',
  'matriz-M04': '1f4a44d8fa5824',
  'matriz-M05': '0a70e1aa59e0c1',
  'matriz-M06': '1fd283e67fd2e3',
  'matriz-M07': '093e09d7b5fde9',
  'matriz-M08': '1f5fb5ee7d48d5',
  'matriz-M09': '1df55e749309fe',
  'matriz-M10': '1fe0a404ab9a84',
  'matriz-M11': '1ca719c1ebe6b9',
  'matriz-M12': '13bdbec9ffb05e',
  'matriz-M12b': '141ecca8edb12c',
  'matriz-M13': '0098c999ff3829',
  'matriz-M14': '0319c5c1760ca5',
  'matriz-M15': '1cd18240e9db22',
  'matriz-M16': '167c5ea82fb8be',
  'matriz-M17a': '09bc89f62f70e9',
  'matriz-M17b': '05db54faa7f674',
  'matriz-M18': '08131791adcb77',
  'matriz-M19': '1bf77b885f11db',
  'matriz-M19c': '07b5b5460a8295',
  'matriz-M20': '16a2ba4e740a9a',
  'matriz-M21': '0171c19d18d661',
  'matriz-M22': '08a1d3c8aacef3',
  'matriz-M22b': '0d139aa79203fa',
  'matriz-M23': '0cd53a2d44b49a',
  'matriz-M24': '01b27a6aefcb9a',
  'matriz-M25': '14e762ec743582',
  'matriz-M26': '010a1d603a59fd',
  'matriz-M27': '07ee4738d5f9e7',
  'matriz-M28': '048adefb17967e',
  'SCENARIO_EVENTS': '0579da13971a3a',
};

describe('I11 · huellas fijas de ejecución', () => {
  const got = compute();
  if (process.env.DG_PRINT_FINGERPRINTS === '1') console.log(`FINGERPRINTS ${JSON.stringify(got, null, 1)}`);
  it('cubre cada capítulo, SCENARIO_EVENTS, cada caso de la matriz y los lotes del laboratorio', () => {
    expect(Object.keys(got).length).toBe(2 * (CHAPTER_MODULES.length + 1 + MATRIX.length + LAB_CASES.length));
    expect(Object.keys(EXPECTED).sort()).toEqual(Object.keys(got).sort());
  });
  for (const [key, hash] of Object.entries(EXPECTED)) {
    it(`${key}: ${hash}`, () => {
      expect(got[key]).toBe(hash);
    });
  }
});
