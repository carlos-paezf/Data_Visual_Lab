/**
 * Perfil Warehouse transaccional (D.6): mismo modelo de versión, formato `segment` (no expuesto como archivo al usuario),
 * DML atómico (un fallo no deja segmentos visibles: el motor limpia lo suyo), retención histórica de N versiones y
 * esquema estrella mínimo (`fact_ventas`, `dim_cliente`, `dim_fecha`) como datos.
 */
import { checkBoundedInt } from '../../../../shared/numeric';
import type { CommitOutcome, FileIO, Row, Schema, TraceEvent } from '../contract';
import { commitWrite } from './commit';
import { createTable, removeObjects } from './metadata';
import type { CreateTableOptions, CreateTableResult } from './metadata';
import { deleteExpiredFiles, expireVersions } from './retention';
import type { TableState, TableWriteRequest } from './types';

export const DEFAULT_RETAIN_VERSIONS = 5;

export type ManagedOptions = Omit<CreateTableOptions, 'profile' | 'fileFormat'> & { readonly retainVersions?: number };

export function createManagedTable(opts: ManagedOptions): CreateTableResult {
  const n = checkBoundedInt(opts?.retainVersions ?? DEFAULT_RETAIN_VERSIONS, 1, 1_000_000);
  if (!n.ok) return { status: 'rejected', reason: `retainVersions ${n.reason}` };
  return createTable({ ...opts, profile: 'warehouse', fileFormat: 'segment', properties: { ...(opts.properties ?? {}), retainVersions: n.value } });
}

export interface ManagedResult { readonly state: TableState; readonly outcome: CommitOutcome; readonly trace: readonly TraceEvent[] }

/** DML atómico del Warehouse: todo o nada; tras confirmar aplica la retención de N versiones y limpia sus segmentos. */
export function managedDml(state: TableState, req: TableWriteRequest, io: FileIO): ManagedResult {
  const r = commitWrite(state, req, io);
  if (r.outcome.status === 'aborted') {
    const clean = removeObjects(r.state.store, r.outcome.orphans);
    return { state: { ...r.state, store: clean }, outcome: { ...r.outcome, orphans: [] }, trace: r.trace };
  }
  // R2-12: tras un `retry` los segmentos de la primera preparación quedan descartados; el Warehouse limpia lo suyo también al confirmar.
  let st = r.state;
  let outcome: CommitOutcome = r.outcome;
  if (r.outcome.status === 'committed' && r.outcome.orphans && r.outcome.orphans.length > 0) {
    st = { ...st, store: removeObjects(st.store, r.outcome.orphans) };
    outcome = { status: 'committed', versionId: r.outcome.versionId, retries: r.outcome.retries };
  }
  const keep = Number(r.state.meta.properties['retainVersions'] ?? DEFAULT_RETAIN_VERSIONS);
  const e = expireVersions(st, { keepLast: keep });
  const d = deleteExpiredFiles(e.state);
  return { state: d.state, outcome, trace: [...r.trace, ...e.trace, ...d.trace] };
}

/* ───────────── Esquema estrella mínimo ───────────── */

export type StarTableName = 'fact_ventas' | 'dim_cliente' | 'dim_fecha';

export const STAR_SCHEMAS: Readonly<Record<StarTableName, Schema>> = {
  fact_ventas: {
    id: 0, keyIds: [0],
    fields: [
      { id: 0, name: 'txn', type: 'string', required: true }, { id: 1, name: 'cliente', type: 'string', required: true },
      { id: 2, name: 'fecha', type: 'date', required: true }, { id: 3, name: 'importe', type: 'long', required: true },
    ],
  },
  dim_cliente: {
    id: 0, keyIds: [0],
    fields: [{ id: 0, name: 'cliente', type: 'string', required: true }, { id: 1, name: 'ciudad', type: 'string', required: true }],
  },
  dim_fecha: {
    id: 0, keyIds: [0],
    fields: [
      { id: 0, name: 'fecha', type: 'date', required: true }, { id: 1, name: 'dia', type: 'int', required: true },
      { id: 2, name: 'mes', type: 'string', required: true }, { id: 3, name: 'anio', type: 'int', required: true },
    ],
  },
};

/** Grano de `fact_ventas` = una venta válida de S0 (T001, T002, T003, T007; total 280000). */
export const STAR_ROWS: Readonly<Record<StarTableName, readonly Row[]>> = {
  fact_ventas: [
    { txn: 'T001', cliente: 'C01', fecha: '2026-12-01', importe: 100000 },
    { txn: 'T002', cliente: 'C02', fecha: '2026-12-01', importe: 50000 },
    { txn: 'T003', cliente: 'C01', fecha: '2026-12-02', importe: 75000 },
    { txn: 'T007', cliente: 'C03', fecha: '2026-12-03', importe: 55000 },
  ],
  dim_cliente: [
    { cliente: 'C01', ciudad: 'Bogotá' }, { cliente: 'C02', ciudad: 'Medellín' }, { cliente: 'C03', ciudad: 'Cali' },
  ],
  dim_fecha: [
    { fecha: '2026-12-01', dia: 1, mes: '2026-12', anio: 2026 }, { fecha: '2026-12-02', dia: 2, mes: '2026-12', anio: 2026 },
    { fecha: '2026-12-03', dia: 3, mes: '2026-12', anio: 2026 },
  ],
};

export type StarResult =
  | { readonly status: 'ok'; readonly tables: Readonly<Record<StarTableName, TableState>> }
  | { readonly status: 'rejected'; readonly reason: string };

/** Crea y carga las tres tablas gestionadas (cada una V0 vacía → V1 con la carga). */
export function createStar(io: FileIO, opts: { retainVersions?: number } = {}): StarResult {
  const out: Partial<Record<StarTableName, TableState>> = {};
  for (const name of ['fact_ventas', 'dim_cliente', 'dim_fecha'] as const) {
    const c = createManagedTable({ tableId: name, schema: STAR_SCHEMAS[name], retainVersions: opts.retainVersions });
    if (c.status !== 'ok') return { status: 'rejected', reason: `${name}: ${c.reason}` };
    const w = managedDml(c.state, {
      tableId: name, writerId: 'carga', baseVersion: 0, kind: 'append', mode: 'cow', policy: 'abort',
      changes: STAR_ROWS[name].map((row) => ({ op: 'insert' as const, row })),
    }, io);
    if (w.outcome.status !== 'committed') return { status: 'rejected', reason: `${name}: ${w.outcome.detail}` };
    out[name] = w.state;
  }
  return { status: 'ok', tables: out as Record<StarTableName, TableState> };
}
