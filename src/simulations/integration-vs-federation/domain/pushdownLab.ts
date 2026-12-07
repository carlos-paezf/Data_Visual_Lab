import { DEFAULT_COST, run } from './execute';
import { plan, NO_PUSHDOWN } from './planner';
import type { Aggregate, Catalog, Column, PushdownConfig, Query, Row, RunContext, RunResult, Source } from './types';

/**
 * Laboratorio de delegación (§18). Todas las cifras salen del motor real (`plan` + `run`): aquí no hay números
 * codificados. Genera de forma determinista una tabla de laboratorio y ejecuta la misma consulta con tres planes:
 * sin delegación, con el predicado delegado, y con predicado y proyección delegados.
 */

export const LAB_DISCLAIMER = 'El ejemplo no considera índices, compresión, metadatos ni sobrecarga de protocolo.';

export const LAB_SOURCE = 'lab';
export const LAB_TABLE = 'records';
/** Umbral del filtro `amount >= LAB_THRESHOLD`. Las filas que cumplen tienen importes ≥ umbral; el resto, menores. */
export const LAB_THRESHOLD = 1000;
export const LAB_COLUMNS: readonly Column[] = [
  { name: 'id', type: 'string' }, { name: 'customer', type: 'string' }, { name: 'amount', type: 'number' },
  { name: 'channel', type: 'string' }, { name: 'created_at', type: 'number' },
];
/** Costo base por fila de la fuente de laboratorio (ms); el factor de carga lo multiplica. */
export const LAB_BASE_PER_ROW_MS = 0.02;
export const LAB_CONNECT_MS = 30;

export interface LabParams {
  records: number;
  bytesPerRecord: number;
  /** Porcentaje entero (1–100) de filas que superan el filtro. */
  selectivityPct: number;
  projectedColumns: number;
  seed: number;
  netLatencyMs: number;
  bandwidthMBps: number;
  /** 1 = fuente normal; más alto = ejecutar el filtro (y leer filas) en la fuente cuesta más. */
  sourceLoadFactor: number;
}

export const LAB_DEFAULTS: LabParams = {
  records: 10_000, bytesPerRecord: 500, selectivityPct: 10, projectedColumns: LAB_COLUMNS.length, seed: 42,
  netLatencyMs: DEFAULT_COST.netLatencyMs, bandwidthMBps: 100, sourceLoadFactor: 1,
};

interface Spec { min: number; max: number; label: string }
export const LAB_SPECS: Record<keyof LabParams, Spec> = {
  records: { min: 100, max: 10_000, label: 'Registros' },
  bytesPerRecord: { min: 50, max: 5_000, label: 'Bytes por registro' },
  selectivityPct: { min: 1, max: 100, label: 'Selectividad (%)' },
  projectedColumns: { min: 1, max: LAB_COLUMNS.length, label: 'Columnas proyectadas' },
  seed: { min: 0, max: 2_147_483_647, label: 'Semilla' },
  netLatencyMs: { min: 0, max: 2_000, label: 'Latencia de red (ms)' },
  bandwidthMBps: { min: 1, max: 1_000, label: 'Ancho de banda (MB/s)' },
  sourceLoadFactor: { min: 1, max: 100, label: 'Factor de carga de la fuente' },
};

export type LabRequest = Partial<Record<keyof LabParams, unknown>>;
export interface SanitizedLab { requested: LabRequest; accepted: LabParams; adjustments: string[] }

/**
 * Acota, redondea y rechaza valores inválidos. Un valor ausente toma el defecto sin avisar; un NaN, un infinito o un
 * tipo que no es número toma el defecto y queda registrado en `adjustments`.
 */
export function sanitizeLab(requested: LabRequest): SanitizedLab {
  const accepted = { ...LAB_DEFAULTS };
  const adjustments: string[] = [];
  for (const key of Object.keys(LAB_SPECS) as (keyof LabParams)[]) {
    const spec = LAB_SPECS[key];
    const raw = requested[key];
    if (raw === undefined) continue;
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      adjustments.push(`${spec.label}: «${String(raw)}» no es un número válido; se usa el valor por defecto (${LAB_DEFAULTS[key]}).`);
      continue;
    }
    let v = raw;
    if (!Number.isInteger(v)) {
      v = Math.round(v);
      adjustments.push(`${spec.label}: ${raw} se redondea a ${v} (debe ser entero).`);
    }
    if (v < spec.min) { adjustments.push(`${spec.label}: ${v} es menor que el mínimo; se acota a ${spec.min}.`); v = spec.min; }
    else if (v > spec.max) { adjustments.push(`${spec.label}: ${v} es mayor que el máximo; se acota a ${spec.max}.`); v = spec.max; }
    accepted[key] = v;
  }
  return { requested: { ...requested }, accepted, adjustments };
}

/** PRNG mulberry32: determinista a partir de una semilla entera. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Filas que cumplen el filtro: exactamente round(N × s). */
export const passingRows = (p: Pick<LabParams, 'records' | 'selectivityPct'>): number => Math.round((p.records * p.selectivityPct) / 100);

const CHANNELS = ['web', 'app', 'tienda'] as const;

/** Catálogo con una fuente de laboratorio: filas barajadas con la semilla, capacidades completas, `rowBytes` = bytes por registro. */
export function generateLab(accepted: LabParams): Catalog {
  const n = accepted.records;
  const rng = mulberry32(accepted.seed);
  const k = passingRows(accepted);
  // Fisher–Yates: las primeras k posiciones del barajado son las filas que cumplen.
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const passes = new Array<boolean>(n).fill(false);
  for (let i = 0; i < k; i++) passes[order[i]] = true;
  const rows: Row[] = [];
  for (let i = 0; i < n; i++) {
    const amount = passes[i] ? LAB_THRESHOLD + Math.floor(rng() * 9_000) : 1 + Math.floor(rng() * (LAB_THRESHOLD - 1));
    rows.push({
      id: `R${String(i + 1).padStart(5, '0')}`, customer: `C${String((i % 50) + 1).padStart(2, '0')}`, amount,
      channel: CHANNELS[Math.floor(rng() * CHANNELS.length)], created_at: i + 1,
    });
  }
  const source: Source = {
    id: LAB_SOURCE, name: 'Fuente de laboratorio', kind: 'postgresql', engine: 'Fuente sintética (simulada)',
    tables: [{ name: LAB_TABLE, columns: LAB_COLUMNS, rows, version: 1, updatedAt: 0, key: 'id' }],
    capabilities: { predicate: true, projection: true, aggregation: true, join: true, ops: ['=', '!=', '>', '>=', '<', '<='] },
    latency: { connectMs: LAB_CONNECT_MS, perRowMs: LAB_BASE_PER_ROW_MS * accepted.sourceLoadFactor },
    rowBytes: accepted.bytesPerRecord,
  };
  return { sources: [source], events: [] };
}

/**
 * Consulta del laboratorio: `amount >= umbral`. Las columnas proyectadas se controlan con los agregados: `amount` más
 * un MAX por cada columna adicional, de modo que el planificador necesite exactamente `projectedColumns` columnas.
 */
export function labQuery(accepted: Pick<LabParams, 'projectedColumns'>): Query {
  const extra = LAB_COLUMNS.map((c) => c.name).filter((c) => c !== 'amount').slice(0, Math.max(0, accepted.projectedColumns - 1));
  const aggregates: Aggregate[] = [
    { fn: 'count', column: null, as: 'registros' }, { fn: 'sum', column: 'amount', as: 'monto' },
    ...extra.map((c): Aggregate => ({ fn: 'max', column: c, as: `max_${c}` })),
  ];
  return {
    id: 'laboratorio-delegacion',
    facts: [{ source: LAB_SOURCE, table: LAB_TABLE, map: Object.fromEntries(LAB_COLUMNS.map((c) => [c.name, c.name])) }],
    dimension: null, join: null,
    filter: { column: 'amount', op: '>=', value: LAB_THRESHOLD },
    groupBy: null, aggregates, unmatchedLabel: 'Sin correspondencia', orderBy: null,
  };
}

export type LabVariantId = 'none' | 'predicate' | 'predicate+projection';
export const LAB_VARIANTS: readonly { id: LabVariantId; label: string; pushdown: PushdownConfig }[] = [
  { id: 'none', label: 'Sin delegación', pushdown: NO_PUSHDOWN },
  { id: 'predicate', label: 'Predicado delegado', pushdown: { predicate: true, projection: false, aggregation: false } },
  { id: 'predicate+projection', label: 'Predicado + proyección delegados', pushdown: { predicate: true, projection: true, aggregation: false } },
];

export interface LabVariant {
  id: LabVariantId;
  label: string;
  /** Filas leídas (examinadas) en la fuente. */
  examined: number;
  /** Filas que cruzan la red. */
  transferred: number;
  /** Filas que superan el filtro (entrada de la agregación). */
  finalRows: number;
  /** Columnas por fila transferida. */
  transferredColumns: number;
  bytes: number;
  /** Reducción de bytes frente a «sin delegación», en % (90 = −90 %). */
  reductionPct: number;
  latencyMs: number;
  run: RunResult;
}

export interface LabRun {
  accepted: LabParams;
  variants: readonly LabVariant[];
  expectedFinalRows: number;
  /** Variante con menos bytes y variante con menos latencia: pueden no coincidir. */
  fewestBytes: LabVariantId;
  fastest: LabVariantId;
  insight: string;
  disclaimer: string;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

/** Ejecuta las tres variantes con el motor real y devuelve sus métricas observadas y estimadas. */
export function runLab(accepted: LabParams): LabRun {
  const catalog = generateLab(accepted);
  const q = labQuery(accepted);
  const ctx: RunContext = {
    catalog, queryAt: 0, syncAt: 0,
    cost: { netLatencyMs: accepted.netLatencyMs, bytesPerMs: accepted.bandwidthMBps * 1000, engineRowMs: DEFAULT_COST.engineRowMs },
  };
  const raw = LAB_VARIANTS.map((v) => {
    const r = run(plan(catalog, q, { strategy: 'federation', pushdown: v.pushdown }), ctx);
    const xfer = r.steps.find((s) => s.node.op === 'transfer');
    const filt = r.steps.find((s) => s.node.op === 'filter');
    return { v, r, xfer, filt };
  });
  const baseBytes = raw[0].r.metrics.observed.queryBytes;
  const variants = raw.map(({ v, r, xfer, filt }): LabVariant => ({
    id: v.id, label: v.label,
    examined: r.metrics.observed.rowsRead,
    transferred: r.metrics.observed.rowsTransferred,
    finalRows: filt ? filt.output.rows.length : 0,
    transferredColumns: xfer ? xfer.output.columns.length : 0,
    bytes: r.metrics.observed.queryBytes,
    reductionPct: baseBytes === 0 ? 0 : round1((1 - r.metrics.observed.queryBytes / baseBytes) * 100),
    latencyMs: r.metrics.estimated.latencyMs,
    run: r,
  }));
  const minBy = (f: (v: LabVariant) => number) => variants.reduce((a, b) => (f(b) < f(a) ? b : a)).id;
  const fewestBytes = minBy((v) => v.bytes);
  const fastest = minBy((v) => v.latencyMs);
  const insight = fewestBytes === fastest
    ? 'Con estos parámetros, la variante que menos transfiere también es la más rápida.'
    : 'Menos transferencia no garantiza menos latencia: con esta carga de la fuente, filtrar en origen cuesta más tiempo del que ahorra la red.';
  return { accepted, variants, expectedFinalRows: passingRows(accepted), fewestBytes, fastest, insight, disclaimer: LAB_DISCLAIMER };
}
