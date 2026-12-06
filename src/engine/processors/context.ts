import type { Kernel } from '../clock/kernel';
import type { Op, SimConfig, SimEvent, SimState } from '../types';
import type { WindowOperator } from '../windows/windows';

export type Emit = (op: Omit<Op, 'i' | 't'>) => Op;

/** Contexto compartido por las estrategias de una misma ejecución. */
export interface Ctx {
  k: Kernel;
  cfg: SimConfig;
  byId: Record<string, SimEvent>;
  state: SimState;
  emit: Emit;
  /** Operador de ventanas del pipeline de Streaming (si el escenario lo activa). */
  win?: WindowOperator;
}

/** Contrato común de una estrategia de procesamiento. */
export interface Strategy {
  arrive(e: SimEvent): void;
  crash(): void;
  recover(): void;
  arm(kind: 'loss' | 'lostAck'): void;
}

export const cop = (v: number) => `$${Math.round(v).toLocaleString('es-CO')}`;
export const sec = (ms: number) => `${(ms / 1000).toLocaleString('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 2 })} s`;
