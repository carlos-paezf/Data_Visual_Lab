/**
 * Dependencias REALES de la integración B-int: el `runPipeline` de B1 y el `queryLineage` de B2 (nada de dobles).
 * Los dobles de `dl-b3-doubles.ts` quedan solo para las pruebas del contrato del propio arnés (`dl-b3-harness-contract`).
 */
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { queryLineage } from '../src/simulations/data-lineage/domain/query';
import type { PipelineConfig } from '../src/simulations/data-lineage/domain/contract';
import type { EngineHooks, PipelineResult, PipelineRun, QueryLineageFn, RunPipelineFn } from '../src/simulations/data-lineage/domain/types';

export const realRun: RunPipelineFn = (config: PipelineConfig, hooks?: EngineHooks): PipelineResult => runPipeline(config, hooks);
export const REAL_DEPS = { runPipeline: realRun, queryLineage } as const;
export { queryLineage as realQueryLineage };
export type { QueryLineageFn };

/** Ejecuta el motor real y devuelve la ejecución; lanza si la configuración se rechaza (prueba mal formada). */
export function runReal(config: PipelineConfig, hooks?: EngineHooks): PipelineRun {
  const r = runPipeline(config, hooks);
  if (r.status !== 'ok') throw new Error(`el motor rechazó la configuración: ${r.reasons.slice(0, 2).join('; ')}`);
  return r.run;
}
