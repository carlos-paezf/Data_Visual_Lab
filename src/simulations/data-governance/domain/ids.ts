/**
 * Identificadores fijos del escenario canónico (§4.1) y utilidades de nombre. Sin estado ni dependencias de entorno.
 */
import type { AssetId, AssetPattern, SubjectId } from './types';

export const SUBJECTS = {
  owner: 'U-OWN',
  steward: 'U-STW',
  custodian: 'U-CUS',
  engineer: 'U-ENG',
  scientist: 'U-SCI',
  analyst: 'U-ANA',
  analystNoArea: 'U-ANX',
  auditor: 'U-AUD',
  marketing: 'U-MKT',
} as const satisfies Record<string, SubjectId>;

export const ASSETS = {
  crmClientes: 'crm.clientes',
  ventas: 'ventas.transacciones',
  bronzeClientes: 'bronze.clientes',
  bronzeVentas: 'bronze.ventas',
  silverClientes: 'silver.clientes',
  silverVentas: 'silver.ventas',
  goldVentasCiudad: 'gold.ventas_ciudad',
  goldSegmentos: 'gold.segmentos_modelo',
} as const satisfies Record<string, AssetId>;

/** PEP por defecto de la aplicación analítica; los incidentes usan otros (tablero, campaña). */
export const PEPS = { app: 'pep-app', dashboard: 'pep-tablero', campaign: 'pep-campana', lifecycle: 'pep-ciclo-vida' } as const;

/**
 * ¿`asset` encaja con `pattern`? Un patrón es un identificador exacto o un prefijo terminado en `.*` (`gold.*`).
 * No hay otros comodines: `*` a secas no se admite (la política debe nombrar las capas).
 */
export function matchesAsset(pattern: AssetPattern, asset: AssetId): boolean {
  if (pattern.endsWith('.*')) return asset.startsWith(pattern.slice(0, -1));
  return pattern === asset;
}

export function matchesAny(patterns: readonly AssetPattern[], asset: AssetId): boolean {
  return patterns.some((p) => matchesAsset(p, asset));
}

/** Comparación de cadenas independiente de la configuración regional (unidades de código UTF-16). */
export function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
