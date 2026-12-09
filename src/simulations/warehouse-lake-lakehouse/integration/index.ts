/**
 * Entrada única de los escenarios ejecutables. Cada archivo de `integration/` construye `Run` con el motor real (B1 + B2): nunca
 * con cifras escritas a mano. Para añadir un escenario de extensión: crear su constructor (`buildXxx(opts): RunResult`), registrarlo en
 * `EXTENSION_BUILDERS` con su identificador (`D<n>-…` o `E<n>-…`, ver `ExtensionScenarioId`) y declararlo en la variante del capítulo.
 */
import type { ExtensionScenarioId, ScenarioId } from '../domain/run';
import { buildScenarioRun, type RunResult, type ScenarioOptions } from './scenarios-run';
import { D_BUILDERS } from './scenarios-d';
import { E_BUILDERS } from './scenarios-e';

export type { RunResult, ScenarioOptions } from './scenarios-run';
export { SCENARIO_IDS, S2_OPTIMIZATIONS } from './scenarios-run';
export type { S2Optimization } from './scenarios-run';

export type ScenarioBuilder = (opts: ScenarioOptions) => RunResult;

/** Constructores de los escenarios de extensión (capítulos 2 a 8 y 10 a 16). */
export const EXTENSION_BUILDERS: Readonly<Partial<Record<ExtensionScenarioId, ScenarioBuilder>>> = { ...D_BUILDERS, ...E_BUILDERS };

export function buildAnyScenario(id: ScenarioId, opts: ScenarioOptions): RunResult {
  const ext = (EXTENSION_BUILDERS as Readonly<Record<string, ScenarioBuilder | undefined>>)[id];
  return ext ? ext(opts) : buildScenarioRun(id, opts);
}
