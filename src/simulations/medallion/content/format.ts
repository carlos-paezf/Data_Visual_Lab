import type { LayerId, Metric, OperationKind, OperationValue } from '../domain/types';

/** Entero con «.» como separador de miles (COP): 280000 → «280.000». */
export const fmtInt = (n: number): string => {
  const s = String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return n < 0 ? `-${s}` : s;
};
/** Moneda COP: «$280.000». */
export const fmtCop = (n: number): string => `$${fmtInt(n)}`;
/** Promedio en COP con coma decimal solo si no es entero: 70000 → «$70.000»; 70333,33 → «$70.333,33». */
export const fmtAvg = (n: number): string => {
  if (Number.isInteger(n)) return fmtCop(n);
  const [i, d] = n.toFixed(2).split('.');
  return `${fmtCop(Number(i))},${d}`;
};
/** Proporción como porcentaje entero: 0,5 → «50 %». */
export const fmtPct = (p: number): string => `${Math.round(p * 100)} %`;

export const NOT_AVAILABLE = 'no disponible';

/** Un valor no disponible nunca se muestra como 0: lleva el texto «no disponible» y su motivo. */
export function metricText(m: Metric, format: (n: number) => string = fmtInt): { text: string; reason: string | null } {
  return m.value === null ? { text: NOT_AVAILABLE, reason: m.reason ?? 'no calculable' } : { text: format(m.value), reason: null };
}

export const LAYER_LABEL: Readonly<Record<LayerId, string>> = {
  ingest: 'Ingestión (Ingestion)', bronze: 'Bronze', silver: 'Silver', gold: 'Gold', publish: 'Consumo (Publication)',
};
export const LAYER_SHORT: Readonly<Record<LayerId, string>> = { ingest: 'Ingestión', bronze: 'Bronze', silver: 'Silver', gold: 'Gold', publish: 'Consumo' };

export const OP_LABEL: Readonly<Record<OperationKind, string>> = {
  'ingest-event': 'Ingerir evento', 'apply-correction': 'Aplicar corrección', dedupe: 'Deduplicar por clave de negocio', validate: 'Validar reglas',
  'promote-silver': 'Promover a Silver', quarantine: 'Enviar a cuarentena', 'gate-decision': 'Decisión del Quality Gate', aggregate: 'Agregar por ciudad',
  'compute-indicator': 'Calcular indicador', 'build-detail': 'Construir detalle', publish: 'Publicar', 'publish-failed': 'Publicación fallida',
  'resume-checkpoint': 'Reanudar desde checkpoint', noop: 'Sin cambios',
};

export const STATE_LABEL = { applied: 'aplicada', held: 'retenida', blocked: 'bloqueada', failed: 'fallida', skipped: 'omitida' } as const;
export const STATE_GLYPH = { applied: '✓', held: '⏸', blocked: '⛔', failed: '✕', skipped: '↷' } as const;

/** Texto de un valor de operación (los números COP se ven con separador de miles). */
export function valueText(key: string, v: OperationValue[string]): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'number') return /amount|total|importe|value/i.test(key) ? fmtInt(v) : String(v);
  return String(v);
}
