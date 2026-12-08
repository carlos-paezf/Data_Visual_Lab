import { SALES_V1 } from '../domain/scenario';
import { scenarioV1, type ScenarioResult } from '../domain/scenarios';
import { buildLineage } from '../domain/lineage';
import { runMetrics, type RunMetrics } from '../domain/metrics';
import type { LineageGraph, SourceRecord } from '../domain/types';
import { variantOf, chapterById } from '../content/chapters';

/** Ejecución del escenario v1 con la política de una variante. Se calcula una vez por variante (el motor es determinista). */
export interface MedRun extends ScenarioResult {
  readonly graph: LineageGraph;
  readonly metrics: RunMetrics;
}

const cache = new Map<string, MedRun>();

export function runFor(variantId: string): MedRun {
  const policy = variantOf(chapterById(1), variantId).policy;
  const hit = cache.get(policy);
  if (hit) return hit;
  const r = scenarioV1({ policy });
  const made: MedRun = { ...r, graph: buildLineage(r.state), metrics: runMetrics(r.state, r.run) };
  cache.set(policy, made);
  return made;
}

/** Registros de ventas del escenario, en orden de origen. */
export const RECORDS: readonly SourceRecord[] = SALES_V1;
export const RECORD_IDS: readonly string[] = SALES_V1.map((r) => r.recordId);
export const recordOf = (id: string): SourceRecord | undefined => SALES_V1.find((r) => r.recordId === id);
