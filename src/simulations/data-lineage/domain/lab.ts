/**
 * Laboratorio (cap. 16, A12, O15): parámetros SOLICITADOS → ACEPTADOS (saneados, con ajuste y motivo) → EFECTIVOS
 * (coherentes entre sí) → datos escalados generados con `shared/random` (misma semilla, mismo escenario) → motor y oráculo.
 *
 * - `labExecute` NUNCA lanza: lo hostil produce un resultado controlado con motivo.
 * - El motor y las consultas se INYECTAN (`deps`): el laboratorio no depende de B1 ni de B2 y se prueba con dobles.
 * - Caché por SELECCIÓN NORMALIZADA, antes de serializar (lección R4-08): dos entradas equivalentes comparten entrada.
 * - Hipótesis de impacto `{ change, cell, predict }`: se contrasta con el oráculo (veredicto) y con el motor.
 * - Cotas y umbrales PROVISIONALES (O15): no son capacidad oficial hasta que el benchmark los fije.
 * Ningún motivo contiene valores de celda (I13).
 */
import { checkedAdd, checkedMul } from '../../../shared/numeric';
import { createRng, deriveSeed } from '../../../shared/random/rng';
import { CHANGE_KINDS, DEDUPE_POLICIES, ROLES, SOURCE_IDS } from './contract';
import type { CatalogEdgeSpec, Change, CustomerRow, DedupePolicy, EmissionGap, PipelineConfig, Role, RowSel, RuleSpec, SalesRow, Scalar, SourceId } from './contract';
import { isValidColumnName, normalizeRowSel } from './ids';
import { LAB_REJECT_MS, LAB_WARN_MS, MAX_ABS, MAX_EFFECTIVE_RERUNS, MAX_LAB_STRING, MAX_SOURCE_ROWS_EXPERIMENTAL } from './limits';
import { computeMetrics, readCell } from './metrics';
import type { MetricValue } from './metrics';
import { cellKey, compareWithOracle, oracleApplyChecked, oracleCell, oracleCells, oracleEffectiveImpact, oracleStateAt, oracleSummary } from './reference';
import type { OracleDiff, OracleSummary, Verdict } from './reference';
import type { CellRef, CellState, ImpactResult, PipelineRun, QueryLineageFn, RunPipelineFn } from './types';
import { canonicalStringify } from './util/canonical';
import { deepFreeze } from './util/freeze';

export { LAB_REJECT_MS, LAB_WARN_MS };

/* ------------------------------------------------------------------------------------------------------------------ */
/* Parámetros                                                                                                         */
/* ------------------------------------------------------------------------------------------------------------------ */

/** Operaciones cuya ejecución puede perder su evidencia en el laboratorio (se traducen a ejecuciones con una sonda). */
export const LAB_LOSS_OPS = ['validate', 'dedupe', 'join', 'aggregate'] as const;
export type LabLossOp = (typeof LAB_LOSS_OPS)[number];

export interface LabParams {
  readonly sourceRows: number;
  readonly customers: number;
  readonly cities: number;
  readonly rejectPct: number;
  readonly duplicatePct: number;
  readonly orphanPct: number;
  /** Porcentaje de las filas de origen que son duplicados CONTRADICTORIOS (≤ `duplicatePct`). */
  readonly conflictingPct: number;
  /** Porcentaje de clientes repetidos en la dimensión (fan-out del join, incidente 4). */
  readonly dimDuplicatePct: number;
  /** La fila repetida de la dimensión trae otra ciudad (dimensión contradictoria). */
  readonly dimConflicting: boolean;
  readonly dedupePolicy: DedupePolicy;
  /** Versiones de origen: 1 = solo la base; k > 1 añade k − 1 épocas que reprocesan. */
  readonly epochs: number;
  readonly evidenceLoss: readonly LabLossOp[];
  readonly catalogMissing: number;
  readonly catalogStale: number;
  readonly inference: boolean;
  readonly role: Role;
  readonly seed: number;
}

export const LAB_DEFAULTS: LabParams = deepFreeze({
  sourceRows: 40,
  customers: 8,
  cities: 3,
  rejectPct: 10,
  duplicatePct: 10,
  orphanPct: 5,
  conflictingPct: 0,
  dimDuplicatePct: 0,
  dimConflicting: false,
  dedupePolicy: 'keep-first',
  epochs: 1,
  evidenceLoss: [],
  catalogMissing: 0,
  catalogStale: 0,
  inference: false,
  role: 'custodio',
  seed: 20261209,
} satisfies LabParams);

export interface LabNumSpec {
  readonly key: keyof LabParams;
  readonly min: number;
  readonly max: number;
  readonly unit: string;
}
/** Cotas numéricas (O15). `customers` se acota además a `sourceRows` y `cities` a `customers` en el estado efectivo. */
export const LAB_NUM_SPECS: readonly LabNumSpec[] = deepFreeze([
  { key: 'sourceRows', min: 4, max: MAX_SOURCE_ROWS_EXPERIMENTAL, unit: 'filas de origen' },
  { key: 'customers', min: 2, max: 200, unit: 'clientes' },
  { key: 'cities', min: 1, max: 12, unit: 'ciudades' },
  { key: 'rejectPct', min: 0, max: 40, unit: '%' },
  { key: 'duplicatePct', min: 0, max: 30, unit: '%' },
  { key: 'orphanPct', min: 0, max: 30, unit: '%' },
  { key: 'conflictingPct', min: 0, max: 30, unit: '%' },
  { key: 'dimDuplicatePct', min: 0, max: 25, unit: '%' },
  { key: 'epochs', min: 1, max: 4, unit: 'versiones de origen' },
  { key: 'catalogMissing', min: 0, max: 5, unit: 'aristas' },
  { key: 'catalogStale', min: 0, max: 5, unit: 'aristas' },
  { key: 'seed', min: 0, max: 4_294_967_295, unit: '' },
] satisfies LabNumSpec[]);
/** Las tres filas de excluidas suman como máximo esto (O15): si se pasa, se ajusta en el estado efectivo. */
export const LAB_EXCLUDED_MAX_PCT = 90;

/** Predicciones admitidas. locked: «el pipeline se bloquea o falla» (la celda no se puede evaluar): sin ella ninguna predicción era correcta cuando el resultado real es locked. */
export const LAB_PREDICTIONS = ['changes', 'unchanged', 'disappears', 'blocked'] as const;
export type LabPrediction = (typeof LAB_PREDICTIONS)[number];
export type LabActual = LabPrediction;

export interface LabCell {
  readonly dataset: 'gold.ventas_ciudad' | 'ind.total_ventas' | 'ind.ventas_por_ciudad';
  readonly rowKey: string;
  readonly column: string;
}
export interface LabHypothesis {
  readonly change: Change;
  readonly cell: LabCell;
  readonly predict: LabPrediction;
}
const LAB_DATASETS: readonly LabCell['dataset'][] = ['gold.ventas_ciudad', 'ind.total_ventas', 'ind.ventas_por_ciudad'];

export interface LabAdjustment {
  readonly param: string;
  readonly stage: 'accepted' | 'effective';
  readonly requested: string;
  readonly value: string | number | boolean | null;
  readonly reason: string;
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Estimador de costo previo (provisional)                                                                            */
/* ------------------------------------------------------------------------------------------------------------------ */

export interface LabCostEstimate {
  readonly ms: number;
  /** Nodos de registro potenciales (se materializan bajo demanda). */
  readonly nodes: number;
  /** Aristas de registro potenciales: ≈ 5,3 por fila de origen (O5). */
  readonly edges: number;
  /** Ejecuciones completas del pipeline (una por época) más las de la hipótesis. */
  readonly reruns: number;
  /** Calibrado con labExecute real (sin aciertos de caché; véase docs/benchmarks.md, sección Data Lineage); sigue siendo una estimación. */
  readonly provisional: true;
}

export const LAB_OPS_FOR_NODES = 6;
/**
 * Coeficientes ajustados a mediciones de labExecute (Node 22, medianas de 3 semillas, sin caché): una ejecución completa cuesta
 * ≈ 0,030 ms por fila de origen y por época; evaluar una hipótesis (reejecución inyectada, diff por identidad y oráculo) añade un
 * término SUPERLINEAL en las filas (hypLin·N + hypQuad·N²) que crece ≈ 0,7 × por cada época adicional.
 */
const COEF = { a: 3, perRun: 0.03, hypLin: 0.09, hypQuad: 1.95e-5, hypPerEpoch: 0.7 } as const;

/**
 * Estimación cerrada (O(1), sin generar datos): `ms = a + perRun·N·crecimiento·épocas` y, con hipótesis,
 * `+ (hypLin·N + hypQuad·N²)·(1 + hypPerEpoch·(épocas − 1))`. Calibrada con `labExecute` real (docs/benchmarks.md): en el rango
 * medido (1 000–10 000 filas, 1–4 épocas) el error es de ≈ +10 % a +40 % por exceso (conservadora) salvo en 1 000 filas con
 * 4 épocas, donde subestima. Un valor por encima de `LAB_REJECT_MS` se RECHAZA en `resolveLabParams`.
 */
export function estimateLabCost(p: Pick<LabParams, 'sourceRows' | 'epochs' | 'duplicatePct' | 'dimDuplicatePct'>, withHypothesis = false): LabCostEstimate {
  const n = Math.max(0, p.sourceRows);
  const epochs = Math.max(1, p.epochs);
  const reruns = epochs + (withHypothesis ? 2 : 0);
  const growth = 1 + Math.max(0, p.duplicatePct) / 100 + Math.max(0, p.dimDuplicatePct) / 100;
  const nodes = Math.round(n * growth * LAB_OPS_FOR_NODES);
  const edges = Math.round(5.3 * n * growth);
  const run = COEF.perRun * n * growth * epochs;
  const hyp = withHypothesis ? (COEF.hypLin * n + COEF.hypQuad * n * n) * (1 + COEF.hypPerEpoch * (epochs - 1)) : 0;
  const ms = Math.round(COEF.a + run + hyp);  return { ms, nodes, edges, reruns, provisional: true };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Resolución: solicitado → aceptado → efectivo                                                                        */
/* ------------------------------------------------------------------------------------------------------------------ */

export interface LabResolution {
  readonly status: 'ok' | 'normalized' | 'rejected';
  readonly requested: Readonly<Record<string, string | number | boolean | null>>;
  readonly accepted: LabParams | null;
  readonly effective: LabParams | null;
  /** Hipótesis normalizada (ocurrencias explícitas); `null` si no se pidió. */
  readonly hypothesis: LabHypothesis | null;
  readonly adjustments: readonly LabAdjustment[];
  readonly reasons: readonly string[];
  readonly cost: { readonly accepted: LabCostEstimate; readonly effective: LabCostEstimate; readonly warn: boolean } | null;
}

const hasOwn = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const show = (v: unknown): string => {
  if (v === null || v === undefined) return String(v);
  if (typeof v === 'string') return JSON.stringify(v.slice(0, 40));
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return `[lista de ${v.length}]`;
  return `[${typeof v}]`;
};
const requestedValue = (v: unknown): string | number | boolean | null => (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' || v === null ? (typeof v === 'string' ? v.slice(0, 40) : v) : show(v));

const REJECTED = (reasons: string[]): LabResolution => deepFreeze<LabResolution>({ status: 'rejected', requested: {}, accepted: null, effective: null, hypothesis: null, adjustments: [], reasons, cost: null });

/** Solicitado → aceptado → efectivo. Nunca lanza; los parámetros hostiles producen un resultado controlado con motivo. */
export function resolveLabParams(input: unknown): LabResolution {
  try {
    return resolveUnsafe(input);
  } catch {
    return REJECTED(['rechazado: los parámetros no se pudieron leer de forma segura (propiedad que lanza o estructura no admisible)']);
  }
}

const KNOWN: ReadonlySet<string> = new Set([...LAB_NUM_SPECS.map((s) => s.key as string), 'dimConflicting', 'dedupePolicy', 'evidenceLoss', 'inference', 'role', 'hypothesis']);

function resolveUnsafe(input: unknown): LabResolution {
  const adjustments: LabAdjustment[] = [];
  const reasons: string[] = [];
  const requested: Record<string, string | number | boolean | null> = {};
  const raw: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  if (input !== undefined && input !== null && !isObj(input)) return REJECTED(['rechazado: los parámetros deben ser un objeto']);
  if (isObj(input)) for (const k of Object.keys(input)) raw[k] = input[k]; // una sola lectura por propiedad
  const acc: Record<string, unknown> = { ...LAB_DEFAULTS };
  const adj = (param: string, stage: LabAdjustment['stage'], req: unknown, value: LabAdjustment['value'], reason: string): void => void adjustments.push({ param, stage, requested: show(req), value, reason });

  for (const k of Object.keys(raw)) if (!KNOWN.has(k)) adj(k.slice(0, 40), 'accepted', raw[k], null, 'parámetro desconocido: se ignora');

  for (const { key, min, max, unit } of LAB_NUM_SPECS) {
    if (!hasOwn(raw, key) || raw[key] === undefined) continue;
    const v = raw[key];
    requested[key] = requestedValue(v);
    const def = LAB_DEFAULTS[key] as number;
    if (typeof v !== 'number' || Number.isNaN(v)) {
      adj(key, 'accepted', v, def, 'valor no numérico: se usa el valor por defecto');
    } else if (!Number.isFinite(v)) {
      const c = v > 0 ? max : min;
      acc[key] = c;
      adj(key, 'accepted', v, c, 'valor infinito: se ajusta al límite');
    } else {
      let c = Math.round(v);
      let why = '';
      if (c !== v) why = 'no es entero: se redondea';
      if (c < min) {
        c = min;
        why = `inferior al mínimo ${min}${unit ? ` ${unit}` : ''}`;
      } else if (c > max) {
        c = max;
        why = `superior al máximo ${max}${unit ? ` ${unit}` : ''}`;
      }
      if (Object.is(c, -0)) c = 0;
      acc[key] = c;
      if (why) adj(key, 'accepted', v, c, why);
    }
  }
  const enums: readonly (readonly [keyof LabParams, readonly string[]])[] = [['dedupePolicy', DEDUPE_POLICIES], ['role', ROLES]];
  for (const [key, options] of enums) {
    if (!hasOwn(raw, key) || raw[key] === undefined) continue;
    const v = raw[key];
    requested[key] = requestedValue(v);
    if (typeof v !== 'string' || !options.includes(v)) adj(key, 'accepted', v, LAB_DEFAULTS[key] as string, `valor no admitido (admitidos: ${options.join(', ')}): se usa el valor por defecto`);
    else acc[key] = v;
  }
  for (const key of ['dimConflicting', 'inference'] as const) {
    if (!hasOwn(raw, key) || raw[key] === undefined) continue;
    const v = raw[key];
    requested[key] = requestedValue(v);
    if (typeof v !== 'boolean') adj(key, 'accepted', v, LAB_DEFAULTS[key], 'valor no booleano: se usa el valor por defecto');
    else acc[key] = v;
  }
  if (hasOwn(raw, 'evidenceLoss') && raw['evidenceLoss'] !== undefined) {
    const v = raw['evidenceLoss'];
    requested['evidenceLoss'] = show(v);
    if (!Array.isArray(v)) adj('evidenceLoss', 'accepted', v, null, 'se esperaba una lista de operaciones: se ignora');
    else {
      const ops = [...new Set((v as unknown[]).slice(0, 50).filter((x): x is LabLossOp => typeof x === 'string' && (LAB_LOSS_OPS as readonly string[]).includes(x)))].sort();
      acc['evidenceLoss'] = ops;
      if (ops.length !== v.length) adj('evidenceLoss', 'accepted', v, ops.join(',') || null, `se descartan operaciones no válidas o repetidas (válidas: ${LAB_LOSS_OPS.join(', ')})`);
    }
  }
  let hypothesis: LabHypothesis | null = null;
  if (hasOwn(raw, 'hypothesis') && raw['hypothesis'] !== undefined && raw['hypothesis'] !== null) {
    requested['hypothesis'] = show(raw['hypothesis']);
    const h = parseHypothesis(raw['hypothesis']);
    if (!h.ok) reasons.push(`rechazado: hipótesis no válida (${h.reason})`);
    else hypothesis = h.value;
  }
  const accepted = acc as unknown as LabParams;

  // Estado efectivo: coherencia entre parámetros.
  const eff: Record<string, unknown> = { ...accepted };
  const eadj = (param: string, req: unknown, value: LabAdjustment['value'], reason: string): void => adj(param, 'effective', req, value, reason);
  if (accepted.customers > accepted.sourceRows) {
    eadj('customers', accepted.customers, accepted.sourceRows, 'no puede haber más clientes que filas de origen');
    eff['customers'] = accepted.sourceRows;
  }
  if (accepted.cities > (eff['customers'] as number)) {
    eadj('cities', accepted.cities, eff['customers'] as number, 'no puede haber más ciudades que clientes');
    eff['cities'] = eff['customers'];
  }
  if (accepted.conflictingPct > accepted.duplicatePct) {
    eadj('conflictingPct', accepted.conflictingPct, accepted.duplicatePct, 'los duplicados contradictorios son un subconjunto de los duplicados');
    eff['conflictingPct'] = accepted.duplicatePct;
  }
  let excluded = accepted.rejectPct + accepted.duplicatePct + accepted.orphanPct;
  if (excluded > LAB_EXCLUDED_MAX_PCT) {
    // Se recorta primero lo que menos altera el escenario: duplicadas, luego huérfanas, luego rechazadas.
    for (const k of ['duplicatePct', 'orphanPct', 'rejectPct'] as const) {
      const over = excluded - LAB_EXCLUDED_MAX_PCT;
      if (over <= 0) break;
      const cut = Math.min(over, eff[k] as number);
      eadj(k, eff[k], (eff[k] as number) - cut, `rechazadas + duplicadas + huérfanas superan ${LAB_EXCLUDED_MAX_PCT} %: se recorta`);
      eff[k] = (eff[k] as number) - cut;
      excluded -= cut;
    }
    if ((eff['conflictingPct'] as number) > (eff['duplicatePct'] as number)) eff['conflictingPct'] = eff['duplicatePct'];
  }
  const effective = eff as unknown as LabParams;

  const aCost = estimateLabCost(accepted, hypothesis !== null);
  const eCost = estimateLabCost(effective, hypothesis !== null);
  if (eCost.ms > LAB_REJECT_MS) reasons.push(`rechazado: el costo estimado (${eCost.ms} ms de CPU) supera el límite de ${LAB_REJECT_MS} ms; reduzca filas o versiones`);
  const rejected = reasons.length > 0;
  const status: LabResolution['status'] = rejected ? 'rejected' : adjustments.length > 0 ? 'normalized' : 'ok';
  return deepFreeze<LabResolution>({
    status,
    requested,
    accepted: rejected ? null : accepted,
    effective: rejected ? null : effective,
    hypothesis: rejected ? null : hypothesis,
    adjustments,
    reasons,
    cost: rejected ? null : { accepted: aCost, effective: eCost, warn: eCost.ms > LAB_WARN_MS },
  });
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Hipótesis: validación estructural (los selectores se validan contra los datos generados)                            */
/* ------------------------------------------------------------------------------------------------------------------ */

type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: string };
const fail = <T>(reason: string): Parsed<T> => ({ ok: false, reason });

function parseRow(v: unknown): Parsed<RowSel> {
  if (!isObj(v) || typeof v['key'] !== 'string') return fail('selector de fila sin clave');
  const n = normalizeRowSel({ key: v['key'].slice(0, 80), ...(typeof v['occurrence'] === 'number' ? { occurrence: v['occurrence'] } : {}) });
  if (n === null || v['key'].length > MAX_LAB_STRING) return fail('selector de fila no válido');
  return { ok: true, value: { key: n.key, occurrence: n.occurrence } };
}
function parseScalar(v: unknown): Parsed<Scalar> {
  if (v === null) return { ok: true, value: null };
  if (typeof v === 'number') return Number.isSafeInteger(v) && !Object.is(v, -0) && Math.abs(v) <= MAX_ABS ? { ok: true, value: v } : fail('valor numérico no es un entero seguro dentro del límite');
  if (typeof v === 'string') return v.length <= MAX_LAB_STRING ? { ok: true, value: v } : fail('valor de texto demasiado largo');
  return fail('valor no admitido');
}
const parseSource = (v: unknown): Parsed<SourceId> => (typeof v === 'string' && (SOURCE_IDS as readonly string[]).includes(v) ? { ok: true, value: v as SourceId } : fail('fuente desconocida'));
const parseColumn = (v: unknown): Parsed<string> => (isValidColumnName(v) ? { ok: true, value: v } : fail('nombre de columna no válido'));

function parseChange(v: unknown): Parsed<Change> {
  if (!isObj(v) || typeof v['kind'] !== 'string' || !(CHANGE_KINDS as readonly string[]).includes(v['kind'])) return fail('tipo de cambio desconocido');
  const kind = v['kind'] as Change['kind'];
  if (kind === 'set-rule') {
    const r = v['rule'];
    if (!isObj(r) || r['id'] !== 'importe-positivo' || typeof r['inclusive'] !== 'boolean') return fail('regla no válida');
    const version = r['version'];
    const min = r['min'];
    if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1 || version > 1000) return fail('versión de regla no válida');
    if (typeof min !== 'number' || !Number.isSafeInteger(min) || Object.is(min, -0) || Math.abs(min) > MAX_ABS) return fail('umbral de regla no válido');
    const col = parseColumn(r['column']);
    if (!col.ok) return col;
    const rule: RuleSpec = { id: 'importe-positivo', version, column: col.value, min, inclusive: r['inclusive'] };
    return { ok: true, value: { kind, rule } };
  }
  const source = parseSource(v['source']);
  if (!source.ok) return source;
  if (kind === 'drop-source') return { ok: true, value: { kind, source: source.value } };
  if (kind === 'rename-column') {
    const from = parseColumn(v['from']);
    const to = parseColumn(v['to']);
    if (!from.ok) return from;
    if (!to.ok) return to;
    return { ok: true, value: { kind, source: source.value, from: from.value, to: to.value } };
  }
  const row = parseRow(v['row']);
  if (!row.ok) return row;
  if (kind === 'delete-row') return { ok: true, value: { kind, source: source.value, row: row.value } };
  if (kind === 'duplicate-row') {
    const o = v['override'];
    if (o === undefined) return { ok: true, value: { kind, source: source.value, row: row.value } };
    if (!isObj(o) || Object.keys(o).length > 8) return fail('sobrescritura no válida');
    const override: Record<string, Scalar> = {};
    for (const k of Object.keys(o)) {
      const col = parseColumn(k);
      const val = parseScalar(o[k]);
      if (!col.ok) return col;
      if (!val.ok) return val;
      override[k] = val.value;
    }
    return { ok: true, value: { kind, source: source.value, row: row.value, override } };
  }
  const column = parseColumn(v['column']);
  const value = parseScalar(v['value']);
  if (!column.ok) return column;
  if (!value.ok) return value;
  return { ok: true, value: { kind: 'set-cell', source: source.value, row: row.value, column: column.value, value: value.value } };
}

function parseHypothesis(v: unknown): Parsed<LabHypothesis> {
  if (!isObj(v)) return fail('debe ser un objeto');
  const change = parseChange(v['change']);
  if (!change.ok) return fail(`cambio: ${change.reason}`);
  const c = v['cell'];
  if (!isObj(c) || typeof c['dataset'] !== 'string' || !(LAB_DATASETS as readonly string[]).includes(c['dataset'])) return fail('celda: dataset no admitido');
  if (typeof c['rowKey'] !== 'string' || c['rowKey'].length < 1 || c['rowKey'].length > MAX_LAB_STRING || c['rowKey'].includes('|')) return fail('celda: clave de fila no válida');
  if (!isValidColumnName(c['column'])) return fail('celda: columna no válida');
  if (typeof v['predict'] !== 'string' || !(LAB_PREDICTIONS as readonly string[]).includes(v['predict'])) return fail('predicción no admitida');
  return { ok: true, value: { change: change.value, cell: { dataset: c['dataset'] as LabCell['dataset'], rowKey: c['rowKey'], column: c['column'] }, predict: v['predict'] as LabPrediction } };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Generación de datos escalados (determinista por semilla)                                                           */
/* ------------------------------------------------------------------------------------------------------------------ */

const CITY_NAMES: readonly string[] = ['Bogotá', 'Medellín', 'Cali', 'Barranquilla', 'Cartagena', 'Bucaramanga', 'Pereira', 'Manizales', 'Cúcuta', 'Ibagué', 'Santa Marta', 'Pasto'];
const SALES_SCHEMA = ['txn', 'cliente', 'importe_cop', 'fecha'] as const;
const CRM_SCHEMA = ['cliente', 'nombre', 'ciudad', 'segmento', 'documento'] as const;
const pad = (n: number, w: number): string => String(n).padStart(w, '0');
const must = (r: { ok: boolean; value?: number }): number => {
  if (!r.ok || r.value === undefined) throw new RangeError('aritmética del generador fuera del entero seguro');
  return r.value;
};

export interface LabGenerated {
  readonly config: PipelineConfig;
  /** Lo que el generador sembró, para contrastar con los conteos del oráculo y del motor. */
  readonly seeded: { readonly rows: number; readonly rejected: number; readonly duplicates: number; readonly conflicting: number; readonly orphans: number; readonly dimensionDuplicates: number };
}

/** Filas y configuración del laboratorio. Usa `createRng` y `deriveSeed` con un flujo por componente; sin reloj ni azar global. */
export function generateLabConfig(p: LabParams): LabGenerated {
  const n = p.sourceRows;
  const dCount = Math.floor((n * p.duplicatePct) / 100);
  const rCount = Math.floor((n * p.rejectPct) / 100);
  const oCount = Math.floor((n * p.orphanPct) / 100);
  const cCount = Math.min(dCount, Math.floor((n * p.conflictingPct) / 100));
  const base = n - dCount;
  const rowsRng = createRng(deriveSeed(p.seed, 1));
  const dupRng = createRng(deriveSeed(p.seed, 2));
  const dimRng = createRng(deriveSeed(p.seed, 3));

  const customers: CustomerRow[] = [];
  const cityNames = CITY_NAMES.slice(0, p.cities);
  for (let i = 1; i <= p.customers; i++) {
    customers.push({ cliente: `C${pad(i, 3)}`, nombre: `Cliente ${pad(i, 3)}`, ciudad: cityNames[(i - 1) % p.cities], segmento: i % 2 === 0 ? 'pyme' : 'empresa', documento: `9001${pad(i, 5)}` });
  }
  const ddCount = Math.floor((p.customers * p.dimDuplicatePct) / 100);
  const dimDup = dimRng.shuffle(Array.from({ length: p.customers }, (_, i) => i)).slice(0, ddCount);
  for (const i of dimDup) {
    const orig = customers[i];
    const alt = CITY_NAMES[(CITY_NAMES.indexOf(orig.ciudad) + 1) % Math.max(2, p.cities)];
    customers.push(p.dimConflicting ? { ...orig, ciudad: alt } : { ...orig });
  }

  const order = rowsRng.shuffle(Array.from({ length: base }, (_, i) => i));
  const role = new Array<'valid' | 'reject' | 'orphan'>(base).fill('valid');
  for (let k = 0; k < rCount; k++) role[order[k]] = 'reject';
  for (let k = rCount; k < rCount + oCount; k++) role[order[k]] = 'orphan';
  const sales: SalesRow[] = [];
  const validIdx: number[] = [];
  for (let i = 0; i < base; i++) {
    const units = rowsRng.int(1, 200);
    const amount = role[i] === 'reject' ? -must(checkedMul(rowsRng.int(1, 50), 1000)) : must(checkedMul(units, 1000));
    const cliente = role[i] === 'orphan' ? 'C999' : `C${pad(rowsRng.int(1, p.customers), 3)}`;
    sales.push({ txn: `L${pad(i + 1, 6)}`, cliente, importe_cop: amount, fecha: `2026-11-${pad(rowsRng.int(1, 28), 2)}` });
    if (role[i] === 'valid') validIdx.push(i);
  }
  for (let k = 0; k < dCount; k++) {
    const orig = sales[dupRng.pick(validIdx)];
    sales.push(k < cCount ? { ...orig, importe_cop: must(checkedAdd(orig.importe_cop, 1000)) } : { ...orig });
  }

  // Épocas posteriores: cambian el importe de una fila válida que NO está duplicada (no crean contradicciones nuevas).
  const duplicated = new Set(sales.slice(base).map((r) => r.txn));
  const free = validIdx.filter((i) => !duplicated.has(sales[i].txn));
  const epochs = [];
  for (let e = 2; e <= p.epochs; e++) {
    const target = free.length === 0 ? null : sales[free[(e - 2) % free.length]];
    const changes: Change[] = target ? [{ kind: 'set-cell', source: 'ventas', row: { key: target.txn, occurrence: 1 }, column: 'importe_cop', value: must(checkedAdd(target.importe_cop, 1000 * e)) }] : [];
    epochs.push({ label: `versión ${e} de Ventas`, at: e * 1000, changes, reprocess: true });
  }

  const config: PipelineConfig = {
    schemaVersion: 1,
    seed: p.seed,
    sources: {
      ventas: { version: 1, loadedAt: 0, schema: [...SALES_SCHEMA], rows: sales.map((r) => ({ ...r })) },
      clientes: { version: 1, loadedAt: 0, schema: [...CRM_SCHEMA], rows: customers.map((r) => ({ ...r })) },
    },
    rule: { id: 'importe-positivo', version: 1, column: 'importe_cop', min: 0, inclusive: false },
    epochs,
    options: { dedupePolicy: p.dedupePolicy, dimensionDedupe: false, catalog: { extra: [], remove: [] }, evidenceLoss: [], emissionGaps: [], restrictedToGold: false, inference: p.inference },
  };
  return { config, seeded: { rows: sales.length, rejected: rCount, duplicates: dCount, conflicting: cCount, orphans: oCount, dimensionDuplicates: ddCount } };
}

/** Deriva del catálogo y pérdida de evidencia, que necesitan los procesos reales de una ejecución sonda. */
const STALE_CANDIDATES: readonly CatalogEdgeSpec[] = [
  { from: 'tbl:ventas.transacciones', to: 'tbl:silver.ventas', level: 'table', kind: 'value', role: 'copy' },
  { from: 'tbl:crm.clientes', to: 'tbl:gold.ventas_ciudad', level: 'table', kind: 'value', role: 'copy' },
  { from: 'tbl:raw.transacciones', to: 'tbl:silver.ventas', level: 'table', kind: 'value', role: 'copy' },
  { from: 'tbl:raw.clientes', to: 'tbl:ind.total_ventas', level: 'table', kind: 'value', role: 'copy' },
  { from: 'tbl:ventas.transacciones', to: 'tbl:gold.ventas_ciudad', level: 'table', kind: 'value', role: 'copy' },
];

function applyDrift(config: PipelineConfig, probe: PipelineRun, p: LabParams): { config: PipelineConfig; notes: string[] } {
  const notes: string[] = [];
  const rng = createRng(deriveSeed(p.seed, 5));
  const existing = probe.catalog.edges.filter((e) => e.level === 'table' && e.kind === 'value');
  const removeFrom = rng.shuffle(existing).slice(0, p.catalogMissing);
  if (removeFrom.length < p.catalogMissing) notes.push(`el catálogo solo tiene ${existing.length} aristas de tabla retirables: se retiran ${removeFrom.length}`);
  const remove: CatalogEdgeSpec[] = removeFrom.map((e) => ({ from: e.from, to: e.to, level: 'table', kind: 'value', role: e.role }));
  const have = new Set(existing.map((e) => `${e.from}|${e.to}`));
  const extra = rng.shuffle(STALE_CANDIDATES.filter((s) => !have.has(`${s.from}|${s.to}`))).slice(0, p.catalogStale);
  if (extra.length < p.catalogStale) notes.push(`solo hay ${extra.length} dependencias viejas disponibles para declarar`);
  const losses: { processId: string; epoch: number }[] = [];
  for (const r of probe.runs) if (r.ops.some((o) => (p.evidenceLoss as readonly string[]).includes(o.op))) losses.push({ processId: r.processId, epoch: r.epoch });
  if (p.evidenceLoss.length > 0 && losses.length === 0) notes.push('ninguna ejecución coincide con las operaciones elegidas: no se pierde evidencia');
  const gaps: readonly EmissionGap[] = [];
  return {
    config: { ...config, options: { ...config.options, catalog: { extra: [...extra], remove }, evidenceLoss: losses, emissionGaps: gaps } },
    notes,
  };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Ejecución                                                                                                          */
/* ------------------------------------------------------------------------------------------------------------------ */

export interface LabDeps {
  readonly runPipeline: RunPipelineFn;
  readonly queryLineage: QueryLineageFn;
}

export const LAB_STAGES = ['generation', 'engine', 'oracle', 'hypothesis'] as const;
export type LabStage = (typeof LAB_STAGES)[number];

export interface LabOracleView {
  readonly status: OracleSummary['status'];
  readonly total: number | null;
  readonly cities: readonly { readonly city: string; readonly total: number; readonly count: number }[];
  readonly counts: Extract<OracleSummary, { status: 'ok' }>['counts'] | null;
}

export interface LabHypothesisOutcome {
  readonly hypothesis: LabHypothesis;
  readonly oracle: { readonly actual: LabActual | null; readonly before: CellState; readonly after: CellState; readonly diff: OracleDiff | null; readonly reason: string | null };
  readonly engine: { readonly actual: LabActual | null; readonly before: CellState; readonly after: CellState; readonly reason: string | null };
  /** ¿Acertó la predicción del estudiante frente al oráculo? */
  readonly prediction: 'correct' | 'incorrect' | 'not-evaluable';
  /** Motor frente a oráculo en todas las celdas (patrón `compareWithOracle`). */
  readonly verdict: Verdict;
  /** Consulta de impacto del grafo (potencial y efectivo), si la consulta está disponible. */
  readonly impact: ImpactResult | null;
  readonly impactReason: string | null;
  readonly reruns: number;
}

export type LabExecution =
  | {
      readonly status: 'ok';
      readonly resolution: LabResolution;
      readonly effective: LabParams;
      readonly seeded: LabGenerated['seeded'];
      readonly run: PipelineRun;
      readonly oracle: LabOracleView;
      readonly verdicts: readonly { readonly epoch: number; readonly verdict: Verdict }[];
      readonly metrics: readonly MetricValue[];
      readonly hypothesis: LabHypothesisOutcome | null;
      readonly notes: readonly string[];
      readonly estimatedMs: number;
      /** Milisegundos por etapa solo con `clock` inyectado (el dominio no lee relojes). */
      readonly stageMs: Readonly<Record<LabStage, number>> | null;
    }
  | { readonly status: 'rejected'; readonly resolution: LabResolution; readonly reasons: readonly string[] }
  | { readonly status: 'error'; readonly resolution: LabResolution; readonly reason: string };

const REJECT_RERUN = { status: 'rejected', reasons: ['se alcanzó el tope de reejecuciones del laboratorio'] } as const;

function actualOf(before: CellState, after: CellState): LabActual | null {
  if (before.kind === 'unavailable' || after.kind === 'unavailable') return null;
  if (before.kind === 'value' && after.kind === 'value') return before.value === after.value ? 'unchanged' : 'changes';
  if (before.kind === 'value') return 'disappears';
  return after.kind === 'value' ? 'changes' : 'unchanged';
}

const failedInEpoch = (run: PipelineRun, epoch: number): boolean => run.runs.some((r) => r.epoch === epoch && (r.status === 'failed' || r.ops.some((o) => o.status === 'failed')));

/** Estado de las celdas de las dos ejecuciones como categorías de diff (changed / removed / added). */
function engineDiff(before: PipelineRun, after: PipelineRun, keys: readonly string[]): { changed: string[]; removed: string[]; added: string[] } {
  const out = { changed: [] as string[], removed: [] as string[], added: [] as string[] };
  for (const k of keys) {
    const [dataset, rowKey, column] = k.split('|');
    const ref = { dataset, rowKey, column } as CellRef;
    const a = readCell(before, ref);
    const b = readCell(after, ref);
    if (a.kind === 'value' && b.kind === 'value') {
      if (a.value !== b.value) out.changed.push(k);
    } else if (a.kind === 'value' && b.kind === 'absent') out.removed.push(k);
    else if (a.kind === 'absent' && b.kind === 'value') out.added.push(k);
  }
  return out;
}

/**
 * Ejecuta el experimento con los parámetros SOLICITADOS (se resuelven primero). Nunca lanza. `clock` (opcional) permite medir
 * el costo por etapa sin que el dominio lea relojes. El resultado es una función pura de `(input, deps)`.
 */
export function labExecute(input: unknown, deps: LabDeps, opts: { clock?: () => number } = {}): LabExecution {
  const resolution = resolveLabParams(input);
  if (resolution.status === 'rejected' || resolution.effective === null) return { status: 'rejected', resolution, reasons: resolution.reasons };
  try {
    return execute(resolution, resolution.effective, resolution.hypothesis, deps, opts.clock ?? null);
  } catch (e) {
    return { status: 'error', resolution, reason: `fallo controlado durante el experimento: ${e instanceof Error ? e.message.slice(0, 160) : 'causa no identificada'}` };
  }
}

function execute(resolution: LabResolution, p: LabParams, hypothesis: LabHypothesis | null, deps: LabDeps, clock: (() => number) | null): LabExecution {
  const stageMs: Record<LabStage, number> = { generation: 0, engine: 0, oracle: 0, hypothesis: 0 };
  const timed = <T,>(stage: LabStage, f: () => T): T => {
    if (!clock) return f();
    const t0 = clock();
    const r = f();
    stageMs[stage] += clock() - t0;
    return r;
  };
  const notes: string[] = [];

  const gen = timed('generation', () => generateLabConfig(p));
  let config = gen.config;
  const needsProbe = p.evidenceLoss.length > 0 || p.catalogMissing > 0 || p.catalogStale > 0;
  if (needsProbe) {
    const probe = timed('engine', () => deps.runPipeline(config));
    if (probe.status !== 'ok') return { status: 'rejected', resolution, reasons: [`el motor rechazó la configuración generada (${probe.reasons.length} motivo(s))`] };
    const drifted = applyDrift(config, probe.run, p);
    config = drifted.config;
    notes.push(...drifted.notes);
  }
  const result = timed('engine', () => deps.runPipeline(config));
  if (result.status !== 'ok') return { status: 'rejected', resolution, reasons: [`el motor rechazó la configuración generada (${result.reasons.length} motivo(s))`] };
  const run = result.run;

  const verdicts = timed('oracle', () => Array.from({ length: p.epochs }, (_, e) => ({ epoch: e, verdict: compareWithOracle(run, e) })));
  const last = oracleStateAt(config, p.epochs - 1);
  const summary: OracleSummary = last ? oracleSummary(last.sources, last.rule, config.options) : { status: 'not-evaluable', reason: 'época inexistente' };
  const oracleView: LabOracleView =
    summary.status === 'ok'
      ? { status: 'ok', total: summary.total, cities: summary.cities.map((c) => ({ city: c.city, total: c.total, count: c.count })), counts: summary.counts }
      : { status: summary.status, total: null, cities: [], counts: null };

  let outcome: LabHypothesisOutcome | null = null;
  if (hypothesis !== null && last !== null) {
    const h = hypothesis;
    const applied = oracleApplyChecked(last.sources, h.change);
    if (!applied.ok) return { status: 'rejected', resolution, reasons: [`rechazado: la hipótesis no se puede aplicar a los datos generados (${applied.reason})`] };
    outcome = timed('hypothesis', () => evaluateHypothesis(h, config, last, run, p, deps));
  }

  return {
    status: 'ok',
    resolution,
    effective: p,
    seeded: gen.seeded,
    run,
    oracle: oracleView,
    verdicts,
    metrics: computeMetrics(run),
    hypothesis: outcome,
    notes,
    estimatedMs: resolution.cost?.effective.ms ?? 0,
    stageMs: clock ? stageMs : null,
  };
}

function evaluateHypothesis(h: LabHypothesis, config: PipelineConfig, last: { sources: PipelineConfig['sources']; rule: RuleSpec }, run: PipelineRun, p: LabParams, deps: LabDeps): LabHypothesisOutcome {
  let reruns = 0;
  const counted: RunPipelineFn = (cfg, hooks) => {
    if (reruns >= MAX_EFFECTIVE_RERUNS) return REJECT_RERUN;
    reruns++;
    return deps.runPipeline(cfg, hooks);
  };
  const cellRef: CellRef = { dataset: h.cell.dataset, rowKey: h.cell.rowKey, column: h.cell.column };

  // Oráculo: reejecución completa con el cambio.
  const before = oracleSummary(last.sources, last.rule, config.options);
  const impact = oracleEffectiveImpact(last.sources, last.rule, config.options, h.change);
  const oracleBefore = oracleCell(before, cellRef);
  let oracleAfter: CellState;
  let oracleActual: LabActual | null;
  let diff: OracleDiff | null = null;
  let oracleReason: string | null = null;
  if (impact.status === 'ok') {
    const ap = oracleApplyChecked(last.sources, h.change);
    const rule = h.change.kind === 'set-rule' ? h.change.rule : last.rule;
    oracleAfter = ap.ok ? oracleCell(oracleSummary(ap.sources, rule, config.options), cellRef) : { kind: 'unavailable', reason: 'el cambio no se aplica' };
    oracleActual = actualOf(oracleBefore, oracleAfter);
    diff = impact.diff;
  } else if (impact.status === 'failed') {
    oracleAfter = oracleBefore;
    oracleActual = 'blocked';
    oracleReason = `la reejecución falla en ${impact.failedAt}: las salidas conservan su versión anterior (desactualizadas)`;
  } else {
    oracleAfter = { kind: 'unavailable', reason: impact.reason };
    oracleActual = null;
    oracleReason = impact.reason;
  }

  // Motor: reejecución completa con el cambio como época nueva.
  const lastEpochNo = config.epochs.length + 1;
  const withChange: PipelineConfig = { ...config, epochs: [...config.epochs, { label: 'hipótesis', at: (config.epochs.length === 0 ? 0 : config.epochs[config.epochs.length - 1].at) + 1000, changes: [h.change], reprocess: true }] };
  const rerun = counted(withChange);
  const engineBefore = readCell(run, cellRef);
  let engineAfter: CellState = { kind: 'unavailable', reason: 'la reejecución no se pudo completar' };
  let engineActual: LabActual | null = null;
  let engineReason: string | null = null;
  let verdict: Verdict;
  if (rerun.status !== 'ok') {
    engineReason = 'el motor rechazó la reejecución';
    verdict = { kind: 'not-evaluable', reason: engineReason };
  } else if (failedInEpoch(rerun.run, lastEpochNo)) {
    engineAfter = engineBefore;
    engineActual = 'blocked';
    verdict = oracleActual === 'blocked' ? { kind: 'equivalent' } : { kind: 'divergent', reason: 'el motor falla y el oráculo no', keys: ['fail|engine'] };
  } else {
    engineAfter = readCell(rerun.run, cellRef);
    engineActual = actualOf(engineBefore, engineAfter);
    if (diff === null) {
      verdict = oracleActual === 'blocked' ? { kind: 'divergent', reason: 'el oráculo falla y el motor no', keys: ['fail|oracle'] } : { kind: 'not-evaluable', reason: oracleReason ?? 'el oráculo no pudo evaluar el cambio' };
    } else {
      const keys = [...new Set([...Object.keys(oracleCells(before)), ...diff.added])].sort();
      const eng = engineDiff(run, rerun.run, keys);
      const bad: string[] = [];
      for (const kind of ['changed', 'removed', 'added'] as const) {
        const a = new Set(eng[kind]);
        const b = new Set(diff[kind]);
        for (const k of keys) if (a.has(k) !== b.has(k)) bad.push(k);
      }
      verdict = bad.length === 0 ? { kind: 'equivalent' } : { kind: 'divergent', reason: `${new Set(bad).size} celda(s) difieren entre el motor y el oráculo`, keys: [...new Set(bad)].sort() };
    }
  }

  // Impacto del grafo (potencial y efectivo), con la reejecución inyectada y contada.
  let impactResult: ImpactResult | null = null;
  let impactReason: string | null = null;
  try {
    const q = deps.queryLineage(run, { kind: 'impact', change: h.change, mode: 'effective' }, { role: p.role, rerun: counted });
    if (q.status === 'ok') impactResult = q.data;
    else impactReason = q.reason;
  } catch {
    impactReason = 'la consulta de impacto falló de forma controlada';
  }

  const prediction: LabHypothesisOutcome['prediction'] = oracleActual === null ? 'not-evaluable' : oracleActual === h.predict ? 'correct' : 'incorrect';
  return {
    hypothesis: h,
    oracle: { actual: oracleActual, before: oracleBefore, after: oracleAfter, diff, reason: oracleReason },
    engine: { actual: engineActual, before: engineBefore, after: engineAfter, reason: engineReason },
    prediction,
    verdict,
    impact: impactResult,
    impactReason,
    reruns,
  };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Caché por selección normalizada                                                                                    */
/* ------------------------------------------------------------------------------------------------------------------ */

/**
 * Clave de caché: la selección EFECTIVA y la hipótesis normalizada, serializadas canónicamente DESPUÉS de normalizar (R4-08).
 * Dos entradas distintas que se resuelven igual (p. ej. 40 y 40,2 filas) comparten clave. `null` si la entrada se rechaza.
 */
export function labSelectionKey(input: unknown): string | null {
  const r = resolveLabParams(input);
  if (r.status === 'rejected' || r.effective === null) return null;
  return canonicalStringify({ effective: r.effective, hypothesis: r.hypothesis });
}

export interface LabCache {
  get(key: string): LabExecution | undefined;
  set(key: string, value: LabExecution): void;
  clear(): void;
  readonly size: number;
  readonly hits: number;
  readonly misses: number;
}

/** Caché LRU acotada por instancia (sin estado de módulo). */
export function createLabCache(capacity = 16): LabCache {
  const cap = Number.isSafeInteger(capacity) && capacity >= 1 ? capacity : 16;
  const map = new Map<string, LabExecution>();
  let hits = 0;
  let misses = 0;
  return {
    get(key) {
      const v = map.get(key);
      if (v === undefined) {
        misses++;
        return undefined;
      }
      hits++;
      map.delete(key);
      map.set(key, v);
      return v;
    },
    set(key, value) {
      map.delete(key);
      map.set(key, value);
      while (map.size > cap) map.delete(map.keys().next().value as string);
    },
    clear() {
      map.clear();
    },
    get size() {
      return map.size;
    },
    get hits() {
      return hits;
    },
    get misses() {
      return misses;
    },
  };
}

/** `labExecute` con caché por selección normalizada. Un rechazo no se guarda. */
export function labExecuteCached(cache: LabCache, input: unknown, deps: LabDeps, opts: { clock?: () => number } = {}): LabExecution {
  let key: string | null = null;
  try {
    key = labSelectionKey(input);
  } catch {
    key = null;
  }
  if (key === null) return labExecute(input, deps, opts);
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const fresh = labExecute(input, deps, opts);
  if (fresh.status === 'ok') cache.set(key, fresh);
  return fresh;
}

/** Atajo de pruebas y de la interfaz: la clave de una celda del laboratorio. */
export const labCellKey = (c: LabCell): string => cellKey(c.dataset, c.rowKey, c.column);
