import type { Metric, ReconStatus } from '../domain';

/** Entero con «.» como separador de miles (COP): 280000 → «280.000». */
export const fmtInt = (n: number): string => {
  const s = String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return n < 0 ? `-${s}` : s;
};
export const fmtCop = (n: number): string => `$${fmtInt(n)}`;
/** Diferencia con signo: +75.000 / −5.000 / 0. */
export const fmtDiff = (n: number): string => (n > 0 ? `+${fmtInt(n)}` : n < 0 ? `−${fmtInt(-n)}` : '0');
export const fmtMs = (n: number): string => `${fmtInt(n)} ms`;

export const NOT_AVAILABLE = 'no disponible';

/** Un valor no disponible nunca se muestra como 0: lleva el texto «no disponible» y su motivo. */
export function metricText(m: Metric, format: (n: number) => string = fmtInt): { text: string; reason: string | null } {
  return m.value === null ? { text: NOT_AVAILABLE, reason: m.reason ?? 'no calculable' } : { text: format(m.value), reason: null };
}

/** Categorías de reconciliación: texto e icono (el color nunca es el único canal). */
export const RECON_LABEL: Readonly<Record<ReconStatus | 'not-evaluable', string>> = {
  match: 'coincide', missing: 'falta en destino', extra: 'sobra en destino', different: 'valor distinto', duplicate: 'duplicada', pending: 'pendiente', 'not-evaluable': 'no evaluable',
};
export const RECON_GLYPH: Readonly<Record<ReconStatus | 'not-evaluable', string>> = {
  match: '✓', missing: '∅', extra: '＋', different: '≠', duplicate: '⧉', pending: '◔', 'not-evaluable': '?',
};

export const METRIC_LABEL: Readonly<Record<string, string>> = {
  'source.keys': 'Registros en el origen', 'source.lastLsn': 'Última posición del log', 'source.transactionsCommitted': 'Transacciones confirmadas', 'source.transactionsAborted': 'Transacciones abortadas',
  'source.triggerWrites': 'Escrituras del trigger', 'transfer.rowsRead': 'Filas leídas de la tabla', 'target.keys': 'Claves en el destino', 'target.rows': 'Filas en el destino',
  'target.inserted': 'Insertadas en el destino', 'target.updated': 'Actualizadas en el destino', 'target.deleted': 'Eliminadas en el destino', 'target.checkpoints': 'Checkpoints persistidos',
  'events.captured': 'Eventos capturados', 'events.delivered': 'Eventos entregados', 'events.applied': 'Eventos aplicados', 'events.duplicatesDiscarded': 'Descartados (duplicado u obsoleto)',
  'events.pending': 'Eventos pendientes', 'events.rejected': 'Eventos rechazados', 'events.buffered': 'Eventos en búfer', 'events.uncommittedApplied': 'Aplicados sin confirmar',
  'distance.positions': 'Distancia de posiciones', 'lag.ms': 'Retraso', 'lag.unappliedMs': 'Retraso sin aplicar',
  'reconcile.divergences': 'Claves divergentes', 'reconcile.missing': 'Faltantes', 'reconcile.extra': 'Excedentes', 'reconcile.different': 'Distintas', 'reconcile.duplicate': 'Duplicadas', 'reconcile.diffCOP': 'Diferencia (COP)',
};

export const UNIT_LABEL: Readonly<Record<string, string>> = {
  events: 'eventos', keys: 'claves', effects: 'efectos', lsn: 'posición', positions: 'posiciones', ms: 'ms', COP: 'COP', rows: 'filas', transactions: 'transacciones', checkpoints: 'checkpoints',
};

const UNIT_SINGULAR: Readonly<Record<string, string>> = {
  events: 'evento', keys: 'clave', effects: 'efecto', positions: 'posición', rows: 'fila', transactions: 'transacción',
};

/** Unidad de una métrica concordada con su valor: 1 → «efecto», 0 o varios → «efectos»; las unidades invariables no cambian. */
export function unitLabel(unit: string, value: number | null): string {
  const plural = UNIT_LABEL[unit] ?? unit;
  return value !== null && Math.abs(value) === 1 ? UNIT_SINGULAR[unit] ?? plural : plural;
}

export const ACTOR_LABEL: Readonly<Record<string, string>> = {
  source: 'Origen', snapshot: 'Snapshot', extractor: 'Extractor', connector: 'Conector', queue: 'Cola', consumer: 'Consumidor', target: 'Destino', checkpoint: 'Checkpoint', retention: 'Retención', reconciler: 'Reconciliador',
};
