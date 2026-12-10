/** Operación `validate`: regla `columna > min` (o `≥ min`). Las filas que no la cumplen quedan `rejected` (A2). */
import { ROW_ROLE } from '../contract';
import type { DatasetId, RuleSpec } from '../contract';
import type { Disposition } from '../types';
import { Csr, failedOutcome, succeeded } from './dispositions';
import type { OpOutcome, Row, Table } from './dispositions';
import type { OpSpec } from './specs';

export function runValidate(op: OpSpec, input: DatasetId, output: DatasetId, table: Table, rule: RuleSpec): OpOutcome {
  const idx = table.schema.indexOf(rule.column);
  if (idx < 0) return failedOutcome(op, 'column-not-found', table.rows.length, rule.column, rule);
  const rejectedDisposition: Disposition = { kind: 'rejected', ruleId: rule.id, ruleVersion: rule.version };
  const dispositions: Disposition[] = new Array<Disposition>(table.rows.length);
  const csr = new Csr();
  const rows: Row[] = [];
  let rejected = 0;
  for (let i = 0; i < table.rows.length; i++) {
    const row = table.rows[i];
    const v = row[idx];
    const ok = typeof v === 'number' && (rule.inclusive ? v >= rule.min : v > rule.min);
    if (ok) {
      dispositions[i] = { kind: 'passed' };
      rows.push(row);
      csr.add(0, i + 1, ROW_ROLE.VALUE | ROW_ROLE.FILTER);
      csr.endRow();
    } else {
      dispositions[i] = rejectedDisposition;
      rejected++;
    }
  }
  return succeeded(op, {
    inputRows: table.rows.length,
    outputRows: rows.length,
    rejected,
    rule,
    outputs: [{ dataset: output, table: { schema: table.schema, rows } }],
    prov: [{ op: op.kind, output, inputs: [input], offsets: csr.offsets, slots: csr.slots, ordinals: csr.ordinals, roleMasks: csr.roleMasks, dispositions: [dispositions] }],
  });
}
