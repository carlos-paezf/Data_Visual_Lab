/**
 * Guion paso a paso (A10): un paso por evento de la traza, con texto en español derivado de la ejecución. Los textos citan
 * nombres de procesos, operaciones y datasets, nunca valores de celda (I13). Función pura de la ejecución.
 */
import type { PipelineRun } from './types';

export interface Step {
  /** Número de secuencia del evento (1-based); coincide con `stateAt(run, seq)`. */
  readonly seq: number;
  readonly kind: 'run-start' | 'op' | 'version' | 'run-end';
  readonly runId: string | null;
  readonly title: string;
  readonly detail: string;
}

const OP_LABEL: Readonly<Record<string, string>> = {
  ingest: 'Ingesta',
  validate: 'Validación',
  dedupe: 'Deduplicación',
  join: 'Integración (join)',
  project: 'Proyección',
  aggregate: 'Agregación',
  compute: 'Cálculo de indicador',
  consume: 'Consumo',
};

/** Pasos de la ejecución; vacío si no hay eventos. */
export function buildSteps(run: Pick<PipelineRun, 'events' | 'runs'>): readonly Step[] {
  const runById = new Map(run.runs.map((r) => [r.runId, r]));
  const runOfOp = (opId: string): string => opId.split('/')[0];
  return run.events.map((e): Step => {
    switch (e.kind) {
      case 'run-start': {
        const r = runById.get(e.runId);
        return { seq: e.seq, kind: e.kind, runId: e.runId, title: `Inicia ${r?.processId ?? e.runId}`, detail: r ? `Ejecución ${e.runId} (época ${r.epoch}): ${r.status === 'skipped' ? 'se omite' : 'empieza'}.` : `Ejecución ${e.runId}.` };
      }
      case 'op': {
        const rid = runOfOp(e.opId);
        const op = runById.get(rid)?.ops.find((o) => o.opId === e.opId);
        const name = op ? (OP_LABEL[op.op] ?? op.op) : 'Operación';
        const outcome = !op ? '' : op.status === 'failed' ? ` Falla: ${op.reason ?? 'causa no informada'}.` : op.status === 'skipped' ? ' Se omite.' : ` Procesa ${op.inputRows} fila(s) y produce ${op.outputRows}.`;
        return { seq: e.seq, kind: e.kind, runId: rid, title: name, detail: `${e.opId}.${outcome}` };
      }
      case 'version':
        return { seq: e.seq, kind: e.kind, runId: null, title: `Nueva versión de ${e.ref.dataset}`, detail: `${e.ref.dataset} pasa a la versión ${e.ref.version}.` };
      case 'run-end': {
        const r = runById.get(e.runId);
        return { seq: e.seq, kind: e.kind, runId: e.runId, title: `Termina ${r?.processId ?? e.runId}`, detail: r ? `La ejecución ${e.runId} termina como «${r.status}».` : `Termina ${e.runId}.` };
      }
    }
  });
}
