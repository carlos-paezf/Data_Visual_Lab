/**
 * Ejecución de una operación del pipeline (línea B1): `ingest`, `consume` y el despacho al resto.
 * Cada operación es una función pura de sus tablas de entrada: no toca el reloj, el azar ni el estado global.
 */
import { ROW_ROLE } from '../contract';
import type { DedupePolicy, RuleSpec } from '../contract';
import type { EngineHooks } from '../types';
import { runAggregate } from './aggregate';
import { runDedupe } from './dedupe';
import { Csr, failedOutcome, passedList, skippedOutcome, succeeded } from './dispositions';
import type { JoinPairs, OpOutcome, Table } from './dispositions';
import { runIndicator } from './indicators';
import { runJoin } from './join';
import { runProject } from './project';
import { runValidate } from './validate';
import { dedupeKeyOf } from './specs';
import type { OpSpec, ProcessSpec } from './specs';

export interface OpEnv {
  /** Incidente 10: Gold conserva documento. */
  readonly restrictedToGold: boolean;
  readonly table: (dataset: ProcessSpec['inputs'][number]) => Table | undefined;
  readonly rule: RuleSpec;
  readonly policy: DedupePolicy;
  readonly hooks: EngineHooks | undefined;
}

/** Ingesta: copia la fuente tal cual (el esquema no se valida aquí; lo hace la primera operación que consume cada columna). */
function runIngest(op: OpSpec, proc: ProcessSpec, table: Table): OpOutcome {
  const csr = new Csr();
  for (let i = 0; i < table.rows.length; i++) {
    csr.add(0, i + 1, ROW_ROLE.VALUE);
    csr.endRow();
  }
  const output = proc.outputs[0];
  return succeeded(op, {
    inputRows: table.rows.length,
    outputRows: table.rows.length,
    outputs: [{ dataset: output, table }],
    prov: [{ op: op.kind, output, inputs: [proc.inputs[0]], offsets: csr.offsets, slots: csr.slots, ordinals: csr.ordinals, roleMasks: csr.roleMasks, dispositions: [passedList(table.rows.length)] }],
  });
}

/** Consumo: lee indicadores; no escribe nada ni emite procedencia por fila. */
function runConsume(op: OpSpec, proc: ProcessSpec, env: OpEnv): OpOutcome {
  const wanted = op.name === 'consume-reporte' ? proc.inputs.slice(0, 1) : proc.inputs;
  let rows = 0;
  for (const ds of wanted) {
    const t = env.table(ds);
    if (!t) return failedOutcome(op, 'source-unavailable', rows);
    rows += t.rows.length;
  }
  return succeeded(op, { inputRows: rows, outputRows: 0 });
}

/**
 * Despacha una operación. `scratch.pairs` pasa los pares del join a `project` dentro de la misma ejecución.
 * Las operaciones nunca lanzan: un defecto de datos es un `OpOutcome` fallido con motivo cerrado.
 */
export function runOp(proc: ProcessSpec, op: OpSpec, env: OpEnv, scratch: { pairs?: JoinPairs }): OpOutcome {
  const need = (i: number): Table | undefined => env.table(proc.inputs[i]);
  const t0 = need(0);
  if (!t0) return failedOutcome(op, 'source-unavailable', 0);
  switch (op.kind) {
    case 'ingest':
      return runIngest(op, proc, t0);
    case 'validate':
      return runValidate(op, proc.inputs[0], proc.outputs[0], t0, env.rule);
    case 'dedupe':
      return runDedupe(op, proc.inputs[0], proc.outputs[0], t0, dedupeKeyOf(proc), env.policy, env.hooks?.skipDedupe === true);
    case 'join': {
      const dim = need(1);
      if (!dim) return failedOutcome(op, 'source-unavailable', t0.rows.length);
      const out = runJoin(op, proc.inputs[0], proc.inputs[1], proc.outputs[0], t0, dim);
      if (out.pairs) scratch.pairs = out.pairs;
      return out;
    }
    case 'project': {
      const dim = need(1);
      if (!dim || !scratch.pairs) return skippedOutcome(op, 'upstream-failed');
      return runProject(op, proc.outputs[0], scratch.pairs, t0, dim);
    }
    case 'aggregate':
      return runAggregate(op, proc.inputs[0], proc.outputs[0], t0, env.restrictedToGold);
    case 'compute':
      return runIndicator(op, proc.inputs[0], op.name === 'total' ? proc.outputs[0] : proc.outputs[1], t0);
    case 'consume':
      return runConsume(op, proc, env);
    default:
      return failedOutcome(op, 'schema-mismatch', 0);
  }
}
