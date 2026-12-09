/**
 * Escenarios de los capítulos 10 a 16 (Incremento E). Se construyen con el motor real (B1/B2/B3); nada de cifras escritas a mano.
 * Un archivo por capítulo (`scenarios-e10.ts` …); este módulo solo los reúne. Identificadores `E<capítulo>-<nombre>`.
 */
import type { ExtensionScenarioId } from '../domain/run';
import type { RunResult, ScenarioOptions } from './scenarios-run';
import { E_BUILDERS_10 } from './scenarios-e10';
import { E_BUILDERS_11 } from './scenarios-e11';
import { E_BUILDERS_12 } from './scenarios-e12';
import { E_BUILDERS_13 } from './scenarios-e13';
import { E_BUILDERS_14 } from './scenarios-e14';
import { E_BUILDERS_15 } from './scenarios-e15';
import { E_BUILDERS_16 } from './scenarios-e16';

export type EBuilder = (opts: ScenarioOptions) => RunResult;
export type EBuilders = Readonly<Partial<Record<ExtensionScenarioId, EBuilder>>>;

export const E_BUILDERS: EBuilders = { ...E_BUILDERS_10, ...E_BUILDERS_11, ...E_BUILDERS_12, ...E_BUILDERS_13, ...E_BUILDERS_14, ...E_BUILDERS_15, ...E_BUILDERS_16 };
