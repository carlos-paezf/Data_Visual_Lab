/**
 * Operación `project` de Silver (A6): `cliente → cliente_id` (renombre), `mes = substr(fecha, 1, 7)` (cálculo) y
 * `ciudad`/`documento` copiados de la dimensión. `documento` es restringido y llega a Silver, no a Gold.
 * Es uno a uno con la salida del join (no cambia el número de filas).
 */
import type { DatasetId } from '../contract';
import { SILVER_SCHEMA } from './specs';
import type { OpSpec } from './specs';
import { failedOutcome, succeeded } from './dispositions';
import type { JoinPairs, OpOutcome, Row, Table } from './dispositions';
import type { Scalar } from '../contract';

const LEFT_COLUMNS = ['txn', 'cliente', 'importe_cop', 'fecha'] as const;
const DIM_COLUMNS = ['ciudad', 'documento'] as const;

export function runProject(op: OpSpec, output: DatasetId, pairs: JoinPairs, left: Table, dim: Table): OpOutcome {
  const n = pairs.left.length;
  for (const c of LEFT_COLUMNS) if (!left.schema.includes(c)) return failedOutcome(op, 'column-not-found', n, c);
  for (const c of DIM_COLUMNS) if (!dim.schema.includes(c)) return failedOutcome(op, 'column-not-found', n, c);
  const [it, ic, ii, iff] = LEFT_COLUMNS.map((c) => left.schema.indexOf(c));
  const [dc, dd] = DIM_COLUMNS.map((c) => dim.schema.indexOf(c));
  const rows: Row[] = new Array<Row>(n);
  for (let k = 0; k < n; k++) {
    const l = left.rows[pairs.left[k] - 1];
    const d = dim.rows[pairs.dim[k] - 1];
    const fecha: Scalar = l[iff];
    rows[k] = [l[it], l[ic], l[ii], fecha, typeof fecha === 'string' ? fecha.slice(0, 7) : null, d[dc], d[dd]];
  }
  return succeeded(op, { inputRows: n, outputRows: n, outputs: [{ dataset: output, table: { schema: SILVER_SCHEMA, rows } }] });
}
