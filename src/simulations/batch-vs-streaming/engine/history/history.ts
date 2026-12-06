import { lastIndexAtTime, ReplayHistory } from '../../../../shared/simulation/history';
import { applyOp, createState } from '../state';
import type { Op, SimState, Trace } from '../types';

/** Historial de este módulo: el genérico de la plataforma con el estado y `applyOp` del motor. */
export class History extends ReplayHistory<SimState, Op> {
  constructor(trace: Trace) {
    super(trace.ops, () => createState(trace.config), (state, op) => applyOp(state, op, trace.byId, trace.config.dedup));
  }
}

/** Último índice de operación con t ≤ time (-1 si no hay ninguna). */
export const indexAtTime = (trace: Trace, time: number): number => lastIndexAtTime(trace.ops, time);
