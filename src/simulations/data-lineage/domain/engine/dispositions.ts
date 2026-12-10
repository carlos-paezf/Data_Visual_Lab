/**
 * Disposición única (A2), resultado de una operación y constructor de procedencia CSR (línea B1).
 *
 * Cada fila de entrada de una operación termina en UN destino (`Disposition`); la procedencia de las filas de salida se
 * guarda en formato CSR (`Csr`): arreglos paralelos `slots`/`ordinals`/`roleMasks` con `offsets` por fila de salida.
 */
import type { DatasetId, OperationKind, RuleSpec, Scalar } from '../contract';
import type { Disposition, FailureReason, RunReason } from '../types';
import type { OpSpec } from './specs';

export type Row = readonly Scalar[];
export interface Table {
  readonly schema: readonly string[];
  readonly rows: readonly Row[];
}

export const PASSED: Disposition = { kind: 'passed' };
export function passedList(n: number): Disposition[] {
  const out: Disposition[] = new Array<Disposition>(n);
  for (let i = 0; i < n; i++) out[i] = PASSED;
  return out;
}

/** Constructor de procedencia por fila en formato CSR. */
export class Csr {
  readonly offsets: number[] = [0];
  readonly slots: number[] = [];
  readonly ordinals: number[] = [];
  readonly roleMasks: number[] = [];
  /** Añade un par (entrada, ordinal, máscara) a la fila de salida en curso. */
  add(slot: number, ordinal: number, mask: number): void {
    this.slots.push(slot);
    this.ordinals.push(ordinal);
    this.roleMasks.push(mask);
  }
  /** Cierra la fila de salida en curso. */
  endRow(): void {
    this.offsets.push(this.slots.length);
  }
}

/** Procedencia de una operación antes de conocer las versiones concretas (se resuelven en el ejecutor). */
export interface ProvDraft {
  readonly op: OperationKind;
  readonly output: DatasetId;
  readonly inputs: readonly DatasetId[];
  readonly offsets: readonly number[];
  readonly slots: readonly number[];
  readonly ordinals: readonly number[];
  readonly roleMasks: readonly number[];
  readonly dispositions: readonly (readonly Disposition[])[];
}

/** Pares (ordinal izquierdo, ordinal de dimensión) del join; los consume `project`. */
export interface JoinPairs {
  readonly left: readonly number[];
  readonly dim: readonly number[];
}

export interface OpOutcome {
  readonly name: string;
  readonly op: OperationKind;
  readonly status: 'succeeded' | 'failed' | 'skipped';
  readonly reason?: RunReason;
  readonly column?: string;
  readonly inputRows: number;
  readonly outputRows: number;
  readonly rejected: number;
  readonly duplicates: number;
  readonly orphans: number;
  readonly fanOutExtra: number;
  readonly rule?: { readonly id: string; readonly version: number };
  readonly outputs: readonly { readonly dataset: DatasetId; readonly table: Table }[];
  readonly prov: readonly ProvDraft[];
  readonly pairs?: JoinPairs;
}

export interface OutcomeInit {
  readonly inputRows: number;
  readonly outputRows: number;
  readonly rejected?: number;
  readonly duplicates?: number;
  readonly orphans?: number;
  readonly fanOutExtra?: number;
  readonly rule?: RuleSpec;
  readonly outputs?: OpOutcome['outputs'];
  readonly prov?: OpOutcome['prov'];
  readonly pairs?: JoinPairs;
}

export function succeeded(op: OpSpec, init: OutcomeInit): OpOutcome {
  return {
    name: op.name,
    op: op.kind,
    status: 'succeeded',
    inputRows: init.inputRows,
    outputRows: init.outputRows,
    rejected: init.rejected ?? 0,
    duplicates: init.duplicates ?? 0,
    orphans: init.orphans ?? 0,
    fanOutExtra: init.fanOutExtra ?? 0,
    ...(init.rule ? { rule: { id: init.rule.id, version: init.rule.version } } : {}),
    outputs: init.outputs ?? [],
    prov: init.prov ?? [],
    ...(init.pairs ? { pairs: init.pairs } : {}),
  };
}

export function failedOutcome(op: OpSpec, reason: FailureReason, inputRows: number, column?: string, rule?: RuleSpec): OpOutcome {
  return {
    name: op.name,
    op: op.kind,
    status: 'failed',
    reason,
    ...(column !== undefined ? { column } : {}),
    inputRows,
    outputRows: 0,
    rejected: 0,
    duplicates: 0,
    orphans: 0,
    fanOutExtra: 0,
    ...(rule ? { rule: { id: rule.id, version: rule.version } } : {}),
    outputs: [],
    prov: [],
  };
}

export function skippedOutcome(op: OpSpec, reason: RunReason): OpOutcome {
  return {
    name: op.name,
    op: op.kind,
    status: 'skipped',
    reason,
    inputRows: 0,
    outputRows: 0,
    rejected: 0,
    duplicates: 0,
    orphans: 0,
    fanOutExtra: 0,
    outputs: [],
    prov: [],
  };
}

export function rowsEqual(a: Row, b: Row): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Clave de agrupación/unión que distingue tipo y valor (`'1'` ≠ `1`) y no confunde `null` con la cadena `'null'`. */
export function keyOf(v: Scalar): string {
  return `${typeof v}:${String(v)}`;
}
