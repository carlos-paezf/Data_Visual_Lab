import type { ColumnDef, Row, Table } from './table';
import type { Dataset } from './types';

/**
 * Escenario base: una tienda ficticia que vende en tiendas físicas y en su plataforma digital. Diez ventas, el
 * catálogo maestro de clientes (CRM) y la facturación como referencia autorizada del importe. Datos sintéticos;
 * los correos usan el dominio reservado `example.invalid`.
 *
 * Anomalías sembradas (y nada más):
 * - R03: correo obligatorio ausente e importe negativo.
 * - R04: misma venta que R02 por atributos de negocio (cliente, fecha, importe, canal) con otro número de pedido:
 *   un reintento de la plataforma digital. Llega después (ingest_seq 4 > 2).
 * - R05: cliente C99, que no existe en el CRM.
 * - R06: importe 150.000; la factura autorizada dice 105.000.
 * - R07: última actualización el 12 de noviembre; con evaluación el 30 y umbral de 7 días, está desactualizado.
 * - R08: ciudad Cali; el CRM registra al cliente C06 en Bogotá.
 * - R09: sin teléfono, que es opcional.
 */
export const EVALUATED_AT = '2026-11-30';
export const MAX_AGE_DAYS = 7;

export const SALES_COLUMNS: readonly ColumnDef[] = [
  { name: 'record_id', kind: 'string', label: 'Id. técnico', required: true, description: 'Identificador técnico asignado al ingerir.' },
  { name: 'order_id', kind: 'string', label: 'Pedido', required: true, description: 'Número de pedido del sistema de origen.' },
  { name: 'channel', kind: 'string', label: 'Canal', required: true },
  { name: 'customer_id', kind: 'string', label: 'Cliente', required: true, description: 'Clave foránea al CRM.' },
  { name: 'email', kind: 'string', label: 'Correo', required: true },
  { name: 'amount', kind: 'integer', label: 'Importe (COP)', required: true },
  { name: 'city', kind: 'string', label: 'Ciudad', required: true },
  { name: 'order_date', kind: 'date', label: 'Fecha del pedido', required: true },
  { name: 'updated_at', kind: 'date', label: 'Actualizado', required: true },
  { name: 'phone', kind: 'string', label: 'Teléfono', required: false },
  { name: 'ingest_seq', kind: 'integer', label: 'Orden de llegada', required: true },
];

const sale = (n: number, order: string, channel: string, customer: string, email: string | null, amount: number, city: string, date: string, updated: string, phone: string | null, seq = n): Row => ({
  record_id: `R${String(n).padStart(2, '0')}`, order_id: order, channel, customer_id: customer, email, amount, city, order_date: date, updated_at: updated, phone, ingest_seq: seq,
});

export const BASE_SALES: readonly Row[] = [
  sale(1, 'O-1001', 'tienda', 'C01', 'ana.rojas@example.invalid', 85000, 'Bogotá', '2026-11-27', '2026-11-27', '3001112233'),
  sale(2, 'O-1002', 'web', 'C02', 'luis.mejia@example.invalid', 120000, 'Medellín', '2026-11-28', '2026-11-28', '3104445566'),
  sale(3, 'O-1003', 'tienda', 'C03', null, -45000, 'Cali', '2026-11-28', '2026-11-28', '3157778899'),
  sale(4, 'O-1011', 'web', 'C02', 'luis.mejia@example.invalid', 120000, 'Medellín', '2026-11-28', '2026-11-28', '3104445566'),
  sale(5, 'O-1004', 'web', 'C99', 'marta.gil@example.invalid', 60000, 'Bogotá', '2026-11-29', '2026-11-29', '3201234567'),
  sale(6, 'O-1005', 'tienda', 'C04', 'jorge.diaz@example.invalid', 150000, 'Barranquilla', '2026-11-26', '2026-11-26', '3009876543'),
  sale(7, 'O-1006', 'web', 'C05', 'paula.leon@example.invalid', 70000, 'Bogotá', '2026-11-10', '2026-11-12', '3112223344'),
  sale(8, 'O-1007', 'tienda', 'C06', 'diego.ruiz@example.invalid', 95000, 'Cali', '2026-11-27', '2026-11-27', '3185556677'),
  sale(9, 'O-1008', 'web', 'C07', 'sofia.mora@example.invalid', 40000, 'Medellín', '2026-11-29', '2026-11-29', null),
  sale(10, 'O-1009', 'tienda', 'C08', 'andres.vela@example.invalid', 110000, 'Bogotá', '2026-11-29', '2026-11-29', '3013334455'),
];

export const BASE_CUSTOMERS: readonly Row[] = [
  { customer_id: 'C01', name: 'Ana Rojas', city: 'Bogotá', segment: 'frecuente' },
  { customer_id: 'C02', name: 'Luis Mejía', city: 'Medellín', segment: 'nuevo' },
  { customer_id: 'C03', name: 'Carmen Ortiz', city: 'Cali', segment: 'frecuente' },
  { customer_id: 'C04', name: 'Jorge Díaz', city: 'Barranquilla', segment: 'ocasional' },
  { customer_id: 'C05', name: 'Paula León', city: 'Bogotá', segment: 'frecuente' },
  { customer_id: 'C06', name: 'Diego Ruiz', city: 'Bogotá', segment: 'ocasional' },
  { customer_id: 'C07', name: 'Sofía Mora', city: 'Medellín', segment: 'nuevo' },
  { customer_id: 'C08', name: 'Andrés Vela', city: 'Bogotá', segment: 'frecuente' },
];

/** Facturación: referencia autorizada del importe. Solo cubre cinco pedidos (la cobertura es parte de la lección). */
export const BASE_INVOICES: readonly Row[] = [
  { invoice_id: 'F-501', order_id: 'O-1001', amount_billed: 85000 },
  { invoice_id: 'F-502', order_id: 'O-1002', amount_billed: 120000 },
  { invoice_id: 'F-505', order_id: 'O-1005', amount_billed: 105000 },
  { invoice_id: 'F-508', order_id: 'O-1008', amount_billed: 40000 },
  { invoice_id: 'F-509', order_id: 'O-1009', amount_billed: 110000 },
];

export const CITY_DOMAIN: readonly string[] = ['Bogotá', 'Medellín', 'Cali', 'Barranquilla', 'Bucaramanga', 'Cartagena'];

export const salesTable = (rows: readonly Row[]): Table => ({ id: 'ventas', label: 'Ventas', source: 'Tiendas físicas y plataforma digital', columns: SALES_COLUMNS, rows, idColumn: 'record_id' });

export const customersTable = (rows: readonly Row[] = BASE_CUSTOMERS): Table => ({
  id: 'clientes', label: 'Clientes (CRM)', source: 'CRM · catálogo maestro', idColumn: 'customer_id',
  columns: [
    { name: 'customer_id', kind: 'string', label: 'Cliente', required: true },
    { name: 'name', kind: 'string', label: 'Nombre', required: true },
    { name: 'city', kind: 'string', label: 'Ciudad registrada', required: true },
    { name: 'segment', kind: 'string', label: 'Segmento', required: false },
  ],
  rows,
});

export const invoicesTable = (rows: readonly Row[] = BASE_INVOICES): Table => ({
  id: 'facturacion', label: 'Facturación', source: 'Sistema de facturación (referencia autorizada)', idColumn: 'invoice_id',
  columns: [
    { name: 'invoice_id', kind: 'string', label: 'Factura', required: true },
    { name: 'order_id', kind: 'string', label: 'Pedido', required: true },
    { name: 'amount_billed', kind: 'integer', label: 'Importe facturado (COP)', required: true },
  ],
  rows,
});

export function baseDataset(): Dataset {
  return {
    id: 'base', label: 'Escenario base · 10 ventas', evaluatedAt: EVALUATED_AT, main: 'ventas',
    tables: { ventas: salesTable(BASE_SALES), clientes: customersTable(), facturacion: invoicesTable() },
  };
}
