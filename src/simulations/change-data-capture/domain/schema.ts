import type { ChangeEvent, DbRow, EventRow, LogCdcCfg, SchemaKind, TargetRow } from './types';

/** Versión de esquema del productor en una posición del log: 1 + cambios con `atLsn ≤ lsn` (D.9). */
export function schemaVersionAt(changes: LogCdcCfg['schemaChanges'], lsn: number): number {
  let v = 1;
  for (const c of changes) if (c.atLsn <= lsn) v++;
  return v;
}

export function schemaKindsAt(changes: LogCdcCfg['schemaChanges'], lsn: number): SchemaKind[] {
  return changes.filter((c) => c.atLsn <= lsn).map((c) => c.kind);
}

/**
 * Imagen de una fila en el esquema del productor. Columnas base, en orden: txn, cliente, importe, row_version.
 * `keyOnly` reduce la imagen a la clave (beforeImage = 'key-only').
 */
export function shapeRow(row: DbRow | null, kinds: readonly SchemaKind[], keyOnly: boolean): EventRow | null {
  if (row === null) return null;
  if (keyOnly) return { txn: row.txn };
  let cols: Array<[string, string | number | null]> = [
    ['txn', row.txn],
    ['cliente', row.cliente],
    ['importe', row.importe],
    ['row_version', row.row_version],
  ];
  for (const k of kinds) {
    if (k === 'add-optional') cols.push(['canal', null]);
    else if (k === 'add-required') cols.push(['canal', 'web']); // NOT NULL DEFAULT 'web' (A11)
    else if (k === 'change-type') cols = cols.map(([n, v]) => (n === 'importe' ? [n, `${row.importe}.00`] : [n, v]));
    else if (k === 'rename') cols = cols.map(([n, v]) => (n === 'cliente' ? ['customer_id', v] : [n, v]));
    else cols = cols.filter(([n]) => n !== 'cliente'); // drop-column
  }
  return Object.fromEntries(cols);
}

export type Adapted = { ok: true; row: TargetRow | null; keepCliente: boolean } | { ok: false; reason: string };

function toNumber(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return null;
}

/** Interpretación del evento por el consumidor según su política de esquema (D.9, A11). */
export function adaptEvent(mode: LogCdcCfg['consumer']['schema'], known: number, ev: ChangeEvent): Adapted {
  if (mode === 'strict' && ev.schemaVersion !== known) {
    return { ok: false, reason: `esquema v${ev.schemaVersion} desconocido (el consumidor estricto conoce v${known})` };
  }
  const a = ev.after;
  if (ev.operation === 'd' || a === null) return { ok: true, row: null, keepCliente: false };
  if (mode === 'tolerant') {
    const clienteRaw = 'cliente' in a ? a.cliente : 'customer_id' in a ? a.customer_id : undefined; // regla declarada de renombramiento
    const importe = toNumber(a.importe);
    if (importe === null) return { ok: false, reason: `importe no convertible: ${String(a.importe)}` };
    const rv = a.row_version;
    return {
      ok: true,
      row: { cliente: clienteRaw === undefined ? null : String(clienteRaw), importe, rowVersion: typeof rv === 'number' ? rv : null },
      keepCliente: clienteRaw === undefined, // columna eliminada: conserva el valor previo del destino
    };
  }
  if (mode === 'strict') {
    const rv = a.row_version;
    return { ok: true, row: { cliente: a.cliente === undefined ? null : String(a.cliente), importe: a.importe ?? null, rowVersion: typeof rv === 'number' ? rv : null }, keepCliente: false };
  }
  if (mode === 'naive-name') {
    const rv = a.row_version;
    return { ok: true, row: { cliente: a.cliente === undefined || a.cliente === null ? null : String(a.cliente), importe: a.importe === undefined ? null : a.importe, rowVersion: typeof rv === 'number' ? rv : null }, keepCliente: false };
  }
  // naive-positional: interpreta por posición (txn, cliente, importe, row_version)
  const vals = Object.values(a);
  const c = vals[1];
  const i = vals[2];
  const r = vals[3];
  return {
    ok: true,
    row: { cliente: c === undefined || c === null ? null : String(c), importe: i === undefined ? null : i, rowVersion: typeof r === 'number' ? r : null },
    keepCliente: false,
  };
}
