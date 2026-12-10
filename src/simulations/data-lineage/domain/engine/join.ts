/**
 * Operación `join` (lado izquierdo = hechos, derecho = dimensión, por `cliente`). Una fila sin pareja queda `orphan`.
 * Una fila con m ≥ 2 parejas produce m filas de salida: multiplicidad declarada (fan-out, incidente 4), contada en
 * `fanOutExtra`. Conservación (I12): entradas = sobrevivientes + huérfanas; salidas = sobrevivientes + fanOutExtra.
 * La proyección a Silver la hace `project` con los pares que deja esta operación.
 */
import { ROW_ROLE } from '../contract';
import type { DatasetId } from '../contract';
import { MAX_DERIVED_ROWS } from '../limits';
import type { Disposition } from '../types';
import { Csr, PASSED, failedOutcome, keyOf, passedList, succeeded } from './dispositions';
import type { OpOutcome, Table } from './dispositions';
import type { OpSpec } from './specs';

export const JOIN_KEY = 'cliente';

export function runJoin(op: OpSpec, leftDs: DatasetId, dimDs: DatasetId, output: DatasetId, left: Table, dim: Table): OpOutcome {
  const li = left.schema.indexOf(JOIN_KEY);
  const di = dim.schema.indexOf(JOIN_KEY);
  if (li < 0 || di < 0) return failedOutcome(op, 'column-not-found', left.rows.length, JOIN_KEY);
  const index = new Map<string, number[]>();
  for (let j = 0; j < dim.rows.length; j++) {
    const v = dim.rows[j][di];
    if (v === null) continue; // null no empareja (como en SQL)
    const k = keyOf(v);
    const list = index.get(k);
    if (list) list.push(j + 1);
    else index.set(k, [j + 1]);
  }
  // Cota de salida: Σ (coincidencias por fila izquierda) se calcula ANTES de materializar pares (fan-out sin límite → memoria).
  let derived = 0;
  for (let i = 0; i < left.rows.length; i++) {
    const v = left.rows[i][li];
    const list = v === null ? undefined : index.get(keyOf(v));
    if (list) derived += list.length;
    if (derived > MAX_DERIVED_ROWS) return failedOutcome(op, 'fan-out-limit', left.rows.length, JOIN_KEY);
  }
  const leftDisp: Disposition[] = new Array<Disposition>(left.rows.length);
  const pl: number[] = [];
  const pd: number[] = [];
  const csr = new Csr();
  let orphans = 0;
  let matched = 0;
  for (let i = 0; i < left.rows.length; i++) {
    const v = left.rows[i][li];
    const list = v === null ? undefined : index.get(keyOf(v));
    if (!list) {
      leftDisp[i] = { kind: 'orphan', key: String(v) };
      orphans++;
      continue;
    }
    leftDisp[i] = PASSED;
    matched++;
    for (const d of list) {
      pl.push(i + 1);
      pd.push(d);
      csr.add(0, i + 1, ROW_ROLE.VALUE | ROW_ROLE.JOIN_KEY);
      csr.add(1, d, ROW_ROLE.VALUE | ROW_ROLE.JOIN_KEY);
      csr.endRow();
    }
  }
  return succeeded(op, {
    inputRows: left.rows.length,
    outputRows: pl.length,
    orphans,
    fanOutExtra: pl.length - matched,
    pairs: { left: pl, dim: pd },
    prov: [
      {
        op: op.kind,
        output,
        inputs: [leftDs, dimDs],
        offsets: csr.offsets,
        slots: csr.slots,
        ordinals: csr.ordinals,
        roleMasks: csr.roleMasks,
        dispositions: [leftDisp, passedList(dim.rows.length)],
      },
    ],
  });
}
