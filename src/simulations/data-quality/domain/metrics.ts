import type { Dimension, Evaluation, RuleDef, ValidationState } from './types';
import { DIMENSIONS, VALIDATION_STATES } from './types';

export const DIMENSION_LABEL: Record<Dimension, string> = {
  completeness: 'Completitud', validity: 'Validez', accuracy: 'Exactitud', uniqueness: 'Unicidad',
  consistency: 'Consistencia', timeliness: 'Oportunidad', integrity: 'Integridad',
};

type Counts = Record<ValidationState, number>;
const zero = (): Counts => Object.fromEntries(VALIDATION_STATES.map((s) => [s, 0])) as Counts;

/**
 * Indicador de un control. Cumplimiento = PASS / (PASS + FAIL): los registros no evaluables (UNKNOWN,
 * NOT_APPLICABLE, ERROR, sin evaluar) no cuentan como cumplimiento ni como incumplimiento; se declaran aparte y
 * determinan la cobertura = evaluables / registros del alcance.
 */
export interface Indicator {
  ruleId: string;
  label: string;
  dimension: Dimension;
  definition: string;
  numerator: number;
  denominator: number;
  /** 0–1, o `null` si el denominador es 0 (no calculable). */
  value: number | null;
  /** Registros del alcance (todos los de la tabla principal). */
  total: number;
  /** Registros del alcance a los que la regla aplica (total − NOT_APPLICABLE): base de la cobertura. */
  applicable: number;
  counts: Counts;
  coverage: number | null;
  threshold: number;
  meetsThreshold: boolean | null;
  /** Solo unicidad: grupos, registros en grupos y duplicados excedentes. */
  duplicates?: { groups: number; inGroups: number; excess: number };
}

const DEFINITION: Record<Dimension, string> = {
  completeness: 'Registros con el campo obligatorio presente entre los registros evaluables.',
  validity: 'Registros cuyo valor cumple el tipo, formato, rango o dominio entre los evaluables.',
  accuracy: 'Registros cuyo valor coincide con la referencia autorizada, solo entre los que tienen referencia.',
  uniqueness: 'Registros que no son duplicados excedentes entre los evaluables.',
  consistency: 'Registros coherentes con la otra fuente, solo entre los que tienen con qué compararse.',
  timeliness: 'Registros con antigüedad dentro del umbral en el instante de evaluación.',
  integrity: 'Registros que cumplen la restricción (referencial o de negocio) entre los evaluables.',
};

/** Indicadores por regla con las primeras `n` celdas evaluadas (por defecto, todas). */
export function indicators(evaluation: Evaluation, n = evaluation.cells.length): Indicator[] {
  const total = evaluation.records.length;
  return evaluation.rules.map((rule, r) => {
    const counts = zero();
    const groups = new Set<string>();
    let inGroups = 0;
    for (let i = 0; i < total; i++) {
      const cell = evaluation.cells[r * total + i];
      if (cell.at >= n) { counts.NOT_EVALUATED++; continue; }
      counts[cell.state]++;
      if (cell.group) { groups.add(cell.group); inGroups++; }
    }
    const numerator = counts.PASS;
    const denominator = counts.PASS + counts.FAIL;
    const value = denominator ? numerator / denominator : null;
    // DQ-05: la cobertura se mide sobre los registros a los que la regla aplica; NOT_APPLICABLE se informa aparte.
    const applicable = total - counts.NOT_APPLICABLE;
    return {
      ruleId: rule.id, label: rule.name, dimension: rule.dimension, definition: DEFINITION[rule.dimension],
      numerator, denominator, value, total, applicable, counts, coverage: applicable ? denominator / applicable : null,
      threshold: rule.threshold, meetsThreshold: value === null ? null : value >= rule.threshold,
      ...(rule.check?.op === 'unique' ? { duplicates: { groups: groups.size, inGroups, excess: counts.FAIL } } : {}),
    };
  });
}

/** Resumen del dataset con las primeras `n` celdas evaluadas. Unidades separadas: celdas, incidencias y registros. */
export interface Summary {
  records: number;
  rules: number;
  cells: number;
  evaluated: number;
  byState: Counts;
  /** Una incidencia por cada par registro–regla con resultado FAIL. */
  incidents: number;
  /** Registros con al menos una incidencia. */
  affected: number;
  /** Registros sin incumplimientos detectados (pueden tener comprobaciones desconocidas). */
  clean: number;
  affectedShare: number | null;
  /** Registros con al menos una comprobación UNKNOWN. */
  withUnknown: number;
  /** Incidencias de reglas bloqueantes. */
  blocking: number;
  /** Registros con más de una incidencia. */
  multiple: readonly string[];
}

export function summary(evaluation: Evaluation, n = evaluation.cells.length): Summary {
  const byState = zero();
  const failsBy = new Map<string, number>();
  const unknown = new Set<string>();
  let blocking = 0;
  const blockingRules = new Set(evaluation.rules.filter((r) => r.blocking).map((r) => r.id));
  for (const cell of evaluation.cells) {
    if (cell.at >= n) { byState.NOT_EVALUATED++; continue; }
    byState[cell.state]++;
    if (cell.state === 'FAIL') {
      failsBy.set(cell.recordId, (failsBy.get(cell.recordId) ?? 0) + 1);
      if (blockingRules.has(cell.ruleId)) blocking++;
    }
    if (cell.state === 'UNKNOWN') unknown.add(cell.recordId);
  }
  const records = evaluation.records.length;
  const affected = failsBy.size;
  return {
    records, rules: evaluation.rules.length, cells: evaluation.cells.length, evaluated: Math.min(n, evaluation.cells.length), byState,
    incidents: byState.FAIL, affected, clean: records - affected, affectedShare: records ? affected / records : null,
    withUnknown: unknown.size, blocking, multiple: [...failsBy].filter(([, k]) => k > 1).map(([rid]) => rid),
  };
}

/** Puntuación agregada de una dimensión: suma de numeradores entre suma de denominadores de sus reglas. */
export interface DimensionScore {
  dimension: Dimension;
  rules: readonly string[];
  numerator: number;
  denominator: number;
  value: number | null;
  /** Evaluables / registros a los que aplican las reglas de la dimensión (sin NOT_APPLICABLE). */
  coverage: number | null;
}

export function dimensionScores(evaluation: Evaluation, n = evaluation.cells.length): DimensionScore[] {
  const list = indicators(evaluation, n);
  return DIMENSIONS.map((dimension) => {
    const mine = list.filter((x) => x.dimension === dimension);
    const numerator = mine.reduce((s, x) => s + x.numerator, 0);
    const denominator = mine.reduce((s, x) => s + x.denominator, 0);
    const scope = mine.reduce((s, x) => s + x.applicable, 0);
    return { dimension, rules: mine.map((x) => x.ruleId), numerator, denominator, value: denominator ? numerator / denominator : null, coverage: scope ? denominator / scope : null };
  }).filter((d) => d.rules.length > 0);
}

/** Porcentaje con hasta dos decimales y coma decimal: 0,9 → «90 %», 8/9 → «88,89 %». `null` → «no calculable». */
export function pct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'no calculable';
  const r = Math.round(value * 10000) / 100;
  return `${String(r).replace('.', ',')} %`;
}

export const ruleOf = (evaluation: Evaluation, id: string): RuleDef | undefined => evaluation.rules.find((r) => r.id === id);
