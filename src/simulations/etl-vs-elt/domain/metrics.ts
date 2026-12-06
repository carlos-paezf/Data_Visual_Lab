import { isBlank } from './rules';
import { CANONICAL, type OpKind, type OpResult, type PipelineState, type Scenario } from './types';

export interface Metric {
  id: string;
  label: string;
  /** null = todavía no se puede evaluar en este punto de la ejecución. */
  value: number | null;
  unit: 'registros' | '%' | 'COP' | 'operaciones' | 'celdas' | 'tablas' | 'fuentes' | 'ejecuciones' | 'bytes' | 'filas' | 'incidencias';
  /** Numerador y denominador, cuando la métrica es una proporción. */
  num?: number;
  den?: number;
  formula: string;
  scope: string;
}
export interface MetricGroup { id: 'acquisition' | 'quality' | 'transformation' | 'persistence' | 'business'; label: string; metrics: readonly Metric[] }

const pct = (num: number, den: number): number | null => (den > 0 ? Math.round((num / den) * 1000) / 10 : null);
const SCOPE = 'Registros adquiridos en esta ejecución';

/**
 * Indicadores de un estado. Todos se derivan del estado del motor y de las operaciones ya aplicadas (`ops`).
 * Una métrica de calidad vale `null` hasta que se ejecuta la operación que la evalúa: no se adelanta.
 * No hay métrica de exactitud: el escenario no tiene una referencia externa contra la que comprobarla.
 */
export function metricsOf(scenario: Scenario, state: PipelineState, ops: readonly OpResult[]): MetricGroup[] {
  const recs = state.records;
  // Última ejecución efectiva de cada operación (un intento fallido u omitido no evalúa nada).
  const ranAt = (kind: OpKind): number | null => {
    const hit = [...ops].reverse().find((op) => (op.kind === kind || (op.kind === 'retry' && op.of === kind)) && op.status !== 'skipped' && op.status !== 'failed');
    return hit ? hit.index : null;
  };
  /** Registros que llegaron vivos al inicio de la operación `index`. */
  const reached = (index: number) => recs.filter((r) => !r.issue || r.issue.opIndex >= index);
  const byRule = (...rules: string[]) => recs.filter((r) => r.issue && rules.includes(r.issue.ruleId)).length;
  const count = (status: string) => recs.filter((r) => r.status === status).length;

  const std = ranAt('standardize'), req = ranAt('check-required'), date = ranAt('cast-date'), amount = ranAt('cast-amount');
  const ded = ranAt('dedupe'), fk = ranAt('check-customer') ?? ranAt('enrich'), enr = ranAt('enrich');

  const cells = recs.length * CANONICAL.length;
  const filled = recs.reduce((n, r) => {
    const b = scenario.batches.find((x) => x.batchId === r.batchId);
    // Con la política «adaptar», una columna renombrada sigue aportando su valor a través del alias reconocido.
    const adapt = scenario.options.schemaPolicy === 'adapt';
    const present = (f: (typeof CANONICAL)[number]): boolean => {
      if (!b) return false;
      if (!isBlank(r.native[b.fieldMap[f]])) return true;
      return adapt && Object.entries(b.aliases ?? {}).some(([name, field]) => field === f && !isBlank(r.native[name]));
    };
    return n + CANONICAL.filter(present).length;
  }, 0);
  const formatDen = amount !== null ? reached(amount).length : 0;
  const formatBad = byRule('AMOUNT_FORMAT', 'AMOUNT_NON_NEGATIVE', 'DATE_VALID');
  const dedIn = ded !== null ? reached(ded) : [];
  const keys = new Set(dedIn.map((r) => String(r.values.transaction_id)));
  const conflictKeys = new Set(recs.filter((r) => r.issue?.ruleId === 'DEDUP_CONFLICT').map((r) => String(r.values.transaction_id)));
  const fkIn = fk !== null ? reached(fk) : [];
  const fkOk = fkIn.filter((r) => state.catalog.some((c) => c.customer_id === r.values.customer_id)).length;
  const changes = ops.flatMap((op) => op.changes);
  const distinctTx = new Set(state.target.map((t) => t.transaction_id)).size;
  const agg = state.aggregates;
  const bytes = recs.reduce((n, r) => n + JSON.stringify(r.native).length, 0);

  return [
    { id: 'acquisition', label: 'Adquisición', metrics: [
      { id: 'available', label: 'Registros disponibles', value: scenario.batches.reduce((n, b) => n + b.declared, 0), unit: 'registros', formula: 'Suma de los totales de control declarados por las fuentes', scope: 'Lotes del escenario' },
      { id: 'extracted', label: 'Registros extraídos', value: recs.length, unit: 'registros', formula: 'Registros de origen adquiridos', scope: SCOPE },
      { id: 'sources', label: 'Fuentes procesadas', value: new Set(recs.map((r) => r.sourceId)).size + (std !== null ? 1 + (scenario.segments.length ? 1 : 0) : 0), unit: 'fuentes', formula: 'Fuentes transaccionales leídas, más CRM y API cuando se usan', scope: 'Fuentes del escenario' },
      { id: 'extract-errors', label: 'Errores de extracción', value: ops.filter((op) => (op.kind === 'extract' || op.of === 'extract') && op.status === 'failed').length + byRule('CTRL_COUNT'), unit: 'incidencias', formula: 'Intentos de extracción fallidos más registros de lotes que no cuadran con su total de control', scope: SCOPE },
      { id: 'volume', label: 'Volumen adquirido', value: bytes, unit: 'bytes', formula: 'Tamaño de los registros de origen serializados como JSON', scope: SCOPE },
    ] },
    { id: 'quality', label: 'Calidad', metrics: [
      { id: 'completeness', label: 'Completitud', value: std !== null ? pct(filled, cells) : null, unit: '%', num: filled, den: cells, formula: 'Celdas obligatorias con valor ÷ celdas obligatorias esperadas (4 por registro)', scope: SCOPE },
      { id: 'validity', label: 'Validez', value: date !== null ? pct(formatDen - formatBad, formatDen) : null, unit: '%', num: formatDen - formatBad, den: formatDen, formula: 'Registros que cumplen formato de importe, importe ≥ 0 y fecha existente ÷ registros evaluados', scope: 'Registros que llegaron a la conversión de importe' },
      { id: 'uniqueness', label: 'Unicidad', value: ded !== null ? pct(keys.size, dedIn.length) : null, unit: '%', num: keys.size, den: dedIn.length, formula: 'Claves de negocio distintas ÷ registros evaluados', scope: 'Registros que llegaron a la deduplicación' },
      { id: 'consistency', label: 'Consistencia', value: ded !== null ? pct(keys.size - conflictKeys.size, keys.size) : null, unit: '%', num: keys.size - conflictKeys.size, den: keys.size, formula: 'Claves de negocio sin versiones contradictorias ÷ claves de negocio distintas', scope: 'Registros que llegaron a la deduplicación' },
      { id: 'referential', label: 'Integridad referencial', value: fk !== null ? pct(fkOk, fkIn.length) : null, unit: '%', num: fkOk, den: fkIn.length, formula: 'Registros cuyo cliente existe en el catálogo ÷ registros evaluados', scope: 'Registros que llegaron a la integración' },
      { id: 'rejected', label: 'Registros rechazados', value: req !== null || count('quarantined') ? count('quarantined') : null, unit: 'registros', formula: 'Registros en cuarentena (inválidos, incompletos, ambiguos o pendientes de revisión)', scope: SCOPE },
      { id: 'corrected', label: 'Registros corregidos', value: new Set(changes.filter((c) => c.ruleId === 'MANUAL_FIX').map((c) => c.rid)).size, unit: 'registros', formula: 'Registros con al menos una corrección manual documentada', scope: SCOPE },
    ] },
    { id: 'transformation', label: 'Transformación', metrics: [
      { id: 'ops', label: 'Operaciones ejecutadas', value: ops.filter((op) => op.status !== 'skipped').length, unit: 'operaciones', formula: 'Operaciones del plan aplicadas hasta este punto (sin las omitidas)', scope: 'Plan de la ejecución' },
      { id: 'fields', label: 'Campos transformados', value: changes.length, unit: 'celdas', formula: 'Modificaciones de celda registradas (formato, tipo o contenido)', scope: 'Registros y catálogo' },
      { id: 'modified', label: 'Registros modificados', value: recs.filter((r) => r.changes.length).length, unit: 'registros', formula: 'Registros con al menos una celda modificada', scope: SCOPE },
      { id: 'duplicates', label: 'Duplicados identificados', value: ded !== null ? count('duplicate') : null, unit: 'registros', formula: 'Registros apartados como duplicado de otro', scope: 'Registros que llegaron a la deduplicación' },
      { id: 'matches', label: 'Coincidencias de integración', value: enr !== null ? recs.filter((r) => r.catalogKey !== null).length : null, unit: 'registros', formula: 'Registros enriquecidos con una fila del catálogo', scope: 'Registros que llegaron al JOIN' },
      { id: 'unmatched', label: 'Registros sin correspondencia', value: fk !== null ? fkIn.length - fkOk : null, unit: 'registros', formula: 'Registros evaluados cuyo cliente no está en el catálogo', scope: 'Registros que llegaron a la integración' },
    ] },
    { id: 'persistence', label: 'Persistencia', metrics: [
      { id: 'loaded', label: 'Registros cargados en el destino', value: state.transferred.toDestination, unit: 'registros', formula: 'Registros enviados a la plataforma de destino: en ETL, las filas cargadas ya transformadas; en ELT, las copias originales de la zona Raw', scope: 'Todas las ejecuciones' },
      { id: 'published', label: 'Registros publicados', value: state.target.length, unit: 'filas', formula: 'Filas de la tabla analítica', scope: 'Tabla analytics.ventas' },
      { id: 'tables', label: 'Tablas disponibles', value: (state.landing.rows ? 1 : 0) + (state.target.length ? 1 : 0) + (count('quarantined') ? 1 : 0) + (count('duplicate') ? 1 : 0), unit: 'tablas', formula: 'Tablas con filas: datos originales, ventas, cuarentena y duplicados', scope: 'Persistidas en este punto' },
      { id: 'quarantine', label: 'Registros en cuarentena', value: count('quarantined'), unit: 'registros', formula: 'Registros apartados y conservados para auditoría', scope: SCOPE },
      { id: 'runs', label: 'Ejecuciones', value: state.runs, unit: 'ejecuciones', formula: 'Ejecuciones del pipeline', scope: 'Escenario' },
      { id: 'retries', label: 'Reintentos', value: state.retries, unit: 'ejecuciones', formula: 'Reintentos tras un fallo', scope: 'Escenario' },
      { id: 'target-duplicates', label: 'Duplicados en destino', value: state.target.length - distinctTx, unit: 'filas', formula: 'Filas publicadas − claves de negocio distintas', scope: 'Tabla analytics.ventas' },
    ] },
    { id: 'business', label: 'Negocio', metrics: [
      { id: 'total', label: 'Valor total de ventas', value: agg ? agg.total : null, unit: 'COP', formula: 'Suma de amount', scope: 'Tabla analytics.ventas' },
      { id: 'count', label: 'Transacciones', value: agg ? agg.count : null, unit: 'filas', formula: 'Número de filas publicadas', scope: 'Tabla analytics.ventas' },
      { id: 'average', label: 'Promedio por transacción', value: agg ? agg.average : null, unit: 'COP', num: agg?.total, den: agg?.count, formula: 'Valor total ÷ transacciones, redondeado al peso', scope: 'Tabla analytics.ventas' },
    ] },
  ];
}

export const metricById = (groups: readonly MetricGroup[], id: string): Metric | undefined => groups.flatMap((g) => g.metrics).find((m) => m.id === id);
