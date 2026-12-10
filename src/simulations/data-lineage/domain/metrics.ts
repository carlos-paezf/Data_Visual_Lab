/**
 * Conteos y métricas para la vista (línea B3). Cada métrica lleva definición, unidad, alcance, fuente y limitación; lo
 * «no disponible» es `null` con motivo, nunca 0 (I14). Solo lee un `PipelineRun`: no importa el motor ni las consultas.
 *
 * También expone lectores de solo lectura de la ejecución que usan los incidentes, el laboratorio y los invariantes:
 * `readCell`, `latestVersion`, `latestEpoch` y `staleDatasets` (la obsolescencia se DERIVA, no se almacena: O8).
 */
import { ROW_ROLE_ALL } from './contract';
import type { CellState, CellRef, PipelineRun, RunRecord } from './types';
import type { DatasetId, EdgeKind } from './contract';
import { DATASET_KIND_OF } from './contract';
import { deepFreeze } from './util/freeze';

export type MetricGroup = 'rows' | 'graph' | 'runs';

export interface MetricDef {
  readonly id: string;
  readonly group: MetricGroup;
  readonly label: string;
  readonly definition: string;
  readonly unit: string;
  readonly scope: string;
  /** Dónde se calcula (campo del `PipelineRun`). */
  readonly source: string;
  readonly limitation: string;
}

export interface MetricValue {
  readonly id: string;
  readonly value: number | null;
  /** Motivo de un `null` (nunca 0 por falta de dato). */
  readonly reason: string | null;
}

const m = (group: MetricGroup, id: string, label: string, definition: string, unit: string, scope: string, source: string, limitation: string): MetricDef => ({ id, group, label, definition, unit, scope, source, limitation });

const LAST_EPOCH = 'última época con ejecuciones';

export const METRIC_CATALOG: readonly MetricDef[] = deepFreeze([
  m('rows', 'sourceRows', 'Filas de origen', 'Filas de la última versión de Ventas.', 'filas', 'fuente', 'versions[ventas.transacciones].rowCount', 'Cuenta la fuente tal como llega, con rechazadas, duplicadas y huérfanas.'),
  m('rows', 'rejected', 'Rechazadas', 'Filas que la regla de validación excluye.', 'filas', LAST_EPOCH, 'OpRecord.rejected (validate)', 'Si la validación falla no hay conteo: se informa el motivo.'),
  m('rows', 'duplicates', 'Duplicadas', 'Filas que la deduplicación excluye en favor de otra con la misma clave.', 'filas', LAST_EPOCH, 'OpRecord.duplicates (dedupe)', 'Un duplicado contradictorio también cuenta aquí y se señala aparte en la evidencia.'),
  m('rows', 'orphans', 'Huérfanas', 'Filas válidas sin pareja en la dimensión.', 'filas', LAST_EPOCH, 'OpRecord.orphans (join)', 'Una fila rechazada por la regla no es huérfana (disposición única).'),
  m('rows', 'fanOutExtra', 'Filas por multiplicidad del join', 'Filas de Silver adicionales por claves repetidas en la dimensión (fan-out declarado).', 'filas', LAST_EPOCH, 'OpRecord.fanOutExtra (join)', 'Es la única forma en que una fila de origen aporta más de una vez (I2).'),
  m('rows', 'silverRows', 'Filas de Silver', 'Filas de la última versión de Silver.', 'filas', LAST_EPOCH, 'versions[silver.ventas].rowCount', 'Incluye la multiplicidad del join.'),
  m('rows', 'goldGroups', 'Grupos de Gold', 'Filas (ciudades) de la última versión de Gold.', 'grupos', LAST_EPOCH, 'versions[gold.ventas_ciudad].rowCount', 'Un grupo sin filas no existe: no se muestra como 0.'),
  m('graph', 'nodes', 'Nodos emitidos', 'Nodos de tabla, columna, ejecución, regla y versión del linaje emitido.', 'nodos', 'ejecución completa', 'emitted.nodes', 'Los nodos de registro se materializan bajo demanda y no se cuentan aquí.'),
  m('graph', 'edges', 'Aristas emitidas', 'Aristas de tabla, columna y ejecución del linaje emitido.', 'aristas', 'ejecución completa', 'emitted.edges', 'No incluye las aristas de registro (véase recordEdges).'),
  m('graph', 'edgesConfirmed', 'Aristas confirmadas', 'Aristas con evidencia vigente de una ejecución.', 'aristas', 'ejecución completa', 'emitted.edges[status]', 'Confirmado no significa correcto: significa que una ejecución lo emitió.'),
  m('graph', 'edgesDeclared', 'Aristas declaradas', 'Aristas que solo figuran en el catálogo.', 'aristas', 'ejecución completa', 'emitted.edges[status]', 'Las aristas declaradas no se cuentan como confirmadas (I4).'),
  m('graph', 'edgesInferred', 'Aristas inferidas', 'Aristas derivadas por una heurística declarada.', 'aristas', 'ejecución completa', 'emitted.edges[status]', 'Nunca entran en las contribuciones.'),
  m('graph', 'edgesUnknown', 'Aristas desconocidas', 'Aristas sin ninguna evidencia, hacia un nodo desconocido.', 'aristas', 'ejecución completa', 'emitted.edges[status]', 'Desconocido no es cero: indica falta de evidencia.'),
  m('graph', 'edgesValue', 'Aristas de valor', 'Aristas que aportan valor a la salida.', 'aristas', 'ejecución completa', 'emitted.edges[kind]', 'Solo estas contribuyen al valor de una celda (I6).'),
  m('graph', 'edgesControl', 'Aristas de control', 'Reglas o parámetros que deciden qué filas pasan.', 'aristas', 'ejecución completa', 'emitted.edges[kind]', 'No aportan valor.'),
  m('graph', 'edgesFilter', 'Aristas de filtrado', 'Columnas usadas en un predicado.', 'aristas', 'ejecución completa', 'emitted.edges[kind]', 'No aportan valor salvo que también sean de valor.'),
  m('graph', 'edgesIntegration', 'Aristas de integración', 'Claves de join o de agrupación.', 'aristas', 'ejecución completa', 'emitted.edges[kind]', 'Asignan filas a grupos; no aportan valor.'),
  m('graph', 'edgesExecution', 'Aristas de ejecución', 'Versión consumida y producida por cada ejecución.', 'aristas', 'ejecución completa', 'emitted.edges[kind]', 'Solo documentan qué ejecución produjo qué versión.'),
  m('graph', 'edgesInformative', 'Aristas informativas', 'Relaciones de evidencia (rechazada, duplicada, huérfana…).', 'aristas', 'ejecución completa', 'emitted.edges[kind]', 'Nunca son contribuyentes.'),
  m('graph', 'discrepancies', 'Discrepancias de catálogo', 'Aristas con discrepancia entre el catálogo y la ejecución.', 'aristas', 'ejecución completa', 'emitted.edges[discrepancy]', 'La discrepancia indica catálogo desactualizado o evidencia perdida, no un error del motor.'),
  m('graph', 'recordEdges', 'Aristas de registro (procedencia)', 'Pares (fila de salida, fila de entrada) por papel, desde la procedencia por fila.', 'aristas', 'ejecución completa', 'provenance[roleMasks]', 'Se materializan bajo demanda; esta cifra es un conteo, no una lista.'),
  m('runs', 'runs', 'Ejecuciones', 'Ejecuciones registradas de todas las épocas.', 'ejecuciones', 'ejecución completa', 'runs', 'Incluye las omitidas y las fallidas.'),
  m('runs', 'runsSucceeded', 'Ejecuciones exitosas', 'Ejecuciones con estado `succeeded`.', 'ejecuciones', 'ejecución completa', 'runs[status]', 'Una ejecución exitosa puede no haber emitido evidencia (evidencePresent).'),
  m('runs', 'runsFailed', 'Ejecuciones fallidas', 'Ejecuciones con estado `failed`.', 'ejecuciones', 'ejecución completa', 'runs[status]', 'El motivo está en OpRecord.reason (enumeración, sin valores).'),
  m('runs', 'runsSkipped', 'Ejecuciones omitidas', 'Ejecuciones con estado `skipped` (p. ej. `upstream-failed`).', 'ejecuciones', 'ejecución completa', 'runs[status]', 'Una omitida no produjo versión: su salida conserva la anterior.'),
  m('runs', 'evidenceLostRuns', 'Ejecuciones sin evidencia', 'Ejecuciones con `evidencePresent = false`.', 'ejecuciones', 'ejecución completa', 'runs[evidencePresent]', 'Sus aristas pasan a declaradas o desconocidas.'),
  m('runs', 'incompleteReadRuns', 'Ejecuciones con lecturas no declaradas', 'Ejecuciones con `readsComplete = false` (dependencia oculta posible).', 'ejecuciones', 'ejecución completa', 'runs[readsComplete]', 'Si no se declara lo que se leyó, el impacto efectivo puede exceder al potencial.'),
  m('runs', 'versions', 'Versiones de datasets', 'Versiones registradas de todos los datasets.', 'versiones', 'ejecución completa', 'versions', 'Una versión nueva solo existe si cambió el contenido (A7).'),
  m('runs', 'staleDatasets', 'Productos desactualizados', 'Datasets cuya entrada registrada tiene una versión más reciente sin reprocesar.', 'datasets', 'ejecución completa', 'staleDatasets()', 'Se deriva de las versiones; no se almacena en la ejecución.'),
] satisfies MetricDef[]);

/* ------------------------------------------------------------------------------------------------------------------ */
/* Lectores de solo lectura                                                                                           */
/* ------------------------------------------------------------------------------------------------------------------ */

/** Última época con alguna ejecución, o `null` si no hay ejecuciones. */
export function latestEpoch(run: PipelineRun): number | null {
  let e: number | null = null;
  for (const r of run.runs) if (e === null || r.epoch > e) e = r.epoch;
  return e;
}

export function latestVersion(run: PipelineRun, dataset: DatasetId): number | null {
  let v: number | null = null;
  for (const x of run.versions) if (x.dataset === dataset && (v === null || x.version > v)) v = x.version;
  return v;
}

const KEY_COLUMN: Readonly<Partial<Record<DatasetId, string>>> = {
  'gold.ventas_ciudad': 'ciudad',
  'ind.ventas_por_ciudad': 'ciudad',
};

/**
 * Estado de una celda leída de la ejecución: valor, ausente (la fila no existe) o no disponible con motivo (I14).
 * Sin `version` lee la última. `rowKey` es la ciudad en Gold y en el mapa por ciudad, y `'*'` en datasets de una fila.
 */
export function readCell(run: PipelineRun, cell: CellRef): CellState {
  const version = cell.version ?? latestVersion(run, cell.dataset);
  if (version === null) return { kind: 'unavailable', reason: 'el dataset no tiene versiones' };
  const v = run.versions.find((x) => x.dataset === cell.dataset && x.version === version);
  const rows = run.tables[`${cell.dataset}@${version}`];
  if (!v || !rows) return { kind: 'unavailable', reason: 'la versión o sus filas no están disponibles' };
  const col = v.schema.indexOf(cell.column);
  if (col < 0) return { kind: 'unavailable', reason: 'la columna no existe en esa versión' };
  const keyColumn = KEY_COLUMN[cell.dataset];
  let row: readonly (string | number | null)[] | undefined;
  if (keyColumn === undefined) row = cell.rowKey === '*' ? rows[0] : undefined;
  else {
    const k = v.schema.indexOf(keyColumn);
    row = rows.find((r) => r[k] === cell.rowKey);
  }
  if (row === undefined) return { kind: 'absent', reason: 'no-group-rows' };
  const value = row[col];
  return typeof value === 'number' && Number.isSafeInteger(value) ? { kind: 'value', value } : { kind: 'unavailable', reason: 'el valor no es un entero seguro' };
}

/**
 * Datasets desactualizados: alguna entrada registrada tiene una versión más reciente, una entrada ya está desactualizada, o la
 * ÚLTIMA ejecución del proceso que los produce falló o se omitió por un fallo previo (p. ej. una fuente retirada: no hay
 * versión nueva, pero Gold y los indicadores ya no reflejan la fuente).
 */
export function staleDatasets(run: PipelineRun): readonly DatasetId[] {
  const lastRunOf = new Map<DatasetId, RunRecord>();
  for (const r of run.runs) {
    if (r.status !== 'succeeded') continue;
    for (const o of r.outputs) lastRunOf.set(o.dataset, r);
  }
  const lastAnyOf = new Map<string, RunRecord>();
  for (const r of run.runs) lastAnyOf.set(r.processId, r);
  const processOf = new Map<DatasetId, string>();
  const runById = new Map<string, RunRecord>();
  for (const r of run.runs) runById.set(r.runId, r);
  for (const v of run.versions) {
    const producer = v.producedBy === 'source' ? undefined : runById.get(v.producedBy);
    if (producer) processOf.set(v.dataset, producer.processId);
  }
  const memo = new Map<DatasetId, boolean>();
  const visiting = new Set<DatasetId>();
  const isStale = (d: DatasetId): boolean => {
    const cached = memo.get(d);
    if (cached !== undefined) return cached;
    if (visiting.has(d)) return false; // ciclo: no se concluye nada desde el propio camino
    const r = lastRunOf.get(d);
    if (!r) return false;
    visiting.add(d);
    const latestRun = lastAnyOf.get(processOf.get(d) ?? '');
    let stale = latestRun !== undefined && (latestRun.status === 'failed' || (latestRun.status === 'skipped' && latestRun.reason === 'upstream-failed'));
    for (const input of stale ? [] : r.inputs) {
      const latest = latestVersion(run, input.dataset);
      if ((latest !== null && latest > input.version) || isStale(input.dataset)) {
        stale = true;
        break;
      }
    }
    visiting.delete(d);
    memo.set(d, stale);
    return stale;
  };
  const out: DatasetId[] = [];
  for (const d of lastRunOf.keys()) if (DATASET_KIND_OF[d] !== 'source' && isStale(d)) out.push(d);
  return out.sort();
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Cálculo                                                                                                            */
/* ------------------------------------------------------------------------------------------------------------------ */

const popcount = (x: number): number => {
  let n = 0;
  for (let v = x & ROW_ROLE_ALL; v > 0; v >>= 1) n += v & 1;
  return n;
};

const val = (id: string, value: number): MetricValue => ({ id, value, reason: null });
const nul = (id: string, reason: string): MetricValue => ({ id, value: null, reason });

/** Suma de un contador de las operaciones exitosas de ese tipo en la época dada; `null` con motivo si no se ejecutó. */
function opSum(run: PipelineRun, epoch: number | null, op: string, field: 'rejected' | 'duplicates' | 'orphans' | 'fanOutExtra'): { value: number | null; reason: string | null } {
  if (epoch === null) return { value: null, reason: 'no hay ejecuciones' };
  const ops = run.runs.filter((r) => r.epoch === epoch).flatMap((r) => r.ops).filter((o) => o.op === op);
  if (ops.length === 0) return { value: null, reason: `la operación ${op} no se registró en la época ${epoch}` };
  const ok = ops.filter((o) => o.status === 'succeeded');
  if (ok.length === 0) return { value: null, reason: `la operación ${op} no se completó (${ops[0].reason ?? ops[0].status})` };
  return { value: ok.reduce((a, o) => a + o[field], 0), reason: null };
}

/** Métricas de la vista para una ejecución. Pura y determinista; el orden sigue a `METRIC_CATALOG`. */
export function computeMetrics(run: PipelineRun): readonly MetricValue[] {
  const epoch = latestEpoch(run);
  const out: MetricValue[] = [];
  const rowCountOf = (dataset: DatasetId): MetricValue | null => {
    const v = latestVersion(run, dataset);
    const found = v === null ? undefined : run.versions.find((x) => x.dataset === dataset && x.version === v);
    return found ? val('', found.rowCount) : null;
  };
  const pushRows = (id: string, dataset: DatasetId): void => {
    const r = rowCountOf(dataset);
    out.push(r ? val(id, r.value as number) : nul(id, `el dataset ${dataset} no tiene versiones`));
  };
  pushRows('sourceRows', 'ventas.transacciones');
  for (const [id, op, field] of [['rejected', 'validate', 'rejected'], ['duplicates', 'dedupe', 'duplicates'], ['orphans', 'join', 'orphans'], ['fanOutExtra', 'join', 'fanOutExtra']] as const) {
    const s = opSum(run, epoch, op, field);
    out.push(s.value === null ? nul(id, s.reason ?? 'no disponible') : val(id, s.value));
  }
  pushRows('silverRows', 'silver.ventas');
  pushRows('goldGroups', 'gold.ventas_ciudad');

  const edges = run.emitted.edges;
  const count = (f: (e: (typeof edges)[number]) => boolean): number => edges.reduce((a, e) => a + (f(e) ? 1 : 0), 0);
  out.push(val('nodes', run.emitted.nodes.length), val('edges', edges.length));
  for (const s of ['confirmed', 'declared', 'inferred', 'unknown'] as const) out.push(val(`edges${s[0].toUpperCase()}${s.slice(1)}`, count((e) => e.status === s)));
  for (const k of ['value', 'control', 'filter', 'integration', 'execution', 'informative'] as const satisfies readonly EdgeKind[]) {
    out.push(val(`edges${k[0].toUpperCase()}${k.slice(1)}`, count((e) => e.kind === k)));
  }
  out.push(val('discrepancies', count((e) => e.discrepancy !== undefined)));
  let recordEdges = 0;
  for (const p of run.provenance) for (const mask of p.roleMasks) recordEdges += popcount(mask);
  out.push(recordEdges === 0 && run.runs.some((r) => !r.evidencePresent) ? nul('recordEdges', 'las ejecuciones sin evidencia no emiten procedencia') : val('recordEdges', recordEdges));

  out.push(val('runs', run.runs.length));
  for (const s of ['succeeded', 'failed', 'skipped'] as const) out.push(val(`runs${s[0].toUpperCase()}${s.slice(1)}`, run.runs.filter((r) => r.status === s).length));
  out.push(val('evidenceLostRuns', run.runs.filter((r) => !r.evidencePresent).length));
  out.push(val('incompleteReadRuns', run.runs.filter((r) => !r.readsComplete).length));
  out.push(val('versions', run.versions.length));
  out.push(val('staleDatasets', staleDatasets(run).length));
  return deepFreeze(out);
}

/** Valor de una métrica por id (`undefined` si el id no existe). */
export function metricOf(values: readonly MetricValue[], id: string): MetricValue | undefined {
  return values.find((v) => v.id === id);
}
