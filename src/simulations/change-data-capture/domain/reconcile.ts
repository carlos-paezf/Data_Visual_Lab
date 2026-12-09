import type { ExpectedRow, ExpectedState, ReconRow, ReconStatus, Reconciliation, Run, TargetRow } from './types';
import { stateAt } from './state';
import { checkedAdd, type NumCheck } from '../../../shared/numeric';

function entriesOf(expected: ExpectedState): Array<[string, ExpectedRow]> {
  return expected instanceof Map ? [...expected.entries()] : Object.keys(expected).map((k) => [k, (expected as Record<string, ExpectedRow>)[k]]);
}

export interface ReconcileOptions {
  /** Claves con eventos confirmados aún no aplicados dentro del corte. */
  pendingKeys?: Iterable<string>;
  /** Si está presente no se emite veredicto (destino bloqueado o en recovery-required). */
  notEvaluable?: string | null;
}

/** Términos de importe de filas del destino (misma lectura tolerante que antes: nulo o no finito aporta 0). */
function importeTerm(v: unknown): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : 0;
  return Number.isFinite(n) ? n : 0;
}

const ZERO: Record<ReconStatus, number> = { match: 0, missing: 0, extra: 0, different: 0, duplicate: 0, pending: 0 };

/**
 * Reconciliación por clave (D.10, A8) entre un estado esperado EXTERNO (oráculo) y el destino.
 * Nunca calcula el esperado con el estado de origen del motor.
 */
export function reconcile(expected: ExpectedState, target: Readonly<Record<string, readonly TargetRow[]>>, opts: ReconcileOptions = {}): Reconciliation {
  if (opts.notEvaluable) return { verdict: 'not-evaluable', reason: opts.notEvaluable, rows: [], counts: null, aggregates: null };
  const pend = new Set(opts.pendingKeys ?? []);
  const exp = new Map(entriesOf(expected));
  const rows: ReconRow[] = [];
  const counts = { ...ZERO };
  const push = (key: string, status: ReconStatus, e: ExpectedRow | null, actual: readonly TargetRow[]): void => {
    rows.push({ key, status, expected: e, actual });
    counts[status]++;
  };
  const keys = [...new Set([...exp.keys(), ...Object.keys(target)])].sort();
  let actualRows = 0;
  // Sumas comprobadas (política numérica): si un término o el total no es un entero seguro no hay agregado (nunca 0).
  let actualSum: NumCheck = { ok: true, value: 0 };
  let expectedSum: NumCheck = { ok: true, value: 0 };
  const add = (acc: NumCheck, term: number): NumCheck => (acc.ok ? checkedAdd(acc.value, term) : acc);
  for (const key of keys) {
    const e = exp.get(key) ?? null;
    const actual = target[key] ?? [];
    actualRows += actual.length;
    for (const r of actual) actualSum = add(actualSum, importeTerm(r.importe));
    if (e) expectedSum = add(expectedSum, e.importe);
    let status: ReconStatus;
    if (e === null) status = actual.length > 0 ? 'extra' : 'match';
    else if (actual.length === 0) status = 'missing';
    else if (actual.length > 1) status = 'duplicate';
    else {
      const a = actual[0];
      status = a.cliente === e.cliente && a.importe === e.importe && (a.rowVersion === null || a.rowVersion === e.rowVersion) ? 'match' : 'different';
    }
    if (status !== 'match' && status !== 'duplicate' && pend.has(key)) status = 'pending';
    if (e === null && status === 'match') continue;
    push(key, status, e, actual);
  }
  const diff: NumCheck = actualSum.ok && expectedSum.ok ? checkedAdd(actualSum.value, -expectedSum.value) : { ok: false, reason: 'un total no está disponible' };
  if (!actualSum.ok || !expectedSum.ok || !diff.ok) {
    const why = !actualSum.ok ? `total del destino: ${actualSum.reason}` : !expectedSum.ok ? `total esperado: ${expectedSum.reason}` : `diferencia: ${(diff as { reason: string }).reason}`;
    return { verdict: 'not-evaluable', reason: `no se puede calcular el agregado en COP de forma exacta (${why}); no es 0, no está disponible`, rows: [], counts: null, aggregates: null };
  }
  return {
    verdict: 'evaluated',
    reason: null,
    rows,
    counts,
    aggregates: { expectedRows: exp.size, actualRows, expectedSum: expectedSum.value, actualSum: actualSum.value, diffCOP: diff.value },
  };
}

/** Reconciliación en la posición `k` de una ejecución, con claves pendientes y no evaluable derivados del estado. */
export function reconcileAt(run: Run, k: number, expected: ExpectedState): Reconciliation {
  const s = stateAt(run, k);
  let notEvaluable: string | null = null;
  if (s.connector.status === 'recovery-required') notEvaluable = 'conector en recovery-required: la posición necesaria ya no existe; se exige nuevo snapshot';
  else if (s.consumer.status === 'blocked') notEvaluable = 'destino bloqueado por un evento con esquema incompatible: no se emite veredicto';
  return reconcile(expected, s.target.rows, { pendingKeys: Object.keys(s.pending), notEvaluable });
}
