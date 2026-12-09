/**
 * Generadores de pasos (K3) a partir de las trazas de B1 (consultas: `Plan` + `ExecTrace`) y de B2 (`TraceEvent` de
 * escritura/commit/retención). Puro: no importa de `table/`. Cada contador mostrado procede de la traza (A4); los
 * textos de explicación y limitación son plantillas por operador/evento (no se generan por paso a mano).
 */
import type { TraceEvent } from './contract';
import type { Json, JsonObject, StepKind, StepSpec } from './run';
import { toJson } from './run';
import { traceEvents, planMatchesTrace, queryMetrics } from './query/metrics';
import { renderSql } from './query/render';
import type { OperatorKind, Query, QueryResult } from './types';
import type { Verdict } from './reference';

/* ───────────── Texto por operador de consulta ───────────── */

const OPERATOR_EXPLANATION: Readonly<Record<OperatorKind, string>> = {
  ResolveTable: 'El motor resuelve la tabla y fija la versión que va a leer (un lector de snapshot no ve commits posteriores).',
  ResolveMetadata: 'Lee los metadatos disponibles: esquema, particiones, manifiesto y archivos de borrado (o solo el esquema de lectura declarado, en el Lake sin metadatos de tabla).',
  ListOrSelectFiles: 'Obtiene los archivos candidatos: del manifiesto (perfiles con metadatos de tabla), del catálogo o listando la carpeta (Lake).',
  PartitionPrune: 'Descarta archivos por el valor de partición que está en la RUTA, sin abrirlos.',
  FileSkip: 'Descarta archivos con las estadísticas de los metadatos de tabla, sin abrirlos; una estadística que describe otra versión del archivo se ignora (política segura).',
  OpenFile: 'Abre los archivos restantes y lee su pie o cabecera (costo fijo de apertura).',
  RowGroupSkip: 'Descarta grupos de filas con las estadísticas del pie del archivo (requiere haber abierto el archivo).',
  Scan: 'Lee los grupos y columnas necesarios; aplica los archivos de borrado y, si el lector lo permite, evalúa el filtro dentro del lector (pushdown).',
  Filter: 'Descarta las filas que no cumplen la conjunción de filtros.',
  Join: 'Une con la dimensión por la clave declarada.',
  Aggregate: 'Agrupa y agrega con aritmética entera exacta.',
  Sort: 'Ordena el resultado.',
  Result: 'Entrega el resultado. Los contadores mostrados son los de la ejecución, no estimaciones.',
};

const OPERATOR_LIMITATION =
  'Bytes y tiempos son SIMULADOS con los anchos declarados de la especificación (D.3); no son bytes reales leídos por el navegador.';

/* ───────────── Consultas ───────────── */

export interface QueryStepOptions {
  readonly queryId: string;
  readonly query: Query;
  readonly result: QueryResult;
  /** Texto breve que identifica el contexto (p. ej. «Q-S2 · Parquet · estadísticas completas»). */
  readonly label: string;
}

/**
 * Un paso por operador del plan ejecutado (I22: `operatorId` = id del plan, `output.traceOperatorId` = id del trace).
 * Si la consulta no está disponible o falla, un único paso con las métricas en `null` y el motivo (nunca 0).
 */
export function querySteps(o: QueryStepOptions): StepSpec[] {
  const { result, query } = o;
  if (result.status !== 'ok') {
    const m = queryMetrics(result);
    const unavailable = result.status === 'unavailable';
    const kind: StepKind = unavailable ? 'query-unavailable' : 'query-error';
    return [{
      kind,
      location: 'engine',
      component: 'QueryEngine',
      input: toJson({ query: o.label, version: query.version ?? 'current' }) as JsonObject,
      output: toJson(unavailable ? { status: 'unavailable', reason: result.reason, detail: result.detail } : { status: 'error', kind: result.kind, detail: result.detail, failedAt: result.failedAt }) as JsonObject,
      metadataUsed: [],
      metrics: m.values,
      metricReasons: m.reasons,
      codeRef: { language: 'sql', text: renderSql(query) },
      explanation: unavailable
        ? `La consulta no está disponible (${result.reason}): se informa con su motivo; no es un resultado vacío ni cero.`
        : `La consulta falló con un error controlado (${result.kind}): no se entrega un resultado parcial.`,
      limitation: OPERATOR_LIMITATION,
      queryId: o.queryId,
    }];
  }
  const events = traceEvents(result.plan, result);
  const sameIds = planMatchesTrace(result.plan, result);
  return result.plan.operators.map((op, i): StepSpec => {
    const ev = events[i];
    const tr = result.trace.operators[i];
    const output: Record<string, Json> = { traceOperatorId: tr.id, counters: toJson(tr.counters) };
    if (op.kind === 'Result') {
      output.rows = toJson(result.rows);
      output.snapshotVersion = result.snapshotVersion;
      // Decisión por archivo de la TRAZA (las sumas por archivo son los contadores agregados).
      output.files = toJson(result.trace.files);
    }
    return {
      kind: 'query-operator',
      location: ev.location,
      component: op.kind,
      input: toJson({ query: o.label, operator: op.description, params: op.params, planMatchesTrace: sameIds }) as JsonObject,
      output,
      metadataUsed: ev.metadataUsed,
      metrics: ev.metrics,
      codeRef: i === 0 ? { language: 'sql', text: renderSql(query) } : { language: 'json', text: JSON.stringify({ id: op.id, kind: op.kind, params: op.params }, null, 2) },
      explanation: OPERATOR_EXPLANATION[op.kind],
      limitation: OPERATOR_LIMITATION,
      operatorId: op.id,
      queryId: o.queryId,
    };
  });
}

/* ───────────── Veredicto motor vs. oráculo ───────────── */

export function verdictStep(o: { queryId: string; label: string; verdict: Verdict; query: Query }): StepSpec {
  const v = o.verdict;
  const text =
    v.kind === 'equivalent'
      ? 'El resultado del motor coincide con el del oráculo independiente (I21).'
      : v.kind === 'divergent'
        ? `El resultado del motor DIVERGE del oráculo: ${v.reason}`
        : `No se puede evaluar contra el oráculo: ${v.reason}`;
  return {
    kind: 'verdict',
    location: 'engine',
    component: 'Oracle',
    input: toJson({ query: o.label }) as JsonObject,
    output: toJson(v) as JsonObject,
    metadataUsed: [],
    metrics: {},
    codeRef: { language: 'sql', text: renderSql(o.query) },
    explanation: text,
    limitation: 'El oráculo reconstruye las filas lógicas desde la definición del escenario; no valida permisos, costos ni rendimiento. Un estado intermedio de un trabajo no atómico se informa como divergente: nunca queda en silencio.',
    queryId: o.queryId,
  };
}

/* ───────────── Eventos de B2 ───────────── */

const EVENT_KIND: Readonly<Record<string, StepKind>> = {
  'create-table': 'create-table',
  'write-candidate-files': 'write-files',
  'build-candidate-version': 'build-version',
  'rebase-and-rewrite': 'write-files',
  'cas-current': 'cas-publish',
  rollback: 'cas-publish',
  'expire-versions': 'maintenance',
  'delete-expired-files': 'maintenance',
  'clean-orphans': 'maintenance',
};

const EVENT_TEXT: Readonly<Record<string, { explanation: string; limitation: string }>> = {
  'create-table': {
    explanation: 'Se crea la tabla con su esquema y la versión 0 vacía; todavía no hay datos ni archivos.',
    limitation: 'Formato de tabla educativo: no emula Iceberg, Delta Lake ni Hudi.',
  },
  'write-candidate-files': {
    explanation: 'El escritor deja archivos candidatos en el almacén: ya se ven al listar, pero NO están publicados (ninguna versión los referencia).',
    limitation: 'Tamaños simulados. En el Warehouse gestionado los segmentos no se exponen como archivos al usuario.',
  },
  'build-candidate-version': {
    explanation: 'Se construye la versión candidata (manifiesto, archivos de borrado, resumen). Todavía no se publica.',
    limitation: 'Una escritura que falla en este punto deja `current` intacto y los archivos como huérfanos.',
  },
  'rebase-and-rewrite': {
    explanation: 'Tras perder el CAS, la política `retry` relee la versión vigente, revalida y reescribe contra ella.',
    limitation: 'No se fusiona automáticamente ni se declara serializabilidad.',
  },
  'cas-current': {
    explanation: 'Compare-and-swap sobre el puntero `current`: solo este paso publica. Si la versión vigente ya no es la base, el commit aborta.',
    limitation: 'La atomicidad es del puntero simulado; no hay durabilidad física en la aplicación en memoria.',
  },
  rollback: {
    explanation: 'Se publica una versión nueva con el manifiesto de una anterior; el historial no se borra.',
    limitation: 'Time travel no es una copia de seguridad.',
  },
  'expire-versions': {
    explanation: 'Se expiran las versiones fuera de la ventana de retención; sus archivos quedan pendientes de eliminar.',
    limitation: 'Una versión expirada ya no es consultable (resultado `unavailable`).',
  },
  'delete-expired-files': {
    explanation: 'Se eliminan los archivos de versiones expiradas que ninguna versión retenida referencia (I12).',
    limitation: 'Tamaños y reloj lógico simulados.',
  },
  'clean-orphans': {
    explanation: 'Se limpian los huérfanos antiguos; el umbral de antigüedad protege las escrituras en curso (I13).',
    limitation: 'El umbral es el único mecanismo de protección de escrituras en curso (A6).',
  },
};

/** Paso a partir de un `TraceEvent` de B2. Las métricas `null` conservan su motivo si se aporta. */
export function stepFromTraceEvent(ev: TraceEvent, extra: { input?: JsonObject; output?: JsonObject; codeRef?: StepSpec['codeRef']; kind?: StepKind; metricReasons?: Record<string, string> } = {}): StepSpec {
  const text = EVENT_TEXT[ev.operation] ?? { explanation: `Evento ${ev.operation}.`, limitation: 'Simulado.' };
  let kind: StepKind = EVENT_KIND[ev.operation] ?? 'maintenance';
  if (ev.operation === 'cas-current' && ev.metrics['swapped'] === 0) kind = 'cas-failed';
  const reasons: Record<string, string> = { ...(extra.metricReasons ?? {}) };
  for (const k of Object.keys(ev.metrics)) if (ev.metrics[k] === null && reasons[k] === undefined) reasons[k] = 'no disponible en este evento';
  return {
    kind: extra.kind ?? kind,
    location: ev.location,
    component: ev.component,
    input: extra.input ?? ({ operation: ev.operation } as JsonObject),
    output: extra.output ?? (toJson(ev.metrics) as JsonObject),
    metadataUsed: ev.metadataUsed,
    metrics: ev.metrics,
    metricReasons: reasons,
    codeRef: extra.codeRef ?? { language: 'json', text: JSON.stringify({ operation: ev.operation, component: ev.component, metrics: ev.metrics }, null, 2) },
    explanation: text.explanation,
    limitation: text.limitation,
  };
}

/** Paso de una escritura del Lake sin protocolo de tabla (A7): poner o quitar un objeto, visible al listar de inmediato. */
export function lakeWriteStep(o: { put: boolean; rewrite: boolean; path: string; rows: number; bytes: number; done: number; total: number; codeText: string }): StepSpec {
  return {
    kind: o.put ? 'lake-put' : 'lake-remove',
    location: 'storage',
    component: 'object-store',
    input: { path: o.path, jobStep: `${o.done}/${o.total}` },
    output: { path: o.path, action: o.put ? (o.rewrite ? 'reescribir' : 'poner') : 'quitar', rows: o.rows },
    metadataUsed: [],
    metrics: { filesWritten: o.put ? 1 : 0, filesRemoved: o.put ? 0 : 1, bytesWritten: o.put ? o.bytes : 0, rowsWritten: o.put ? o.rows : 0 },
    codeRef: { language: 'json', text: o.codeText },
    explanation: `${o.put ? (o.rewrite ? 'Se reescribe' : 'Se pone') : 'Se quita'} un objeto del trabajo (${o.done}/${o.total}). Sin formato de tabla, el cambio es visible al listar apenas termina el paso: no hay publicación atómica.`,
    limitation: 'Sin versiones, sin puntero y sin CAS: un lector que lista entre dos pasos del mismo trabajo ve un estado intermedio.',
  };
}
