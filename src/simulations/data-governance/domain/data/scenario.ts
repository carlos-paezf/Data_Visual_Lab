/**
 * Escenario canónico (especificación §4.1): una tienda de comercio electrónico SINTÉTICA. Ningún dato corresponde a una
 * persona real; los documentos y correos son inventados (`correo.test` es un dominio reservado para pruebas).
 *
 * Solo datos: el motor y el oráculo los consumen; ninguno de los dos los recalcula aquí. Las capas Bronze y Silver son
 * copias de las fuentes; Gold se deriva con una agregación mínima documentada (`goldVentasCiudad`), que el oráculo
 * recalcula por su cuenta desde las tablas base.
 */
import { deepFreeze } from '../util/freeze';
import { ASSETS, SUBJECTS } from '../ids';
import type { Asset, ColumnSpec, LegalHold, RetentionRule, Row, Subject, Table } from '../types';
import type { Purpose } from '../contract';

const TODAS: readonly Purpose[] = ['analisis-comercial', 'modelado-analitico', 'marketing-directo', 'auditoria-cumplimiento', 'atencion-titular'];

export const SUBJECT_LIST: readonly Subject[] = deepFreeze([
  { id: SUBJECTS.owner, label: 'Data Owner comercial', roles: ['owner'], attributes: {} },
  { id: SUBJECTS.steward, label: 'Data Steward', roles: ['steward'], attributes: {} },
  { id: SUBJECTS.custodian, label: 'Data Custodian', roles: ['custodian'], attributes: {} },
  { id: SUBJECTS.engineer, label: 'Data Engineer', roles: ['engineer'], attributes: {} },
  { id: SUBJECTS.scientist, label: 'Data Scientist', roles: ['scientist'], attributes: {} },
  { id: SUBJECTS.analyst, label: 'Analista comercial', roles: ['analyst'], attributes: { area: 'comercial', formacion_privacidad: true, vinculo: 'planta' } },
  { id: SUBJECTS.analystNoArea, label: 'Analista sin área registrada', roles: ['analyst'], attributes: {} },
  { id: SUBJECTS.auditor, label: 'Auditor interno', roles: ['auditor'], attributes: { formacion_privacidad: true } },
  { id: SUBJECTS.marketing, label: 'Analista de marketing', roles: ['marketing'], attributes: { formacion_privacidad: false } },
]);

const col = (id: string, type: ColumnSpec['type'], classification: ColumnSpec['classification'], tags: ColumnSpec['tags'], purposes: readonly Purpose[] = []): ColumnSpec => ({ id, type, classification, tags, purposes });

/** Columnas de clientes (§4.1, tabla de clasificación). */
export const CLIENTES_COLUMNS: readonly ColumnSpec[] = deepFreeze([
  col('cliente', 'string', 'interno', ['identificador-interno']),
  col('nombre', 'string', 'confidencial', ['identificador-directo', 'dato-personal'], ['auditoria-cumplimiento', 'atencion-titular']),
  col('documento', 'string', 'restringido', ['identificador-directo', 'dato-personal'], ['auditoria-cumplimiento', 'atencion-titular']),
  col('correo', 'string', 'confidencial', ['identificador-directo', 'dato-personal'], ['marketing-directo', 'auditoria-cumplimiento', 'atencion-titular']),
  col('ciudad', 'string', 'interno', ['cuasi-identificador', 'dato-personal'], TODAS),
  col('rango_edad', 'string', 'interno', ['cuasi-identificador', 'dato-personal'], TODAS),
  col('segmento', 'string', 'interno', []),
  col('consentimiento_marketing', 'boolean', 'confidencial', ['metadato-de-autorizacion'], ['marketing-directo', 'auditoria-cumplimiento', 'atencion-titular']),
]);

export const VENTAS_COLUMNS: readonly ColumnSpec[] = deepFreeze([
  col('txn', 'string', 'interno', []),
  col('cliente', 'string', 'interno', ['identificador-interno']),
  col('fecha', 'date', 'interno', []),
  col('importe', 'integer', 'interno', []),
  col('canal', 'string', 'interno', []),
]);

const GOLD_CIUDAD_COLUMNS: readonly ColumnSpec[] = deepFreeze([
  col('ciudad', 'string', 'interno', ['cuasi-identificador'], TODAS),
  col('n_clientes', 'integer', 'interno', []),
  col('n_ventas', 'integer', 'interno', []),
  col('total', 'integer', 'interno', []),
]);

const GOLD_SEGMENTOS_COLUMNS: readonly ColumnSpec[] = deepFreeze([
  col('cliente_seudonimo', 'string', 'interno', ['identificador-interno']),
  col('segmento', 'string', 'interno', []),
  col('puntaje', 'integer', 'interno', []),
]);

const RET_CLIENTES = 1_825;

const asset = (id: string, layer: Asset['layer'], columns: readonly ColumnSpec[], dataSubjectColumn: string | null, derivedFrom: readonly string[], retentionTicks: number | null = null): Asset => ({
  id,
  layer,
  columns,
  owner: SUBJECTS.owner,
  steward: SUBJECTS.steward,
  custodian: SUBJECTS.custodian,
  quality: 'aprobada',
  dataSubjectColumn,
  retentionTicks,
  derivedFrom,
});

export const ASSET_LIST: readonly Asset[] = deepFreeze([
  asset(ASSETS.crmClientes, 'source', CLIENTES_COLUMNS, 'cliente', [], RET_CLIENTES),
  asset(ASSETS.ventas, 'source', VENTAS_COLUMNS, 'cliente', []),
  asset(ASSETS.bronzeClientes, 'bronze', CLIENTES_COLUMNS, 'cliente', [ASSETS.crmClientes], RET_CLIENTES),
  asset(ASSETS.bronzeVentas, 'bronze', VENTAS_COLUMNS, 'cliente', [ASSETS.ventas]),
  asset(ASSETS.silverClientes, 'silver', CLIENTES_COLUMNS, 'cliente', [ASSETS.bronzeClientes], RET_CLIENTES),
  asset(ASSETS.silverVentas, 'silver', VENTAS_COLUMNS, 'cliente', [ASSETS.bronzeVentas]),
  asset(ASSETS.goldVentasCiudad, 'gold', GOLD_CIUDAD_COLUMNS, null, [ASSETS.silverVentas, ASSETS.silverClientes]),
  asset(ASSETS.goldSegmentos, 'gold', GOLD_SEGMENTOS_COLUMNS, null, [ASSETS.silverClientes]),
]);

const cliente = (n: number, ciudad: string, rango: string, segmento: string, consentimiento: boolean): Row => {
  const id = `C0${n}`;
  return { cliente: id, nombre: `Cliente 0${n}`, documento: `90010000${n}`, correo: `c0${n}@correo.test`, ciudad, rango_edad: rango, segmento, consentimiento_marketing: consentimiento };
};

export const CLIENTES_ROWS: readonly Row[] = deepFreeze([
  cliente(1, 'Bogotá', '25-34', 'empresa', true),
  cliente(2, 'Medellín', '35-44', 'pyme', false),
  cliente(3, 'Bogotá', '25-34', 'pyme', true),
  cliente(4, 'Bogotá', '45-54', 'empresa', false),
  cliente(5, 'Medellín', '25-34', 'persona', true),
  cliente(6, 'Bogotá', '35-44', 'persona', false),
  cliente(7, 'Cali', '55-64', 'empresa', true),
  cliente(8, 'Medellín', '45-54', 'pyme', true),
]);

const venta = (txn: string, cli: string, fecha: string, importe: number, canal: string): Row => ({ txn, cliente: cli, fecha, importe, canal });

export const VENTAS_ROWS: readonly Row[] = deepFreeze([
  venta('T01', 'C01', '2026-11-03', 250_000, 'web'),
  venta('T02', 'C02', '2026-11-04', 180_000, 'tienda'),
  venta('T03', 'C03', '2026-11-05', 320_000, 'web'),
  venta('T04', 'C04', '2026-11-06', 410_000, 'tienda'),
  venta('T05', 'C05', '2026-11-07', 95_000, 'app'),
  venta('T06', 'C06', '2026-11-08', 140_000, 'web'),
  venta('T07', 'C07', '2026-11-09', 300_000, 'tienda'),
  venta('T08', 'C08', '2026-11-10', 210_000, 'app'),
  venta('T09', 'C01', '2026-11-12', 175_000, 'tienda'),
  venta('T10', 'C03', '2026-11-14', 230_000, 'app'),
  venta('T11', 'C07', '2026-11-16', 150_000, 'web'),
  venta('T12', 'C07', '2026-11-18', 150_000, 'app'),
]);

/** Orden de ciudades en Gold: el de primera aparición en el maestro de clientes (determinista). */
function goldVentasCiudad(clientes: readonly Row[], ventas: readonly Row[]): Row[] {
  const cityOf = new Map<string, string>();
  for (const c of clientes) cityOf.set(String(c.cliente), String(c.ciudad));
  const order: string[] = [];
  const agg = new Map<string, { holders: Set<string>; n: number; total: number }>();
  for (const c of clientes) {
    const city = String(c.ciudad);
    if (!agg.has(city)) {
      order.push(city);
      agg.set(city, { holders: new Set(), n: 0, total: 0 });
    }
  }
  for (const v of ventas) {
    const city = cityOf.get(String(v.cliente));
    if (city === undefined) continue;
    const a = agg.get(city)!;
    a.holders.add(String(v.cliente));
    a.n += 1;
    a.total += Number(v.importe);
  }
  return order.map((city) => {
    const a = agg.get(city)!;
    return { ciudad: city, n_clientes: a.holders.size, n_ventas: a.n, total: a.total };
  });
}

/** Producto analítico sintético: el seudónimo aquí es un rótulo fijo (`S01`…), no un cálculo; `puntaje` es inventado. */
const SEGMENTOS_ROWS: readonly Row[] = CLIENTES_ROWS.map((c, i) => ({ cliente_seudonimo: `S0${i + 1}`, segmento: c.segmento, puntaje: [72, 55, 64, 81, 40, 47, 90, 58][i] }));

export const TABLES: readonly Table[] = deepFreeze([
  { asset: ASSETS.crmClientes, rows: CLIENTES_ROWS },
  { asset: ASSETS.ventas, rows: VENTAS_ROWS },
  { asset: ASSETS.bronzeClientes, rows: CLIENTES_ROWS },
  { asset: ASSETS.bronzeVentas, rows: VENTAS_ROWS },
  { asset: ASSETS.silverClientes, rows: CLIENTES_ROWS },
  { asset: ASSETS.silverVentas, rows: VENTAS_ROWS },
  { asset: ASSETS.goldVentasCiudad, rows: goldVentasCiudad(CLIENTES_ROWS, VENTAS_ROWS) },
  { asset: ASSETS.goldSegmentos, rows: SEGMENTOS_ROWS },
]);

export const RETENTION: readonly RetentionRule[] = deepFreeze([
  { id: 'RET-CLIENTES', assets: [ASSETS.crmClientes, ASSETS.bronzeClientes, ASSETS.silverClientes], ticksAfterExit: RET_CLIENTES },
]);

export const HOLDS: readonly LegalHold[] = deepFreeze([
  { id: 'H-01', assets: [ASSETS.ventas, ASSETS.bronzeVentas, ASSETS.silverVentas], dataSubjects: ['C05'], from: 18, reason: 'Investigación interna sobre una devolución (ficticia)' },
]);

/** Columnas de contacto que se suprimen primero en una supresión parcial (§5.6, M14). */
export const CONTACT_COLUMNS: readonly string[] = deepFreeze(['nombre', 'documento', 'correo']);

/** Clave didáctica del seudónimo con clave. Viaja en el paquete: limitación declarada (I15). */
export const PSEUDONYM_KEY = 'clave-didactica-dg';
