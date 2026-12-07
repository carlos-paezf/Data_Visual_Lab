import { fmtInt } from '../domain/execute';
import type { Location, PlanNode, Value } from '../domain/types';

/** Entero con separador de miles «.» (independiente de la configuración regional). */
export const fmt = fmtInt;

/** Milisegundos simulados con coma decimal y hasta dos decimales. */
export const fmtMs = (x: number): string => String(Math.round(x * 100) / 100).replace('.', ',');

/** Unidades ilustrativas con separador de miles «.» y coma decimal (hasta dos decimales). */
export const fmtMoney = (x: number): string => {
  const [int, dec] = String(Math.round(x * 100) / 100).split('.');
  return `${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${dec ? `,${dec}` : ''}`;
};

/** Valor de una celda: NULL explícito, enteros con separador de miles y decimales con coma. */
export const fmtValue = (v: Value): string => (v === null ? 'NULL' : typeof v === 'number' ? (Number.isInteger(v) ? fmt(v) : String(v).replace('.', ',')) : v);

export const plural = (n: number, one: string, many: string): string => `${fmt(n)} ${n === 1 ? one : many}`;

/** «3 filas × 5 columnas». */
export const dims = (rows: number, cols: number): string => `${plural(rows, 'fila', 'filas')} × ${plural(cols, 'columna', 'columnas')}`;

/** Rótulos en español de las estrategias de join (los ids del dominio son los nombres técnicos en inglés). */
export const JOIN_STRATEGY_LABEL: Readonly<Record<string, string>> = {
  centralized: 'Centralizado', 'ship-small': 'Mover la pequeña', 'semi-join': 'Semi-join', delegated: 'Delegado', broadcast: 'Difusión (broadcast)', repartition: 'Reparto por hash (shuffle)',
};
export const joinStrategyLabel = (id: string): string => JOIN_STRATEGY_LABEL[id] ?? id;
/** Sustituye los ids de estrategia entre comillas angulares de un texto del dominio («centralized» → «Centralizado»). */
export const spanishStrategies = (text: string): string => text
  .replace(/«([a-z-]+)»/g, (m, id: string) => (id in JOIN_STRATEGY_LABEL ? `«${JOIN_STRATEGY_LABEL[id]}»` : m))
  .replace(/\b(centralized|ship-small|semi-join|delegated|broadcast|repartition)\b/g, (id: string) => JOIN_STRATEGY_LABEL[id])
  .replace(/\b(fed|dwh|ecommerce|erp|crm)\b/g, (id: string) => systemLabel(id));

/** Rótulos en español de los sistemas del plan de un join (fuentes y motor federado). */
const SYSTEM_LABEL: Readonly<Record<string, string>> = {
  fed: 'Motor federado', dwh: 'DWH', ecommerce: 'Tienda en línea', erp: 'ERP', crm: 'CRM', segments: 'API de segmentos',
};
export const systemLabel = (id: string): string => {
  const [base, rest] = id.split(':');
  const name = SYSTEM_LABEL[base] ?? base;
  return rest === 'particiones' ? `${name} (particiones)` : rest ? `${name}: ${rest}` : name;
};

/** Ubicación de un operador en el rótulo del diagrama. */
export const LOCATION_LABEL: Record<Location, string> = {
  source: 'En la fuente', network: 'Red', 'federation-engine': 'Motor federado', warehouse: 'DWH', cache: 'Caché',
};

export type OpState = 'pending' | 'current' | 'done' | 'failed' | 'skipped';

/** Estado de un operador: glifo y texto; el color solo los refuerza. */
export const OP_STATE: Record<OpState, { glyph: string; label: string }> = {
  pending: { glyph: '○', label: 'pendiente' },
  current: { glyph: '▶', label: 'en curso' },
  done: { glyph: '✓', label: 'hecho' },
  failed: { glyph: '✕', label: 'fallido' },
  skipped: { glyph: '⊘', label: 'omitido' },
};

const OP_NAME: Record<PlanNode['op'], string> = {
  scan: 'Scan', filter: 'Filter', project: 'Project', union_all: 'UNION ALL', join: 'JOIN', aggregate: 'Agg', sort: 'Sort',
  transfer: 'Transfer', materialize: 'Materialize', cache_read: 'Cache read', cache_write: 'Cache write',
};

/** Nombre corto de un operador para su ficha en el diagrama. */
export function shortName(node: PlanNode): string {
  if (node.op === 'aggregate') {
    const mode = (node.params as { mode?: string }).mode;
    return mode === 'partial' ? 'Agg parcial' : mode === 'final' ? 'Agg final' : 'Agg';
  }
  if (node.op === 'join') return `${(node.params as { type?: string }).type === 'inner' ? 'INNER' : 'LEFT'} JOIN`;
  return OP_NAME[node.op];
}
