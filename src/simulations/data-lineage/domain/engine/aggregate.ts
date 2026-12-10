/**
 * Operación `aggregate`: `GROUP BY ciudad` con `SUM(importe_cop)` y `COUNT(*)`. Solo emite grupos con filas: un grupo
 * vacío está AUSENTE, nunca 0 (I14). Los grupos salen en el orden de primera aparición (determinista).
 * La suma es comprobada (`shared/numeric`): fuera del rango seguro, la operación falla con `schema-mismatch`.
 */
import { ROW_ROLE } from '../contract';
import type { DatasetId } from '../contract';
import { checkedAdd } from '../../../../shared/numeric';
import { Csr, failedOutcome, keyOf, passedList, succeeded } from './dispositions';
import type { OpOutcome, Row, Table } from './dispositions';
import { GOLD_SCHEMA } from './specs';
import type { OpSpec } from './specs';
import type { Scalar } from '../contract';

export function runAggregate(op: OpSpec, input: DatasetId, output: DatasetId, table: Table): OpOutcome {
  const ic = table.schema.indexOf('ciudad');
  const ia = table.schema.indexOf('importe_cop');
  if (ic < 0) return failedOutcome(op, 'column-not-found', table.rows.length, 'ciudad');
  if (ia < 0) return failedOutcome(op, 'column-not-found', table.rows.length, 'importe_cop');
  const groupIndex = new Map<string, number>();
  const cities: Scalar[] = [];
  const sums: number[] = [];
  const members: number[][] = [];
  for (let i = 0; i < table.rows.length; i++) {
    const amount = table.rows[i][ia];
    if (typeof amount !== 'number') return failedOutcome(op, 'schema-mismatch', table.rows.length, 'importe_cop');
    const city = table.rows[i][ic];
    const k = keyOf(city);
    let g = groupIndex.get(k);
    if (g === undefined) {
      g = cities.length;
      groupIndex.set(k, g);
      cities.push(city);
      sums.push(0);
      members.push([]);
    }
    const next = checkedAdd(sums[g], amount);
    if (!next.ok) return failedOutcome(op, 'schema-mismatch', table.rows.length, 'importe_cop');
    sums[g] = next.value;
    members[g].push(i + 1);
  }
  const csr = new Csr();
  const rows: Row[] = [];
  for (let g = 0; g < cities.length; g++) {
    rows.push([cities[g], sums[g], members[g].length]);
    for (const o of members[g]) csr.add(0, o, ROW_ROLE.VALUE | ROW_ROLE.GROUP_KEY);
    csr.endRow();
  }
  return succeeded(op, {
    inputRows: table.rows.length,
    outputRows: rows.length,
    outputs: [{ dataset: output, table: { schema: GOLD_SCHEMA, rows } }],
    prov: [{ op: op.kind, output, inputs: [input], offsets: csr.offsets, slots: csr.slots, ordinals: csr.ordinals, roleMasks: csr.roleMasks, dispositions: [passedList(table.rows.length)] }],
  });
}
