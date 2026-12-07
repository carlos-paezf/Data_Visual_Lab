import { DIMENSION_LABEL, dimensionScores, indicators, pct, type DimensionScore } from './metrics';
import type { Dimension, Evaluation } from './types';
import { DIMENSIONS } from './types';

/* ── Índice global ponderado ─────────────────────────────────────────── */

/**
 * Qué hacer con una dimensión sin evidencia suficiente (denominador 0 o cobertura bajo el mínimo). Nunca se excluye
 * en silencio: cada política queda declarada en el resultado.
 * - `block`: el índice no se calcula.
 * - `renormalize`: se calcula con las dimensiones con evidencia y se reparten sus pesos (índice PARCIAL, autorizado).
 * - `zero`: la dimensión cuenta con puntuación 0 (penaliza la falta de evidencia).
 */
export type MissingPolicy = 'block' | 'renormalize' | 'zero';

export interface IndexConfig {
  weights: Readonly<Partial<Record<Dimension, number>>>;
  /** Umbral mínimo por dimensión (0–1). */
  thresholds: Readonly<Partial<Record<Dimension, number>>>;
  /** Cobertura mínima para que una dimensión cuente como evidencia (0–1). */
  minCoverage: number;
  missing: MissingPolicy;
  /** Aplicar las reglas bloqueantes al veredicto. */
  useBlocking: boolean;
  /** Índice mínimo para declarar el dataset apto (0–1). */
  globalThreshold: number;
}

export const INDEX_DEFAULTS: IndexConfig = {
  weights: { completeness: 1, validity: 1, accuracy: 1, uniqueness: 1, consistency: 1, timeliness: 1, integrity: 1 },
  thresholds: {}, minCoverage: 0.6, missing: 'renormalize', useBlocking: true, globalThreshold: 0.85,
};

const clamp01 = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);

/** Sanea una configuración que llega de la interfaz: pesos finitos y no negativos (máx. 100), proporciones en 0–1. */
export function sanitizeIndexConfig(raw: Partial<IndexConfig> | null | undefined): IndexConfig {
  const input: Partial<IndexConfig> = raw && typeof raw === 'object' ? raw : {};
  const weights: Partial<Record<Dimension, number>> = {};
  const thresholds: Partial<Record<Dimension, number>> = {};
  for (const d of DIMENSIONS) {
    // Un peso no finito vuelve al valor por defecto: dejarlo sin peso sacaría la dimensión del índice en silencio.
    const w = input.weights?.[d];
    weights[d] = typeof w === 'number' && Number.isFinite(w) ? Math.min(100, Math.max(0, w)) : INDEX_DEFAULTS.weights[d] ?? 0;
    const t = input.thresholds?.[d];
    if (t !== undefined) thresholds[d] = clamp01(t, 0);
  }
  return {
    weights, thresholds,
    minCoverage: clamp01(input.minCoverage, INDEX_DEFAULTS.minCoverage),
    missing: input.missing === 'block' || input.missing === 'zero' || input.missing === 'renormalize' ? input.missing : INDEX_DEFAULTS.missing,
    useBlocking: typeof input.useBlocking === 'boolean' ? input.useBlocking : INDEX_DEFAULTS.useBlocking,
    globalThreshold: clamp01(input.globalThreshold, INDEX_DEFAULTS.globalThreshold),
  };
}

export interface IndexTerm extends DimensionScore {
  label: string;
  weight: number;
  /** Peso efectivo en la fórmula (tras renormalizar), 0 si no entra. */
  effectiveWeight: number;
  /** Puntuación usada en la fórmula (puede ser 0 por política) o `null` si no entra. */
  used: number | null;
  evidence: 'suficiente' | 'sin evidencia' | 'cobertura insuficiente';
  threshold: number | null;
  meetsThreshold: boolean | null;
}

export type IndexStatus = 'complete' | 'partial-renormalized' | 'partial-zero' | 'not-calculable';

/**
 * Veredicto del índice. `no concluyente`: una regla bloqueante no tiene evidencia suficiente (ERROR, sin
 * denominador o cobertura bajo el mínimo) y no puede descartarse que falle. `apto con reservas`: índice parcial.
 */
export type IndexVerdict = 'apto' | 'apto con reservas' | 'no apto' | 'no concluyente' | 'no calculable';

type Ind = ReturnType<typeof indicators>[number];

/** Por qué una regla no aporta evidencia suficiente, o `null` si la aporta. */
function evidenceGap(x: Ind | undefined, minCoverage: number): string | null {
  if (!x) return 'no está en la evaluación';
  if (x.counts.ERROR > 0) return `${x.counts.ERROR} ${x.counts.ERROR === 1 ? 'celda' : 'celdas'} en ERROR`;
  if (x.denominator === 0) return 'sin registros evaluables';
  if (x.coverage !== null && x.coverage < minCoverage) return `cobertura ${pct(x.coverage)} < ${pct(minCoverage)}`;
  return null;
}

export interface IndexResult {
  status: IndexStatus;
  value: number | null;
  terms: readonly IndexTerm[];
  /** Fracción del peso total que tiene evidencia suficiente. */
  weightWithEvidence: number | null;
  /** Reglas bloqueantes con incumplimientos. */
  blockedBy: readonly { ruleId: string; failures: number }[];
  /** Reglas bloqueantes sin incumplimientos visibles pero sin evidencia suficiente para descartarlos (DQ-01). */
  inconclusive: readonly { ruleId: string; reason: string }[];
  /** Dimensiones con reglas y peso 0: no entran en el índice y se declaran (DQ-13). */
  zeroWeight: readonly Dimension[];
  verdict: IndexVerdict;
  reasons: readonly string[];
  formula: string;
}

/** I = Σ wᵢ·sᵢ / Σ wᵢ sobre las dimensiones con peso > 0, según la política para las que no tienen evidencia. */
export function qualityIndex(evaluation: Evaluation, input: Partial<IndexConfig> = {}, n = evaluation.cells.length): IndexResult {
  const config = sanitizeIndexConfig(input);
  const scores = dimensionScores(evaluation, n).filter((d) => (config.weights[d.dimension] ?? 0) > 0);
  const evidence = (d: DimensionScore): IndexTerm['evidence'] =>
    d.value === null ? 'sin evidencia' : (d.coverage ?? 0) < config.minCoverage ? 'cobertura insuficiente' : 'suficiente';
  const totalWeight = scores.reduce((s, d) => s + (config.weights[d.dimension] ?? 0), 0);
  const withEvidence = scores.filter((d) => evidence(d) === 'suficiente');
  const evidenceWeight = withEvidence.reduce((s, d) => s + (config.weights[d.dimension] ?? 0), 0);
  const missing = scores.filter((d) => evidence(d) !== 'suficiente');

  let status: IndexStatus;
  if (!scores.length || totalWeight === 0) status = 'not-calculable';
  else if (!missing.length) status = 'complete';
  else if (config.missing === 'block' || (config.missing === 'renormalize' && evidenceWeight === 0)) status = 'not-calculable';
  else status = config.missing === 'renormalize' ? 'partial-renormalized' : 'partial-zero';

  const denominator = status === 'partial-renormalized' ? evidenceWeight : totalWeight;
  const terms: IndexTerm[] = scores.map((d) => {
    const weight = config.weights[d.dimension] ?? 0;
    const ev = evidence(d);
    const used = status === 'not-calculable' ? null : ev === 'suficiente' ? d.value : status === 'partial-zero' ? 0 : null;
    const threshold = config.thresholds[d.dimension] ?? null;
    return {
      ...d, label: DIMENSION_LABEL[d.dimension], weight, evidence: ev, used,
      effectiveWeight: used === null || !denominator ? 0 : weight / denominator,
      threshold, meetsThreshold: threshold === null || d.value === null ? null : d.value >= threshold,
    };
  });
  const value = status === 'not-calculable' ? null : terms.reduce((s, t) => s + (t.used ?? 0) * t.effectiveWeight, 0);

  const ind = indicators(evaluation, n);
  const blockingRules = config.useBlocking ? evaluation.rules.filter((r) => r.blocking) : [];
  const blockedBy = blockingRules.map((r) => ({ ruleId: r.id, failures: ind.find((x) => x.ruleId === r.id)?.counts.FAIL ?? 0 })).filter((b) => b.failures > 0);
  // DQ-01: una bloqueante sin FAIL visible pero sin evidencia (ERROR, sin denominador, cobertura baja) no permite «apto».
  const inconclusive = blockingRules
    .filter((r) => !blockedBy.some((b) => b.ruleId === r.id))
    .map((r) => ({ ruleId: r.id, reason: evidenceGap(ind.find((x) => x.ruleId === r.id), config.minCoverage) }))
    .filter((x): x is { ruleId: string; reason: string } => x.reason !== null);
  // DQ-13: dimensiones con reglas evaluadas y peso 0.
  const zeroWeight = dimensionScores(evaluation, n).map((d) => d.dimension).filter((d) => (config.weights[d] ?? 0) === 0);
  const reasons: string[] = [];
  for (const d of zeroWeight) reasons.push(`${DIMENSION_LABEL[d]}: peso 0; no entra en el índice aunque tiene reglas.`);
  for (const t of terms) {
    if (t.evidence !== 'suficiente') reasons.push(`${t.label}: ${t.evidence}${t.coverage !== null ? ` (cobertura ${pct(t.coverage)}, mínimo ${pct(config.minCoverage)})` : ''}; ${status === 'partial-renormalized' ? 'se excluye y se reparten los pesos' : status === 'partial-zero' ? 'cuenta como 0' : 'impide calcular el índice'}.`);
    if (t.meetsThreshold === false) reasons.push(`${t.label} ${pct(t.value)} por debajo de su umbral ${pct(t.threshold)}.`);
  }
  for (const b of blockedBy) reasons.push(`Regla bloqueante ${b.ruleId} con ${b.failures} ${b.failures === 1 ? 'incumplimiento' : 'incumplimientos'}.`);
  for (const x of inconclusive) reasons.push(`Regla bloqueante ${x.ruleId} sin evidencia suficiente (${x.reason}): no puede descartarse que falle.`);
  if (value !== null && value < config.globalThreshold) reasons.push(`Índice ${pct(value)} por debajo del mínimo ${pct(config.globalThreshold)}.`);
  const partial = status === 'partial-renormalized' || status === 'partial-zero';
  if (partial && value !== null) reasons.push('Índice parcial: como mucho, apto con reservas.');
  // DQ-03: un índice parcial no puede ser «apto» sin más. Un FAIL bloqueante decide aunque el índice no se calcule.
  const verdict: IndexVerdict = blockedBy.length ? 'no apto'
    : value === null ? 'no calculable'
    : terms.some((t) => t.meetsThreshold === false) || value < config.globalThreshold ? 'no apto'
    : inconclusive.length ? 'no concluyente'
    : partial ? 'apto con reservas' : 'apto';
  // QA-02: distinguir «todos los pesos en 0» (configuración) de «falta evidencia».
  const allZero = totalWeight === 0;
  if (allZero) reasons.unshift('Todos los pesos son 0: ninguna dimensión entra en el índice.');
  const formula = status === 'not-calculable'
    ? allZero ? 'No calculable: todos los pesos son 0.' : 'No calculable: falta evidencia y la política no permite estimar.'
    : `I = (Σ wᵢ·sᵢ) / Σ wᵢ = (${terms.filter((t) => t.used !== null).map((t) => `${String(t.weight).replace('.', ',')}·${(t.used ?? 0).toFixed(4).replace('.', ',')}`).join(' + ')}) / ${denominator}`;
  return { status, value, terms, weightWithEvidence: totalWeight ? evidenceWeight / totalWeight : null, blockedBy, inconclusive, zeroWeight, verdict, reasons, formula };
}

/* ── Adecuación al propósito ─────────────────────────────────────────── */

export interface Purpose {
  id: string;
  label: string;
  description: string;
  /** Reglas cuyo incumplimiento impide usar los datos para este propósito. */
  blocking: readonly string[];
  /** Cumplimiento mínimo por regla (no bloqueante: si falla, «apto con reservas»). */
  minCompliance: Readonly<Record<string, number>>;
  /** Cobertura mínima por regla: sin ella no hay evidencia suficiente para declarar el uso. */
  minCoverage: Readonly<Record<string, number>>;
  /** Por qué este propósito trata así los datos. */
  rationale: string;
}

export const PURPOSES: readonly Purpose[] = [
  {
    id: 'finance', label: 'Reporte financiero', description: 'Ingresos del mes para el cierre contable.',
    blocking: ['VAL-01', 'ACC-01', 'UNQ-01'], minCompliance: { 'INT-01': 1 }, minCoverage: { 'ACC-01': 0.9 },
    rationale: 'Un importe negativo, uno distinto del facturado o una venta contada dos veces alteran el ingreso declarado; además, la exactitud debe estar comprobada en casi todos los pedidos.',
  },
  {
    id: 'sales', label: 'Seguimiento comercial', description: 'Tendencia diaria de ventas por ciudad.',
    blocking: [], minCompliance: { 'UNQ-01': 1, 'VAL-01': 1, 'CON-01': 0.85, 'TIM-01': 0.9 }, minCoverage: {},
    rationale: 'Admite pequeñas desviaciones si se conocen; los duplicados y los importes imposibles deben depurarse o señalarse antes de sumar, porque desplazan la tendencia.',
  },
  {
    id: 'segmentation', label: 'Segmentación de clientes', description: 'Campañas por ciudad y segmento.',
    blocking: [], minCompliance: { 'INT-01': 0.9, 'CMP-01': 0.9, 'CON-01': 0.85 }, minCoverage: { 'CON-01': 0.8 },
    rationale: 'Necesita clientes existentes, contacto y ciudad coherente en la gran mayoría; un huérfano aislado se puede dejar fuera de la campaña. El importe exacto importa menos.',
  },
  {
    id: 'churn', label: 'Predicción de abandono', description: 'Modelo que estima qué clientes dejarán de comprar.',
    blocking: ['UNQ-01'], minCompliance: { 'TIM-01': 0.95, 'INT-01': 0.9 }, minCoverage: {},
    rationale: 'Los duplicados pueden repartirse entre entrenamiento y prueba e inflar las métricas; los datos viejos describen un comportamiento que ya cambió.',
  },
  {
    id: 'anomaly', label: 'Detección de anomalías', description: 'Buscar operaciones inusuales para auditoría.',
    blocking: [], minCompliance: { 'CMP-01': 0.8 }, minCoverage: {},
    rationale: 'Aquí el importe negativo, la diferencia con la factura y el duplicado son la señal que se busca: depurarlos antes destruiría la evidencia.',
  },
];

export interface FitnessResult {
  purpose: Purpose;
  verdict: 'apto' | 'apto con reservas' | 'no apto' | 'no concluyente';
  reasons: readonly string[];
}

/** Veredicto de idoneidad derivado de los indicadores del motor; nada se escribe a mano por escenario. */
export function fitness(evaluation: Evaluation, purpose: Purpose, n = evaluation.cells.length): FitnessResult {
  const ind = new Map(indicators(evaluation, n).map((x) => [x.ruleId, x]));
  const reasons: string[] = [];
  let blocked = false;
  let inconclusive = false;
  let reserved = false;
  for (const id of purpose.blocking) {
    const x = ind.get(id);
    // DQ-01/02: una bloqueante ausente, en ERROR o sin evaluables no permite declarar el uso.
    const gap = evidenceGap(x, purpose.minCoverage[id] ?? 0);
    if (x && x.counts.FAIL > 0) {
      blocked = true;
      reasons.push(`${id} (bloqueante): ${x.counts.FAIL} ${x.counts.FAIL === 1 ? 'incumplimiento' : 'incumplimientos'}.`);
      if (gap) reasons.push(`${id}: ${gap}; además, no hay evidencia suficiente en el resto.`);
    } else if (gap) { inconclusive = true; reasons.push(`${id} (bloqueante): ${gap}; no puede descartarse que falle.`); }
  }
  for (const [id, min] of Object.entries(purpose.minCoverage)) {
    if (purpose.blocking.includes(id)) continue; // ya tratada arriba
    const x = ind.get(id);
    if (!x) { reserved = true; reasons.push(`${id}: no está en la evaluación; no hay evidencia.`); continue; }
    if (x.coverage === null || x.coverage < min) { reserved = true; reasons.push(`${id}: cobertura ${pct(x.coverage)} < ${pct(min)}; no hay evidencia suficiente.`); }
  }
  for (const [id, min] of Object.entries(purpose.minCompliance)) {
    const x = ind.get(id);
    if (!x) { reserved = true; if (!(id in purpose.minCoverage)) reasons.push(`${id}: no está en la evaluación.`); continue; }
    if (x.value === null) { reserved = true; reasons.push(`${id}: no calculable.`); } else if (x.value < min) { reserved = true; reasons.push(`${id}: ${pct(x.value)} < ${pct(min)}.`); }
  }
  return { purpose, verdict: blocked ? 'no apto' : inconclusive ? 'no concluyente' : reserved ? 'apto con reservas' : 'apto', reasons };
}
