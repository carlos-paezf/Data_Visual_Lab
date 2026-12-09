/**
 * Laboratorio (D.14, capítulo 16): parámetros solicitados → aceptados (saneados, con ajuste y motivo) → efectivos
 * (coherentes entre sí) → generados con `shared/random` (misma semilla, mismo escenario: I20). Estimador de costo previo
 * con umbral de rechazo con motivo visible (lección R4-08 de CDC). La capacidad oficial y la experimental NO se fijan
 * aquí por decreto: `LAB_CAPACITY` recoge lo medido en esta fase (véase tests/wll-b3b-lab.test.ts).
 *
 * `labExecute` nunca lanza. Para medir el costo por etapa se inyecta `clock` (el dominio no lee relojes: K1).
 */
import { checkedSum } from '../../../shared/numeric';
import { createRng } from '../../../shared/random/rng';
import type { FileFormat, ObjectStore, ProfileId, Row, Scalar, TableReader } from './contract';
import { PROFILES } from './contract';
import { simulatedLatencyMs } from './compute';
import type { ComputeConfig, ComputeUnits } from './compute';
import { costOfQuantities, DEFAULT_COST_MODEL, PROFILE_COMPUTE } from './cost';
import type { CostLine, CostModel, CostParamId } from './cost';
import { INCIDENT_IDS } from './incidents';
import { computeMetrics } from './metrics';
import type { MetricValue } from './metrics';
import { executePlan } from './query/executor';
import type { ExecContext } from './query/executor';
import { planQuery } from './query/planner';
import { validateQueryShape } from './query/validate';
import { compareWithOracle } from './reference';
import type { Verdict } from './reference';
import { S2_SCHEMA } from './scenario';
import { stripGroupStats } from './storage/formats';
import { createFileIO } from './storage/formats';
import { buildPartitionedFiles, partitionMetrics } from './storage/partitioning';
import {
  classifyFiles, commitWrite, compact, createManagedTable, createTable, deleteExpiredFiles, expireVersions, publish, readTable, snapshotOf, stage, tableReader,
} from './table';
import type { TableState, TableWriteRequest } from './table';
import type { CommitOutcome, DataFile, FileRef, RowChange, SnapshotLookup } from './contract';
import type { Query, QueryResult } from './types';
import { OPTIMIZATIONS_ALL } from './types';
import { deepFreeze, errMessage, hasOwn } from './util';

/* ───────────── Parámetros ───────────── */

export type LabDistribution = 'uniform' | 'skewed';
export type LabPartitioning = 'none' | 'mes' | 'ciudad';
export type LabStatistics = 'complete' | 'absent' | 'incomplete' | 'stale';
export type LabWriteStrategy = 'append' | 'cow' | 'mor';

export interface LabParams {
  profile: ProfileId;
  records: number;
  /** Número aproximado de archivos de la carga inicial (por partición se reparte). */
  files: number;
  distribution: LabDistribution;
  format: FileFormat;
  partitioning: LabPartitioning;
  targetFileBytes: number;
  /** Columnas distintas que toca la consulta (1–4). */
  columns: number;
  /** Porcentaje aproximado de filas que cumplen el filtro de importe. */
  selectivity: number;
  statistics: LabStatistics;
  partitionPruning: boolean;
  projectionPruning: boolean;
  dataSkipping: boolean;
  predicatePushdown: boolean;
  /** `append` añade lotes; `cow`/`mor` actualizan claves existentes. */
  writeStrategy: LabWriteStrategy;
  /** Rondas de escritura posteriores a la carga inicial (cada una puede publicar una versión). */
  versions: number;
  concurrentWriters: number;
  /** `null` = sin retención (se conservan todas las versiones). */
  retentionKeepLast: number | null;
  compaction: boolean;
  computeUnits: ComputeUnits;
  storagePricePct: number;
  readPricePct: number;
  computePricePct: number;
  incidents: readonly number[];
  seed: number;
}

export const LAB_DEFAULTS: LabParams = deepFreeze({
  profile: 'lakehouse',
  records: 500,
  files: 8,
  distribution: 'uniform',
  format: 'parquet',
  partitioning: 'mes',
  targetFileBytes: 4000,
  columns: 2,
  selectivity: 30,
  statistics: 'complete',
  partitionPruning: true,
  projectionPruning: true,
  dataSkipping: true,
  predicatePushdown: true,
  writeStrategy: 'cow',
  versions: 2,
  concurrentWriters: 1,
  retentionKeepLast: null,
  compaction: false,
  computeUnits: 1,
  storagePricePct: 100,
  readPricePct: 100,
  computePricePct: 100,
  incidents: [],
  seed: 20261209,
} satisfies LabParams);

/** Cotas del motor (D.14). 10 000 registros es el máximo experimental; la capacidad oficial sale de `LAB_CAPACITY`. */
export const LAB_MAX_RECORDS = 10_000;

type NumSpec = readonly [key: keyof LabParams, min: number, max: number, unit: string];
const NUM: readonly NumSpec[] = [
  ['records', 1, LAB_MAX_RECORDS, 'registros'],
  ['files', 1, 500, 'archivos'],
  ['targetFileBytes', 100, 10_000_000, 'bytes simulados'],
  ['columns', 1, 4, 'columnas'],
  ['selectivity', 1, 100, '%'],
  ['versions', 0, 20, 'rondas'],
  ['concurrentWriters', 1, 4, 'escritores'],
  ['storagePricePct', 10, 1000, '%'],
  ['readPricePct', 10, 1000, '%'],
  ['computePricePct', 10, 1000, '%'],
  ['seed', 0, 4_294_967_295, ''],
];
const ENUMS: readonly (readonly [keyof LabParams, readonly string[]])[] = [
  ['profile', PROFILES],
  ['distribution', ['uniform', 'skewed']],
  ['format', ['csv', 'json', 'avro', 'parquet']],
  ['partitioning', ['none', 'mes', 'ciudad']],
  ['statistics', ['complete', 'absent', 'incomplete', 'stale']],
  ['writeStrategy', ['append', 'cow', 'mor']],
];
const BOOLS: readonly (keyof LabParams)[] = ['partitionPruning', 'projectionPruning', 'dataSkipping', 'predicatePushdown', 'compaction'];

export interface LabAdjustment {
  readonly param: string;
  readonly stage: 'accepted' | 'effective';
  readonly requested: string;
  readonly value: string | number | boolean | null;
  readonly reason: string;
}

/* ───────────── Estimador de costo previo ───────────── */

/**
 * Umbrales en milisegundos estimados de CPU en Node. Por encima de `LAB_WARN_MS` la página se bloquearía más de un
 * par de segundos: se avisa. Por encima de `LAB_REJECT_MS` el experimento NO se ejecuta (se rechaza con motivo visible).
 * Calibración: mediciones de esta fase (véase la prueba del laboratorio y el informe).
 */
export const LAB_WARN_MS = 1000;
export const LAB_REJECT_MS = 3000;

export interface LabCostEstimate {
  readonly ms: number;
  /** Escrituras que ejecutará el motor (carga inicial + rondas × escritores). */
  readonly writes: number;
}

/**
 * Estimación cerrada (O(1), sin generar datos). Modelo lineal por registro con multiplicadores por perfil, escritura y
 * número de rondas/escritores, ajustado por mínimos cuadrados con las mediciones de la fase (ver pruebas).
 */
export function estimateLabCost(p: Pick<LabParams, 'profile' | 'records' | 'versions' | 'concurrentWriters' | 'writeStrategy'>): LabCostEstimate {
  const n = Math.max(0, p.records);
  if (p.profile === 'lake') {
    // Sin transacciones de tabla: generación, organización física, consulta y oráculo (hasta 3 lotes adicionales).
    return { ms: Math.round(4 + 0.0085 * n + Math.min(p.versions, 3) * 0.0005 * n), writes: 1 + Math.min(p.versions, 3) };
  }
  const staged = p.versions * p.concurrentWriters;
  const strategy = p.writeStrategy === 'cow' ? 1 : p.writeStrategy === 'mor' ? 0.55 : 0.4;
  // F8-D: el factor 1,8 del Warehouse con varios escritores se había calibrado con tiempo de pared bajo carga; medido en
  // tiempo de CPU (10000 registros, MoR, 2 escritores: ~110 ms frente a 678 estimados) sobreestimaba ×6. Se retira.
  const crowd = 1;
  const ms = 8 + 0.018 * n + staged * strategy * crowd * (0.0048 * n + 1.5);
  return { ms: Math.round(ms), writes: 1 + staged };
}

/* ───────────── Resolución ───────────── */

export interface LabResolution {
  readonly status: 'ok' | 'normalized' | 'rejected';
  readonly requested: Readonly<Record<string, string | number | boolean | null>>;
  readonly accepted: LabParams | null;
  readonly effective: LabParams | null;
  readonly adjustments: readonly LabAdjustment[];
  readonly reasons: readonly string[];
  readonly cost: { readonly accepted: LabCostEstimate; readonly effective: LabCostEstimate; readonly warn: boolean } | null;
}

const show = (v: unknown): string => {
  if (v === null || v === undefined) return String(v);
  if (typeof v === 'string') return JSON.stringify(v.slice(0, 40));
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return `[lista de ${v.length}]`;
  return `[${typeof v}]`;
};

const REJECTED = (reasons: string[]): LabResolution => ({ status: 'rejected', requested: {}, accepted: null, effective: null, adjustments: [], reasons, cost: null });

/** Solicitado → aceptado → efectivo. Nunca lanza; los parámetros hostiles producen un resultado controlado con motivo (I15). */
export function resolveLabParams(input: unknown): LabResolution {
  try {
    return resolveUnsafe(input);
  } catch {
    return REJECTED(['rechazado: los parámetros no se pudieron leer de forma segura (propiedad que lanza o estructura no admisible)']);
  }
}

function resolveUnsafe(input: unknown): LabResolution {
  const adjustments: LabAdjustment[] = [];
  const reasons: string[] = [];
  const requested: Record<string, string | number | boolean | null> = {};
  const raw: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  if (input !== undefined && input !== null && (typeof input !== 'object' || Array.isArray(input))) return REJECTED(['rechazado: los parámetros deben ser un objeto']);
  if (input !== undefined && input !== null) {
    for (const k of Object.keys(input as object)) raw[k] = (input as Record<string, unknown>)[k]; // una sola lectura por propiedad
  }
  const acc: Record<string, unknown> = { ...LAB_DEFAULTS };
  const adj = (param: string, st: LabAdjustment['stage'], req: unknown, value: LabAdjustment['value'], reason: string): void => void adjustments.push({ param, stage: st, requested: show(req), value, reason });
  const known = new Set<string>([...NUM.map((n) => n[0] as string), ...ENUMS.map((e) => e[0] as string), ...(BOOLS as readonly string[]), 'retentionKeepLast', 'computeUnits', 'incidents']);
  for (const k of Object.keys(raw)) if (!known.has(k)) adj(k.slice(0, 40), 'accepted', raw[k], null, 'parámetro desconocido: se ignora');

  for (const [key, lo, hi, unit] of NUM) {
    if (!hasOwn(raw, key) || raw[key] === undefined) continue;
    const v = raw[key];
    requested[key] = typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' || v === null ? (v as string | number | boolean | null) : show(v);
    const def = LAB_DEFAULTS[key] as number;
    if (typeof v !== 'number' || Number.isNaN(v)) {
      adj(key, 'accepted', v, def, 'valor no numérico: se usa el valor por defecto');
    } else if (!Number.isFinite(v)) {
      const c = v > 0 ? hi : lo;
      acc[key] = c;
      adj(key, 'accepted', v, c, 'valor infinito: se ajusta al límite');
    } else {
      let c = Math.round(v);
      let why = '';
      if (c !== v) why = 'no es entero: se redondea';
      if (c < lo) {
        c = lo;
        why = `inferior al mínimo ${lo}${unit ? ` ${unit}` : ''}`;
      } else if (c > hi) {
        c = hi;
        why = `superior al máximo ${hi}${unit ? ` ${unit}` : ''}`;
      }
      if (Object.is(c, -0)) c = 0;
      acc[key] = c;
      if (why) adj(key, 'accepted', v, c, why);
    }
  }
  for (const [key, options] of ENUMS) {
    if (!hasOwn(raw, key) || raw[key] === undefined) continue;
    const v = raw[key];
    requested[key] = typeof v === 'string' ? v.slice(0, 40) : show(v);
    if (typeof v !== 'string' || !options.includes(v)) adj(key, 'accepted', v, LAB_DEFAULTS[key] as string, `valor no admitido (admitidos: ${options.join(', ')}): se usa el valor por defecto`);
    else acc[key] = v;
  }
  for (const key of BOOLS) {
    if (!hasOwn(raw, key) || raw[key] === undefined) continue;
    const v = raw[key];
    requested[key] = typeof v === 'boolean' ? v : show(v);
    if (typeof v !== 'boolean') adj(key, 'accepted', v, LAB_DEFAULTS[key] as boolean, 'valor no booleano: se usa el valor por defecto');
    else acc[key] = v;
  }
  if (hasOwn(raw, 'retentionKeepLast') && raw['retentionKeepLast'] !== undefined) {
    const v = raw['retentionKeepLast'];
    requested['retentionKeepLast'] = typeof v === 'number' || v === null ? v : show(v);
    if (v === null) acc['retentionKeepLast'] = null;
    else if (typeof v !== 'number' || !Number.isFinite(v)) adj('retentionKeepLast', 'accepted', v, null, 'valor no admitido: sin retención');
    else {
      const c = Math.min(1000, Math.max(1, Math.round(v)));
      acc['retentionKeepLast'] = c;
      if (c !== v) adj('retentionKeepLast', 'accepted', v, c, 'se ajusta a [1, 1000]');
    }
  }
  if (hasOwn(raw, 'computeUnits') && raw['computeUnits'] !== undefined) {
    const v = raw['computeUnits'];
    requested['computeUnits'] = typeof v === 'number' ? v : show(v);
    if (typeof v !== 'number' || !Number.isFinite(v)) adj('computeUnits', 'accepted', v, 1, 'valor no admitido: 1 unidad');
    else {
      const c: ComputeUnits = v >= 3 ? 4 : v >= 1.5 ? 2 : 1;
      acc['computeUnits'] = c;
      if (c !== v) adj('computeUnits', 'accepted', v, c, 'solo se admiten 1, 2 o 4 unidades: se ajusta a la más cercana');
    }
  }
  if (hasOwn(raw, 'incidents') && raw['incidents'] !== undefined) {
    const v = raw['incidents'];
    requested['incidents'] = show(v);
    if (!Array.isArray(v)) adj('incidents', 'accepted', v, null, 'se esperaba una lista de identificadores: se ignora');
    else {
      const ids = [...new Set((v as unknown[]).slice(0, 100).filter((x): x is number => typeof x === 'number' && INCIDENT_IDS.includes(x)))].sort((a, b) => a - b);
      acc['incidents'] = ids;
      if (ids.length !== v.length) adj('incidents', 'accepted', v, ids.join(',') || null, 'se descartan identificadores no válidos o repetidos (válidos: 1–18)');
    }
  }
  const accepted = acc as unknown as LabParams;

  // Efectivo: coherencia entre parámetros.
  const eff: LabParams = { ...accepted };
  const e = eff as unknown as Record<string, unknown>;
  const eadj = (param: string, req: unknown, value: LabAdjustment['value'], reason: string): void => adj(param, 'effective', req, value, reason);
  if (eff.profile === 'lakehouse' && eff.format !== 'parquet') { eadj('format', eff.format, 'parquet', 'el perfil Lakehouse usa Parquet con metadatos de tabla'); e['format'] = 'parquet'; }
  if (eff.profile === 'warehouse' && eff.format !== 'parquet') { eadj('format', eff.format, 'segment', 'el Warehouse almacena segmentos gestionados (formato interno)'); }
  if (eff.profile === 'warehouse') e['format'] = 'segment';
  if (eff.profile === 'lake' && eff.format === 'segment') e['format'] = 'parquet';
  const columnar = eff.format === 'parquet' || eff.format === 'segment';
  if (!columnar && eff.statistics !== 'complete') { eadj('statistics', eff.statistics, 'complete', `el formato ${eff.format} no tiene estadísticas por grupo: la variante no aplica`); e['statistics'] = 'complete'; }
  if (eff.profile === 'lake' && eff.statistics === 'stale') { eadj('statistics', 'stale', 'complete', 'en Lake las estadísticas del pie viajan con el archivo: la variante desactualizada no aplica (A1)'); e['statistics'] = 'complete'; }
  if (eff.profile === 'lake') {
    if (eff.concurrentWriters !== 1) { eadj('concurrentWriters', eff.concurrentWriters, 1, 'el Lake sin formato de tabla no tiene CAS ni conflictos detectables'); e['concurrentWriters'] = 1; }
    if (eff.retentionKeepLast !== null) { eadj('retentionKeepLast', eff.retentionKeepLast, null, 'el Lake sin formato de tabla no versiona'); e['retentionKeepLast'] = null; }
    if (eff.compaction) { eadj('compaction', true, false, 'el Lake sin formato de tabla no compacta como versión nueva'); e['compaction'] = false; }
    if (eff.writeStrategy !== 'append' && eff.partitioning !== 'none') { eadj('writeStrategy', eff.writeStrategy, 'append', 'sin formato de tabla no se reescriben particiones por clave: se añaden lotes'); e['writeStrategy'] = 'append'; }
  }
  if (eff.partitioning === 'none' && eff.partitionPruning) { eadj('partitionPruning', true, false, 'sin partición no hay nada que podar'); e['partitionPruning'] = false; }
  if (eff.records < eff.files) { eadj('files', eff.files, eff.records, 'no puede haber más archivos que registros'); e['files'] = eff.records; }
  if (eff.versions === 0 && eff.concurrentWriters > 1) { eadj('concurrentWriters', eff.concurrentWriters, 1, 'sin rondas de escritura no hay escritores concurrentes'); e['concurrentWriters'] = 1; }

  // R2-09: la corrida del laboratorio no inyecta incidentes; pedirlos nunca se acepta en silencio.
  if (eff.incidents.length > 0) {
    eadj('incidents', eff.incidents.join(','), null, 'la corrida del laboratorio no aplica incidentes (se estudian en el capítulo de incidentes con su propio escenario): se descartan y no alteran el resultado');
    e['incidents'] = [];
  }

  const aCost = estimateLabCost(accepted);
  const eCost = estimateLabCost(eff);
  if (eCost.ms > LAB_REJECT_MS) {
    reasons.push(`rechazado: el costo estimado (${eCost.ms} ms de CPU) supera el límite de ${LAB_REJECT_MS} ms; reduzca registros, rondas o escritores`);
  }
  const rejected = reasons.length > 0;
  const status: LabResolution['status'] = rejected ? 'rejected' : adjustments.length > 0 ? 'normalized' : 'ok';
  return deepFreeze({
    status,
    requested,
    accepted: rejected ? null : accepted,
    effective: rejected ? null : eff,
    adjustments,
    reasons,
    cost: rejected ? null : { accepted: aCost, effective: eCost, warn: eCost.ms > LAB_WARN_MS },
  });
}

/* ───────────── Generación ───────────── */

const CITIES = ['Bogotá', 'Medellín', 'Cali'] as const;
const MONTHS = ['2026-11', '2026-12'] as const;

/** Genera los registros del escenario (determinista por semilla, I20). */
export function generateLabRows(p: Pick<LabParams, 'records' | 'distribution' | 'seed'>): Row[] {
  const rng = createRng(p.seed);
  const out: Row[] = [];
  for (let i = 0; i < p.records; i++) {
    const skew = p.distribution === 'skewed';
    const ciudad = skew && rng.random() < 0.8 ? 'Bogotá' : (CITIES[rng.int(0, 2)] as string);
    const importe = skew ? 1000 + Math.floor(rng.random() ** 3 * 199) * 1000 : rng.int(1, 200) * 1000;
    const mes = MONTHS[skew && rng.random() < 0.7 ? 1 : rng.int(0, 1)] as string;
    out.push({ txn: `L${String(i + 1).padStart(6, '0')}`, ciudad, importe, fecha: `${mes}-${String(rng.int(1, 28)).padStart(2, '0')}`, mes });
  }
  return out;
}

/** Consulta del laboratorio según los parámetros efectivos y los datos generados. */
export function labQuery(p: Pick<LabParams, 'columns' | 'selectivity' | 'partitioning'>, rows: readonly Row[]): Query {
  const sorted = rows.map((r) => r['importe'] as number).sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length * (100 - p.selectivity)) / 100)));
  const threshold = sorted[idx] ?? 0;
  const filters: Query['filters'][number][] = [{ column: 'importe', op: '>=', value: threshold }];
  if (p.partitioning === 'mes') filters.push({ column: 'mes', op: '=', value: '2026-12' });
  if (p.partitioning === 'ciudad') filters.push({ column: 'ciudad', op: '=', value: 'Bogotá' });
  const aggregates: Query['aggregates'][number][] = [{ fn: 'sum', column: 'importe' }];
  if (p.columns >= 3) aggregates.push({ fn: 'count', column: 'txn' });
  if (p.columns >= 4) aggregates.push({ fn: 'max', column: 'fecha' });
  const grouped = p.columns >= 2;
  return { table: 'lab_ventas', version: 'current', select: grouped ? ['ciudad'] : [], filters, groupBy: grouped ? ['ciudad'] : [], aggregates };
}

/* ───────────── Ejecución ───────────── */

export const LAB_STAGES = ['generation', 'physical', 'metadata', 'planning', 'execution', 'oracle', 'transactions', 'compaction', 'versioning'] as const;
export type LabStage = (typeof LAB_STAGES)[number];

export interface LabMeasured {
  readonly verdict: Verdict['kind'];
  readonly verdictReason: string | null;
  readonly filesOpened: number | null;
  readonly filesCandidates: number | null;
  readonly bytesSimulated: number | null;
  readonly rowsReturned: number | null;
  readonly simulatedMs: number | null;
  readonly simulatedMsReason: string | null;
  readonly commits: number;
  readonly aborts: number;
  readonly conflicts: number;
  readonly physicalFiles: number | null;
  readonly smallFiles: number;
  readonly partitions: number;
  readonly versionsRetained: number | null;
  readonly timeTravelV1: 'ok' | 'unavailable' | 'not-applicable';
  readonly costLines: readonly CostLine[];
  readonly totalCostMilli: number | null;
  readonly costReason: string | null;
}

export type LabExecution =
  | {
      readonly status: 'ok';
      readonly resolution: LabResolution;
      readonly effective: LabParams;
      readonly measured: LabMeasured;
      readonly metrics: readonly MetricValue[];
      readonly plan: { readonly operators: readonly string[] };
      readonly result: QueryResult;
      /** Milisegundos por etapa (solo con `clock` inyectado). */
      readonly stageMs: Readonly<Record<LabStage, number>> | null;
      readonly estimatedMs: number;
    }
  | { readonly status: 'rejected'; readonly resolution: LabResolution; readonly reasons: readonly string[] }
  | { readonly status: 'error'; readonly resolution: LabResolution; readonly reason: string };

const io = createFileIO();

interface TableRun {
  state: TableState;
  outcomes: CommitOutcome[];
  history: RowChange[][];
}

const insertChanges = (rows: readonly Row[]): RowChange[] => rows.map((row) => ({ op: 'insert' as const, row }));

function modelOf(p: LabParams): CostModel {
  const scale = (id: CostParamId, pct: number) => Object.fromEntries(PROFILES.map((q) => [q, Math.round((DEFAULT_COST_MODEL.prices[id][q] * pct) / 100)])) as Record<ProfileId, number>;
  return { prices: { ...DEFAULT_COST_MODEL.prices, storage: scale('storage', p.storagePricePct), read: scale('read', p.readPricePct), compute: scale('compute', p.computePricePct) }, compute: DEFAULT_COST_MODEL.compute };
}

/** Aplica la variante de estadísticas: modifica manifiestos (lector envuelto) y pies (almacén). */
function applyStatistics(p: LabParams, store: ObjectStore, reader: TableReader | null): { store: ObjectStore; reader: TableReader | null } {
  if (p.statistics === 'complete') return { store, reader };
  const strip = (paths: ReadonlySet<string> | 'all'): ObjectStore => {
    const m = new Map(store.objects);
    for (const [path, o] of m) if ('groups' in o && (paths === 'all' || paths.has(path))) m.set(path, stripGroupStats(o as DataFile));
    return { objects: m };
  };
  let newStore = store;
  const mutate = (files: readonly FileRef[]): readonly FileRef[] => {
    const last = files.length - 1;
    return files.map((f, i) => {
      if (p.statistics === 'absent') return { ...f, stats: null, statsFileVersion: null };
      if (p.statistics === 'incomplete' && i === last) return { ...f, stats: null, statsFileVersion: null };
      if (p.statistics === 'stale' && i === last) return { ...f, statsFileVersion: Math.max(0, f.fileVersion - 1) };
      return f;
    });
  };
  if (p.statistics === 'absent') newStore = strip('all');
  if (p.statistics === 'incomplete') {
    const lastPaths = new Set<string>();
    if (reader) {
      const s = reader.snapshotOf('lab_ventas', 'current');
      if (s.status === 'ok' && s.snapshot.files.length > 0) lastPaths.add((s.snapshot.files[s.snapshot.files.length - 1] as FileRef).path);
    } else {
      const names = [...store.objects.keys()].sort();
      if (names.length > 0) lastPaths.add(names[names.length - 1] as string);
    }
    newStore = strip(lastPaths);
  }
  const wrapped: TableReader | null = reader
    ? {
        snapshotOf: (t, v): SnapshotLookup => {
          const s = reader.snapshotOf(t, v);
          return s.status === 'ok' ? { status: 'ok', snapshot: { ...s.snapshot, files: mutate(s.snapshot.files) } } : s;
        },
        currentVersion: (t) => reader.currentVersion(t),
        retainedVersions: (t) => reader.retainedVersions(t),
      }
    : null;
  return { store: newStore, reader: wrapped };
}

/**
 * Ejecuta el experimento con los parámetros SOLICITADOS (se resuelven primero). Nunca lanza. `clock` (opcional, p. ej.
 * `performance.now` en una prueba) permite medir el costo por etapa sin que el dominio lea relojes.
 */
export function labExecute(input: unknown, opts: { clock?: () => number } = {}): LabExecution {
  const resolution = resolveLabParams(input);
  if (resolution.status === 'rejected' || resolution.effective === null) return { status: 'rejected', resolution, reasons: resolution.reasons };
  try {
    return run(resolution, resolution.effective, opts.clock ?? null);
  } catch (e) {
    return { status: 'error', resolution, reason: `fallo controlado durante el experimento: ${errMessage(e)}` };
  }
}

function run(resolution: LabResolution, p: LabParams, clock: (() => number) | null): LabExecution {
  const stageMs: Record<LabStage, number> = { generation: 0, physical: 0, metadata: 0, planning: 0, execution: 0, oracle: 0, transactions: 0, compaction: 0, versioning: 0 };
  const timed = <T,>(stg: LabStage, f: () => T): T => {
    if (!clock) return f();
    const t0 = clock();
    const r = f();
    stageMs[stg] += clock() - t0;
    return r;
  };
  const rng = createRng(p.seed ^ 0x5bd1e995);
  const rows = timed('generation', () => generateLabRows(p));
  const spec = p.partitioning === 'none' ? [] : [p.partitioning];
  const rowsPerFile = Math.max(1, Math.ceil(rows.length / Math.max(1, p.files)));
  const rowsPerGroup = Math.max(1, Math.ceil(rowsPerFile / 4));
  const format: FileFormat = p.profile === 'warehouse' ? 'segment' : p.format;
  const history: RowChange[][] = [];
  const outcomes: CommitOutcome[] = [];
  let state: TableState | null = null;
  let store: ObjectStore = { objects: new Map() };
  let reader: TableReader | null = null;
  let physical: readonly DataFile[] = [];

  // 1) Carga inicial.
  if (p.profile === 'lake') {
    physical = timed('physical', () => buildPartitionedFiles(io, { base: 'lab_ventas', format, schema: S2_SCHEMA, rows, partitionSpec: spec, rowsPerFile, rowsPerGroup, fileVersion: 1, writtenAt: 1 }));
    store = { objects: new Map(physical.map((f) => [f.path, f])) };
    history.push(insertChanges(rows));
  } else {
    const created = timed('metadata', () => {
      const o = { tableId: 'lab_ventas', schema: S2_SCHEMA, partitionSpec: spec, rowsPerFile, rowsPerGroup };
      return p.profile === 'warehouse' ? createManagedTable({ ...o, retainVersions: p.retentionKeepLast ?? 1000 }) : createTable({ ...o, fileFormat: format });
    });
    if (created.status !== 'ok') return { status: 'error', resolution, reason: `no se pudo crear la tabla: ${created.reason}` };
    const r0 = timed('transactions', () => commitWrite(created.state, { tableId: 'lab_ventas', writerId: 'carga', baseVersion: 0, kind: 'append', mode: 'cow', policy: 'abort', changes: insertChanges(rows) }, io));
    outcomes.push(r0.outcome);
    if (r0.outcome.status !== 'committed') return { status: 'error', resolution, reason: `la carga inicial no se confirmó: ${r0.outcome.detail}` };
    state = r0.state;
    history.push(insertChanges(rows));
  }

  // 2) Rondas de escritura posteriores.
  const tr: TableRun | null = state ? { state, outcomes, history } : null;
  let lakeRows = rows.slice();
  let nextTxn = rows.length + 1;
  for (let v = 0; v < p.versions; v++) {
    const k = Math.max(1, Math.floor(rows.length / 20));
    if (p.profile === 'lake') {
      if (v >= 3) break;
      const extra: Row[] = generateLabRows({ records: k, distribution: p.distribution, seed: p.seed + 1000 + v }).map((r, i) => ({ ...r, txn: `X${String(nextTxn + i).padStart(6, '0')}` }));
      nextTxn += k;
      const files = timed('transactions', () => buildPartitionedFiles(io, { base: `lab_ventas/lote${v + 1}`, format, schema: S2_SCHEMA, rows: extra, partitionSpec: spec, rowsPerFile, rowsPerGroup, fileVersion: 1, writtenAt: v + 2 }));
      const m = new Map(store.objects);
      for (const f of files) m.set(f.path, f);
      store = { objects: m };
      lakeRows = lakeRows.concat(extra);
      history.push(insertChanges(extra));
      continue;
    }
    const cur = (tr as TableRun).state;
    let changes: RowChange[];
    if (p.writeStrategy === 'append') {
      const extra = generateLabRows({ records: k, distribution: p.distribution, seed: p.seed + 1000 + v }).map((r, i) => ({ ...r, txn: `X${String(nextTxn + i).padStart(6, '0')}` }));
      nextTxn += k;
      changes = insertChanges(extra);
    } else {
      const picked = new Set<number>();
      while (picked.size < Math.min(k, rows.length)) picked.add(rng.int(0, rows.length - 1));
      changes = [...picked].sort((a, b) => a - b).map((i) => ({ op: 'update' as const, key: [(rows[i] as Row)['txn']] as Scalar[], set: { importe: ((rows[i] as Row)['importe'] as number) + 1000 * (v + 1) } }));
    }
    const base = cur.meta.current ?? 0;
    const mk = (writer: string): TableWriteRequest => ({ tableId: 'lab_ventas', writerId: writer, baseVersion: base, kind: p.writeStrategy === 'append' ? 'append' : 'update', mode: p.writeStrategy === 'mor' ? 'mor' : 'cow', deleteKind: 'position', policy: 'abort', changes });
    const stagedAll = timed('transactions', () => {
      let s = cur;
      const handles = [];
      for (let w = 0; w < p.concurrentWriters; w++) {
        const st = stage(s, mk(`w${w + 1}`), io);
        s = st.state;
        handles.push(st.handle);
      }
      let committed = false;
      for (const h of handles) {
        const pub = publish(s, h);
        s = pub.state;
        outcomes.push(pub.outcome);
        if (pub.outcome.status === 'committed') committed = true;
      }
      return { s, committed };
    });
    (tr as TableRun).state = stagedAll.s;
    if (stagedAll.committed) history.push(changes);
  }
  if (tr) state = tr.state;

  // 3) Compactación y versionado.
  if (state && p.compaction) {
    const c = timed('compaction', () => compact(state as TableState, io, { tableId: 'lab_ventas', writerId: 'compactor', baseVersion: (state as TableState).meta.current ?? 0, targetFileBytes: p.targetFileBytes }));
    outcomes.push(c.outcome);
    state = c.state;
  }
  let timeTravel: LabMeasured['timeTravelV1'] = 'not-applicable';
  if (state) {
    timed('versioning', () => {
      if (p.retentionKeepLast !== null) {
        const e = expireVersions(state as TableState, { keepLast: p.retentionKeepLast });
        state = deleteExpiredFiles(e.state).state;
      }
      timeTravel = snapshotOf(state as TableState, 1).status === 'ok' ? 'ok' : 'unavailable';
    });
    store = (state as TableState).store;
    reader = tableReader(state as TableState);
  }

  // 4) Estadísticas, metadatos y planificación.
  const stats = timed('metadata', () => applyStatistics(p, store, reader));
  store = stats.store;
  reader = stats.reader;
  const ctx: ExecContext =
    p.profile === 'lake'
      ? { profile: 'lake', store, lake: { kind: 'listing', location: 'lab_ventas/', schema: S2_SCHEMA, partitionSpec: spec } }
      : { profile: p.profile, store, reader: reader as TableReader };
  const query = labQuery(p, rows);
  const shape = validateQueryShape(query);
  if (!shape.ok) return { status: 'error', resolution, reason: `la consulta generada no es válida: ${shape.problems.join('; ')}` };
  const opt = { ...OPTIMIZATIONS_ALL, partitionPruning: p.partitionPruning, projectionPruning: p.projectionPruning, dataSkipping: p.dataSkipping, predicatePushdown: p.predicatePushdown };
  const plan = timed('planning', () => planQuery(shape.value, { profile: p.profile, source: p.profile === 'lake' ? 'lake-listing' : 'table', optimizations: opt, format }));
  const result = timed('execution', () => executePlan(plan, ctx));

  // 5) Organización física observada, oráculo, costos.
  const files = state ? ((state as TableState).meta.versions.find((x) => x.id === (state as TableState).meta.current)?.manifest ?? []) : [];
  const pm = timed('physical', () => partitionMetrics(state ? files : physical, spec, { smallFileRows: Math.max(2, Math.floor(rowsPerFile / 4)), maxPartitions: 50 }));
  const verdict = timed('oracle', () => {
    const initial = history[0] ? rows : rows;
    const entries = history.slice(1).map((c) => ({ kind: 'data' as const, changes: c }));
    return compareWithOracle(shape.value, { kind: 'history', history: { schema: S2_SCHEMA, initial, entries } }, result, p.profile);
  });
  void lakeRows;
  const totals = result.status === 'ok' ? result.trace.totals : null;
  const compute: ComputeConfig = { ...PROFILE_COMPUTE[p.profile], units: p.computeUnits, queueLimit: null };
  const lat = totals ? simulatedLatencyMs({ filesOpened: totals.filesOpened, bytesSimulated: totals.bytesSimulated }, compute) : null;
  const storedBytes = state ? files.reduce((a, f) => a + f.sizeBytes, 0) : [...store.objects.values()].reduce((a, o) => a + o.sizeBytes, 0);
  const writtenBytes = state ? checkedSum((state as TableState).meta.versions.map((v) => v.summary['bytesWritten'] ?? 0)) : { ok: true as const, value: storedBytes };
  const retained = state ? (state as TableState).meta.versions.length : 0;
  const q = {
    storage: Math.ceil(storedBytes / 1000),
    read: totals ? Math.ceil(totals.bytesSimulated / 1000) : 0,
    write: writtenBytes.ok ? Math.ceil(writtenBytes.value / 1000) : 0,
    transfer: 0,
    filesOpened: totals?.filesOpened ?? 0,
    compute: p.computeUnits,
    metadata: 1,
    queryFixed: 1,
    retention: PROFILES.includes(p.profile) && p.profile !== 'lake' ? Math.ceil((Math.max(0, retained - 1) * storedBytes) / 1000 / Math.max(1, retained)) : 0,
    compaction: p.compaction ? Math.ceil(storedBytes / 1000) : 0,
  } satisfies Record<CostParamId, number>;
  // R1-09: si la consulta no terminó bien no hay lecturas que valorar: el costo es null con motivo, nunca un 0 silencioso.
  const queryOk = result.status === 'ok';
  const cost = costOfQuantities(p.profile, q, modelOf(p));
  const costLines = queryOk ? cost.lines : [];
  const costReason = queryOk ? cost.reason : 'la consulta no terminó con un resultado correcto: no hay lecturas que valorar y el costo no se calcula';
  const verdictReason = verdict.kind === 'divergent' || verdict.kind === 'not-evaluable' ? verdict.reason : null;
  const measured: LabMeasured = {
    verdict: verdict.kind,
    verdictReason,
    filesOpened: totals?.filesOpened ?? null,
    filesCandidates: totals?.filesCandidates ?? null,
    bytesSimulated: totals?.bytesSimulated ?? null,
    rowsReturned: totals?.rowsReturned ?? null,
    simulatedMs: lat && lat.ok ? lat.ms : null,
    simulatedMsReason: lat === null ? 'la consulta no produjo contadores' : lat.ok ? null : lat.reason,
    commits: outcomes.filter((o) => o.status === 'committed').length,
    aborts: outcomes.filter((o) => o.status === 'aborted').length,
    conflicts: outcomes.filter((o) => o.status === 'aborted' && o.reason === 'conflict').length,
    physicalFiles: state ? classifyFiles(state as TableState).length : store.objects.size,
    smallFiles: pm.smallFiles,
    partitions: pm.partitionCount,
    versionsRetained: state ? retained : null,
    timeTravelV1: timeTravel,
    costLines,
    totalCostMilli: queryOk ? cost.totalMilli : null,
    costReason,
  };
  const metrics = computeMetrics({
    ...(state ? { table: state as TableState } : {}),
    query: result,
    outcomes,
    costLines,
    simulatedMs: measured.simulatedMs,
    partitions: pm.partitionCount,
    logicalRecords: state ? (() => { const r = readTable(state as TableState, 'current', io); return r.status === 'ok' ? r.rows.length : null; })() : null,
  });
  return deepFreeze({
    status: 'ok' as const,
    resolution,
    effective: p,
    measured,
    metrics,
    plan: { operators: plan.operators.map((o) => o.kind) },
    result,
    stageMs: clock ? stageMs : null,
    estimatedMs: resolution.cost?.effective.ms ?? 0,
  });
}

/* ───────────── Hipótesis (patrón del laboratorio de CDC) ───────────── */

export type HypothesisMetric = 'filesOpened' | 'bytesSimulated' | 'simulatedMs' | 'totalCostMilli';
export interface LabHypothesis {
  readonly metric: HypothesisMetric;
  /** Frente a una ejecución de referencia (p. ej. la misma sin optimizaciones). */
  readonly expect: 'lower' | 'higher' | 'equal';
}
export interface HypothesisOutcome {
  readonly holds: boolean | null;
  readonly text: string;
}

/** Compara la hipótesis registrada ANTES de ejecutar con lo medido (aritmética; sin IA). `null` si falta algún valor. */
export const HYPOTHESIS_METRICS: readonly HypothesisMetric[] = ['filesOpened', 'bytesSimulated', 'simulatedMs', 'totalCostMilli'];

/** Nombre en lenguaje de estudiante de cada métrica de hipótesis (nunca el identificador interno). */
const HYPOTHESIS_METRIC_TEXT: Readonly<Record<HypothesisMetric, string>> = {
  filesOpened: 'archivos abiertos', bytesSimulated: 'bytes SIMULADOS leídos', simulatedMs: 'tiempo SIMULADO (ms)', totalCostMilli: 'costo ilustrativo (milli-uc)',
};

export function evaluateHypothesis(h: LabHypothesis, baseline: LabMeasured, run: LabMeasured): HypothesisOutcome {
  // R4-08: la métrica se valida contra la lista propia (Object.hasOwn sobre la medición) antes de indexar; nunca se lee «__proto__» ni «toString».
  const metric: unknown = h?.metric;
  if (typeof metric !== 'string' || !HYPOTHESIS_METRICS.includes(metric as HypothesisMetric) || !Object.hasOwn(baseline, metric) || !Object.hasOwn(run, metric)
    || (h.expect !== 'lower' && h.expect !== 'higher' && h.expect !== 'equal')) {
    return { holds: null, text: 'no evaluable: la hipótesis no usa una métrica ni una expectativa válidas' };
  }
  const a = baseline[h.metric];
  const b = run[h.metric];
  const name = HYPOTHESIS_METRIC_TEXT[h.metric];
  if (a === null || b === null) return { holds: null, text: `no evaluable: ${name} no está disponible en una de las ejecuciones` };
  const holds = h.expect === 'lower' ? b < a : h.expect === 'higher' ? b > a : b === a;
  return { holds, text: `${name}: referencia ${a}, ejecución ${b}; se esperaba «${h.expect === 'lower' ? 'menor' : h.expect === 'higher' ? 'mayor' : 'igual'}»: ${holds ? 'se cumple' : 'no se cumple'}` };
}

/** Capacidad ofrecida medida en esta fase (se actualiza con las mediciones de la prueba del laboratorio). */
export const LAB_CAPACITY = deepFreeze({ official: 5000, experimental: 10_000 });
