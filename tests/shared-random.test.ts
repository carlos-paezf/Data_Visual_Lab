import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { createRng, deriveSeed, mulberry32 } from '../src/shared/random/rng';
import { buildEvents } from '../src/simulations/batch-vs-streaming/engine/events/generator';
import { generateDataset } from '../src/simulations/data-quality/domain/generator';
import { generateScenario } from '../src/simulations/etl-vs-elt/domain/scenario';
import { generateLab, LAB_DEFAULTS } from '../src/simulations/integration-vs-federation/domain/pushdownLab';
import type { SimConfig } from '../src/simulations/batch-vs-streaming/engine/types';

// Valores dorados capturados con las cuatro copias locales de mulberry32 ANTES de extraerlo a shared/random.
// Las cuatro copias producian secuencias identicas, por eso hay una sola tabla.
const SEQUENCES: [number, number[]][] = [
  [0, [0.26642920868471265,0.0003297457005828619,0.2232720274478197,0.1462021479383111,0.46732782293111086,0.5450490827206522,0.6152513844426721,0.6489853798411787]],
  [1, [0.6270739405881613,0.002735721180215478,0.5274470399599522,0.9810509674716741,0.9683778982143849,0.281103502959013,0.6128388606011868,0.7207431411370635]],
  [42, [0.6011037519201636,0.44829055899754167,0.8524657934904099,0.6697340414393693,0.17481389874592423,0.5265925421845168,0.2732279943302274,0.6247446539346129]],
  [2026, [0.45540769933722913,0.30849614599719644,0.6611574492417276,0.6184752183035016,0.15228010178543627,0.22184331016615033,0.682859911583364,0.8014086990151554]],
  [4294967295, [0.8964226141106337,0.189478256739676,0.7156526781618595,0.9440599093213677,0.8452364315744489,0.5391399988438934,0.6804977387655526,0.4755720964167267]],
  [-1, [0.8964226141106337,0.189478256739676,0.7156526781618595,0.9440599093213677,0.8452364315744489,0.5391399988438934,0.6804977387655526,0.4755720964167267]],
  [1.5, [0.6270739405881613,0.002735721180215478,0.5274470399599522,0.9810509674716741,0.9683778982143849,0.281103502959013,0.6128388606011868,0.7207431411370635]],
  [NaN, [0.26642920868471265,0.0003297457005828619,0.2232720274478197,0.1462021479383111,0.46732782293111086,0.5450490827206522,0.6152513844426721,0.6489853798411787]],
];

const RNG_OPS: [number, unknown][] = [
  [0, {"int":[2,-5,4],"pick":"a","shuffle":[4,1,2,5,6,3],"normal":[0.031022327161252077,0.3728128328335846]}],
  [1, {"int":[6,-5,7],"pick":"d","shuffle":[5,1,4,3,2,6],"normal":[-3.117248541963407,0.7443704955647406]}],
  [42, {"int":[6,-1,9],"pick":"c","shuffle":[1,5,4,6,3,2],"normal":[0.0005418301583116903,-0.05536825389650007]}],
  [2026, {"int":[4,-2,8],"pick":"c","shuffle":[5,6,4,3,2,1],"normal":[0.2698422354904631,-1.0646017127710046]}],
  [4294967295, {"int":[8,-3,8],"pick":"d","shuffle":[4,1,2,5,3,6],"normal":[2.0646198852490927,-0.35976496402776215]}],
  [-1, {"int":[8,-3,8],"pick":"d","shuffle":[4,1,2,5,3,6],"normal":[2.0646198852490927,-0.35976496402776215]}],
  [1.5, {"int":[6,-5,7],"pick":"d","shuffle":[5,1,4,3,2,6],"normal":[-3.117248541963407,0.7443704955647406]}],
  [NaN, {"int":[2,-5,4],"pick":"a","shuffle":[4,1,2,5,6,3],"normal":[0.031022327161252077,0.3728128328335846]}],
];

const DERIVED: [number, number[]][] = [
  [0, [62682214,1147897401,3566971899]],
  [1, [4187070941,3192279938,783711808]],
  [42, [582770756,1701548571,4120625113]],
  [2026, [3265455236,2239043291,361052953]],
  [4294967295, [2075653495,1012926248,2895129322]],
  [-1, [2075653495,1012926248,2895129322]],
  [1.5, [4187070941,3192279938,783711808]],
  [NaN, [62682214,1147897401,3566971899]],
];

const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);

describe('shared/random: mulberry32 conserva exactamente las secuencias previas', () => {
  it.each(SEQUENCES)('semilla %s: primeros 8 valores', (seed, expected) => {
    expect(Array.from({ length: 8 }, mulberry32(seed))).toEqual(expected);
    expect(Array.from({ length: 8 }, createRng(seed).random)).toEqual(expected);
  });

  it.each(RNG_OPS)('createRng(%s): int, pick, shuffle y normal', (seed, expected) => {
    const r = createRng(seed);
    expect({ int: [r.int(0, 9), r.int(-5, 5), r.int(10, 3)], pick: r.pick(['a', 'b', 'c', 'd']), shuffle: r.shuffle([1, 2, 3, 4, 5, 6]), normal: [r.normal(), r.normal()] }).toEqual(expected);
  });

  it.each(DERIVED)('deriveSeed(%s, tag)', (seed, expected) => {
    expect([0, 1, 7].map((t) => deriveSeed(seed, t))).toEqual(expected);
  });

  it('pick lanza RangeError con lista vacia y shuffle no muta la entrada', () => {
    const r = createRng(1);
    expect(() => r.pick([])).toThrow(RangeError);
    const src = [1, 2, 3];
    r.shuffle(src);
    expect(src).toEqual([1, 2, 3]);
  });
});

describe('shared/random: la salida de alto nivel de cada generador no cambia', () => {
  it('ETL vs. ELT: generateScenario con semilla por defecto', () => {
    expect(sha(generateScenario({}))).toBe('1551954e473c67fd');
  });
  it('Integracion vs. Federacion: generateLab con parametros por defecto', () => {
    expect(sha(generateLab(LAB_DEFAULTS))).toBe('6afecbe368910a36');
  });
  it('Batch vs. Stream: buildEvents con generador (semilla 42)', () => {
    const cfg = { events: [], incidents: [], gen: { segments: [{ from: 0, to: 4000, rate: 5 }, { from: 4000, to: 8000, rate: 12 }], seed: 42, errorProb: 0.2, dupProb: 0.2, delayProb: 0.3, maxDelay: 800 } } as unknown as SimConfig;
    expect(sha(buildEvents(cfg))).toBe('675511b2db9aba17');
  });
  it('Data Quality: generateDataset con semilla por defecto', () => {
    expect(sha(generateDataset({}))).toBe('2f694531574a0e84');
  });
});
