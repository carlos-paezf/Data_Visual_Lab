/**
 * B1 · reproducción, lado motor (A10, I9): el estado en el paso k es el prefijo `seq ≤ k` de `events`.
 * Aquí se comprueba que el motor emite eventos que permiten ese prefijo: índice `opId → seq`, versiones creadas por
 * evento y ejecuciones cerradas. (`createStepPlayback` y `stateAt` son de B3.)
 */
import { describe, expect, it } from 'vitest';
import { formatVersionKey } from '../src/simulations/data-lineage/domain';
import type { PipelineRun, TraceEvent } from '../src/simulations/data-lineage/domain';
import { SCENARIO_IDS } from '../src/simulations/data-lineage/domain/data/scenario';
import { genConfig } from './dl-b1-gen';
import { ok, runOf } from './dl-b1-util';

/** Versiones existentes tras el paso k: las fuentes más las creadas por eventos `version` con seq ≤ k. */
function versionsAt(run: PipelineRun, k: number): string[] {
  const sources = run.versions.filter((v) => v.producedBy === 'source').map((v) => formatVersionKey(v));
  const created = run.events.filter((e): e is Extract<TraceEvent, { kind: 'version' }> => e.kind === 'version' && e.seq <= k).map((e) => formatVersionKey(e.ref));
  return [...sources, ...created];
}
const runs = [...SCENARIO_IDS.map((id) => runOf(id)), ...[11, 12, 13].map((s) => ok(genConfig(s, { epochs: 2 })))];

describe('eventos del motor como prefijo', () => {
  it('el prefijo es monótono: el conjunto de versiones solo crece al avanzar k', () => {
    for (const run of runs) {
      let prev = new Set<string>();
      for (let k = 0; k <= run.events.length; k++) {
        const now = new Set(versionsAt(run, k));
        for (const v of prev) expect(now.has(v)).toBe(true);
        prev = now;
      }
      expect(new Set(versionsAt(run, run.events.length))).toEqual(new Set(Object.keys(run.tables).filter((key) => run.versions.some((v) => formatVersionKey(v) === key))));
    }
  });
  it('saltar equivale a reproducir: calcular el estado en k de una vez coincide con acumular evento a evento', () => {
    for (const run of runs) {
      const acc: string[] = run.versions.filter((v) => v.producedBy === 'source').map((v) => formatVersionKey(v));
      for (let k = 1; k <= run.events.length; k++) {
        const e = run.events[k - 1];
        if (e.kind === 'version') acc.push(formatVersionKey(e.ref));
        expect(versionsAt(run, k)).toEqual(acc);
      }
    }
  });
  it('cada operación de cada ejecución aparece exactamente una vez como evento, en el orden de las ejecuciones', () => {
    for (const run of runs) {
      const seqOf = new Map<string, number>();
      for (const e of run.events) if (e.kind === 'op') seqOf.set(e.opId, e.seq);
      const all = run.runs.flatMap((r) => r.ops.map((o) => o.opId));
      expect(seqOf.size).toBe(all.length);
      const seqs = all.map((id) => seqOf.get(id) as number);
      expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    }
  });
  it('toda arista y toda procedencia apuntan a operaciones con evento (el prefijo puede filtrarlas)', () => {
    for (const run of runs) {
      const evented = new Set(run.events.filter((e) => e.kind === 'op').map((e) => (e.kind === 'op' ? e.opId : '')));
      for (const edge of run.emitted.edges) for (const ev of edge.evidence) expect(evented.has(ev.opId), edge.id).toBe(true);
      for (const p of run.provenance) expect(evented.has(p.opId), p.opId).toBe(true);
    }
  });
  it('run-start y run-end se emparejan y llevan los instantes de la ejecución', () => {
    for (const run of runs) {
      for (const r of run.runs) {
        const start = run.events.find((e) => e.kind === 'run-start' && e.runId === r.runId);
        const end = run.events.find((e) => e.kind === 'run-end' && e.runId === r.runId);
        expect(start?.at).toBe(r.startedAt);
        expect(end?.at).toBe(r.finishedAt);
        expect((start?.seq ?? 0) < (end?.seq ?? 0)).toBe(true);
      }
    }
  });
});
