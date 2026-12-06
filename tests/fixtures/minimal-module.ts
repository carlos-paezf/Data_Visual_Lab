import { createElement } from 'react';
import type { CatalogEntry, SimulationModule, SimulationProps } from '../../src/platform/contracts';
import { ReplayHistory } from '../../src/shared/simulation/history';
import { Kernel } from '../../src/shared/simulation/kernel';

/**
 * Módulo mínimo de prueba. Comprueba que un segundo simulador se puede escribir solo con
 * `platform/contracts` y `shared/`, sin importar nada de `simulations/batch-vs-streaming`.
 * No está registrado en el catálogo de la biblioteca: el usuario no lo ve.
 *
 * Modelo propio (no es el de Batch vs. Stream): una cola de pedidos atendida por un cajero.
 */
export interface QueueOp { t: number; kind: 'arrive' | 'serve'; id: number }
export interface QueueState { waiting: number[]; served: number[] }

/** Prioridades del módulo: a igual instante, primero llega el pedido y después se atiende. */
const PRIO = { ARRIVE: 0, SERVE: 1 } as const;

export function simulateQueue(arrivals: number[], serviceMs: number): QueueOp[] {
  const kernel = new Kernel();
  const ops: QueueOp[] = [];
  let free = 0;
  arrivals.forEach((t, id) => kernel.at(t, PRIO.ARRIVE, () => {
    ops.push({ t: kernel.now, kind: 'arrive', id });
    const start = Math.max(kernel.now, free);
    free = start + serviceMs;
    kernel.at(free, PRIO.SERVE, () => ops.push({ t: kernel.now, kind: 'serve', id }));
  }));
  kernel.run(Number.MAX_SAFE_INTEGER);
  return ops;
}

export const queueHistory = (ops: QueueOp[]) => new ReplayHistory<QueueState, QueueOp>(
  ops,
  () => ({ waiting: [], served: [] }),
  (s, op) => {
    if (op.kind === 'arrive') s.waiting.push(op.id);
    else { s.waiting = s.waiting.filter((id) => id !== op.id); s.served.push(op.id); }
  },
);

function FixtureApp({ libraryHref }: SimulationProps) {
  const end = queueHistory(simulateQueue([0, 100, 200], 150)).seek(Infinity);
  return createElement('main', { className: 'app' },
    createElement('a', { href: libraryHref }, '‹ Biblioteca'),
    createElement('h1', null, 'Cola de pedidos'),
    createElement('p', { 'data-testid': 'served' }, `Atendidos: ${end.served.join(', ')}`));
}

export const fixtureModule: SimulationModule = {
  meta: {
    id: 'fixture-cola',
    title: 'Cola de pedidos (módulo de prueba)',
    term: 'Queue fixture',
    summary: 'Módulo mínimo usado solo en las pruebas para verificar el contrato de la plataforma.',
    topics: ['Contrato', 'Extensibilidad'],
  },
  load: async () => ({ default: FixtureApp }),
};

export const fixtureEntry: CatalogEntry = { status: 'available', module: fixtureModule };
