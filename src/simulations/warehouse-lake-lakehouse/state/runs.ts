/**
 * Capa de datos de la interfaz: construye y cachea las ejecuciones del dominio (`buildScenarioRun`), alinea las de varios perfiles
 * para el comparador, extrae las consultas de una ejecución (los operadores y contadores son los de la TRAZA, I22) y calcula las
 * métricas D.13 de una posición. No recalcula ninguna regla del dominio: todo sale de `Run`, `Step` y `RunState`.
 */
import type { FileDecision, Json, JsonObject, ProfileId, Run, RunState, ScenarioId, Step } from '../domain';
import { DEFAULT_COMPUTE, METRIC_CATALOG, PROFILES, simulatedLatencyMs, stateAt } from '../domain';
import { buildAnyScenario, type ScenarioOptions } from '../integration';

/* ───────────── Ejecuciones ───────────── */

const cache = new Map<string, Run>();

/** Construye (o toma de la caché) la ejecución. Las opciones salen de un estado ya validado: un rechazo es un error de programación. */
export function runFor(scenario: ScenarioId, options: ScenarioOptions): Run {
  const key = `${scenario}|${JSON.stringify(options)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const result = buildAnyScenario(scenario, options);
  if (result.status !== 'ok') throw new Error(`Ejecución rechazada por el dominio: ${result.reason}`);
  if (cache.size > 64) cache.clear();
  cache.set(key, result.run);
  return result.run;
}

export function runsOf(scenario: ScenarioId, base: Omit<ScenarioOptions, 'profile'>): Readonly<Record<ProfileId, Run>> {
  return Object.fromEntries(PROFILES.map((p) => [p, runFor(scenario, { ...base, profile: p })])) as Record<ProfileId, Run>;
}

/** Estado tras `position` pasos (el dominio nunca lanza; una posición inválida cae al estado inicial). */
export function stateOf(run: Run, position: number): RunState {
  const r = stateAt(run, Math.max(0, Math.min(run.steps.length, Math.round(position))));
  return r.status === 'ok' ? r.state : run.initial;
}

/* ───────────── Valores JSON ───────────── */

export const asObject = (v: Json | undefined): JsonObject => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as JsonObject) : {});
export const asText = (v: Json | undefined): string => (typeof v === 'string' ? v : v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
export const asNum = (v: Json | undefined): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/* ───────────── Consultas de una ejecución ───────────── */

export interface OperatorRow {
  /** Índice del paso (0 = primero). El operador está ejecutado si `index < posición`. */
  readonly index: number;
  readonly id: string;
  readonly traceId: string;
  readonly kind: string;
  readonly description: string;
  readonly params: JsonObject;
  readonly counters: Readonly<Record<string, number>>;
  readonly step: Step;
}

export interface QueryRecord {
  readonly queryId: string;
  readonly label: string;
  readonly operators: readonly OperatorRow[];
  readonly resultStep: Step | null;
  readonly verdictStep: Step | null;
  readonly verdictIndex: number | null;
  /** Consulta `unavailable` o con error (un único paso). */
  readonly failure: Step | null;
  readonly failureIndex: number | null;
  readonly first: number;
  readonly last: number;
  /** Lectura intermedia de un trabajo no atómico del Lake (A7). */
  readonly intermediate: boolean;
  /** I22: el plan es el ejecutado (mismo conjunto y orden de ids; cada paso lleva el id del operador del plan y el del trace). */
  readonly planMatchesTrace: boolean;
}

export const INTERMEDIATE_PREFIX = 'lectura intermedia';
const counterMap = (v: Json | undefined): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const [k, x] of Object.entries(asObject(v))) if (typeof x === 'number') out[k] = x;
  return out;
};

const queriesCache = new WeakMap<Run, readonly QueryRecord[]>();

export function queriesOf(run: Run): readonly QueryRecord[] {
  const hit = queriesCache.get(run);
  if (hit) return hit;
  const order: string[] = [];
  const acc = new Map<string, { label: string; ops: OperatorRow[]; result: Step | null; verdict: Step | null; vi: number | null; failure: Step | null; fi: number | null; first: number; last: number; ok: boolean }>();
  run.steps.forEach((s, i) => {
    if (s.queryId === null) return;
    let q = acc.get(s.queryId);
    if (!q) {
      q = { label: asText(s.input['query']), ops: [], result: null, verdict: null, vi: null, failure: null, fi: null, first: i, last: i, ok: true };
      acc.set(s.queryId, q);
      order.push(s.queryId);
    }
    q.last = i;
    if (s.kind === 'query-operator') {
      const trace = asText(s.output['traceOperatorId']);
      if (s.operatorId !== trace) q.ok = false;
      if (s.input['planMatchesTrace'] !== true) q.ok = false;
      q.ops.push({ index: i, id: s.operatorId ?? '', traceId: trace, kind: s.component, description: asText(s.input['operator']), params: asObject(s.input['params']), counters: counterMap(s.output['counters']), step: s });
      if (s.component === 'Result') q.result = s;
    } else if (s.kind === 'verdict') {
      q.verdict = s;
      q.vi = i;
    } else {
      q.failure = s;
      q.fi = i;
    }
  });
  const out = order.map((id): QueryRecord => {
    const q = acc.get(id)!;
    return {
      queryId: id, label: q.label, operators: q.ops, resultStep: q.result, verdictStep: q.verdict, verdictIndex: q.vi, failure: q.failure, failureIndex: q.fi,
      first: q.first, last: q.last, intermediate: q.label.startsWith(INTERMEDIATE_PREFIX), planMatchesTrace: q.ok && q.ops.every((o, i) => o.id === `op${i + 1}`),
    };
  });
  queriesCache.set(run, out);
  return out;
}

/** Decisión por archivo de la consulta (de la TRAZA ejecutada); vacía mientras la consulta no entregó el resultado. */
export function filesOf(q: QueryRecord): readonly FileDecision[] {
  const raw = q.resultStep?.output['files'];
  if (!Array.isArray(raw)) return [];
  return raw.map((r): FileDecision => {
    const o = asObject(r as Json);
    const part = o['partition'];
    const partition = part !== null && typeof part === 'object' && !Array.isArray(part) ? Object.fromEntries(Object.entries(part as JsonObject).map(([k, v]) => [k, asText(v)])) : null;
    const mech = asText(o['mechanism']);
    return {
      path: asText(o['path']), partition, opened: o['opened'] === true, decision: asText(o['decision']) === 'read' ? 'read' : 'discarded',
      mechanism: mech === 'partition' || mech === 'stats' ? mech : 'none', groupsRead: asNum(o['groupsRead']) ?? 0, groupsSkipped: asNum(o['groupsSkipped']) ?? 0, statsIgnored: o['statsIgnored'] === true,
    };
  });
}

/** Filas del resultado de una consulta (celdas JSON) y sus columnas, o `null` si aún no hay resultado o la consulta no produjo filas. */
export function resultOf(q: QueryRecord): { columns: readonly string[]; rows: readonly Readonly<Record<string, Json>>[] } | null {
  const raw = q.resultStep?.output['rows'];
  if (!Array.isArray(raw)) return null;
  const rows = raw.map((r) => asObject(r as Json));
  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
  return { columns, rows };
}

export interface Verdict { readonly kind: 'equivalent' | 'divergent' | 'not-evaluable'; readonly reason: string | null; readonly keys: readonly string[] }
export function verdictOf(q: QueryRecord): Verdict | null {
  const o = q.verdictStep?.output;
  if (!o) return null;
  const kind = asText(o['kind']);
  if (kind !== 'equivalent' && kind !== 'divergent' && kind !== 'not-evaluable') return null;
  const keys = Array.isArray(o['keys']) ? (o['keys'] as Json[]).map(asText) : [];
  return { kind, reason: typeof o['reason'] === 'string' ? o['reason'] : null, keys };
}

/** Consulta cuyo primer paso ya se aplicó, la que está en curso o la última terminada, a la posición dada. */
export function queryAt(run: Run, position: number): { query: QueryRecord; executed: readonly OperatorRow[]; started: boolean; complete: boolean; verdictShown: boolean } | null {
  const all = queriesOf(run);
  let pick: QueryRecord | null = null;
  for (const q of all) if (q.first < position) pick = q;
  if (!pick) return null;
  const executed = pick.operators.filter((o) => o.index < position);
  const complete = pick.failure !== null ? pick.failureIndex! < position : pick.resultStep !== null && pick.operators.every((o) => o.index < position);
  return { query: pick, executed, started: true, complete, verdictShown: pick.verdictIndex !== null && pick.verdictIndex < position };
}

export const TOTAL_KEYS = [
  'filesCandidates', 'filesSkippedByPartition', 'filesSkippedByStats', 'statsIgnoredStale', 'filesOpened', 'footersRead', 'groupsRead', 'groupsSkipped', 'columnsRead',
  'rowsExamined', 'rowsAfterPushdown', 'rowsReturned', 'deleteFilesRead', 'bytesSimulated',
] as const;
export type TotalKey = (typeof TOTAL_KEYS)[number];

/** Totales por contador: suma de los contadores por operador de la traza (la misma suma que `ExecTrace.totals`). */
export function totalsOf(ops: readonly OperatorRow[]): Readonly<Record<TotalKey, number>> {
  const out = {} as Record<TotalKey, number>;
  for (const k of TOTAL_KEYS) out[k] = ops.reduce((a, o) => a + (o.counters[k] ?? 0), 0);
  return out;
}

/* ───────────── Alineación de perfiles (comparador) ───────────── */

interface Block { readonly key: string; readonly start: number; readonly len: number }
interface Core { readonly blocks: readonly Block[]; readonly toReal: readonly number[]; readonly realToCore: readonly number[] }
const coreCache = new WeakMap<Run, Core>();

/** Núcleo de una ejecución: sus pasos sin las lecturas intermedias del Lake, agrupados en bloques (escrituras y consultas) comparables entre perfiles. */
function coreOf(run: Run): Core {
  const hit = coreCache.get(run);
  if (hit) return hit;
  const labels = new Map(queriesOf(run).map((q) => [q.queryId, q]));
  const toReal = [0];
  const realToCore = [0];
  const blocks: { key: string; start: number; len: number }[] = [];
  let core = 0;
  let w = 0;
  run.steps.forEach((s, i) => {
    const q = s.queryId !== null ? labels.get(s.queryId) : undefined;
    if (q?.intermediate) { realToCore.push(core); return; }
    const key = q ? `q:${q.label}` : null;
    const last = blocks[blocks.length - 1];
    if (key === null) {
      if (!last || last.key.startsWith('q:')) blocks.push({ key: `w${w++}`, start: core, len: 1 });
      else last.len += 1;
    } else if (last && last.key === key) last.len += 1;
    else blocks.push({ key, start: core, len: 1 });
    core += 1;
    toReal[core] = i + 1;
    realToCore.push(core);
  });
  const out: Core = { blocks, toReal, realToCore };
  coreCache.set(run, out);
  return out;
}

/** Posición (en pasos) de cada perfil cuando el perfil conductor está en `position`. Función pura de las ejecuciones. */
export function alignPositions(runs: Readonly<Record<ProfileId, Run>>, focus: ProfileId, position: number): Readonly<Record<ProfileId, number>> {
  const f = coreOf(runs[focus]);
  const pos = Math.max(0, Math.min(runs[focus].steps.length, Math.round(position)));
  const cg = f.realToCore[pos] ?? 0;
  const out = {} as Record<ProfileId, number>;
  for (const p of PROFILES) {
    if (p === focus) { out[p] = pos; continue; }
    const c = coreOf(runs[p]);
    if (cg === 0) { out[p] = 0; continue; }
    const j = f.blocks.findIndex((b) => cg > b.start && cg <= b.start + b.len);
    const jb = f.blocks[j];
    const same = c.blocks.find((b) => b.key === jb.key);
    let pc: number;
    if (same) {
      const frac = (cg - jb.start) / jb.len;
      pc = same.start + Math.min(same.len, Math.round(frac * same.len));
    } else {
      pc = 0;
      for (let i = j - 1; i >= 0; i--) {
        const prev = c.blocks.find((b) => b.key === f.blocks[i].key);
        if (prev) { pc = prev.start + prev.len; break; }
      }
    }
    out[p] = c.toReal[pc] ?? 0;
  }
  return out;
}

/** Posición equivalente de otro perfil conductor (al cambiar de perfil conductor se conserva el punto de la ejecución). */
export function translatePosition(runs: Readonly<Record<ProfileId, Run>>, from: ProfileId, to: ProfileId, position: number): number {
  return alignPositions(runs, from, position)[to];
}

/* ───────────── Métricas D.13 de una posición ───────────── */

export interface MetricValue { readonly id: string; readonly value: number | null; readonly reason: string | null; readonly partial?: boolean }
const NO_STORAGE = 'todavía no se almacenó ninguna fila en el perfil';
/** R3-03: tras un commit el motivo «todavía no se almacenó» sería falso; si ya hubo datos y ya no quedan, el almacén se perdió o se vació. */
const LOST_STORAGE = 'el almacén ya no conserva ninguna fila ni archivo (se perdió o se vació en un paso anterior)';
const LOST_VERSIONS = 'el almacén se perdió: ya no queda ninguna versión que consultar';
const ok = (id: string, value: number, partial = false): MetricValue => ({ id, value, reason: null, ...(partial ? { partial } : {}) });
const na = (id: string, reason: string): MetricValue => ({ id, value: null, reason });

const physicalEntries = (state: RunState): { path: string; status: string; role: string; rows: number; bytes: number }[] =>
  Object.entries(state.physical).map(([path, v]) => {
    const o = asObject(v);
    return { path, status: asText(o['status']), role: asText(o['role']), rows: asNum(o['rows']) ?? 0, bytes: asNum(o['bytes']) ?? 0 };
  }).filter((f) => f.status !== 'external');

/** Identificadores de métricas que muestra la interfaz, en el orden del catálogo (`METRIC_CATALOG`). */
export const STORAGE_METRIC_IDS = ['logicalRecords', 'physicalFiles', 'activeFiles', 'obsoleteFiles', 'orphanFiles', 'bytesSimulated', 'versions'] as const;
export const QUERY_METRIC_IDS = ['filesCandidates', 'filesSkipped', 'groupsExamined', 'columnsRead', 'rowsRead', 'rowsReturned', 'bytesSimulatedRead', 'operations', 'simulatedMs'] as const;
export const TX_METRIC_IDS = ['commits', 'aborts'] as const;

/**
 * Métricas de la posición (D.13). Una métrica que todavía no existe o que el perfil no tiene es `null` con motivo, nunca 0.
 * Los valores de consulta son los de la TRAZA ejecutada hasta la posición (parciales mientras la consulta está en curso).
 */
export function metricsAt(run: Run, position: number): readonly MetricValue[] {
  const state = stateOf(run, position);
  const files = physicalEntries(state).filter((f) => f.role !== 'raw');
  const lake = run.profile === 'lake';
  const stored = files.length > 0;
  const hadData = !stored && (asNum(state.counters['commits']) ?? 0) > 0;
  const NO_STORAGE_NOW = hadData ? LOST_STORAGE : NO_STORAGE;
  const out: MetricValue[] = [];
  const logical = Object.keys(state.logical).length;
  out.push(stored ? ok('logicalRecords', logical) : na('logicalRecords', NO_STORAGE_NOW));
  out.push(stored ? ok('physicalFiles', files.length) : na('physicalFiles', NO_STORAGE_NOW));
  out.push(lake ? na('activeFiles', 'el Lake sin formato de tabla no distingue activos de obsoletos') : stored ? ok('activeFiles', files.filter((f) => f.status === 'active').length) : na('activeFiles', NO_STORAGE_NOW));
  out.push(lake ? na('obsoleteFiles', 'el Lake sin formato de tabla no distingue activos de obsoletos') : stored ? ok('obsoleteFiles', files.filter((f) => f.status === 'obsolete' || f.status === 'retained').length) : na('obsoleteFiles', NO_STORAGE_NOW));
  out.push(lake ? na('orphanFiles', 'el Lake sin versiones que referencien archivos no sabe cuáles son huérfanos') : stored ? ok('orphanFiles', files.filter((f) => f.status === 'orphan').length) : na('orphanFiles', NO_STORAGE_NOW));
  out.push(stored ? ok('bytesSimulated', files.reduce((a, f) => a + f.bytes, 0)) : na('bytesSimulated', NO_STORAGE_NOW));
  const versions = state.metadata['versions'];
  out.push(lake ? na('versions', 'el Lake sin formato de tabla no tiene versiones') : Array.isArray(versions) && versions.length > 0 ? ok('versions', versions.length) : na('versions', hadData ? LOST_VERSIONS : 'todavía no se publicó ninguna versión'));

  const q = queryAt(run, position);
  const why = 'sin consulta ejecutada hasta esta posición';
  if (!q) {
    for (const id of QUERY_METRIC_IDS) out.push(na(id, why));
  } else if (q.query.failure) {
    const reason = `la consulta no produjo resultado: ${asText(q.query.failure.output['detail']) || asText(q.query.failure.output['status'])}`;
    for (const id of QUERY_METRIC_IDS) out.push(q.complete ? na(id, reason) : na(id, why));
  } else {
    const t = totalsOf(q.executed);
    const partial = !q.complete;
    const v = (id: string, n: number | null, needsOp: string): MetricValue => (n !== null && q.executed.some((o) => o.kind === needsOp) ? ok(id, n, partial) : na(id, `el operador ${needsOp} todavía no se ejecutó`));
    out.push(v('filesCandidates', t.filesCandidates, 'ListOrSelectFiles'));
    out.push(v('filesSkipped', t.filesSkippedByPartition + t.filesSkippedByStats, 'ListOrSelectFiles'));
    out.push(v('groupsExamined', t.groupsRead, 'Scan'));
    out.push(v('columnsRead', t.columnsRead, 'Scan'));
    out.push(v('rowsRead', t.rowsExamined, 'Scan'));
    out.push(v('rowsReturned', t.rowsReturned, 'Result'));
    out.push(v('bytesSimulatedRead', t.bytesSimulated, 'OpenFile'));
    out.push(ok('operations', q.executed.length, partial));
    if (q.complete) {
      const lat = simulatedLatencyMs({ filesOpened: t.filesOpened, bytesSimulated: t.bytesSimulated }, DEFAULT_COMPUTE);
      out.push(lat.ok ? ok('simulatedMs', lat.ms) : na('simulatedMs', lat.reason));
    } else out.push(na('simulatedMs', 'la consulta todavía no terminó'));
  }
  const c = state.counters;
  out.push(lake ? na('commits', 'el Lake sin formato de tabla no tiene commits') : ok('commits', asNum(c['commits']) ?? 0));
  out.push(lake ? na('aborts', 'el Lake sin formato de tabla no tiene commits ni abortos') : ok('aborts', asNum(c['aborts']) ?? 0));
  return out;
}

/**
 * Rótulos propios del perfil Warehouse: el motor administra segmentos internos que NO se exponen como archivos (D.6), así que las métricas de
 * «archivos» se presentan como segmentos internos. Solo cambia el rótulo y la definición mostrados: los valores y el catálogo del dominio son los mismos.
 */
export const WAREHOUSE_METRIC_TEXT: Readonly<Record<string, { label: string; definition: string; unit: string }>> = {
  physicalFiles: { label: 'Segmentos físicos simulados (internos del motor)', unit: 'segmentos', definition: 'Segmentos que el motor administra para la tabla, de cualquier estado. Son internos: no se exponen como archivos.' },
  activeFiles: { label: 'Segmentos activos (internos del motor)', unit: 'segmentos', definition: 'Segmentos que referencia la versión vigente. Son internos del motor.' },
  obsoleteFiles: { label: 'Segmentos obsoletos (internos del motor)', unit: 'segmentos', definition: 'Segmentos de versiones retenidas o expiradas que la vigente ya no usa. Son internos del motor.' },
  orphanFiles: { label: 'Segmentos huérfanos (internos del motor)', unit: 'segmentos', definition: 'Segmentos escritos que ninguna versión referencia. Son internos del motor.' },
};

/** Etiqueta y definición de una métrica del catálogo del dominio (D.13); con el perfil Warehouse, las de archivos se rotulan como segmentos internos. */
export const metricInfo = (id: string, profile?: ProfileId): { label: string; unit: string; definition: string; limitation: string } => {
  const d = METRIC_CATALOG.find((m) => m.id === id);
  const base = d ? { label: d.label, unit: d.unit, definition: d.definition, limitation: d.limitation } : { label: id, unit: '', definition: '', limitation: '' };
  const w = profile === 'warehouse' ? WAREHOUSE_METRIC_TEXT[id] : undefined;
  return w ? { ...base, ...w } : base;
};
