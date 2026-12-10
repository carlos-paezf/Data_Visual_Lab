/**
 * Resolución de versiones para consultas históricas (A7, I5).
 *
 * - `latest`: la última versión de cada dataset y todas las ejecuciones.
 * - `time`: por dataset, la mayor versión con `createdAt ≤ at`.
 * - `version`: se fija esa versión; las versiones de sus ANCESTROS salen del cierre transitivo de las entradas REGISTRADAS por
 *   las ejecuciones que las produjeron (`run-recorded`), las de sus DESCENDIENTES de las versiones derivadas de ella, y el
 *   resto por tiempo. `naive-latest` (solo para reproducir el incidente 3) toma la última versión de todo lo demás.
 */
import type { DatasetId } from '../contract';
import { isDatasetId, isPositiveInt } from '../ids';
import type { AsOf, PipelineRun } from '../types';
import { lookupOf } from './datasets';

export interface VersionPlan {
  /** Versión elegida de cada dataset (un dataset ausente no tenía versión en ese instante). */
  readonly versionOf: ReadonlyMap<DatasetId, number>;
  /** Ejecuciones visibles; `null` = todas. */
  readonly runIds: ReadonlySet<string> | null;
}

export type AsOfResult = { readonly ok: true; readonly plan: VersionPlan } | { readonly ok: false; readonly reason: string };

export function resolveAsOf(run: PipelineRun, asOf: AsOf | undefined, resolution: 'run-recorded' | 'naive-latest'): AsOfResult {
  const lk = lookupOf(run);
  const latestPlan = (): Map<DatasetId, number> => new Map([...lk.latest].map(([d, v]) => [d, v.version]));
  if (asOf === undefined || (asOf as { kind?: unknown }).kind === 'latest') return { ok: true, plan: { versionOf: latestPlan(), runIds: null } };

  const runsUpTo = (map: ReadonlyMap<DatasetId, number>): Set<string> => {
    const ids = new Set<string>();
    for (const [d, v] of map) {
      const rec = lk.versionByKey.get(`${d}@${v}`);
      if (rec && rec.producedBy !== 'source') ids.add(rec.producedBy);
    }
    return ids;
  };

  if (asOf.kind === 'time') {
    if (!Number.isSafeInteger(asOf.at) || asOf.at < 0) return { ok: false, reason: 'el instante de la consulta histórica no es un entero ≥ 0' };
    const map = new Map<DatasetId, number>();
    for (const [d, list] of lk.versionsOf) {
      let best = -1;
      for (const v of list) if (v.createdAt <= asOf.at && v.version > best) best = v.version;
      if (best >= 1) map.set(d, best);
    }
    const ids = new Set<string>();
    for (const r of run.runs) if (r.finishedAt <= asOf.at) ids.add(r.runId);
    return { ok: true, plan: { versionOf: map, runIds: ids } };
  }
  if (asOf.kind === 'version') {
    if (!isDatasetId(asOf.dataset) || !isPositiveInt(asOf.version)) return { ok: false, reason: 'la versión pedida no es válida' };
    const pinned = lk.versionByKey.get(`${asOf.dataset}@${asOf.version}`);
    if (!pinned) return { ok: false, reason: 'la versión pedida no existe' };
    if (resolution === 'naive-latest') {
      const map = latestPlan();
      map.set(asOf.dataset, asOf.version);
      return { ok: true, plan: { versionOf: map, runIds: runsUpTo(map) } };
    }
    const map = new Map<DatasetId, number>([[asOf.dataset, asOf.version]]);
    // Ancestros: entradas registradas por la ejecución que produjo cada versión (cierre transitivo).
    const work = [pinned];
    while (work.length > 0) {
      const v = work.pop() as (typeof work)[number];
      const producer = v.producedBy === 'source' ? undefined : lk.runById.get(v.producedBy);
      for (const input of producer?.inputs ?? []) {
        if (map.has(input.dataset)) continue;
        const rec = lk.versionByKey.get(`${input.dataset}@${input.version}`);
        if (!rec) continue;
        map.set(input.dataset, input.version);
        work.push(rec);
      }
    }
    // Descendientes: versiones cuyas entradas registradas pertenecen al conjunto fijado. Las ejecuciones se recorren en orden
    // cronológico, así que de cada dataset se toma la PRIMERA versión derivada (la más antigua que consumió lo fijado); nunca se
    // pisa una versión ya fijada (un ancestro o un descendiente anterior).
    let grew = true;
    while (grew) {
      grew = false;
      for (const r of run.runs) {
        if (r.status !== 'succeeded' || !r.inputs.some((i) => map.get(i.dataset) === i.version)) continue;
        for (const o of r.outputs) {
          if (map.has(o.dataset)) continue;
          map.set(o.dataset, o.version);
          grew = true;
        }
      }
    }
    // El resto, por tiempo (instante de creación de la versión fijada).
    for (const [d, list] of lk.versionsOf) {
      if (map.has(d)) continue;
      let best = -1;
      for (const v of list) if (v.createdAt <= pinned.createdAt && v.version > best) best = v.version;
      if (best >= 1) map.set(d, best);
    }
    return { ok: true, plan: { versionOf: map, runIds: runsUpTo(map) } };
  }
  return { ok: false, reason: 'el tipo de consulta histórica no es válido' };
}
