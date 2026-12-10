import type { DatasetId } from '../domain';

/**
 * Metadatos de NEGOCIO de cada dataset: los escriben personas en el catálogo (descripción y responsable). El motor no los deriva de ninguna
 * ejecución, y por eso el capítulo 2 los separa de los técnicos y de los operativos. Son datos sintéticos y no llevan cifras.
 */
export interface BusinessMetadata {
  readonly description: string;
  readonly owner: string;
}

export const BUSINESS_METADATA: Readonly<Record<DatasetId, BusinessMetadata>> = {
  'crm.clientes': { description: 'Maestro de clientes del sistema CRM.', owner: 'Equipo de CRM' },
  'ventas.transacciones': { description: 'Transacciones de venta registradas por el sistema de Ventas.', owner: 'Equipo de Ventas' },
  'raw.clientes': { description: 'Copia fiel de los clientes tal como llegaron.', owner: 'Ingeniería de datos' },
  'raw.transacciones': { description: 'Copia fiel de las transacciones tal como llegaron.', owner: 'Ingeniería de datos' },
  'val.transacciones': { description: 'Transacciones que cumplen la regla de validación del importe.', owner: 'Calidad de datos' },
  'dedup.transacciones': { description: 'Transacciones validadas y sin reenvíos repetidos.', owner: 'Calidad de datos' },
  'dedup.clientes': { description: 'Clientes sin filas repetidas (solo existe si se activa la recuperación del incidente de duplicación por join).', owner: 'Calidad de datos' },
  'silver.ventas': { description: 'Ventas válidas, únicas y enriquecidas con la ciudad del cliente.', owner: 'Ingeniería de datos' },
  'gold.ventas_ciudad': { description: 'Ventas totales y número de ventas por ciudad.', owner: 'Analítica comercial' },
  'ind.total_ventas': { description: 'Indicador: total de ventas en COP.', owner: 'Analítica comercial' },
  'ind.ventas_por_ciudad': { description: 'Indicador: ventas en COP por ciudad.', owner: 'Analítica comercial' },
  'consumer.tablero': { description: 'Tablero comercial que lee los indicadores.', owner: 'Dirección comercial' },
  'consumer.reporte': { description: 'Reporte regulatorio que lee el total de ventas.', owner: 'Cumplimiento' },
};
