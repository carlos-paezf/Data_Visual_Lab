/**
 * Operaciones `compute` (indicadores): `total` = SUM(gold.total_cop) y `by-city` = copia ciudad → total.
 * Con Gold vacío, `total_ventas` queda SIN FILAS (ausente): nunca se fabrica un 0 (I14).
 */
import { ROW_ROLE } from '../contract';
import type { DatasetId } from '../contract';
import { checkedAdd } from '../../../../shared/numeric';
import { Csr, failedOutcome, passedList, succeeded } from './dispositions';
import type { OpOutcome, Row, Table } from './dispositions';
import { IND_CITY_SCHEMA, IND_TOTAL_SCHEMA } from './specs';
import type { OpSpec } from './specs';

export function runIndicator(op: OpSpec, input: DatasetId, output: DatasetId, table: Table): OpOutcome {
  const ic = table.schema.indexOf('ciudad');
  const it = table.schema.indexOf('total_cop');
  const n = table.rows.length;
  const csr = new Csr();
  const rows: Row[] = [];
  if (op.name === 'total') {
    if (it < 0) return failedOutcome(op, 'column-not-found', n, 'total_cop');
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const v = table.rows[i][it];
      if (typeof v !== 'number') return failedOutcome(op, 'schema-mismatch', n, 'total_cop');
      const next = checkedAdd(sum, v);
      if (!next.ok) return failedOutcome(op, 'schema-mismatch', n, 'total_cop');
      sum = next.value;
      csr.add(0, i + 1, ROW_ROLE.VALUE);
    }
    if (n > 0) {
      rows.push([sum]);
      csr.endRow();
    }
  } else {
    if (ic < 0) return failedOutcome(op, 'column-not-found', n, 'ciudad');
    if (it < 0) return failedOutcome(op, 'column-not-found', n, 'total_cop');
    for (let i = 0; i < n; i++) {
      rows.push([table.rows[i][ic], table.rows[i][it]]);
      csr.add(0, i + 1, ROW_ROLE.VALUE);
      csr.endRow();
    }
  }
  return succeeded(op, {
    inputRows: n,
    outputRows: rows.length,
    outputs: [{ dataset: output, table: { schema: op.name === 'total' ? IND_TOTAL_SCHEMA : IND_CITY_SCHEMA, rows } }],
    prov: [{ op: op.kind, output, inputs: [input], offsets: csr.offsets, slots: csr.slots, ordinals: csr.ordinals, roleMasks: csr.roleMasks, dispositions: [passedList(n)] }],
  });
}
