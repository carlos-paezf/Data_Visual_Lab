import { SALES_V1 } from '../domain/scenario';
import type { ScenarioResult } from '../domain/scenarios';
import { buildLineage } from '../domain/lineage';
import { runMetrics, type RunMetrics } from '../domain/metrics';
import type { LineageGraph, SourceRecord } from '../domain/types';
import type { ChapterVariant } from '../content/chapters';
import { scenarioSpec, type ScenarioRunOptions } from './scenarios';

/** Ejecución de un escenario del registro con sus opciones. Se calcula una vez por (escenario, opciones): el motor es determinista. */
export interface MedRun extends ScenarioResult {
  readonly graph: LineageGraph;
  readonly metrics: RunMetrics;
}

const cache = new Map<string, MedRun>();

/** Opciones que el escenario acepta, sin valores indefinidos y con claves ordenadas (forma canónica para la caché). */
function canonical(options: ScenarioRunOptions | undefined, accepts: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of [...accepts].sort()) {
    const v = options && Object.hasOwn(options, k) ? (options as Record<string, unknown>)[k] : undefined;
    if (v !== undefined) out[k] = v;
  }
  return out;
}

/** Clave de caché de (escenario, opciones). Dos variantes con el mismo escenario y las mismas opciones comparten ejecución. */
export function runKey(scenarioId: string, options?: ScenarioRunOptions): string {
  const spec = scenarioSpec(scenarioId);
  return `${scenarioId}|${JSON.stringify(canonical(options, spec?.accepts ?? []))}`;
}

export function runScenario(scenarioId: string, options?: ScenarioRunOptions): MedRun {
  const spec = scenarioSpec(scenarioId);
  if (!spec) throw new Error(`Escenario desconocido: ${scenarioId}`);
  const key = runKey(scenarioId, options);
  const hit = cache.get(key);
  if (hit) return hit;
  const r = spec.run(canonical(options, spec.accepts) as ScenarioRunOptions);
  const made: MedRun = { ...r, graph: buildLineage(r.state), metrics: runMetrics(r.state, r.run) };
  cache.set(key, made);
  return made;
}

/** Ejecución de una variante de capítulo (su escenario y sus opciones). */
export const runVariant = (variant: Pick<ChapterVariant, 'scenarioId' | 'options'>): MedRun => runScenario(variant.scenarioId, variant.options);

/** Registros de ventas del escenario, en orden de origen. */
export const RECORDS: readonly SourceRecord[] = SALES_V1;
export const RECORD_IDS: readonly string[] = SALES_V1.map((r) => r.recordId);
export const recordOf = (id: string): SourceRecord | undefined => SALES_V1.find((r) => r.recordId === id);
