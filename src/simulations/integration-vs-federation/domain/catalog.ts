import { IvfError, type Capabilities, type Catalog, type ChangeEvent, type Column, type Query, type Row, type Source, type Table } from './types';

/**
 * Empresa ficticia de comercio electrónico. Todos los conectores son simulados en memoria: no hay conexiones reales.
 * Los esquemas son heterogéneos a propósito: el ERP nombra distinto las mismas columnas.
 */

const S = (name: string): Column => ({ name, type: 'string' });
const N = (name: string): Column => ({ name, type: 'number' });
const ALL_OPS = ['=', '!=', '>', '>=', '<', '<='] as const;

const FULL: Capabilities = { predicate: true, projection: true, aggregation: true, join: true, ops: ALL_OPS };

const table = (name: string, key: string, columns: Column[], rows: Row[]): Table => ({ name, key, columns, rows, version: 1, updatedAt: 0 });

export const SOURCE_IDS = ['ecommerce', 'erp', 'crm', 'segments', 'dwh'] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

export function baseSources(): Source[] {
  return [
    {
      id: 'ecommerce', name: 'Tienda en línea', kind: 'postgresql', engine: 'PostgreSQL (simulado)',
      capabilities: FULL, latency: { connectMs: 30, perRowMs: 0.02 }, rowBytes: 120,
      tables: [table('orders', 'order_id', [S('order_id'), S('customer_id'), N('amount'), S('channel'), N('created_at')], [
        { order_id: 'T001', customer_id: 'C01', amount: 100_000, channel: 'web', created_at: 1 },
        { order_id: 'T002', customer_id: 'C02', amount: 50_000, channel: 'app', created_at: 2 },
        { order_id: 'T003', customer_id: 'C01', amount: 75_000, channel: 'web', created_at: 3 },
      ])],
    },
    {
      id: 'erp', name: 'ERP de ventas en tienda', kind: 'erp-sql', engine: 'ERP con interfaz SQL (simulado)',
      // El ERP filtra y proyecta, pero no agrega ni hace joins.
      capabilities: { predicate: true, projection: true, aggregation: false, join: false, ops: ALL_OPS },
      latency: { connectMs: 60, perRowMs: 0.05 }, rowBytes: 140,
      tables: [table('facturas', 'id_txn', [S('id_txn'), S('cliente'), N('valor'), S('sucursal'), N('fecha')], [
        { id_txn: 'T004', cliente: 'C03', valor: 40_000, sucursal: 'S1', fecha: 4 },
        { id_txn: 'T005', cliente: 'C99', valor: 80_000, sucursal: 'S2', fecha: 5 },
        { id_txn: 'T006', cliente: 'C04', valor: 55_000, sucursal: 'S1', fecha: 6 },
      ])],
    },
    {
      id: 'crm', name: 'CRM de clientes', kind: 'crm', engine: 'CRM con API de objetos (simulado)',
      // El CRM solo filtra por igualdad y proyecta; no agrega.
      capabilities: { predicate: true, projection: true, aggregation: false, join: false, ops: ['='] },
      latency: { connectMs: 80, perRowMs: 0.1 }, rowBytes: 200,
      tables: [table('customers', 'customer_id', [S('customer_id'), S('city'), S('name'), S('email')], [
        { customer_id: 'C01', city: 'Bogotá', name: 'Ana Rojas', email: 'ana@ejemplo.test' },
        { customer_id: 'C02', city: 'Medellín', name: 'Luis Gil', email: 'luis@ejemplo.test' },
        { customer_id: 'C03', city: 'Cali', name: 'Eva Mora', email: 'eva@ejemplo.test' },
        { customer_id: 'C04', city: 'Barranquilla', name: 'Raúl Paz', email: 'raul@ejemplo.test' },
      ])],
    },
    {
      id: 'segments', name: 'API REST de segmentos', kind: 'rest', engine: 'API REST JSON (simulada)',
      // La API devuelve documentos completos: no proyecta ni agrega; filtra solo por igualdad.
      capabilities: { predicate: true, projection: false, aggregation: false, join: false, ops: ['='] },
      latency: { connectMs: 120, perRowMs: 0.2 }, rowBytes: 300,
      tables: [table('segments', 'customer_id', [S('customer_id'), S('segment')], [
        { customer_id: 'C01', segment: 'Frecuente' },
        { customer_id: 'C02', segment: 'Nuevo' },
        { customer_id: 'C03', segment: 'Ocasional' },
        { customer_id: 'C04', segment: 'Frecuente' },
      ])],
    },
    {
      id: 'dwh', name: 'Data warehouse', kind: 'dwh', engine: 'Almacén de datos columnar (simulado)',
      capabilities: FULL, latency: { connectMs: 10, perRowMs: 0.005 }, rowBytes: 100, tables: [],
    },
  ];
}

/** Cambio de vigencia del encargo: T007 C02 60.000 llega a la tienda después de la carga. */
export const T007_EVENT: ChangeEvent = {
  at: 60_000, source: 'ecommerce', table: 'orders', note: 'Nueva venta T007 (C02, 60.000) en la tienda en línea',
  insert: [{ order_id: 'T007', customer_id: 'C02', amount: 60_000, channel: 'app', created_at: 7 }],
};

export const baseCatalog = (events: readonly ChangeEvent[] = []): Catalog => ({ sources: baseSources(), events });

/** Consulta del escenario obligatorio: ventas y transacciones por ciudad. */
export function salesByCity(join: 'left' | 'inner' = 'left'): Query {
  return {
    id: `ventas-por-ciudad-${join}`,
    facts: [
      { source: 'ecommerce', table: 'orders', map: { tx_id: 'order_id', customer_id: 'customer_id', amount: 'amount' } },
      { source: 'erp', table: 'facturas', map: { tx_id: 'id_txn', customer_id: 'cliente', amount: 'valor' } },
    ],
    dimension: { source: 'crm', table: 'customers', map: { customer_id: 'customer_id', city: 'city' } },
    join: { type: join, factKey: 'customer_id', dimKey: 'customer_id' },
    filter: null,
    groupBy: 'city',
    aggregates: [{ fn: 'count', column: null, as: 'transacciones' }, { fn: 'sum', column: 'amount', as: 'ventas' }],
    unmatchedLabel: 'Sin correspondencia',
    orderBy: { column: 'ventas', dir: 'desc' },
  };
}

/**
 * Variante «diferencia semántica que impide delegar»: el CRM compara texto sin distinguir mayúsculas ni tildes
 * (`ci-ai`) y C03 quedó capturado con la ciudad «bogota». El motor federado compara en binario: «Bogotá» ≠ «bogota».
 */
export function semanticCatalog(events: readonly ChangeEvent[] = []): Catalog {
  const sources = baseSources().map((s) => s.id !== 'crm' ? s : {
    ...s,
    capabilities: { ...s.capabilities, collation: 'ci-ai' as const },
    tables: s.tables.map((t) => ({ ...t, rows: t.rows.map((r) => (r.customer_id === 'C03' ? { ...r, city: 'bogota' } : r)) })),
  });
  return { sources, events };
}

/** Consulta de la variante: ventas de la ciudad «Bogotá» (filtro de texto sobre la dimensión del CRM). */
export function bogotaSales(): Query {
  return { ...salesByCity('inner'), id: 'ventas-bogota', dimFilter: { column: 'city', op: '=', value: 'Bogotá' } };
}

export const sourceOf = (catalog: Catalog, id: string): Source => {
  const s = catalog.sources.find((x) => x.id === id);
  if (!s) throw new IvfError('unknown-source', `Fuente desconocida: ${id}`);
  return s;
};
export const tableOf = (source: Source, name: string): Table => {
  const t = source.tables.find((x) => x.name === name);
  if (!t) throw new IvfError('unknown-table', `La fuente ${source.id} no tiene la tabla ${name}`);
  return t;
};

/**
 * Estado de las fuentes en el instante `t`: se aplican, en orden, los cambios con `at ≤ t`.
 * Cada cambio incrementa la versión de su tabla. Función pura.
 */
export function stateAt(catalog: Catalog, t: number): Source[] {
  const events = catalog.events.map((e, i) => ({ e, i })).filter(({ e }) => e.at <= t).sort((a, b) => a.e.at - b.e.at || a.i - b.i);
  const sources = catalog.sources.map((s) => ({ ...s, tables: s.tables.map((tb) => ({ ...tb })) }));
  for (const { e } of events) {
    const src = sources.find((s) => s.id === e.source);
    const tb = src?.tables.find((x) => x.name === e.table);
    if (!src || !tb) throw new IvfError('bad-event', `Cambio sobre una tabla inexistente: ${e.source}.${e.table}`);
    let rows = [...tb.rows];
    if (e.remove) rows = rows.filter((r) => !e.remove!.includes(String(r[tb.key])));
    if (e.update) rows = rows.map((r) => e.update!.find((u) => u[tb.key] === r[tb.key]) ?? r);
    if (e.insert) {
      const keys = new Set(rows.map((r) => r[tb.key]));
      for (const r of e.insert) {
        // La clave de la tabla de origen es única: insertar una clave existente es un error del escenario.
        if (keys.has(r[tb.key])) throw new IvfError('duplicate-key', `Clave repetida en ${e.source}.${e.table}: ${String(r[tb.key])}`);
        keys.add(r[tb.key]);
        rows.push(r);
      }
    }
    Object.assign(tb, { rows, version: tb.version + 1, updatedAt: e.at });
  }
  return sources;
}
