import type { Kernel } from '../../../../shared/simulation/kernel';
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

// Formateadores reutilizados: `toLocaleString` crea uno nuevo en cada llamada y el motor redacta una nota por operación.
const COP_FMT = new Intl.NumberFormat('es-CO');
const SEC_FMT = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
export const cop = (v: number) => `$${COP_FMT.format(Math.round(v))}`;
export const sec = (ms: number) => `${SEC_FMT.format(ms / 1000)} s`;
