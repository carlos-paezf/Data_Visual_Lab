/** Ayudas de B2: ejecuciones reales del motor (B1) y de reejecución inyectada. */
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { scenarioConfig, INCIDENT4_JOIN_DUPLICATION } from '../src/simulations/data-lineage/domain/data/scenario';
import type { ScenarioId } from '../src/simulations/data-lineage/domain/data/scenario';
import { deepFreeze } from '../src/simulations/data-lineage/domain';
import type { PipelineConfig, PipelineRun, QueryContext } from '../src/simulations/data-lineage/domain';

const cache = new Map<string, PipelineRun>();
/** RG: S0 con la opción estrictedToGold (el documento restringido se proyecta a Gold, incidente 10). */
const restrictedGold = (): PipelineConfig => ({ ...scenarioConfig('S0'), options: { ...scenarioConfig('S0').options, restrictedToGold: true } });
export function engineRun(id: ScenarioId | 'INC4' | 'RG'): PipelineRun {
  let r = cache.get(id);
  if (!r) {
    const cfg: PipelineConfig = id === 'INC4' ? INCIDENT4_JOIN_DUPLICATION : id === 'RG' ? restrictedGold() : scenarioConfig(id);
    const res = runPipeline(cfg);
    if (res.status !== 'ok') throw new Error(`el motor rechazó ${id}`);
    r = Object.isFrozen(res.run) ? res.run : deepFreeze(res.run);
    cache.set(id, r);
  }
  return r;
}
export const engineRerun = (c: PipelineConfig) => runPipeline(c);
export const ctxFor = (role: QueryContext['role'] = 'custodio', extra: Partial<QueryContext> = {}): QueryContext => ({ role, rerun: engineRerun, ...extra });
