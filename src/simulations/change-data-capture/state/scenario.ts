import type { ChapterVariant, Facts, StrategyFacts, StrategySpec } from '../content/chapters/common';
import {
  metricsAt, reconcileAt, runScenario, SCRIPTS, stateAt,
  type ExpectedRow, type Metric, type Reconciliation, type Run, type SourceScript,
} from '../domain';
import { expectedState, type OracleScript } from '../domain/reference';

/** Estado esperado del oráculo por clave. */
export type ExpectedRows = Readonly<Record<string, ExpectedRow>>;

/** Ejecución de una estrategia del capítulo. */
export interface StrategyRun {
  readonly spec: StrategySpec;
  readonly run: Run;
}

/** Todas las ejecuciones de una variante (el motor es determinista: se calcula una vez por variante y nunca en render). */
export interface CdcRun {
  readonly variant: ChapterVariant;
  readonly script: SourceScript;
  readonly strategies: readonly StrategyRun[];
  readonly primary: StrategyRun;
  readonly facts: Facts;
}

const cache = new Map<string, CdcRun>();
const expectedCache = new Map<string, ExpectedRows>();

/**
 * Clave de caché de una variante: todo lo que cambia el resultado de `runVariant` (guion, estrategia que conduce la reproducción
 * y, por estrategia, identificador, rótulo y configuración). Dos variantes con las mismas estrategias pero distinto `primary`
 * no pueden compartir entrada. `id`, `label` y `note` de la variante no afectan a la ejecución y no entran en la clave.
 */
export const variantKey = (v: Pick<ChapterVariant, 'scriptId' | 'strategies' | 'primary'>): string =>
  JSON.stringify([v.scriptId, v.primary ?? v.strategies[0]?.id ?? null, v.strategies.map((s) => [s.id, s.label, s.lockedLabel ?? null, s.config])]);

/** Estado esperado del oráculo (independiente del motor) en el instante virtual `at`. */
export function expectedAt(script: SourceScript, at: number): ExpectedRows {
  const key = `${script.id}@${at}`;
  let e = expectedCache.get(key);
  if (!e) {
    e = expectedState(script as unknown as OracleScript, { at }).rows;
    expectedCache.set(key, e);
  }
  return e;
}

const sumRows = (rows: Readonly<Record<string, readonly { importe: number | string | null }[]>>): number =>
  Object.values(rows).reduce((n, list) => n + list.reduce((m, r) => m + (typeof r.importe === 'number' ? r.importe : 0), 0), 0);
const countRows = (rows: Readonly<Record<string, readonly unknown[]>>): number => Object.values(rows).reduce((n, l) => n + l.length, 0);
const metric = (ms: readonly Metric[], id: string): number | null => ms.find((m) => m.id === id)?.value ?? null;

function strategyFacts(sr: StrategyRun, script: SourceScript): StrategyFacts {
  const k = sr.run.operations.length;
  const s = stateAt(sr.run, k);
  const exp = expectedAt(script, sr.run.cut.at);
  const rec: Reconciliation = reconcileAt(sr.run, k, exp);
  const ms = metricsAt(sr.run, k, exp);
  const keysByStatus: Partial<Record<string, string[]>> = {};
  for (const r of rec.rows) (keysByStatus[r.status] ??= []).push(r.key);
  return {
    id: sr.spec.id, label: sr.spec.label, rows: countRows(s.target.rows), sum: sumRows(s.target.rows),
    diffCOP: rec.aggregates ? rec.aggregates.diffCOP : null, counts: rec.counts, keysByStatus: keysByStatus as StrategyFacts['keysByStatus'],
    rowsRead: metric(ms, 'transfer.rowsRead'), eventsApplied: metric(ms, 'events.applied'), operations: k,
  };
}

/** Ejecuta (con caché) todas las estrategias de una variante y deriva sus cifras del motor y del oráculo. */
export function runVariant(variant: ChapterVariant): CdcRun {
  const key = variantKey(variant);
  const hit = cache.get(key);
  if (hit) return hit;
  const script = SCRIPTS[variant.scriptId];
  if (!script) throw new Error(`Guion desconocido: ${variant.scriptId}`);
  const strategies = variant.strategies.map((spec) => ({ spec, run: runScenario(script, spec.config) }));
  const primary = strategies.find((s) => s.spec.id === (variant.primary ?? variant.strategies[0].id)) ?? strategies[0];
  const cutAt = Math.max(...strategies.map((s) => s.run.cut.at));
  const exp = expectedAt(script, cutAt);
  const sf = strategies.map((s) => strategyFacts(s, script));
  const rows = Object.values(exp);
  // Cambio neto por transacción: suma de importes tras confirmar menos la suma antes (estado del oráculo en su `endAt`).
  const netByTx: Record<string, number> = {};
  const sumAt = (at: number): number => Object.values(expectedAt(script, at)).reduce((n, r) => n + r.importe, 0);
  let prev = sumAt(script.initialAt);
  for (const t of [...script.transactions].sort((a, b) => a.endAt - b.endAt)) {
    const cur = sumAt(t.endAt);
    netByTx[t.txId] = cur - prev;
    prev = cur;
  }
  const committed = [...script.transactions].filter((t) => t.outcome === 'commit').sort((a, b) => a.endAt - b.endAt).map((t) => t.txId);
  const aborted = script.transactions.filter((t) => t.outcome === 'rollback').map((t) => t.txId);
  const facts: Facts = {
    cutAt, expectedRows: rows.length, expectedSum: rows.reduce((n, r) => n + r.importe, 0), committed, aborted, strategies: sf,
    primary: sf[strategies.indexOf(primary)], netByTx,
    initialRows: script.initial.length, initialSum: script.initial.reduce((n, r) => n + r.importe, 0),
  };
  const made: CdcRun = { variant, script, strategies, primary, facts };
  cache.set(key, made);
  return made;
}

/** Posición (1-based, número de operaciones aplicadas) de otra ejecución en el mismo instante virtual `clock`. */
export function positionAtClock(run: Run, clock: number): number {
  const ops = run.operations;
  let lo = 0;
  let hi = ops.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ops[mid].at <= clock) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export const stepsOf = (variant: ChapterVariant): number => runVariant(variant).primary.run.operations.length;
