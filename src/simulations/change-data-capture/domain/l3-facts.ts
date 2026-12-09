import { boundaryAt } from './l3-boundary';
import { checkpointAt } from './l3-checkpoint';
import { orderingAt } from './l3-order';
import { consumerLog } from './run';
import { stateAt } from './state';
import type { Run } from './types';
import { dict } from './util';

/** Cifras de una ejecución completa que usan las conclusiones y preguntas de L3 (todas derivadas del `Run`, nunca escritas a mano). */
export interface RunSummary {
  readonly rows: number;
  readonly sum: number;
  /** Filas por clave en el destino (más de una solo con `append`). */
  readonly copies: Readonly<Record<string, number>>;
  /** Importe vigente (última fila) por clave; ausente si la clave no está. */
  readonly value: Readonly<Record<string, number>>;
  readonly arrivalsLate: number;
  readonly repeatedDeliveries: number;
  readonly applied: number;
  readonly discardedStale: number;
  readonly discardedDuplicate: number;
  readonly interrupted: number;
  readonly redeliveries: number;
  /** Aplicaciones del mismo cambio (clave y versión) por encima de la primera. */
  readonly repeatedEffects: number;
  /** Offsets que el checkpoint acredita sin efecto en el destino al final. */
  readonly creditedWithoutEffect: readonly number[];
  readonly crashes: number;
  readonly targetCommits: number;
  /** Commits tras los cuales alguna transacción quedó a medias en el destino. */
  readonly partialCommits: number;
  readonly partialLabels: readonly string[];
  readonly checkpointOffset: number | null;
}

export function summarize(run: Run): RunSummary {
  const k = run.operations.length;
  const s = stateAt(run, k);
  const copies = dict<number>();
  const value = dict<number>();
  let rows = 0;
  let sum = 0;
  for (const [key, list] of Object.entries(s.target.rows)) {
    copies[key] = list.length;
    rows += list.length;
    for (const r of list) sum += typeof r.importe === 'number' ? r.importe : 0;
    const last = list[list.length - 1];
    if (last && typeof last.importe === 'number') value[key] = last.importe;
  }
  const ord = orderingAt(run, k);
  const log = consumerLog(run, k);
  const ck = checkpointAt(run, k);
  const bd = boundaryAt(run, k);
  const partial = bd.commits.filter((c) => c.partial.length > 0);
  return {
    rows, sum, copies, value, arrivalsLate: ord.late, repeatedDeliveries: ord.repeated,
    applied: log.filter((e) => e.outcome === 'applied').length, discardedStale: log.filter((e) => e.outcome === 'skipped-stale').length,
    discardedDuplicate: log.filter((e) => e.outcome === 'skipped-duplicate').length, interrupted: log.filter((e) => e.outcome === 'superseded').length,
    redeliveries: log.filter((e) => e.delivery === 'redelivery').length, repeatedEffects: ck.repeatedEffects,
    creditedWithoutEffect: ck.creditedWithoutEffect.map((c) => c.offset), crashes: ck.crashes, targetCommits: bd.commits.length,
    partialCommits: partial.length, partialLabels: [...new Set(partial.flatMap((c) => c.partial.map((p) => `${p.txId} ${p.applied}/${p.size}`)))],
    checkpointOffset: ck.consumerOffset,
  };
}
