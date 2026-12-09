import { checkBoundedInt } from '../../../shared/numeric';
import { MAX_AMOUNT_COP, MAX_INSTANT_MS, RESERVED_KEYS, deepFreeze, hasOwn, isRecord, trunc } from './util';

// ───────────────────────── Contratos K (exactos) ─────────────────────────

export interface Row {
  txn: string;
  cliente: string;
  importe: number;
}
export type Statement =
  | { kind: 'insert'; at: number; row: Row }
  | { kind: 'update'; at: number; key: string; set: Partial<Omit<Row, 'txn'>>; touchUpdatedAt?: boolean /* por defecto true */ }
  | { kind: 'delete'; at: number; key: string };
export interface SourceTx {
  txId: string;
  statements: readonly Statement[];
  outcome: 'commit' | 'rollback';
  endAt: number;
}
/** Fila inicial: `updatedAt` opcional (por defecto `initialAt`), truncado a la resolución del origen. */
export type InitialRow = Row & { updatedAt?: number };
export interface SourceScript {
  id: string;
  initial: readonly InitialRow[];
  initialAt: number;
  transactions: readonly SourceTx[];
  resolutionMs: number;
}

/** `updated_at` de una fila inicial: su `updatedAt` declarado o, si falta, `initialAt`; truncado a la resolución. */
export function initialUpdatedAt(row: InitialRow, initialAt: number, resolutionMs: number): number {
  return trunc(row.updatedAt ?? initialAt, resolutionMs);
}

// ───────────────────────── Esqueleto temporal compartido ─────────────────────────

export interface SkeletonItem {
  at: number;
  /** 0 = fin de transacción (COMMIT/ROLLBACK), 1 = BEGIN/sentencia: a igual `at`, los fines van primero (visibilidad). */
  phase: 0 | 1;
  txIdx: number;
  seq: number;
  type: 'begin' | 'stmt' | 'end';
  stmtIdx: number;
}

/** Orden total del log: (at, fase, orden del guion, secuencia). BEGIN tiene el `at` de su primera sentencia (A4). */
export function skeleton(script: SourceScript): SkeletonItem[] {
  const items: SkeletonItem[] = [];
  script.transactions.forEach((tx, txIdx) => {
    items.push({ at: tx.statements[0].at, phase: 1, txIdx, seq: 0, type: 'begin', stmtIdx: -1 });
    tx.statements.forEach((s, stmtIdx) => items.push({ at: s.at, phase: 1, txIdx, seq: stmtIdx + 1, type: 'stmt', stmtIdx }));
    items.push({ at: tx.endAt, phase: 0, txIdx, seq: Number.MAX_SAFE_INTEGER, type: 'end', stmtIdx: -1 });
  });
  return items.sort((a, b) => a.at - b.at || a.phase - b.phase || a.txIdx - b.txIdx || a.seq - b.seq);
}

// ───────────────────────── Validación (A4) ─────────────────────────

export interface ScriptValidation {
  valid: boolean;
  errors: string[];
}

const MAX_ERRORS = 20;
/** Cotas de volumen (R4-05): filas iniciales, transacciones y sentencias (operaciones) de un guion. */
export const MAX_SCRIPT_ROWS = 10_000;
export const MAX_SCRIPT_OPERATIONS = 10_000;
const MAX_CLONE_NODES = 2_000_000;
const MAX_CLONE_DEPTH = 8;

class CloneError extends Error {}

/**
 * Copia estructural (solo datos) de una entrada no confiable: cada propiedad se lee una única vez, de modo que getters,
 * Proxy o valores que cambian entre lecturas no pueden hacer que la validación y la ejecución vean guiones distintos.
 * Los objetos copiados no tienen prototipo (`__proto__` es una clave ordinaria). Lanza `CloneError` si no es copiable.
 */
export function cloneScriptData(input: unknown): unknown {
  let nodes = 0;
  const walk = (v: unknown, depth: number): unknown => {
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
    if (typeof v === 'number') return v;
    if (v === undefined) return undefined;
    if (typeof v !== 'object') throw new CloneError(`valor no admitido (${typeof v})`);
    if (depth > MAX_CLONE_DEPTH) throw new CloneError('estructura demasiado profunda');
    if (++nodes > MAX_CLONE_NODES) throw new CloneError('guion demasiado grande');
    if (Array.isArray(v)) {
      const n = v.length;
      if (n > MAX_CLONE_NODES) throw new CloneError('lista demasiado larga');
      const out: unknown[] = new Array(n);
      for (let i = 0; i < n; i++) {
        out[i] = walk(v[i], depth + 1);
        nodes++;
      }
      return out;
    }
    const out = Object.create(null) as Record<string, unknown>;
    for (const k of Object.keys(v as object)) out[k] = walk((v as Record<string, unknown>)[k], depth + 1);
    return out;
  };
  return walk(input, 0);
}

/** Valida un guion sin lanzar nunca: lo copia (una lectura por propiedad) y valida la copia. */
export function validateScript(input: unknown): ScriptValidation {
  try {
    return validateScriptData(cloneScriptData(input));
  } catch (e) {
    return { valid: false, errors: [e instanceof CloneError ? `el guion no es válido: ${e.message}` : 'el guion no se pudo leer de forma segura (propiedad que lanza o estructura no admisible)'] };
  }
}

/** Validación sobre datos ya copiados (`cloneScriptData`). */
export function validateScriptData(input: unknown): ScriptValidation {
  const errors: string[] = [];
  const err = (m: string) => {
    if (errors.length < MAX_ERRORS) errors.push(m);
  };
  if (!isRecord(input)) return { valid: false, errors: ['el guion debe ser un objeto'] };
  if (typeof input.id !== 'string' || input.id.length === 0 || input.id.length > 200) err('id: cadena no vacía requerida');
  const int = (where: string, name: string, v: unknown, min: number, max: number): v is number => {
    const c = checkBoundedInt(v, min, max);
    if (!c.ok) err(`${where}${name}: ${c.reason}; se requiere un entero entre ${min} y ${max}`);
    return c.ok;
  };
  const amount = (where: string, v: unknown): v is number => int(where, 'importe', v, 0, MAX_AMOUNT_COP);
  const instant = (where: string, name: string, v: unknown): v is number => int(where, name, v, 0, MAX_INSTANT_MS);
  instant('', 'initialAt', input.initialAt);
  int('', 'resolutionMs', input.resolutionMs, 1, 60_000);
  if (!Array.isArray(input.initial)) err('initial: lista de filas requerida');
  if (!Array.isArray(input.transactions)) err('transactions: lista requerida');
  if (errors.length > 0) return { valid: false, errors };
  if ((input.initial as unknown[]).length > MAX_SCRIPT_ROWS) err(`initial: más de ${MAX_SCRIPT_ROWS} filas iniciales (límite del simulador)`);
  if ((input.transactions as unknown[]).length > MAX_SCRIPT_OPERATIONS) err(`transactions: más de ${MAX_SCRIPT_OPERATIONS} transacciones (límite del simulador)`);
  if (errors.length > 0) return { valid: false, errors };
  let statementCount = 0;
  for (const t of input.transactions as unknown[]) if (isRecord(t) && Array.isArray(t.statements)) statementCount += t.statements.length;
  if (statementCount > MAX_SCRIPT_OPERATIONS) return { valid: false, errors: [`transactions: más de ${MAX_SCRIPT_OPERATIONS} operaciones (sentencias) en total (límite del simulador)`] };

  const initial = input.initial as unknown[];
  const txs = input.transactions as unknown[];
  const keys = new Set<string>();
  const validRow = (r: unknown, where: string): r is Row => {
    if (!isRecord(r)) return err(`${where}: fila inválida`), false;
    if (typeof r.txn !== 'string' || r.txn.length === 0) return err(`${where}: txn requerido`), false;
    if (RESERVED_KEYS.has(r.txn)) return err(`${where}: la clave ${r.txn} está reservada y no puede usarse como clave de negocio`), false;
    if (typeof r.cliente !== 'string') return err(`${where}: cliente debe ser cadena`), false;
    if (!amount(`${where}: `, r.importe)) return false;
    return true;
  };
  for (const r of initial) {
    if (!validRow(r, 'initial')) continue;
    const u = (r as InitialRow).updatedAt;
    if (u !== undefined) instant(`initial ${r.txn}: `, 'updatedAt', u);
    if (keys.has(r.txn)) err(`initial: clave duplicada ${r.txn}`);
    keys.add(r.txn);
  }

  const txIds = new Set<string>();
  const endAts = new Set<number>();
  const intervals = new Map<string, Array<{ tx: number; begin: number; end: number }>>();
  let structural = true;
  txs.forEach((tx, i) => {
    if (!isRecord(tx)) return err(`transacción #${i}: inválida`), (structural = false);
    const id = typeof tx.txId === 'string' && tx.txId.length > 0 ? tx.txId : null;
    if (id === null) return err(`transacción #${i}: txId requerido`), (structural = false);
    if (RESERVED_KEYS.has(id)) err(`txId reservado: ${id}`);
    if (txIds.has(id)) err(`txId duplicado: ${id}`);
    txIds.add(id);
    if (tx.outcome !== 'commit' && tx.outcome !== 'rollback') err(`${id}: outcome debe ser commit o rollback`);
    if (!instant(`${id}: `, 'endAt', tx.endAt)) return (structural = false);
    if (endAts.has(tx.endAt)) err(`${id}: dos transacciones con el mismo endAt (${tx.endAt})`);
    endAts.add(tx.endAt);
    if (!Array.isArray(tx.statements) || tx.statements.length === 0) return err(`${id}: al menos una sentencia`), (structural = false);
    let prev = -1;
    const written = new Set<string>();
    (tx.statements as unknown[]).forEach((s, j) => {
      const w = `${id}[${j}]`;
      if (!isRecord(s)) return err(`${w}: sentencia inválida`), (structural = false);
      if (!instant(`${w}: `, 'at', s.at)) return (structural = false);
      if (s.at < prev) err(`${w}: sentencias fuera de orden temporal`);
      prev = s.at;
      if (s.at >= (tx.endAt as number)) err(`${w}: sentencia fuera de [beginAt, endAt)`);
      if (s.at < (input.initialAt as number)) err(`${w}: sentencia anterior a initialAt`);
      if (s.kind === 'insert') {
        if (!validRow(s.row, w)) structural = false;
        else written.add((s.row as Row).txn);
      } else if (s.kind === 'update') {
        if (typeof s.key !== 'string') return err(`${w}: key requerida`), (structural = false);
        if (RESERVED_KEYS.has(s.key)) err(`${w}: la clave ${s.key} está reservada`);
        if (!isRecord(s.set)) return err(`${w}: set requerido`), (structural = false);
        const set = s.set;
        for (const k of Object.keys(set)) {
          if (k !== 'cliente' && k !== 'importe') err(`${w}: columna no permitida en set: ${k}`);
        }
        if (hasOwn(set, 'cliente') && typeof set.cliente !== 'string') err(`${w}: cliente debe ser cadena`);
        if (hasOwn(set, 'importe')) amount(`${w}: `, set.importe);
        if (hasOwn(s, 'touchUpdatedAt') && typeof s.touchUpdatedAt !== 'boolean') err(`${w}: touchUpdatedAt debe ser booleano`);
        written.add(s.key);
      } else if (s.kind === 'delete') {
        if (typeof s.key !== 'string') return err(`${w}: key requerida`), (structural = false);
        if (RESERVED_KEYS.has(s.key)) err(`${w}: la clave ${s.key} está reservada`);
        written.add(s.key);
      } else {
        err(`${w}: kind inválido`);
        structural = false;
      }
    });
    if (structural) {
      const begin = (tx.statements as Array<{ at: number }>)[0].at;
      for (const k of written) {
        let list = intervals.get(k);
        if (!list) intervals.set(k, (list = []));
        list.push({ tx: i, begin, end: tx.endAt as number });
      }
    }
  });
  if (errors.length > 0 || !structural) return { valid: false, errors };

  // Dos transacciones abiertas a la vez que escriben la misma clave (intervalos semiabiertos [beginAt, endAt)).
  for (const [k, list] of intervals) {
    list.sort((a, b) => a.begin - b.begin || a.end - b.end);
    let maxEnd = -1;
    let who = -1;
    for (const iv of list) {
      if (iv.begin < maxEnd) err(`transacciones concurrentes escriben la misma clave ${k}: ${(txs[who] as SourceTx).txId} y ${(txs[iv.tx] as SourceTx).txId}`);
      if (iv.end > maxEnd) {
        maxEnd = iv.end;
        who = iv.tx;
      }
    }
  }
  if (errors.length > 0) return { valid: false, errors };

  // Existencia de claves según el estado confirmado y lo escrito por la propia transacción.
  const script = input as unknown as SourceScript;
  const confirmed = new Set<string>(keys);
  const overlay = new Map<number, Map<string, boolean>>();
  for (const it of skeleton(script)) {
    const tx = script.transactions[it.txIdx];
    if (it.type === 'begin') overlay.set(it.txIdx, new Map());
    else if (it.type === 'stmt') {
      const s = tx.statements[it.stmtIdx];
      const ov = overlay.get(it.txIdx) as Map<string, boolean>;
      const key = s.kind === 'insert' ? s.row.txn : s.key;
      const exists = ov.has(key) ? (ov.get(key) as boolean) : confirmed.has(key);
      if (s.kind === 'insert') {
        if (exists) err(`${tx.txId}: INSERT de clave ya existente ${key}`);
        ov.set(key, true);
      } else {
        if (!exists) err(`${tx.txId}: ${s.kind.toUpperCase()} de clave inexistente ${key}`);
        ov.set(key, s.kind === 'update');
      }
    } else {
      const ov = overlay.get(it.txIdx) as Map<string, boolean>;
      if (tx.outcome === 'commit') for (const [k, v] of ov) v ? confirmed.add(k) : confirmed.delete(k);
      overlay.delete(it.txIdx);
    }
  }
  return { valid: errors.length === 0, errors };
}

// ───────────────────────── Guiones ─────────────────────────

const ins = (at: number, txn: string, cliente: string, importe: number): Statement => ({ kind: 'insert', at, row: { txn, cliente, importe } });
const upd = (at: number, key: string, set: Partial<Omit<Row, 'txn'>>): Statement => ({ kind: 'update', at, key, set });
const del = (at: number, key: string): Statement => ({ kind: 'delete', at, key });

const INITIAL: readonly InitialRow[] = [
  { txn: 'T001', cliente: 'C01', importe: 100000, updatedAt: 1000 },
  { txn: 'T002', cliente: 'C02', importe: 50000, updatedAt: 2000 },
  { txn: 'T003', cliente: 'C01', importe: 75000, updatedAt: 3000 },
  { txn: 'T007', cliente: 'C03', importe: 55000, updatedAt: 7000 },
];

const C101: SourceTx = { txId: 'C101', statements: [ins(10_000, 'T008', 'C04', 20000)], outcome: 'commit', endAt: 10_500 };
const C102: SourceTx = { txId: 'C102', statements: [upd(20_000, 'T002', { importe: 65000 })], outcome: 'commit', endAt: 20_500 };
const A201: SourceTx = { txId: 'A201', statements: [upd(25_000, 'T007', { importe: 99000 })], outcome: 'rollback', endAt: 25_500 };
const C103: SourceTx = { txId: 'C103', statements: [del(30_000, 'T003')], outcome: 'commit', endAt: 30_500 };
const C104: SourceTx = {
  txId: 'C104',
  statements: [upd(40_000, 'T001', { importe: 110000 }), ins(41_000, 'T009', 'C02', 40000)],
  outcome: 'commit',
  endAt: 42_000,
};

/** Guion base (D.2): C101–C104. Confirmado final: 5 filas, 290000 COP. */
export const BASE_SCRIPT: SourceScript = deepFreeze({
  id: 'base',
  initial: INITIAL,
  initialAt: 0,
  resolutionMs: 1,
  transactions: [C101, C102, C103, C104],
});

/** Variante con la transacción abortada A201 intercalada entre C102 y C103 (A4/A13). */
export const ABORTED_SCRIPT: SourceScript = deepFreeze({
  id: 'aborted',
  initial: INITIAL,
  initialAt: 0,
  resolutionMs: 1,
  transactions: [C101, C102, A201, C103, C104],
});

/** Incidente 3: dos confirmaciones con el mismo `updated_at` truncado a 1000 ms (10 000). */
export const TIES_SCRIPT: SourceScript = deepFreeze({
  id: 'ties',
  initial: INITIAL,
  initialAt: 0,
  resolutionMs: 1000,
  transactions: [C101, { txId: 'C101b', statements: [ins(10_700, 'T010', 'C05', 30000)], outcome: 'commit', endAt: 10_900 }, C102, C103, C104],
});

/** Transacción larga: modifica T007 en 5 000 ms y confirma en 45 000 ms (su `updated_at` queda por debajo del watermark). */
export const LONG_TX_SCRIPT: SourceScript = deepFreeze({
  id: 'long-tx',
  initial: INITIAL,
  initialAt: 0,
  resolutionMs: 1,
  transactions: [{ txId: 'L001', statements: [upd(5_000, 'T007', { importe: 58000 })], outcome: 'commit', endAt: 45_000 }, C101, C102, C103, C104],
});

/** Clave caliente: T002 recibe dos actualizaciones confirmadas (C102 y C102b) → permite reordenar eventos de la misma clave. */
export const HOTKEY_SCRIPT: SourceScript = deepFreeze({
  id: 'hotkey',
  initial: INITIAL,
  initialAt: 0,
  resolutionMs: 1,
  transactions: [C101, C102, { txId: 'C102b', statements: [upd(22_000, 'T002', { importe: 72000 })], outcome: 'commit', endAt: 22_500 }, C103, C104],
});

/** Eliminación y reinserción (incidente 17): C100 actualiza T003; C103 la elimina; C105 la reinserta. */
export const REINSERT_SCRIPT: SourceScript = deepFreeze({
  id: 'reinsert',
  initial: INITIAL,
  initialAt: 0,
  resolutionMs: 1,
  transactions: [
    { txId: 'C100', statements: [upd(5_000, 'T003', { importe: 80000 })], outcome: 'commit', endAt: 5_500 },
    C101,
    C102,
    C103,
    C104,
    { txId: 'C105', statements: [ins(50_000, 'T003', 'C09', 30000)], outcome: 'commit', endAt: 50_500 },
  ],
});

export const SCRIPTS: Readonly<Record<string, SourceScript>> = deepFreeze({
  base: BASE_SCRIPT,
  aborted: ABORTED_SCRIPT,
  ties: TIES_SCRIPT,
  'long-tx': LONG_TX_SCRIPT,
  hotkey: HOTKEY_SCRIPT,
  reinsert: REINSERT_SCRIPT,
} as Record<string, SourceScript>);

/** Instante de corte por defecto: `endAt` de la última transacción del guion (A5). */
export function defaultCutAt(script: SourceScript): number {
  let m = script.initialAt;
  for (const t of script.transactions) if (t.endAt > m) m = t.endAt;
  return m;
}
