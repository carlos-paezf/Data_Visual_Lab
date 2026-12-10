/**
 * Laboratorio (capítulo 16): casos de diagnóstico y evaluación DETERMINISTA, sin interfaz.
 *
 * Un caso es UNA configuración del motor con uno o dos incidentes del catálogo activados sobre S0 (`INCIDENT_RUNS`; nunca una combinación de las
 * 8 incompatibles: lo exige `comboProblem`). Los casos se presentan con una letra neutra y en un orden fijo que no coincide con el del
 * catálogo: nada en la interfaz dice qué incidente contiene un caso hasta que el estudiante envía su diagnóstico.
 *
 * El experimento de predicción usa `domain/lab.ts` (`labExecute`): datos escalados con semilla fija, motor y oráculo independientes.
 */
import {
  INCIDENTS, INCOMPATIBLE_PAIRS, comboProblem, incidentById, labExecute, queryLineage, runPipeline,
  type Change, type IncidentDefinition, type LabCell, type LabPrediction,
} from '../domain';
import { INCIDENT_RUNS, type IncidentRunKey } from './runs';

/** Orden fijo y deliberadamente desordenado: la letra no sugiere el número del incidente. */
export const LAB_ORDER: readonly IncidentRunKey[] = ['INC9', 'INC4', 'INC11', 'INC1+4', 'INC7', 'INC2', 'INC5', 'INC12', 'INC8', 'INC3', 'INC10', 'INC5+9', 'INC6', 'INC1'];

export interface LabCase { readonly id: string; readonly letter: string; readonly key: IncidentRunKey }
export const LAB_CASES: readonly LabCase[] = LAB_ORDER.map((key, i) => ({ id: `caso-${String.fromCharCode(97 + i)}`, letter: String.fromCharCode(65 + i), key }));
export const labCaseByKey = (key: string): LabCase | undefined => LAB_CASES.find((c) => c.key === key);

/** Incidentes que contiene un caso (solo se consulta al corregir). */
export const labTruth = (key: string): readonly number[] => (Object.hasOwn(INCIDENT_RUNS, key) ? INCIDENT_RUNS[key as IncidentRunKey] : []);

export interface Diagnosis {
  readonly correct: boolean;
  /** Incidentes acertados, los que faltan y los que sobran. */
  readonly hits: readonly number[];
  readonly missing: readonly number[];
  readonly extra: readonly number[];
}

/** Evaluación determinista: comparación exacta de conjuntos de ids del catálogo. */
export function evaluateDiagnosis(actual: readonly number[], chosen: readonly number[]): Diagnosis {
  const a = new Set(actual);
  const c = new Set(chosen);
  const hits = [...a].filter((x) => c.has(x)).sort((x, y) => x - y);
  const missing = [...a].filter((x) => !c.has(x)).sort((x, y) => x - y);
  const extra = [...c].filter((x) => !a.has(x)).sort((x, y) => x - y);
  return { correct: missing.length === 0 && extra.length === 0, hits, missing, extra };
}

/** Incidentes del catálogo en el orden del formulario. */
export const LAB_CHOICES: readonly Pick<IncidentDefinition, 'id' | 'title'>[] = INCIDENTS.map((i) => ({ id: i.id, title: i.title }));

/** Motivo por el que `id` no se puede añadir a la selección actual (pares incompatibles), o `null`. */
/** Máximo de incidentes que puede marcar un diagnóstico: ningún caso del laboratorio activa más de dos. */
export const MAX_DIAGNOSIS = 2;

export function choiceProblem(draft: readonly number[], id: number): string | null {
  if (draft.includes(id)) return null;
  if (draft.length >= MAX_DIAGNOSIS) return 'ya hay dos incidentes marcados: desmarque uno';
  const clash = draft.find((d) => comboProblem([d, id]) !== null);
  if (clash === undefined) return null;
  const p = INCOMPATIBLE_PAIRS.find((x) => (x.ids[0] === id && x.ids[1] === clash) || (x.ids[0] === clash && x.ids[1] === id));
  return `no se combina con el incidente ${clash}${p ? `: ${p.reason}` : ''}`;
}

/** Texto del incidente para la corrección (solo tras el envío). */
export function incidentSummary(id: number): { title: string; cause: string; impact: string } | null {
  const d = incidentById(id);
  return d ? { title: d.title, cause: d.cause, impact: d.impact } : null;
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Experimento de predicción (domain/lab.ts)                                                                          */
/* ------------------------------------------------------------------------------------------------------------------ */

export interface HypothesisPreset { readonly id: string; readonly label: string; readonly change: Change; readonly cell: LabCell }
export const HYPOTHESIS_PRESETS: readonly HypothesisPreset[] = [
  { id: 'borrar', label: 'Se elimina la primera venta; ¿cambia el total?', change: { kind: 'delete-row', source: 'ventas', row: { key: 'L000001' } }, cell: { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' } },
  { id: 'ciudad-total', label: 'El cliente C001 cambia de ciudad; ¿cambia el total?', change: { kind: 'set-cell', source: 'clientes', row: { key: 'C001' }, column: 'ciudad', value: 'Medellín' }, cell: { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' } },
  { id: 'ciudad-bogota', label: 'El cliente C001 cambia de ciudad; ¿cambia Bogotá?', change: { kind: 'set-cell', source: 'clientes', row: { key: 'C001' }, column: 'ciudad', value: 'Medellín' }, cell: { dataset: 'gold.ventas_ciudad', rowKey: 'Bogotá', column: 'total_cop' } },
];

export interface HypothesisOutcome {
  readonly status: 'ok' | 'rejected';
  readonly reason: string | null;
  readonly prediction: 'correct' | 'incorrect' | 'not-evaluable';
  readonly oracle: string | null;
  readonly engine: string | null;
  readonly agree: boolean;
  readonly reruns: number;
  readonly potential: number | null;
  readonly effective: number | null;
}

export const PREDICTION_LABEL: Readonly<Record<string, string>> = { changes: 'cambia', unchanged: 'no cambia', disappears: 'desaparece', blocked: 'queda bloqueado' };

const memo = new Map<string, HypothesisOutcome>();
/** Ejecuta el experimento con la configuración por defecto del laboratorio y contrasta la predicción con el oráculo. Memorizado (función pura). */
export function runHypothesis(presetId: string, predict: LabPrediction): HypothesisOutcome {
  const key = `${presetId}|${predict}`;
  const hit = memo.get(key);
  if (hit) return hit;
  const p = HYPOTHESIS_PRESETS.find((x) => x.id === presetId);
  let out: HypothesisOutcome;
  if (!p) out = { status: 'rejected', reason: 'experimento desconocido', prediction: 'not-evaluable', oracle: null, engine: null, agree: false, reruns: 0, potential: null, effective: null };
  else {
    const r = labExecute({ hypothesis: { change: p.change, cell: p.cell, predict } }, { runPipeline, queryLineage });
    if (r.status !== 'ok' || r.hypothesis === null) out = { status: 'rejected', reason: r.status === 'rejected' ? r.reasons[0] ?? 'rechazado' : 'no se pudo evaluar', prediction: 'not-evaluable', oracle: null, engine: null, agree: false, reruns: 0, potential: null, effective: null };
    else {
      const h = r.hypothesis;
      out = {
        status: 'ok', reason: null, prediction: h.prediction, oracle: h.oracle.actual, engine: h.engine.actual, agree: h.verdict.kind === 'equivalent', reruns: h.reruns,
        potential: h.impact ? h.impact.potential.length : null, effective: h.impact?.effective ? h.impact.effective.length : null,
      };
    }
  }
  memo.set(key, out);
  return out;
}
