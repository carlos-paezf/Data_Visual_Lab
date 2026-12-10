/**
 * Operación `dedupe`: conserva UNA fila por clave entre las filas que llegan (todas válidas: la validación va antes, A2).
 * `keep-first` conserva la de menor ordinal y `keep-last` la de mayor. Las demás quedan `duplicate` (con `exact` según
 * coincida todo el contenido: si no, es un duplicado contradictorio). Gancho `skipDedupe`: no deduplica (mutación).
 */
import { ROW_ROLE } from '../contract';
import type { DatasetId, DedupePolicy } from '../contract';
import type { Disposition } from '../types';
import { Csr, PASSED, failedOutcome, keyOf, passedList, rowsEqual, succeeded } from './dispositions';
import type { OpOutcome, Row, Table } from './dispositions';
import type { OpSpec } from './specs';

export function runDedupe(
  op: OpSpec,
  input: DatasetId,
  output: DatasetId,
  table: Table,
  keyColumn: string,
  policy: DedupePolicy,
  skip: boolean,
): OpOutcome {
  const idx = table.schema.indexOf(keyColumn);
  if (idx < 0) return failedOutcome(op, 'column-not-found', table.rows.length, keyColumn);
  const n = table.rows.length;
  const dispositions: Disposition[] = skip ? passedList(n) : new Array<Disposition>(n);
  const csr = new Csr();
  const rows: Row[] = [];
  let duplicates = 0;
  if (skip) {
    for (let i = 0; i < n; i++) {
      rows.push(table.rows[i]);
      csr.add(0, i + 1, ROW_ROLE.VALUE);
      csr.endRow();
    }
  } else {
    const survivorOf = new Map<string, number>(); // clave → índice (0-based) de la fila superviviente
    for (let i = 0; i < n; i++) {
      const k = keyOf(table.rows[i][idx]);
      if (!survivorOf.has(k) || policy === 'keep-last') survivorOf.set(k, i);
    }
    for (let i = 0; i < n; i++) {
      const s = survivorOf.get(keyOf(table.rows[i][idx])) as number;
      if (s === i) {
        dispositions[i] = PASSED;
        rows.push(table.rows[i]);
        csr.add(0, i + 1, ROW_ROLE.VALUE);
        csr.endRow();
      } else {
        dispositions[i] = { kind: 'duplicate', ofOrdinal: s + 1, exact: rowsEqual(table.rows[i], table.rows[s]) };
        duplicates++;
      }
    }
  }
  return succeeded(op, {
    inputRows: n,
    outputRows: rows.length,
    duplicates,
    outputs: [{ dataset: output, table: { schema: table.schema, rows } }],
    prov: [{ op: op.kind, output, inputs: [input], offsets: csr.offsets, slots: csr.slots, ordinals: csr.ordinals, roleMasks: csr.roleMasks, dispositions: [dispositions] }],
  });
}
