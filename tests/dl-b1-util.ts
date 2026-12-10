/** Ayudas de las pruebas del motor (B1). No forma parte de dl-helpers (B0, congelado). */
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { SCENARIOS } from '../src/simulations/data-lineage/domain/data/scenario';
import type { ScenarioId } from '../src/simulations/data-lineage/domain/data/scenario';
import type { DatasetId, EngineHooks, PipelineConfig, PipelineRun, RunRecord, Scalar } from '../src/simulations/data-lineage/domain';
import { formatVersionKey } from '../src/simulations/data-lineage/domain';

export function ok(config: PipelineConfig, hooks?: EngineHooks): PipelineRun {
  const r = runPipeline(config, hooks);
  if (r.status !== 'ok') throw new Error(`rechazado: ${r.reasons.join(' | ')}`);
  return r.run;
}
export const runOf = (id: ScenarioId, hooks?: EngineHooks): PipelineRun => ok(SCENARIOS[id], hooks);

export function versionsOf(run: PipelineRun, dataset: DatasetId): number[] {
  return run.versions.filter((v) => v.dataset === dataset).map((v) => v.version);
}
export function latestVersion(run: PipelineRun, dataset: DatasetId): number {
  const vs = versionsOf(run, dataset);
  if (vs.length === 0) throw new Error(`sin versiones de ${dataset}`);
  return Math.max(...vs);
}
export function rowsOf(run: PipelineRun, dataset: DatasetId, version?: number): readonly (readonly Scalar[])[] {
  const rows = run.tables[formatVersionKey({ dataset, version: version ?? latestVersion(run, dataset) })];
  if (!rows) throw new Error(`sin tabla ${dataset}@${version}`);
  return rows;
}
/** Gold de una versión: ciudad → total_cop. Una ciudad ausente NO aparece (nunca 0). */
export function goldCities(run: PipelineRun, version?: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rowsOf(run, 'gold.ventas_ciudad', version)) out[String(r[0])] = r[1] as number;
  return out;
}
/** `ind.total_ventas` de una versión, o `null` si no tiene filas (ausente). */
export function totalOf(run: PipelineRun, version?: number): number | null {
  const rows = rowsOf(run, 'ind.total_ventas', version);
  return rows.length === 0 ? null : (rows[0][0] as number);
}
export const runsOfProcess = (run: PipelineRun, processId: string): RunRecord[] => run.runs.filter((r) => r.processId === processId);
