import { buildTimeline, engineConfirmedState, reconcileAt, runScenario, stateAt, SCRIPTS } from '../src/simulations/change-data-capture/domain';
import type { ExpectedState, MutationHooks, PipelineConfig, Reconciliation, Run, SourceScript } from '../src/simulations/change-data-capture/domain';

/** Estado esperado para pruebas internas: confirmado del origen del motor al corte de la ejecución (solo tests del motor). */
export function expectedOf(script: SourceScript, run: Run): ExpectedState {
  const tl = buildTimeline(script, { appSkipsUpdatedAt: [] }, run.cut.at);
  return engineConfirmedState(tl);
}

export function go(scriptId: string | SourceScript, config: PipelineConfig, hooks?: MutationHooks): { script: SourceScript; run: Run } {
  const script = typeof scriptId === 'string' ? SCRIPTS[scriptId] : scriptId;
  return { script, run: runScenario(script, config, hooks) };
}

export function finalRecon(script: SourceScript, run: Run): Reconciliation {
  return reconcileAt(run, run.operations.length, expectedOf(script, run));
}

export const endState = (run: Run) => stateAt(run, run.operations.length);

export function targetSummary(run: Run): { rows: number; sum: number; keys: string[] } {
  const s = endState(run);
  let rows = 0;
  let sum = 0;
  for (const list of Object.values(s.target.rows)) {
    for (const r of list) {
      rows++;
      sum += Number(r.importe);
    }
  }
  return { rows, sum, keys: Object.keys(s.target.rows).sort() };
}

export const opsOf = (run: Run, id: string) => run.operations.filter((o) => `${o.actor}.${o.kind}` === id);
export const CDC: PipelineConfig = { strategy: 'log-cdc' };
