/**
 * Comparación entre lo que el motor detectó y la verdad de referencia del generador (manifiesto).
 *
 * La unidad de comparación se declara y NO se mezcla:
 * - `pair` (par registro–regla): universo = registros × reglas evaluadas, sin las celdas ERROR (se informan aparte).
 *   Positivo real = el manifiesto espera esa regla en ese registro. Positivo detectado = la celda dio FAIL.
 * - `record`: universo = registros. Positivo real = el registro tiene alguna anomalía en el manifiesto (cualquiera,
 *   también las que ninguna regla cubre). Positivo detectado = alguna celda no ERROR dio FAIL. Se excluyen (y se
 *   informan en `excludedError.records`) los registros cuyas anomalías solo podían detectarlas reglas en ERROR.
 * Las entradas `benign` del manifiesto (recompras legítimas) no son anomalías: si una regla las marca, son FP.
 *
 * Correspondencia inequívoca: un par esperado se empareja con la celda del mismo registro y la misma regla.
 */
import type { ManifestEntry, Manifest } from './generator';
import { cellKey, type Evaluation } from './types';

export type ComparisonUnit = 'pair' | 'record';

export interface PairRef { recordId: string; ruleId: string }
export interface MaskedPair extends PairRef { state: 'UNKNOWN' | 'NOT_APPLICABLE' }

export interface DetectionComparison {
  unit: ComparisonUnit;
  /** Tamaño del universo en la unidad declarada. */
  universe: number;
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  precision: number | null;
  recall: number | null;
  f1: number | null;
  /**
   * Anomalías enmascaradas: se esperaba FAIL pero el motor dio UNKNOWN o NOT_APPLICABLE.
   * En `pair` cuenta pares; en `record` cuenta registros (ningún FAIL y al menos un par esperado enmascarado).
   * Siempre están incluidas también en `fn`.
   */
  masked: number;
  maskedExamples: MaskedPair[];
  /** Anomalías que ninguna regla base cubre (reglas esperadas vacías). `entries`: anomalías; `records`: registros que solo tienen de ese tipo. */
  unruled: { entries: number; records: number };
  /** Detección por anomalía del manifiesto (sin cambio de esquema): una anomalía cuenta como detectada si algún par esperado dio FAIL. */
  coverage: { entries: number; detected: number; rate: number | null; withRule: number; withoutRule: number };
  /** Celdas ERROR (regla que no se pudo ejecutar): excluidas del universo y de las métricas. */
  excludedError: { cells: number; rules: string[]; expectedPairs: number; records: number };
  /** Pares esperados cuya regla no forma parte del conjunto evaluado (solo en `pair`; fuera del universo). */
  expectedOutsideRuleSet: number;
  /** Cambio de esquema del manifiesto, si lo hay: reglas que debían dar ERROR y las que lo dieron. */
  schemaChange: { column: string; expectedErrorRules: string[]; observedErrorRules: string[]; detected: boolean } | null;
  falsePositiveExamples: PairRef[];
  falseNegativeExamples: PairRef[];
}

const EXAMPLE_LIMIT = 50;
const ratio = (num: number, den: number): number | null => (den > 0 ? num / den : null);

function scores(tp: number, fp: number, fn: number): Pick<DetectionComparison, 'precision' | 'recall' | 'f1'> {
  return { precision: ratio(tp, tp + fp), recall: ratio(tp, tp + fn), f1: ratio(2 * tp, 2 * tp + fp + fn) };
}

export function compareDetections(evaluation: Evaluation, manifest: Manifest, unit: ComparisonUnit = 'pair'): DetectionComparison {
  const recordEntries: ManifestEntry[] = manifest.entries.filter((e) => e.recordId !== null && !e.benign);
  const schema = manifest.entries.find((e) => e.type === 'schema-change') ?? null;

  const expectedPairs = new Set<string>();
  for (const e of recordEntries) for (const r of e.expectedRules) expectedPairs.add(cellKey(e.recordId as string, r));
  const anomalousRecords = new Set(recordEntries.map((e) => e.recordId as string));
  const ruledRecords = new Set(recordEntries.filter((e) => e.expectedRules.length > 0).map((e) => e.recordId as string));

  const errorRules = new Set<string>();
  let errorCells = 0;
  let expectedInError = 0;
  // Estado por par (no ERROR) y por registro.
  const failByRecord = new Set<string>();
  const maskedByRecord = new Map<string, MaskedPair>();
  const maskedPairs: MaskedPair[] = [];
  const fpEx: PairRef[] = [];
  const fnEx: PairRef[] = [];
  const failedPairs = new Set<string>();
  let tp = 0, fp = 0, tn = 0, fn = 0, expectedSeen = 0;
  const expInError = new Set<string>();
  const expEvaluated = new Set<string>();

  for (const c of evaluation.cells) {
    const key = cellKey(c.recordId, c.ruleId);
    const expected = expectedPairs.has(key);
    if (c.state === 'ERROR') {
      errorCells++;
      errorRules.add(c.ruleId);
      if (expected) { expectedInError++; expInError.add(c.recordId); }
      continue;
    }
    if (expected) { expectedSeen++; expEvaluated.add(c.recordId); }
    const fail = c.state === 'FAIL';
    if (fail) { failByRecord.add(c.recordId); failedPairs.add(key); }
    if (expected && (c.state === 'UNKNOWN' || c.state === 'NOT_APPLICABLE')) {
      const m: MaskedPair = { recordId: c.recordId, ruleId: c.ruleId, state: c.state };
      maskedPairs.push(m);
      if (!maskedByRecord.has(c.recordId)) maskedByRecord.set(c.recordId, m);
    }
    if (unit === 'pair') {
      if (expected && fail) tp++;
      else if (expected) { fn++; if (fnEx.length < EXAMPLE_LIMIT) fnEx.push({ recordId: c.recordId, ruleId: c.ruleId }); }
      else if (fail) { fp++; if (fpEx.length < EXAMPLE_LIMIT) fpEx.push({ recordId: c.recordId, ruleId: c.ruleId }); }
      else tn++;
    }
  }

  let universe: number;
  let excludedRecords = 0;
  let masked: number;
  let maskedExamples: MaskedPair[];
  if (unit === 'pair') {
    universe = tp + fp + tn + fn;
    masked = maskedPairs.length;
    maskedExamples = maskedPairs.slice(0, EXAMPLE_LIMIT);
  } else {
    const unruledOnly = new Set(recordEntries.filter((e) => e.expectedRules.length === 0).map((e) => e.recordId as string));
    universe = 0;
    for (const id of evaluation.records) {
      // Sus anomalías solo podían verlas reglas que no se ejecutaron: fuera del universo, como en `pair`.
      if (expInError.has(id) && !expEvaluated.has(id) && !unruledOnly.has(id) && !failByRecord.has(id)) { excludedRecords++; continue; }
      universe++;
      const truth = anomalousRecords.has(id);
      const flagged = failByRecord.has(id);
      if (truth && flagged) tp++;
      else if (truth) { fn++; if (fnEx.length < EXAMPLE_LIMIT) fnEx.push({ recordId: id, ruleId: '*' }); }
      else if (flagged) { fp++; if (fpEx.length < EXAMPLE_LIMIT) fpEx.push({ recordId: id, ruleId: '*' }); }
      else tn++;
    }
    const maskedRecs = [...maskedByRecord.values()].filter((m) => !failByRecord.has(m.recordId));
    masked = maskedRecs.length;
    maskedExamples = maskedRecs.slice(0, EXAMPLE_LIMIT);
  }

  // Cobertura por anomalía: detectada si algún par esperado dio FAIL.
  let detected = 0;
  for (const e of recordEntries) {
    if (e.expectedRules.some((r) => failedPairs.has(cellKey(e.recordId as string, r)))) detected++;
  }
  const withRule = recordEntries.filter((e) => e.expectedRules.length > 0).length;
  const unruledEntries = recordEntries.length - withRule;
  const unruledRecords = [...anomalousRecords].filter((id) => !ruledRecords.has(id)).length;

  const expectedTotal = expectedPairs.size;
  const observedErrorRules = [...errorRules].sort();
  return {
    unit, universe, tp, fp, tn, fn, ...scores(tp, fp, fn), masked, maskedExamples,
    unruled: { entries: unruledEntries, records: unruledRecords },
    coverage: { entries: recordEntries.length, detected, rate: ratio(detected, recordEntries.length), withRule, withoutRule: unruledEntries },
    excludedError: { cells: errorCells, rules: observedErrorRules, expectedPairs: expectedInError, records: excludedRecords },
    expectedOutsideRuleSet: unit === 'pair' ? expectedTotal - expectedSeen - expectedInError : 0,
    schemaChange: schema
      ? { column: schema.column, expectedErrorRules: [...schema.expectedRules], observedErrorRules, detected: schema.expectedRules.length > 0 && schema.expectedRules.every((r) => errorRules.has(r)) }
      : null,
    falsePositiveExamples: fpEx,
    falseNegativeExamples: fnEx,
  };
}
