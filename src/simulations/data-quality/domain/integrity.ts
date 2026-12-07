import { BASE_CUSTOMERS, BASE_SALES } from './dataset';
import { dayNumber, type Row, type Value } from './table';

/**
 * Integridad: la misma secuencia de escrituras contra dos tipos de control.
 * - `constraint`: la base de datos aplica restricciones y RECHAZA la escritura que las viola.
 * - `detection`: no hay restricciones; la escritura se acepta y un control posterior DETECTA la violación.
 * Simplificación declarada: una operación por paso, sin concurrencia ni transacciones.
 */

export type IntegrityKind = 'entidad' | 'dominio' | 'referencial' | 'negocio';
export type Enforcement = 'constraint' | 'detection';
export type OnDelete = 'restrict' | 'cascade' | 'set-null';

export interface DmlOp {
  id: string;
  label: string;
  kind: 'INSERT' | 'UPDATE' | 'DELETE';
  table: 'ventas' | 'clientes';
  integrity: IntegrityKind;
  row?: Row;
  where?: { column: string; value: string };
  set?: Readonly<Record<string, Value>>;
  sql: string;
}

export interface Constraint { id: string; integrity: IntegrityKind; sql: string; description: string }

export const CONSTRAINTS: readonly Constraint[] = [
  { id: 'pk_ventas', integrity: 'entidad', sql: 'PRIMARY KEY (record_id)', description: 'Identificador técnico obligatorio y único.' },
  { id: 'ck_amount', integrity: 'dominio', sql: 'CHECK (amount >= 0)', description: 'El importe no puede ser negativo.' },
  { id: 'fk_customer', integrity: 'referencial', sql: 'FOREIGN KEY (customer_id) REFERENCES clientes', description: 'El cliente debe existir en el CRM.' },
  { id: 'ck_dates', integrity: 'negocio', sql: 'CHECK (updated_at >= order_date)', description: 'No se actualiza antes de pedir.' },
];

const START_IDS = ['R01', 'R02', 'R09', 'R10'];
export const START_SALES: readonly Row[] = BASE_SALES.filter((r) => START_IDS.includes(String(r.record_id)));

const newSale = (patch: Record<string, Value>): Row => ({ ...BASE_SALES[0], order_id: 'O-1020', ingest_seq: 11, ...patch });

export const OPS: readonly DmlOp[] = [
  { id: 'op1', label: 'Insertar una venta con un identificador ya usado', kind: 'INSERT', table: 'ventas', integrity: 'entidad', row: newSale({ record_id: 'R10' }), sql: "INSERT INTO ventas (record_id, …) VALUES ('R10', …);" },
  { id: 'op2', label: 'Insertar una venta sin identificador', kind: 'INSERT', table: 'ventas', integrity: 'entidad', row: newSale({ record_id: null, order_id: 'O-1021' }), sql: 'INSERT INTO ventas (record_id, …) VALUES (NULL, …);' },
  { id: 'op3', label: 'Cambiar un importe a negativo', kind: 'UPDATE', table: 'ventas', integrity: 'dominio', where: { column: 'record_id', value: 'R01' }, set: { amount: -20000 }, sql: "UPDATE ventas SET amount = -20000 WHERE record_id = 'R01';" },
  { id: 'op4', label: 'Insertar una venta de un cliente que no existe', kind: 'INSERT', table: 'ventas', integrity: 'referencial', row: newSale({ record_id: 'R11', order_id: 'O-1022', customer_id: 'C77' }), sql: "INSERT INTO ventas (record_id, customer_id, …) VALUES ('R11', 'C77', …);" },
  { id: 'op5', label: 'Actualizar con una fecha anterior al pedido', kind: 'UPDATE', table: 'ventas', integrity: 'negocio', where: { column: 'record_id', value: 'R02' }, set: { updated_at: '2026-11-20' }, sql: "UPDATE ventas SET updated_at = '2026-11-20' WHERE record_id = 'R02';" },
  { id: 'op6', label: 'Eliminar un cliente que tiene ventas', kind: 'DELETE', table: 'clientes', integrity: 'referencial', where: { column: 'customer_id', value: 'C02' }, sql: "DELETE FROM clientes WHERE customer_id = 'C02';" },
];

export interface Violation { constraint: string; integrity: IntegrityKind; recordId: string; message: string }

export interface OpOutcome {
  op: DmlOp;
  accepted: boolean;
  /** Restricción que impidió la escritura (modo `constraint`). */
  rejectedBy: Constraint | null;
  message: string;
  /** Ventas modificadas, insertadas o eliminadas por la operación (incluida la cascada). */
  affected: readonly string[];
}

export interface IntegrityState {
  step: number;
  sales: readonly Row[];
  customers: readonly Row[];
  outcomes: readonly OpOutcome[];
  /** Violaciones presentes en los datos. Con restricciones siempre está vacío; sin ellas, lo encuentra la detección. */
  violations: readonly Violation[];
}

const rid = (r: Row): string => (r.record_id === null || r.record_id === undefined ? '(sin id)' : String(r.record_id));

/** Control de detección ejecutado DESPUÉS de escribir: recorre los datos y lista lo que viola cada restricción. */
export function detect(sales: readonly Row[], customers: readonly Row[]): Violation[] {
  const out: Violation[] = [];
  const seen = new Map<string, number>();
  const known = new Set(customers.map((c) => String(c.customer_id)));
  for (const r of sales) {
    if (r.record_id === null || r.record_id === undefined) out.push({ constraint: 'pk_ventas', integrity: 'entidad', recordId: rid(r), message: 'Identificador nulo.' });
    else seen.set(String(r.record_id), (seen.get(String(r.record_id)) ?? 0) + 1);
  }
  for (const [id, k] of seen) if (k > 1) out.push({ constraint: 'pk_ventas', integrity: 'entidad', recordId: id, message: `Identificador repetido ${k} veces.` });
  for (const r of sales) {
    if (typeof r.amount === 'number' && r.amount < 0) out.push({ constraint: 'ck_amount', integrity: 'dominio', recordId: rid(r), message: `Importe ${r.amount}.` });
    if (r.customer_id !== null && r.customer_id !== undefined && !known.has(String(r.customer_id))) out.push({ constraint: 'fk_customer', integrity: 'referencial', recordId: rid(r), message: `Cliente ${String(r.customer_id)} inexistente (huérfano).` });
    const u = dayNumber(r.updated_at ?? null);
    const o = dayNumber(r.order_date ?? null);
    if (u !== null && o !== null && u < o) out.push({ constraint: 'ck_dates', integrity: 'negocio', recordId: rid(r), message: `Actualizado ${String(r.updated_at)} antes del pedido ${String(r.order_date)}.` });
  }
  return out;
}

const byId = (id: string) => CONSTRAINTS.find((c) => c.id === id) as Constraint;

/** Ejecuta la secuencia y devuelve el estado tras cada operación (posición 0 = inicial). */
export function runIntegrity(enforcement: Enforcement, onDelete: OnDelete): IntegrityState[] {
  let sales: readonly Row[] = START_SALES;
  let customers: readonly Row[] = BASE_CUSTOMERS;
  const outcomes: OpOutcome[] = [];
  const states: IntegrityState[] = [{ step: 0, sales, customers, outcomes: [], violations: enforcement === 'detection' ? detect(sales, customers) : [] }];
  for (const op of OPS) {
    let nextSales = sales;
    let nextCustomers = customers;
    let affected: string[] = [];
    if (op.kind === 'INSERT' && op.row) { nextSales = [...sales, op.row]; affected = [rid(op.row)]; }
    if (op.kind === 'UPDATE' && op.where && op.set) {
      const w = op.where;
      nextSales = sales.map((r) => (String(r[w.column]) === w.value ? { ...r, ...op.set } : r));
      affected = sales.filter((r) => String(r[w.column]) === w.value).map(rid);
    }
    let cascadeNote = '';
    if (op.kind === 'DELETE' && op.where) {
      const id = op.where.value;
      nextCustomers = customers.filter((c) => String(c.customer_id) !== id);
      const dependents = sales.filter((r) => r.customer_id === id);
      if (enforcement === 'constraint' && onDelete === 'cascade') { nextSales = sales.filter((r) => r.customer_id !== id); cascadeNote = ` En cascada se eliminan ${dependents.map(rid).join(', ')}: se pierden ventas reales.`; }
      if (enforcement === 'constraint' && onDelete === 'set-null') { nextSales = sales.map((r) => (r.customer_id === id ? { ...r, customer_id: null } : r)); cascadeNote = ` ${dependents.map(rid).join(', ')} ${dependents.length === 1 ? 'queda' : 'quedan'} con cliente nulo. SET NULL exige que la clave foránea admita nulos: la integridad referencial se conserva, pero se pierde completitud (la venta ya no tiene cliente).`; }
      affected = dependents.map(rid);
    }
    // Con restricciones, se rechaza si el estado resultante viola alguna (salvo la FK cuando la política de borrado la resuelve).
    let rejectedBy: Constraint | null = null;
    if (enforcement === 'constraint') {
      const before = new Set(detect(sales, customers).map((v) => `${v.constraint}|${v.recordId}`));
      const fresh = detect(nextSales, nextCustomers).filter((v) => !before.has(`${v.constraint}|${v.recordId}`));
      if (fresh.length) rejectedBy = byId(fresh[0].constraint);
    }
    const accepted = rejectedBy === null;
    const message = accepted
      ? (enforcement === 'constraint' ? `Aceptada.${cascadeNote}` : 'Aceptada: no hay restricción que la impida. La detección posterior dirá si dejó datos inválidos.')
      : `Rechazada por ${rejectedBy?.id} (${rejectedBy?.sql}): ${rejectedBy?.description}`;
    if (accepted) { sales = nextSales; customers = nextCustomers; }
    outcomes.push({ op, accepted, rejectedBy, message, affected: accepted ? affected : [] });
    states.push({ step: outcomes.length, sales, customers, outcomes: [...outcomes], violations: enforcement === 'detection' ? detect(sales, customers) : [] });
  }
  return states;
}
