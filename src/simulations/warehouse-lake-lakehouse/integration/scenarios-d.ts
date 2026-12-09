/**
 * Escenarios de los capítulos 2 a 8 (Incremento D). Se construyen con el motor real (B1/B2); nada de cifras escritas a mano.
 * Un archivo por grupo de capítulos; este módulo solo los reúne.
 */
import type { ExtensionScenarioId } from '../domain/run';
import type { RunResult, ScenarioOptions } from './scenarios-run';
import { D_BUILDERS_A } from './scenarios-d-a';
import { D_BUILDERS_B } from './scenarios-d-b';
import { D_BUILDERS_C } from './scenarios-d-c';

export type DBuilder = (opts: ScenarioOptions) => RunResult;
export type DBuilders = Readonly<Partial<Record<ExtensionScenarioId, DBuilder>>>;

export const D_BUILDERS: DBuilders = { ...D_BUILDERS_A, ...D_BUILDERS_B, ...D_BUILDERS_C };
