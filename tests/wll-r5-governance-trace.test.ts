/**
 * R5 · N1/N2: la traza de una consulta permitida a un rol restringido no filtra identificadores (valores de partición de columnas
 * no autorizadas) ni el tamaño de las celdas suprimidas por el umbral k; `decideAccess` es fail-closed sin `grouped`.
 * Redacción elegida: `col=***` en rutas y `partition`; contadores `rowsIn/rowsOut/rowsAfterPushdown` omitidos y listados en `redacted`.
 */
import { describe, expect, it } from 'vitest';
import { authorizer, createAuditLog, decideAccess, isRestrictedFor } from '../src/simulations/warehouse-lake-lakehouse/domain/governance';
import type { RoleId } from '../src/simulations/warehouse-lake-lakehouse/domain/governance';
import { runQuery } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import type { ExecContext } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import { FACT_SCHEMA, Q_BY_CITY, S0_INITIAL_ROWS, S0_MASTER } from '../src/simulations/warehouse-lake-lakehouse/domain/scenario';
import { createFileIO } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/formats';
import { commitWrite, createTable, tableReader } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import type { Query } from '../src/simulations/warehouse-lake-lakehouse/domain/types';

function world(partitionSpec: readonly string[]): ExecContext {
  const c = createTable({ tableId: 'fact_ventas', schema: FACT_SCHEMA, partitionSpec });
  if (c.status !== 'ok') throw new Error(c.reason);
  const r = commitWrite(c.state, { tableId: 'fact_ventas', writerId: 'w', baseVersion: 0, kind: 'append', mode: 'cow', policy: 'abort', changes: S0_INITIAL_ROWS.map((row) => ({ op: 'insert' as const, row })) }, createFileIO());
  return { profile: 'lakehouse', store: r.state.store, reader: tableReader(r.state), dimensions: { dim_cliente: S0_MASTER } };
}
const as = (role: RoleId, spec: readonly string[]): ExecContext => ({ ...world(spec), authorize: authorizer({ role, zone: 'published', audit: createAuditLog() }) });
const CLIENTS = ['C01', 'C02', 'C03'];

describe('R5 N1 · la traza no filtra valores de partición de columnas no autorizadas', () => {
  it('Analista, tabla particionada por cliente: rutas y partition salen redactadas', () => {
    const r = runQuery(Q_BY_CITY, as('analyst', ['cliente']));
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.trace.files.length).toBeGreaterThan(0);
    const text = JSON.stringify(r.trace);
    for (const c of CLIENTS) expect(text).not.toContain(c);
    for (const f of r.trace.files) {
      expect(f.path).toContain('cliente=***');
      expect(f.partition).toEqual({ cliente: '***' });
    }
    expect(r.trace.redactedPartitionColumns).toEqual(['cliente']);
  });
  it('Data Scientist (enmascara identificadores) tampoco ve el valor de cliente en la traza', () => {
    const r = runQuery({ ...Q_BY_CITY, select: ['ciudad'] } as Query, as('data-scientist', ['cliente']));
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    for (const c of CLIENTS) expect(JSON.stringify(r.trace)).not.toContain(c);
  });
  it('una columna de partición no sensible (fecha) NO se redacta para el Analista', () => {
    const r = runQuery(Q_BY_CITY, as('analyst', ['fecha']));
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.trace.files.some((f) => f.path.includes('fecha=2026-12-01'))).toBe(true);
    expect(r.trace.redactedPartitionColumns).toBeUndefined();
  });
  it('un rol con autorización plena (Data Engineer) ve las rutas en claro', () => {
    const r = runQuery(Q_BY_CITY, { ...world(['cliente']), authorize: authorizer({ role: 'data-engineer', zone: 'published', audit: createAuditLog() }) });
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.trace.files.some((f) => f.path.includes('cliente=C01'))).toBe(true);
  });
  it('isRestrictedFor: identificadores restringidos para roles de agregados; rol desconocido, todo restringido', () => {
    expect(isRestrictedFor('analyst', 'cliente')).toBe(true);
    expect(isRestrictedFor('analyst', 'fecha')).toBe(false);
    expect(isRestrictedFor('data-engineer', 'cliente')).toBe(false);
    expect(isRestrictedFor('nadie' as RoleId, 'fecha')).toBe(true);
  });
});

describe('R5 N2 · la supresión por umbral k no filtra tamaños por los contadores de la traza', () => {
  it('con grupos suprimidos se omiten rowsIn/rowsOut/rowsAfterPushdown y se declaran redactados', () => {
    const q: Query = { ...Q_BY_CITY, filters: [{ column: 'importe', op: '>', value: 0 }] };
    const r = runQuery(q, as('analyst', []));
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.suppressed?.groups).toBeGreaterThan(0);
    for (const o of r.trace.operators) {
      for (const k of ['rowsOut']) expect(o.counters).not.toHaveProperty(k);
      if (o.kind === 'Filter' || o.kind === 'Aggregate') {
        expect(o.counters).not.toHaveProperty('rowsIn');
        expect(o.redacted).toContain('rowsIn');
      }
    }
    expect(r.trace.redactedTotals).toEqual(['rowsAfterPushdown']);
  });
  it('sin supresión (ningún grupo bajo k) los contadores se conservan', () => {
    const r = runQuery({ ...Q_BY_CITY, groupBy: [], select: [], join: undefined, aggregates: [{ fn: 'sum', column: 'importe' }] } as Query, as('analyst', []));
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.suppressed?.groups).toBe(0);
    expect(r.trace.redactedTotals).toBeUndefined();
    expect(r.trace.operators.find((o) => o.kind === 'Aggregate')!.counters['rowsIn']).toBe(4);
  });
  it('sin autorizador la traza no se redacta', () => {
    const r = runQuery(Q_BY_CITY, world([]));
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.trace.operators.find((o) => o.kind === 'Aggregate')!.counters['rowsIn']).toBe(4);
  });
});

describe('R5 · decideAccess sin `grouped` es fail-closed', () => {
  it('columnas de filas sin `grouped` se rechazan para roles de solo agregados', () => {
    for (const role of ['analyst', 'auditor'] as const) {
      expect(decideAccess({ role, zone: 'published', object: 't', columns: ['fecha'] }).allowed, role).toBe(false);
      expect(decideAccess({ role, zone: 'published', object: 't', columns: ['fecha'], grouped: true }).allowed, role).toBe(true);
    }
  });
  it('una columna agregada fn(col) sin `grouped` se entiende agrupada; grouped:false la rechaza', () => {
    expect(decideAccess({ role: 'analyst', zone: 'published', object: 't', columns: ['ciudad', 'sum(importe)'] }).allowed).toBe(true);
    expect(decideAccess({ role: 'analyst', zone: 'published', object: 't', columns: ['ciudad', 'sum(importe)'], grouped: false }).allowed).toBe(false);
  });
  it('los roles con acceso a filas no cambian', () => {
    expect(decideAccess({ role: 'data-engineer', zone: 'raw', object: 't', columns: ['cliente'] }).allowed).toBe(true);
  });
});
